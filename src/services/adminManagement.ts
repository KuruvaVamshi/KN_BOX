import { isSupabaseConfigured, supabase } from '../lib/supabase';

export interface AdminPermissions {
  isOwner: boolean;
  canManageBookings: boolean;
  canManageScores: boolean;
  bookingRole: 'booking_admin' | 'owner' | null;
  scoreRole: 'score_admin' | 'owner' | null;
}

export interface ManagedAdmin {
  userId: string;
  email: string;
  displayName: string;
  isOwner: boolean;
  canManageBookings: boolean;
  canManageScores: boolean;
  createdAt: string;
}

export interface AdminMutationResult<T = unknown> {
  ok: boolean;
  code?: string;
  message?: string;
  data?: T;
}

const EMPTY_PERMISSIONS: AdminPermissions = {
  isOwner: false,
  canManageBookings: false,
  canManageScores: false,
  bookingRole: null,
  scoreRole: null,
};

function isMissingRpcError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === 'PGRST202' ||
    error.code === '42883' ||
    /could not find the function|score_check_access/i.test(error.message ?? '')
  );
}

export async function fetchMyAdminPermissions(): Promise<AdminPermissions> {
  if (!isSupabaseConfigured || !supabase) {
    return EMPTY_PERMISSIONS;
  }

  const [bookingRes, scoreRes] = await Promise.all([
    supabase.rpc('staff_check_access'),
    supabase.rpc('score_check_access'),
  ]);

  const bookingRole: 'booking_admin' | 'owner' | null =
    !bookingRes.error && bookingRes.data?.is_staff
      ? bookingRes.data.role ?? null
      : null;

  let scoreRole: 'score_admin' | 'owner' | null = null;
  let canManageScores = false;

  if (scoreRes.error) {
    // Graceful rollout fallback before 20261221_add_owner_admin_management.sql is applied
    if (isMissingRpcError(scoreRes.error)) {
      canManageScores = true;
      scoreRole = bookingRole === 'owner' ? 'owner' : null;
    }
  } else if (scoreRes.data?.is_staff) {
    canManageScores = true;
    scoreRole = scoreRes.data.role ?? null;
  }

  const isOwner = bookingRole === 'owner';

  return {
    isOwner,
    canManageBookings: Boolean(bookingRole),
    canManageScores,
    bookingRole,
    scoreRole,
  };
}

async function parseFunctionError(
  error: unknown,
  fallbackMessage: string
): Promise<{ code: string; message: string }> {
  const errObj = error as { name?: string; message?: string; context?: Response };

  if (errObj?.context && typeof errObj.context.json === 'function') {
    try {
      const payload = await errObj.context.clone().json();
      if (payload && typeof payload === 'object') {
        return {
          code: String(payload.code ?? 'FAILED'),
          message: String(payload.message ?? fallbackMessage),
        };
      }
    } catch {
      // fall through to generic checks
    }
  }

  const msg = errObj?.message ?? String(error ?? '');
  if (/404|not found|Failed to send a request|FunctionsFetchError/i.test(msg)) {
    return {
      code: 'FUNCTION_NOT_DEPLOYED',
      message:
        'The manage-admins Edge Function is not deployed yet in Supabase. Deploy supabase/functions/manage-admins/index.ts in Supabase Dashboard → Edge Functions.',
    };
  }

  return { code: 'FAILED', message: msg || fallbackMessage };
}

async function invokeManageAdmins<T>(
  body: Record<string, unknown>,
  fallbackMessage: string
): Promise<AdminMutationResult<T>> {
  if (!isSupabaseConfigured || !supabase) {
    return {
      ok: false,
      code: 'NOT_CONFIGURED',
      message: 'Supabase Auth is not configured.',
    };
  }

  try {
    const { data, error } = await supabase.functions.invoke('manage-admins', { body });
    if (error) {
      const parsed = await parseFunctionError(error, fallbackMessage);
      return { ok: false, code: parsed.code, message: parsed.message };
    }
    if (!data || data.ok === false) {
      return {
        ok: false,
        code: data?.code ?? 'FAILED',
        message: data?.message ?? fallbackMessage,
      };
    }
    return { ok: true, data: data as T };
  } catch (err) {
    const parsed = await parseFunctionError(err, fallbackMessage);
    return { ok: false, code: parsed.code, message: parsed.message };
  }
}

export async function listManagedAdmins(): Promise<
  AdminMutationResult<{ admins: ManagedAdmin[] }>
> {
  return invokeManageAdmins<{ admins: ManagedAdmin[] }>(
    { action: 'list' },
    'Could not load admin accounts.'
  );
}

export async function createManagedAdmin(params: {
  email: string;
  password: string;
  displayName?: string;
  canManageBookings: boolean;
  canManageScores: boolean;
}): Promise<AdminMutationResult<{ admin: ManagedAdmin }>> {
  const email = params.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, code: 'INVALID_INPUT', message: 'Enter a valid email address.' };
  }
  if (params.password.length < 8 || params.password.length > 128) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      message: 'Password must be 8–128 characters.',
    };
  }
  if (!params.canManageBookings && !params.canManageScores) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      message: 'Choose at least one access option (Booking Admin and/or Live Score Admin).',
    };
  }

  return invokeManageAdmins<{ admin: ManagedAdmin }>(
    {
      action: 'create',
      email,
      password: params.password,
      displayName: params.displayName?.trim() || '',
      canManageBookings: params.canManageBookings,
      canManageScores: params.canManageScores,
    },
    'Could not create admin account.'
  );
}

export async function updateManagedAdmin(params: {
  userId: string;
  displayName?: string;
  canManageBookings?: boolean;
  canManageScores?: boolean;
  password?: string;
}): Promise<AdminMutationResult> {
  if (params.password !== undefined && params.password.length > 0 && params.password.length < 8) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      message: 'New password must be at least 8 characters.',
    };
  }

  return invokeManageAdmins(
    {
      action: 'update',
      userId: params.userId,
      displayName: params.displayName,
      canManageBookings: params.canManageBookings,
      canManageScores: params.canManageScores,
      password: params.password || undefined,
    },
    'Could not update admin account.'
  );
}

export async function removeManagedAdmin(userId: string): Promise<AdminMutationResult> {
  return invokeManageAdmins(
    { action: 'remove', userId },
    'Could not remove admin account.'
  );
}
