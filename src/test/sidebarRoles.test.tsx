import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import Sidebar from '../components/Sidebar';
import { Role } from '../types';

describe('Sidebar role navigation coverage', () => {
  const ALL_ROLES: Role[] = [
    'SUPER_ADMIN',
    'ADMIN',
    'HR',
    'MANAGER',
    'TEAM_LEAD',
    'MANAGEMENT',
    'EMPLOYEE',
  ];

  it.each(ALL_ROLES)('renders non-empty navigation items for %s', (role) => {
    render(
      <Sidebar
        currentPath="dashboard"
        onNavigate={vi.fn()}
        onLogout={vi.fn()}
        role={role}
        user={{ name: 'QA User', designation: role }}
      />
    );

    const buttons = screen.getAllByRole('button').map((b) => b.textContent?.trim() || '');
    // Always includes Sign Out plus at least one navigation route
    expect(buttons.length).toBeGreaterThanOrEqual(3);
    expect(buttons.some((b) => /sign out/i.test(b))).toBe(true);
  });

  it('gives TEAM_LEAD and MANAGEMENT manager-level navigation', () => {
    for (const role of ['TEAM_LEAD', 'MANAGEMENT'] as Role[]) {
      const { unmount } = render(
        <Sidebar
          currentPath="dashboard"
          onNavigate={vi.fn()}
          onLogout={vi.fn()}
          role={role}
          user={{ name: 'QA Lead', designation: role }}
        />
      );
      expect(screen.getByText('Dashboard')).toBeInTheDocument();
      expect(screen.getByText('Team Directory')).toBeInTheDocument();
      expect(screen.getByText('Attendance Audit')).toBeInTheDocument();
      expect(screen.getByText('Work & Tasks')).toBeInTheDocument();
      expect(screen.getByText('Leave')).toBeInTheDocument();
      expect(screen.queryByText('Organization')).not.toBeInTheDocument();
      expect(screen.queryByText('Biometric Terminals')).not.toBeInTheDocument();
      if (role === 'MANAGEMENT') {
        expect(screen.getByText('Reports')).toBeInTheDocument();
      } else {
        expect(screen.queryByText('Reports')).not.toBeInTheDocument();
      }
      unmount();
    }
  });
});
