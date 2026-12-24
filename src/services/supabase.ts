import { createClient, SupabaseClient, Session, User as SupabaseUser } from '@supabase/supabase-js';

const SUPABASE_URL = ((import.meta as any).env?.VITE_SUPABASE_URL || (import.meta as any).env?.NEXT_PUBLIC_SUPABASE_URL) as string;
const SUPABASE_ANON_KEY = ((import.meta as any).env?.VITE_SUPABASE_ANON_KEY || (import.meta as any).env?.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || (import.meta as any).env?.NEXT_PUBLIC_SUPABASE_ANON_KEY) as string;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.warn('[Supabase] Missing Supabase URL or Anon/Publishable Key');
}

export const supabase: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

export const isSupabaseConfigured = (): boolean =>
  Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const getSupabaseStorageUrl = (bucket: string, path: string): string => {
  if (!path) return '';
  if (path.startsWith('http://') || path.startsWith('https://') || path.startsWith('data:')) {
    return path;
  }
  return `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${path}`;
};

export const getSupabaseSignedUrl = async (bucket: string, path: string, expiresIn = 3600): Promise<string | null> => {
  if (!path) return null;
  if (path.startsWith('http://') || path.startsWith('https://') || path.startsWith('data:')) {
    return path;
  }
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, expiresIn);
  if (error) { console.error('[Supabase Storage] Signed URL error:', error.message); return null; }
  return data.signedUrl;
};

/**
 * Batch-resolve private storage paths into signed URLs (chunks of 500).
 * Leaves full http(s) and data: URLs untouched; returns undefined for paths that fail to sign
 * so UI components fall back cleanly to initials/placeholder avatars instead of broken 403 URLs.
 */
export const resolveSignedStorageUrls = async (
  bucket: string,
  paths: Array<string | null | undefined>,
  expiresIn = 3600,
): Promise<Map<string, string>> => {
  const result = new Map<string, string>();
  const uniqueToSign = Array.from(
    new Set(
      paths.filter(
        (p): p is string =>
          typeof p === 'string' &&
          p.length > 0 &&
          !p.startsWith('http://') &&
          !p.startsWith('https://') &&
          !p.startsWith('data:'),
      ),
    ),
  );

  for (const p of paths) {
    if (p && (p.startsWith('http://') || p.startsWith('https://') || p.startsWith('data:'))) {
      result.set(p, p);
    }
  }

  const CHUNK_SIZE = 500;
  for (let i = 0; i < uniqueToSign.length; i += CHUNK_SIZE) {
    const chunk = uniqueToSign.slice(i, i + CHUNK_SIZE);
    try {
      const { data, error } = await supabase.storage.from(bucket).createSignedUrls(chunk, expiresIn);
      if (error || !data) {
        if (error) console.warn(`[Supabase Storage] createSignedUrls(${bucket}) failed:`, error.message);
        continue;
      }
      for (const item of data) {
        if (item.path && item.signedUrl) {
          result.set(item.path, item.signedUrl);
        }
      }
    } catch (e: any) {
      console.warn(`[Supabase Storage] createSignedUrls(${bucket}) threw:`, e?.message || e);
    }
  }

  return result;
};

export type { Session, SupabaseUser };
