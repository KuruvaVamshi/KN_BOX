import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const isLocalDemoMode = import.meta.env.VITE_LOCAL_DEMO_MODE === 'true';

const rawUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? '';
const rawKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? '';

export const isSupabaseConfigured =
  !isLocalDemoMode &&
  Boolean(rawUrl && rawKey) &&
  !rawUrl.includes('YOUR_PROJECT_ID') &&
  !rawKey.includes('YOUR_SUPABASE_ANON_KEY');

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawUrl, rawKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    })
  : null;
