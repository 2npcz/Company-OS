-- ============================================================
-- Company OS — QA Security, Schema & Data-Integrity Hardening
-- 0042_qa_security_rls_hardening.sql
--
-- Fixes discovered during Stage 1-3 QA audit:
--   1. Views `public.employees` & `public.companies` lacked `security_invoker = true`,
--      bypassing RLS and exposing all tenants' profiles & orgs to `anon` and cross-org callers.
--   2. `profiles_role_check` rejected `TEAM_LEAD` and `MANAGEMENT` roles used by the app.
--   3. `review_cycles` lacked `active_competencies` and `status` columns queried by review.service.ts.
--   4. `broadcasts.sent_by` was `NOT NULL` with `ON DELETE SET NULL`.
--   5. Privilege escalation & cross-org RLS gaps across profiles, organizations, leaves,
--      attendance, attendance_raw_events, attendance_sync_logs, performance_reviews,
--      notifications, upgrade_requests, blog_posts, tutorials, content_images,
--      role_permissions, job_role_skills, job_role_competencies, employee_job_assignments,
--      employee_skills, task_subtasks, company_events, and storage.objects.
--   6. Missing date-order & overlap validation on `leaves`.
-- ============================================================

-- 1. Expand profiles.role CHECK constraint to include TEAM_LEAD and MANAGEMENT
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('SUPER_ADMIN','ADMIN','HR','MANAGER','TEAM_LEAD','MANAGEMENT','EMPLOYEE'));

-- 2. Enforce RLS on compatibility views (PostgreSQL 15+)
do $$
begin
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'employees' and c.relkind = 'v') then
    alter view public.employees set (security_invoker = true);
  end if;
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'companies' and c.relkind = 'v') then
    alter view public.companies set (security_invoker = true);
  end if;
end $$;

-- 3. Add missing columns to review_cycles expected by review.service.ts / usePerformanceReview.ts
alter table public.review_cycles
  add column if not exists active_competencies jsonb not null default '[]'::jsonb,
  add column if not exists status text not null default 'UPCOMING'
    check (status in ('UPCOMING','OPEN','CLOSED','ARCHIVED'));

-- 4. Fix broadcasts.sent_by contradiction (NOT NULL + ON DELETE SET NULL)
alter table public.broadcasts alter column sent_by drop not null;

-- 5. ORGANIZATIONS — restrict updates to ADMIN/SUPER_ADMIN + protect billing fields
drop policy if exists "organizations_update" on public.organizations;
create policy "organizations_update" on public.organizations for update
  using (
    public.is_super_admin()
    or (id = public.auth_org_id() and public.auth_role() = 'ADMIN')
  )
  with check (
    public.is_super_admin()
    or (id = public.auth_org_id() and public.auth_role() = 'ADMIN')
  );

create or replace function public.fn_guard_org_subscription_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_super_admin() then
    if new.subscription_status is distinct from old.subscription_status
       or new.trial_end_date is distinct from old.trial_end_date
       or new.subscription_expires is distinct from old.subscription_expires
       or new.is_demo is distinct from old.is_demo
       or new.demo_reset_at is distinct from old.demo_reset_at then
      raise exception 'Only SUPER_ADMIN may modify subscription or demo fields' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_org_subscription_fields on public.organizations;
create trigger trg_guard_org_subscription_fields
  before update on public.organizations
  for each row execute function public.fn_guard_org_subscription_fields();

-- 6. PROFILES — block self-escalation to SUPER_ADMIN / ADMIN and cross-org moves
drop policy if exists "profiles_insert" on public.profiles;
create policy "profiles_insert" on public.profiles for insert
  with check (
    public.is_super_admin()
    or (
      organization_id = public.auth_org_id()
      and public.auth_role() in ('ADMIN','HR')
      and role <> 'SUPER_ADMIN'
    )
  );

drop policy if exists "profiles_update" on public.profiles;
create policy "profiles_update" on public.profiles for update
  using (
    public.is_super_admin()
    or (organization_id = public.auth_org_id() and public.auth_role() in ('ADMIN','HR'))
    or id = auth.uid()
  )
  with check (
    public.is_super_admin()
    or (
      organization_id = public.auth_org_id()
      and role <> 'SUPER_ADMIN'
      and (public.auth_role() in ('ADMIN','HR') or id = auth.uid())
    )
  );

create or replace function public.fn_guard_profile_privileged_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := public.auth_role();
begin
  -- Allow service_role / auth triggers (auth.uid() is null) and SUPER_ADMIN
  if auth.uid() is null or public.is_super_admin() then
    return new;
  end if;

  -- Non-SUPER_ADMIN can never set role = SUPER_ADMIN or switch organization
  if new.role = 'SUPER_ADMIN' then
    raise exception 'Cannot assign SUPER_ADMIN role' using errcode = '42501';
  end if;
  if new.organization_id is distinct from old.organization_id then
    raise exception 'Cannot change organization_id' using errcode = '42501';
  end if;

  -- Regular users / non-ADMIN/HR cannot change privileged employment fields
  if v_role not in ('ADMIN','HR') then
    if new.role is distinct from old.role
       or new.verified is distinct from old.verified
       or new.status is distinct from old.status
       or new.salary is distinct from old.salary
       or new.employee_id is distinct from old.employee_id then
      raise exception 'Insufficient privilege to modify protected profile fields' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_profile_privileged_fields on public.profiles;
create trigger trg_guard_profile_privileged_fields
  before update on public.profiles
  for each row execute function public.fn_guard_profile_privileged_fields();

-- 7. LEAVES — org-bound inserts, role-gated approvals, date-order & overlap protection
drop policy if exists "leaves_insert" on public.leaves;
create policy "leaves_insert" on public.leaves for insert
  with check (
    public.is_super_admin()
    or (
      organization_id = public.auth_org_id()
      and (
        public.auth_role() in ('ADMIN','HR')
        or (
          employee_id = auth.uid()::text
          and status in ('PENDING_MANAGER','PENDING_HR')
        )
      )
    )
  );

drop policy if exists "leaves_update" on public.leaves;
create policy "leaves_update" on public.leaves for update
  using (
    public.is_super_admin()
    or (
      organization_id = public.auth_org_id()
      and (
        public.auth_role() in ('ADMIN','HR')
        or (
          public.auth_role() in ('MANAGER','TEAM_LEAD','MANAGEMENT')
          and employee_id <> auth.uid()::text
        )
        or (employee_id = auth.uid()::text and status in ('PENDING_MANAGER','PENDING_HR'))
      )
    )
  )
  with check (
    public.is_super_admin()
    or (
      organization_id = public.auth_org_id()
      and (
        public.auth_role() in ('ADMIN','HR')
        or (
          public.auth_role() in ('MANAGER','TEAM_LEAD','MANAGEMENT')
          and employee_id <> auth.uid()::text
          and status in ('PENDING_MANAGER','PENDING_HR','REJECTED')
        )
        or (employee_id = auth.uid()::text and status = 'CANCELLED')
      )
    )
  );

-- Enforce end_date >= start_date and reject overlapping active leave requests
create or replace function public.fn_validate_leave_dates_and_overlap()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.end_date < new.start_date then
    raise exception 'Leave end date cannot be before start date' using errcode = '22008';
  end if;

  if new.status in ('PENDING_MANAGER','PENDING_HR','APPROVED') then
    if exists (
      select 1
      from public.leaves l
      where l.organization_id = new.organization_id
        and l.employee_id = new.employee_id
        and l.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
        and l.status in ('PENDING_MANAGER','PENDING_HR','APPROVED')
        and l.start_date <= new.end_date
        and l.end_date >= new.start_date
    ) then
      raise exception 'Overlapping leave request already exists for these dates' using errcode = '23P01';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_validate_leave_dates_and_overlap on public.leaves;
create trigger trg_validate_leave_dates_and_overlap
  before insert or update on public.leaves
  for each row execute function public.fn_validate_leave_dates_and_overlap();

-- 8. ATTENDANCE — prevent spoofing other employees' punches or editing check_in/status
drop policy if exists "attendance_insert" on public.attendance;
create policy "attendance_insert" on public.attendance for insert
  with check (
    public.is_super_admin()
    or (
      organization_id = public.auth_org_id()
      and (
        public.auth_role() in ('ADMIN','HR')
        or employee_id = auth.uid()::text
      )
    )
  );

drop policy if exists "attendance_update" on public.attendance;
create policy "attendance_update" on public.attendance for update
  using (
    public.is_super_admin()
    or (
      organization_id = public.auth_org_id()
      and (
        public.auth_role() in ('ADMIN','HR','MANAGER','TEAM_LEAD','MANAGEMENT')
        or employee_id = auth.uid()::text
      )
    )
  )
  with check (
    public.is_super_admin()
    or (
      organization_id = public.auth_org_id()
      and (
        public.auth_role() in ('ADMIN','HR','MANAGER','TEAM_LEAD','MANAGEMENT')
        or employee_id = auth.uid()::text
      )
    )
  );

create or replace function public.fn_guard_attendance_self_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_super_admin() or public.auth_role() in ('ADMIN','HR','MANAGER') then
    return new;
  end if;

  -- Employees may only update check_out, remarks, and selfie on their own record
  if new.employee_id is distinct from old.employee_id
     or new.organization_id is distinct from old.organization_id
     or new.date is distinct from old.date
     or new.check_in is distinct from old.check_in
     or new.status is distinct from old.status then
    raise exception 'Employees may only record check-out, remarks, or selfie on their own attendance' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_attendance_self_update on public.attendance;
create trigger trg_guard_attendance_self_update
  before update on public.attendance
  for each row execute function public.fn_guard_attendance_self_update();

-- 9. ATTENDANCE RAW EVENTS & SYNC LOGS — only ADMIN/HR/SUPER_ADMIN (connector uses admin auth)
drop policy if exists "are_insert" on public.attendance_raw_events;
create policy "are_insert" on public.attendance_raw_events for insert
  with check (
    public.is_super_admin()
    or (organization_id = public.auth_org_id() and public.auth_role() in ('ADMIN','HR'))
  );

drop policy if exists "asl_insert" on public.attendance_sync_logs;
create policy "asl_insert" on public.attendance_sync_logs for insert
  with check (
    public.is_super_admin()
    or (organization_id = public.auth_org_id() and public.auth_role() in ('ADMIN','HR'))
  );

-- 10. PERFORMANCE REVIEWS — role-gate mutations & protect HR/manager fields
drop policy if exists "perf_reviews_insert" on public.performance_reviews;
create policy "perf_reviews_insert" on public.performance_reviews for insert
  with check (
    public.is_super_admin()
    or (organization_id = public.auth_org_id() and public.auth_role() in ('ADMIN','HR'))
  );

drop policy if exists "perf_reviews_update" on public.performance_reviews;
create policy "perf_reviews_update" on public.performance_reviews for update
  using (
    public.is_super_admin()
    or (
      organization_id = public.auth_org_id()
      and (
        public.auth_role() in ('ADMIN','HR')
        or line_manager_id = auth.uid()::text
        or employee_id = auth.uid()::text
      )
    )
  )
  with check (
    public.is_super_admin()
    or (
      organization_id = public.auth_org_id()
      and (
        public.auth_role() in ('ADMIN','HR')
        or (line_manager_id = auth.uid()::text and status in ('MANAGER_REVIEWED','SELF_REVIEW_SUBMITTED'))
        or (employee_id = auth.uid()::text and status in ('DRAFT','SELF_REVIEW_SUBMITTED'))
      )
    )
  );

create or replace function public.fn_guard_review_privileged_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_super_admin() or public.auth_role() in ('ADMIN','HR') then
    return new;
  end if;

  if new.hr_overall_rating is distinct from old.hr_overall_rating
     or new.hr_final_remarks is distinct from old.hr_final_remarks
     or new.finalized_by is distinct from old.finalized_by
     or new.status = 'COMPLETED' then
    raise exception 'Only HR or ADMIN may finalize performance reviews' using errcode = '42501';
  end if;

  if old.employee_id = auth.uid()::text and old.line_manager_id is distinct from auth.uid()::text then
    if new.manager_ratings is distinct from old.manager_ratings then
      raise exception 'Employees cannot modify manager ratings' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_review_privileged_fields on public.performance_reviews;
create trigger trg_guard_review_privileged_fields
  before update on public.performance_reviews
  for each row execute function public.fn_guard_review_privileged_fields();

-- 11. NOTIFICATIONS & UPGRADE REQUESTS — org-scoped inserts
drop policy if exists "notifications_insert" on public.notifications;
create policy "notifications_insert" on public.notifications for insert
  with check (
    public.is_super_admin()
    or organization_id = public.auth_org_id()
  );

drop policy if exists "upgrade_requests_insert" on public.upgrade_requests;
create policy "upgrade_requests_insert" on public.upgrade_requests for insert
  with check (
    public.is_super_admin()
    or (organization_id = public.auth_org_id() and public.auth_role() in ('ADMIN','HR'))
  );

-- 12. BLOG POSTS, TUTORIALS & CONTENT IMAGES — hide DRAFT content from non-super-admins
drop policy if exists "blog_posts_select" on public.blog_posts;
create policy "blog_posts_select" on public.blog_posts for select
  using (status = 'PUBLISHED' or public.is_super_admin());

drop policy if exists "tutorials_select" on public.tutorials;
create policy "tutorials_select" on public.tutorials for select
  using (status = 'PUBLISHED' or public.is_super_admin());

drop policy if exists "content_images_insert" on public.content_images;
create policy "content_images_insert" on public.content_images for insert
  with check (public.is_super_admin());

-- 13. 0038 CROSS-ORG FIXES: role_permissions, job_role_skills, job_role_competencies, eja, employee_skills
drop policy if exists "role_permissions_modify" on public.role_permissions;
create policy "role_permissions_modify" on public.role_permissions for all
  using (
    public.is_super_admin()
    or (
      public.auth_role() in ('ADMIN','HR')
      and exists (
        select 1 from public.roles r
        where r.id = role_permissions.role_id
          and r.organization_id = public.auth_org_id()
          and not r.is_system
      )
    )
  )
  with check (
    public.is_super_admin()
    or (
      public.auth_role() in ('ADMIN','HR')
      and exists (
        select 1 from public.roles r
        where r.id = role_permissions.role_id
          and r.organization_id = public.auth_org_id()
          and not r.is_system
      )
    )
  );

drop policy if exists "job_role_skills_modify" on public.job_role_skills;
create policy "job_role_skills_modify" on public.job_role_skills for all
  using (
    public.is_super_admin()
    or (
      public.auth_role() in ('ADMIN','HR')
      and exists (
        select 1 from public.job_roles jr
        where jr.id = job_role_skills.job_role_id and jr.organization_id = public.auth_org_id()
      )
    )
  )
  with check (
    public.is_super_admin()
    or (
      public.auth_role() in ('ADMIN','HR')
      and exists (
        select 1 from public.job_roles jr
        where jr.id = job_role_skills.job_role_id and jr.organization_id = public.auth_org_id()
      )
      and exists (
        select 1 from public.skills s
        where s.id = job_role_skills.skill_id and s.organization_id = public.auth_org_id()
      )
    )
  );

drop policy if exists "job_role_competencies_modify" on public.job_role_competencies;
create policy "job_role_competencies_modify" on public.job_role_competencies for all
  using (
    public.is_super_admin()
    or (
      public.auth_role() in ('ADMIN','HR')
      and exists (
        select 1 from public.job_roles jr
        where jr.id = job_role_competencies.job_role_id and jr.organization_id = public.auth_org_id()
      )
    )
  )
  with check (
    public.is_super_admin()
    or (
      public.auth_role() in ('ADMIN','HR')
      and exists (
        select 1 from public.job_roles jr
        where jr.id = job_role_competencies.job_role_id and jr.organization_id = public.auth_org_id()
      )
      and exists (
        select 1 from public.competencies c
        where c.id = job_role_competencies.competency_id and c.organization_id = public.auth_org_id()
      )
    )
  );

drop policy if exists "eja_modify" on public.employee_job_assignments;
create policy "eja_modify" on public.employee_job_assignments for all
  using (
    public.is_super_admin()
    or (
      public.auth_role() in ('ADMIN','HR')
      and exists (
        select 1 from public.profiles p
        where p.id::text = employee_job_assignments.employee_id::text and p.organization_id = public.auth_org_id()
      )
    )
  )
  with check (
    public.is_super_admin()
    or (
      public.auth_role() in ('ADMIN','HR')
      and exists (
        select 1 from public.profiles p
        where p.id::text = employee_job_assignments.employee_id::text and p.organization_id = public.auth_org_id()
      )
      and exists (
        select 1 from public.job_roles jr
        where jr.id = employee_job_assignments.job_role_id and jr.organization_id = public.auth_org_id()
      )
    )
  );

drop policy if exists "employee_skills_insert" on public.employee_skills;
create policy "employee_skills_insert" on public.employee_skills for insert
  with check (
    public.is_super_admin()
    or (
      exists (select 1 from public.skills s where s.id = employee_skills.skill_id and s.organization_id = public.auth_org_id())
      and (
        employee_id::text = auth.uid()::text
        or (
          public.auth_role() in ('ADMIN','HR','MANAGER','TEAM_LEAD','MANAGEMENT')
          and exists (select 1 from public.profiles p where p.id::text = employee_skills.employee_id::text and p.organization_id = public.auth_org_id())
        )
      )
    )
  );

drop policy if exists "employee_skills_update" on public.employee_skills;
create policy "employee_skills_update" on public.employee_skills for update
  using (
    public.is_super_admin()
    or employee_id::text = auth.uid()::text
    or (
      public.auth_role() in ('ADMIN','HR','MANAGER','TEAM_LEAD','MANAGEMENT')
      and exists (select 1 from public.profiles p where p.id::text = employee_skills.employee_id::text and p.organization_id = public.auth_org_id())
    )
  )
  with check (
    public.is_super_admin()
    or employee_id::text = auth.uid()::text
    or (
      public.auth_role() in ('ADMIN','HR','MANAGER','TEAM_LEAD','MANAGEMENT')
      and exists (select 1 from public.profiles p where p.id::text = employee_skills.employee_id::text and p.organization_id = public.auth_org_id())
    )
  );

drop policy if exists "employee_skills_delete" on public.employee_skills;
create policy "employee_skills_delete" on public.employee_skills for delete
  using (
    public.is_super_admin()
    or (
      public.auth_role() in ('ADMIN','HR')
      and exists (select 1 from public.profiles p where p.id::text = employee_skills.employee_id::text and p.organization_id = public.auth_org_id())
    )
  );

-- 14. TASK SUBTASKS — restrict mutations to task owner/assignee or leadership
drop policy if exists "task_subtasks_modify" on public.task_subtasks;
create policy "task_subtasks_modify" on public.task_subtasks for all
  using (
    public.is_super_admin()
    or (
      organization_id = public.auth_org_id()
      and (
        public.auth_role() in ('ADMIN','HR','MANAGER','TEAM_LEAD','MANAGEMENT')
        or exists (
          select 1 from public.tasks t
          where t.id = task_subtasks.task_id
            and (t.assignee_id = auth.uid() or t.creator_id = auth.uid())
        )
      )
    )
  )
  with check (
    public.is_super_admin()
    or (
      organization_id = public.auth_org_id()
      and (
        public.auth_role() in ('ADMIN','HR','MANAGER','TEAM_LEAD','MANAGEMENT')
        or exists (
          select 1 from public.tasks t
          where t.id = task_subtasks.task_id
            and (t.assignee_id = auth.uid() or t.creator_id = auth.uid())
        )
      )
    )
  );

-- 15. COMPANY EVENTS — employees cannot create or alter HOLIDAY events or others' events
drop policy if exists "company_events_modify" on public.company_events;
create policy "company_events_modify" on public.company_events for all
  using (
    public.is_super_admin()
    or (
      organization_id = public.auth_org_id()
      and (
        public.auth_role() in ('ADMIN','HR','MANAGER','MANAGEMENT')
        or (creator_id = auth.uid() and event_type <> 'HOLIDAY')
      )
    )
  )
  with check (
    public.is_super_admin()
    or (
      organization_id = public.auth_org_id()
      and (
        public.auth_role() in ('ADMIN','HR','MANAGER','MANAGEMENT')
        or (creator_id = auth.uid() and event_type <> 'HOLIDAY')
      )
    )
  );

-- 16. STORAGE OBJECTS — scope avatars, selfies, org-logos, content-images, donation-screenshots by tenant
drop policy if exists "avatars_select" on storage.objects;
create policy "avatars_select" on storage.objects for select using (
  bucket_id = 'avatars' and (
    public.is_super_admin()
    or (storage.foldername(name))[1] = auth.uid()::text
    or exists (
      select 1 from public.profiles p
      where p.id::text = (storage.foldername(name))[1]
        and p.organization_id = public.auth_org_id()
    )
  )
);

drop policy if exists "avatars_insert" on storage.objects;
create policy "avatars_insert" on storage.objects for insert with check (
  bucket_id = 'avatars' and auth.uid() is not null and (
    public.is_super_admin()
    or (storage.foldername(name))[1] = auth.uid()::text
    or (
      public.auth_role() in ('ADMIN','HR')
      and exists (
        select 1 from public.profiles p
        where p.id::text = (storage.foldername(name))[1]
          and p.organization_id = public.auth_org_id()
      )
    )
  )
);

drop policy if exists "avatars_update" on storage.objects;
create policy "avatars_update" on storage.objects for update using (
  bucket_id = 'avatars' and (
    public.is_super_admin()
    or (storage.foldername(name))[1] = auth.uid()::text
    or (
      public.auth_role() in ('ADMIN','HR')
      and exists (
        select 1 from public.profiles p
        where p.id::text = (storage.foldername(name))[1]
          and p.organization_id = public.auth_org_id()
      )
    )
  )
);

drop policy if exists "avatars_delete" on storage.objects;
create policy "avatars_delete" on storage.objects for delete using (
  bucket_id = 'avatars' and (
    public.is_super_admin()
    or (storage.foldername(name))[1] = auth.uid()::text
    or (
      public.auth_role() in ('ADMIN','HR')
      and exists (
        select 1 from public.profiles p
        where p.id::text = (storage.foldername(name))[1]
          and p.organization_id = public.auth_org_id()
      )
    )
  )
);

drop policy if exists "selfies_select" on storage.objects;
create policy "selfies_select" on storage.objects for select using (
  bucket_id = 'selfies' and (
    public.is_super_admin()
    or (storage.foldername(name))[1] = auth.uid()::text
    or exists (
      select 1 from public.attendance a
      where a.id::text = (storage.foldername(name))[1]
        and a.organization_id = public.auth_org_id()
        and (
          a.employee_id = auth.uid()::text
          or public.auth_role() in ('ADMIN','HR','MANAGER','TEAM_LEAD','MANAGEMENT')
        )
    )
  )
);

drop policy if exists "selfies_update" on storage.objects;
create policy "selfies_update" on storage.objects for update using (
  bucket_id = 'selfies' and (
    public.is_super_admin()
    or (storage.foldername(name))[1] = auth.uid()::text
    or (
      public.auth_role() in ('ADMIN','HR')
      and exists (
        select 1 from public.attendance a
        where a.id::text = (storage.foldername(name))[1]
          and a.organization_id = public.auth_org_id()
      )
    )
  )
);

drop policy if exists "selfies_delete" on storage.objects;
create policy "selfies_delete" on storage.objects for delete using (
  bucket_id = 'selfies' and (
    public.is_super_admin()
    or (
      public.auth_role() in ('ADMIN','HR')
      and exists (
        select 1 from public.attendance a
        where a.id::text = (storage.foldername(name))[1]
          and a.organization_id = public.auth_org_id()
      )
    )
  )
);

drop policy if exists "org_logos_insert" on storage.objects;
create policy "org_logos_insert" on storage.objects for insert with check (
  bucket_id = 'org-logos' and (
    public.is_super_admin()
    or (public.auth_role() = 'ADMIN' and (storage.foldername(name))[1] = public.auth_org_id()::text)
  )
);

drop policy if exists "org_logos_update" on storage.objects;
create policy "org_logos_update" on storage.objects for update using (
  bucket_id = 'org-logos' and (
    public.is_super_admin()
    or (public.auth_role() = 'ADMIN' and (storage.foldername(name))[1] = public.auth_org_id()::text)
  )
);

drop policy if exists "org_logos_delete" on storage.objects;
create policy "org_logos_delete" on storage.objects for delete using (
  bucket_id = 'org-logos' and (
    public.is_super_admin()
    or (public.auth_role() = 'ADMIN' and (storage.foldername(name))[1] = public.auth_org_id()::text)
  )
);

drop policy if exists "content_images_insert" on storage.objects;
create policy "content_images_insert" on storage.objects for insert with check (
  bucket_id = 'content-images' and public.is_super_admin()
);

drop policy if exists "content_images_update" on storage.objects;
create policy "content_images_update" on storage.objects for update using (
  bucket_id = 'content-images' and public.is_super_admin()
);

drop policy if exists "content_images_delete" on storage.objects;
create policy "content_images_delete" on storage.objects for delete using (
  bucket_id = 'content-images' and public.is_super_admin()
);

drop policy if exists "donation_screenshots_insert" on storage.objects;
create policy "donation_screenshots_insert" on storage.objects for insert with check (
  bucket_id = 'donation-screenshots' and (
    public.is_super_admin()
    or (public.auth_role() in ('ADMIN','HR') and (storage.foldername(name))[1] = public.auth_org_id()::text)
  )
);

drop policy if exists "donation_screenshots_update" on storage.objects;
create policy "donation_screenshots_update" on storage.objects for update using (
  bucket_id = 'donation-screenshots' and (
    public.is_super_admin()
    or (public.auth_role() = 'ADMIN' and (storage.foldername(name))[1] = public.auth_org_id()::text)
  )
);
