// Supabase Edge Function: manage-admins
// Deploy directly in Supabase Dashboard -> Edge Functions -> Deploy a new function -> Via Editor
// Function name: manage-admins
//
// Security:
//   * Uses server-side SUPABASE_SERVICE_ROLE_KEY (never exposed to browser/Vercel/Git).
//   * Verifies caller's JWT and requires caller to have role = 'owner' in public.booking_staff.
//   * Never returns or stores plaintext passwords.
//   * Prevents owner from removing or demoting their own owner account.

import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 160;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, code: 'METHOD_NOT_ALLOWED', message: 'Use POST.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      { ok: false, code: 'SERVER_MISCONFIGURED', message: 'Missing server Supabase env vars.' },
      500
    );
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return jsonResponse({ ok: false, code: 'UNAUTHORIZED', message: 'Sign in required.' }, 401);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Verify caller JWT
  const { data: userRes, error: userErr } = await adminClient.auth.getUser(token);
  const caller = userRes?.user;
  if (userErr || !caller) {
    return jsonResponse({ ok: false, code: 'UNAUTHORIZED', message: 'Invalid or expired session.' }, 401);
  }

  // 2. Verify caller is an owner in public.booking_staff
  const { data: callerStaff, error: staffErr } = await adminClient
    .from('booking_staff')
    .select('role')
    .eq('user_id', caller.id)
    .maybeSingle();

  if (staffErr) {
    return jsonResponse(
      {
        ok: false,
        code: 'DB_ERROR',
        message: `Could not verify owner role: ${staffErr.message}`,
      },
      500
    );
  }

  if (callerStaff?.role !== 'owner') {
    return jsonResponse(
      { ok: false, code: 'FORBIDDEN', message: 'Only the owner can manage admins.' },
      403
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ ok: false, code: 'INVALID_INPUT', message: 'Invalid JSON body.' }, 400);
  }

  const action = typeof body.action === 'string' ? body.action : '';

  // ---------- LIST ----------
  if (action === 'list') {
    const [bookingRes, scoreRes, usersRes] = await Promise.all([
      adminClient.from('booking_staff').select('user_id, role, display_name, created_at'),
      adminClient.from('score_staff').select('user_id, role, display_name, created_at'),
      adminClient.auth.admin.listUsers({ page: 1, perPage: 200 }),
    ]);

    if (bookingRes.error) {
      return jsonResponse({ ok: false, code: 'FAILED', message: bookingRes.error.message }, 500);
    }
    if (scoreRes.error) {
      return jsonResponse(
        {
          ok: false,
          code: 'MIGRATION_REQUIRED',
          message:
            'public.score_staff table not found. Run supabase/migrations/20261221_add_owner_admin_management.sql first.',
        },
        500
      );
    }
    if (usersRes.error) {
      return jsonResponse({ ok: false, code: 'FAILED', message: usersRes.error.message }, 500);
    }

    const emailMap = new Map<string, string>();
    for (const u of usersRes.data.users ?? []) {
      emailMap.set(u.id, u.email ?? '');
    }

    const merged = new Map<
      string,
      {
        userId: string;
        email: string;
        displayName: string;
        isOwner: boolean;
        canManageBookings: boolean;
        canManageScores: boolean;
        createdAt: string;
      }
    >();

    for (const row of bookingRes.data ?? []) {
      merged.set(row.user_id, {
        userId: row.user_id,
        email: emailMap.get(row.user_id) ?? row.display_name ?? row.user_id,
        displayName: row.display_name ?? '',
        isOwner: row.role === 'owner',
        canManageBookings: true,
        canManageScores: false,
        createdAt: row.created_at,
      });
    }

    for (const row of scoreRes.data ?? []) {
      const existing = merged.get(row.user_id);
      if (existing) {
        existing.canManageScores = true;
        if (row.role === 'owner') existing.isOwner = true;
        if (!existing.displayName && row.display_name) {
          existing.displayName = row.display_name;
        }
      } else {
        merged.set(row.user_id, {
          userId: row.user_id,
          email: emailMap.get(row.user_id) ?? row.display_name ?? row.user_id,
          displayName: row.display_name ?? '',
          isOwner: row.role === 'owner',
          canManageBookings: false,
          canManageScores: true,
          createdAt: row.created_at,
        });
      }
    }

    const admins = Array.from(merged.values()).sort((a, b) => {
      if (a.isOwner !== b.isOwner) return a.isOwner ? -1 : 1;
      return b.createdAt.localeCompare(a.createdAt);
    });

    return jsonResponse({ ok: true, admins });
  }

  // ---------- CREATE ----------
  if (action === 'create') {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const displayName =
      typeof body.displayName === 'string' ? body.displayName.trim().slice(0, 80) : '';
    const canManageBookings = Boolean(body.canManageBookings);
    const canManageScores = Boolean(body.canManageScores);

    if (!isValidEmail(email)) {
      return jsonResponse({ ok: false, code: 'INVALID_INPUT', message: 'Enter a valid email address.' }, 400);
    }
    if (password.length < 8 || password.length > 128) {
      return jsonResponse(
        { ok: false, code: 'INVALID_INPUT', message: 'Password must be 8–128 characters.' },
        400
      );
    }
    if (!canManageBookings && !canManageScores) {
      return jsonResponse(
        {
          ok: false,
          code: 'INVALID_INPUT',
          message: 'Select at least one permission (Booking Admin and/or Live Score Admin).',
        },
        400
      );
    }

    const label = displayName || email;
    const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: label },
    });

    if (createErr || !created.user) {
      const msg = createErr?.message ?? 'Could not create admin user.';
      const isDuplicate = /already|exists|registered/i.test(msg);
      return jsonResponse(
        {
          ok: false,
          code: isDuplicate ? 'EMAIL_EXISTS' : 'FAILED',
          message: isDuplicate
            ? 'An account with that email already exists.'
            : msg,
        },
        isDuplicate ? 409 : 400
      );
    }

    const newUserId = created.user.id;

    try {
      if (canManageBookings) {
        const { error: bkErr } = await adminClient.from('booking_staff').insert({
          user_id: newUserId,
          role: 'booking_admin',
          display_name: label,
        });
        if (bkErr) throw new Error(bkErr.message);
      }

      if (canManageScores) {
        const { error: scErr } = await adminClient.from('score_staff').insert({
          user_id: newUserId,
          role: 'score_admin',
          display_name: label,
        });
        if (scErr) throw new Error(scErr.message);
      }
    } catch (err) {
      // Roll back the brand-new Auth user so no orphan account remains
      await adminClient.auth.admin.deleteUser(newUserId);
      return jsonResponse(
        {
          ok: false,
          code: 'FAILED',
          message: err instanceof Error ? err.message : 'Could not assign admin permissions.',
        },
        500
      );
    }

    return jsonResponse({
      ok: true,
      admin: {
        userId: newUserId,
        email,
        displayName: label,
        isOwner: false,
        canManageBookings,
        canManageScores,
      },
    });
  }

  // ---------- UPDATE ----------
  if (action === 'update') {
    const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
    const displayName =
      typeof body.displayName === 'string' ? body.displayName.trim().slice(0, 80) : undefined;
    const canManageBookings =
      typeof body.canManageBookings === 'boolean' ? body.canManageBookings : undefined;
    const canManageScores =
      typeof body.canManageScores === 'boolean' ? body.canManageScores : undefined;
    const newPassword =
      typeof body.password === 'string' && body.password.length > 0 ? body.password : undefined;

    if (!userId) {
      return jsonResponse({ ok: false, code: 'INVALID_INPUT', message: 'User ID is required.' }, 400);
    }
    if (newPassword !== undefined && (newPassword.length < 8 || newPassword.length > 128)) {
      return jsonResponse(
        { ok: false, code: 'INVALID_INPUT', message: 'New password must be 8–128 characters.' },
        400
      );
    }

    const { data: targetBooking } = await adminClient
      .from('booking_staff')
      .select('role, display_name')
      .eq('user_id', userId)
      .maybeSingle();

    const { data: targetScore } = await adminClient
      .from('score_staff')
      .select('role, display_name')
      .eq('user_id', userId)
      .maybeSingle();

    const targetIsOwner =
      targetBooking?.role === 'owner' || targetScore?.role === 'owner';

    if (targetIsOwner && (canManageBookings === false || canManageScores === false)) {
      return jsonResponse(
        {
          ok: false,
          code: 'PROTECTED_OWNER',
          message: 'Owner permissions cannot be removed here.',
        },
        400
      );
    }

    if (newPassword) {
      const { error: pwErr } = await adminClient.auth.admin.updateUserById(userId, {
        password: newPassword,
      });
      if (pwErr) {
        return jsonResponse({ ok: false, code: 'FAILED', message: pwErr.message }, 400);
      }
    }

    const finalBookings = canManageBookings ?? Boolean(targetBooking);
    const finalScores = canManageScores ?? Boolean(targetScore);
    if (!finalBookings && !finalScores) {
      return jsonResponse(
        {
          ok: false,
          code: 'INVALID_INPUT',
          message: 'Admin must keep at least one permission. Use Remove Admin instead.',
        },
        400
      );
    }

    const label = displayName ?? targetBooking?.display_name ?? targetScore?.display_name ?? '';

    if (canManageBookings !== undefined) {
      if (canManageBookings) {
        const { error } = await adminClient.from('booking_staff').upsert(
          {
            user_id: userId,
            role: targetBooking?.role === 'owner' ? 'owner' : 'booking_admin',
            display_name: label,
          },
          { onConflict: 'user_id' }
        );
        if (error) return jsonResponse({ ok: false, code: 'FAILED', message: error.message }, 500);
      } else {
        const { error } = await adminClient.from('booking_staff').delete().eq('user_id', userId);
        if (error) return jsonResponse({ ok: false, code: 'FAILED', message: error.message }, 500);
      }
    } else if (displayName !== undefined && targetBooking) {
      await adminClient
        .from('booking_staff')
        .update({ display_name: label })
        .eq('user_id', userId);
    }

    if (canManageScores !== undefined) {
      if (canManageScores) {
        const { error } = await adminClient.from('score_staff').upsert(
          {
            user_id: userId,
            role: targetScore?.role === 'owner' ? 'owner' : 'score_admin',
            display_name: label,
          },
          { onConflict: 'user_id' }
        );
        if (error) return jsonResponse({ ok: false, code: 'FAILED', message: error.message }, 500);
      } else {
        const { error } = await adminClient.from('score_staff').delete().eq('user_id', userId);
        if (error) return jsonResponse({ ok: false, code: 'FAILED', message: error.message }, 500);
      }
    } else if (displayName !== undefined && targetScore) {
      await adminClient
        .from('score_staff')
        .update({ display_name: label })
        .eq('user_id', userId);
    }

    return jsonResponse({ ok: true });
  }

  // ---------- REMOVE ----------
  if (action === 'remove') {
    const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
    if (!userId) {
      return jsonResponse({ ok: false, code: 'INVALID_INPUT', message: 'User ID is required.' }, 400);
    }
    if (userId === caller.id) {
      return jsonResponse(
        { ok: false, code: 'PROTECTED_OWNER', message: 'You cannot remove your own owner account.' },
        400
      );
    }

    const { data: targetBooking } = await adminClient
      .from('booking_staff')
      .select('role')
      .eq('user_id', userId)
      .maybeSingle();

    const { data: targetScore } = await adminClient
      .from('score_staff')
      .select('role')
      .eq('user_id', userId)
      .maybeSingle();

    if (targetBooking?.role === 'owner' || targetScore?.role === 'owner') {
      return jsonResponse(
        { ok: false, code: 'PROTECTED_OWNER', message: 'Owner accounts cannot be removed here.' },
        400
      );
    }

    await adminClient.from('booking_staff').delete().eq('user_id', userId);
    await adminClient.from('score_staff').delete().eq('user_id', userId);

    const { error: delErr } = await adminClient.auth.admin.deleteUser(userId);
    if (delErr) {
      return jsonResponse({ ok: false, code: 'FAILED', message: delErr.message }, 500);
    }

    return jsonResponse({ ok: true });
  }

  return jsonResponse({ ok: false, code: 'INVALID_INPUT', message: 'Unknown action.' }, 400);
});
