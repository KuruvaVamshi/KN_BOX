import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockSupabaseState = vi.hoisted(() => ({
  configured: true,
  rpc: vi.fn(),
  invoke: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  get isLocalDemoMode() {
    return !mockSupabaseState.configured;
  },
  get isSupabaseConfigured() {
    return mockSupabaseState.configured;
  },
  get supabase() {
    return mockSupabaseState.configured
      ? { rpc: mockSupabaseState.rpc, functions: { invoke: mockSupabaseState.invoke } }
      : null;
  },
}));

import {
  createManagedAdmin,
  fetchMyAdminPermissions,
  listManagedAdmins,
  removeManagedAdmin,
  updateManagedAdmin,
} from './adminManagement';

describe('adminManagement service', () => {
  beforeEach(() => {
    mockSupabaseState.configured = true;
    mockSupabaseState.rpc.mockReset();
    mockSupabaseState.invoke.mockReset();
  });

  it('returns empty permissions when Supabase is not configured', async () => {
    mockSupabaseState.configured = false;
    expect(await fetchMyAdminPermissions()).toEqual({
      isOwner: false,
      canManageBookings: false,
      canManageScores: false,
      bookingRole: null,
      scoreRole: null,
    });
  });

  it('resolves owner, booking-only, and score-only permissions accurately', async () => {
    // Owner
    mockSupabaseState.rpc
      .mockResolvedValueOnce({ data: { is_staff: true, role: 'owner' }, error: null })
      .mockResolvedValueOnce({ data: { is_staff: true, role: 'owner' }, error: null });
    expect(await fetchMyAdminPermissions()).toEqual({
      isOwner: true,
      canManageBookings: true,
      canManageScores: true,
      bookingRole: 'owner',
      scoreRole: 'owner',
    });

    // Booking-Only Admin
    mockSupabaseState.rpc
      .mockResolvedValueOnce({
        data: { is_staff: true, role: 'booking_admin' },
        error: null,
      })
      .mockResolvedValueOnce({ data: { is_staff: false, role: null }, error: null });
    expect(await fetchMyAdminPermissions()).toEqual({
      isOwner: false,
      canManageBookings: true,
      canManageScores: false,
      bookingRole: 'booking_admin',
      scoreRole: null,
    });

    // Live-Score-Only Admin
    mockSupabaseState.rpc
      .mockResolvedValueOnce({ data: { is_staff: false, role: null }, error: null })
      .mockResolvedValueOnce({
        data: { is_staff: true, role: 'score_admin' },
        error: null,
      });
    expect(await fetchMyAdminPermissions()).toEqual({
      isOwner: false,
      canManageBookings: false,
      canManageScores: true,
      bookingRole: null,
      scoreRole: 'score_admin',
    });
  });

  it('keeps scoring accessible during rollout if score_check_access RPC is missing', async () => {
    mockSupabaseState.rpc
      .mockResolvedValueOnce({ data: { is_staff: true, role: 'owner' }, error: null })
      .mockResolvedValueOnce({
        data: null,
        error: { code: 'PGRST202', message: 'Could not find the function score_check_access' },
      });
    const perms = await fetchMyAdminPermissions();
    expect(perms.isOwner).toBe(true);
    expect(perms.canManageBookings).toBe(true);
    expect(perms.canManageScores).toBe(true);
  });

  it('validates create inputs before calling the Edge Function', async () => {
    const badEmail = await createManagedAdmin({
      email: 'not-an-email',
      password: 'strongpassword',
      canManageBookings: true,
      canManageScores: false,
    });
    expect(badEmail.ok).toBe(false);
    expect(badEmail.code).toBe('INVALID_INPUT');

    const weakPw = await createManagedAdmin({
      email: 'staff@example.com',
      password: 'short',
      canManageBookings: true,
      canManageScores: false,
    });
    expect(weakPw.ok).toBe(false);
    expect(weakPw.code).toBe('INVALID_INPUT');

    const noRole = await createManagedAdmin({
      email: 'staff@example.com',
      password: 'strongpassword',
      canManageBookings: false,
      canManageScores: false,
    });
    expect(noRole.ok).toBe(false);
    expect(noRole.code).toBe('INVALID_INPUT');

    expect(mockSupabaseState.invoke).not.toHaveBeenCalled();
  });

  it('invokes manage-admins Edge Function for list, create, update, and remove', async () => {
    mockSupabaseState.invoke
      .mockResolvedValueOnce({ data: { ok: true, admins: [] }, error: null })
      .mockResolvedValueOnce({
        data: {
          ok: true,
          admin: {
            userId: 'u-1',
            email: 'booking@example.com',
            displayName: 'Front Desk',
            isOwner: false,
            canManageBookings: true,
            canManageScores: false,
            createdAt: '2026-12-21T00:00:00Z',
          },
        },
        error: null,
      })
      .mockResolvedValueOnce({ data: { ok: true }, error: null })
      .mockResolvedValueOnce({ data: { ok: true }, error: null });

    expect((await listManagedAdmins()).ok).toBe(true);
    const created = await createManagedAdmin({
      email: 'Booking@Example.com ',
      password: 'Password123!',
      displayName: 'Front Desk',
      canManageBookings: true,
      canManageScores: false,
    });
    expect(created.ok).toBe(true);
    expect(mockSupabaseState.invoke).toHaveBeenCalledWith('manage-admins', {
      body: {
        action: 'create',
        email: 'booking@example.com',
        password: 'Password123!',
        displayName: 'Front Desk',
        canManageBookings: true,
        canManageScores: false,
      },
    });

    expect(
      (await updateManagedAdmin({ userId: 'u-1', canManageScores: true })).ok
    ).toBe(true);
    expect((await removeManagedAdmin('u-1')).ok).toBe(true);
  });

  it('surfaces undeployed Edge Function and HTTP JSON errors cleanly', async () => {
    mockSupabaseState.invoke.mockResolvedValueOnce({
      data: null,
      error: { message: 'Failed to send a request to the Edge Function' },
    });
    const missingFn = await listManagedAdmins();
    expect(missingFn.ok).toBe(false);
    expect(missingFn.code).toBe('FUNCTION_NOT_DEPLOYED');

    mockSupabaseState.invoke.mockResolvedValueOnce({
      data: null,
      error: {
        context: new Response(
          JSON.stringify({ ok: false, code: 'FORBIDDEN', message: 'Only the owner can manage admins.' }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        ),
      },
    });
    const forbidden = await removeManagedAdmin('u-owner');
    expect(forbidden.ok).toBe(false);
    expect(forbidden.code).toBe('FORBIDDEN');
    expect(forbidden.message).toMatch(/Only the owner/i);
  });
});
