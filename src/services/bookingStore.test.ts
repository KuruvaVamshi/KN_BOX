import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockSupabaseState = vi.hoisted(() => ({
  configured: false,
  rpc: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  get isLocalDemoMode() {
    return !mockSupabaseState.configured;
  },
  get isSupabaseConfigured() {
    return mockSupabaseState.configured;
  },
  get supabase() {
    return mockSupabaseState.configured ? { rpc: mockSupabaseState.rpc } : null;
  },
}));

import { addDaysToDateStr, getVenueTodayDateStr } from '../lib/bookingTime';
import {
  checkBookingStaffAccess,
  createGuestBookingRequest,
  fetchPublicSlotAvailability,
  fetchStaffBookings,
  resetDemoBookings,
  staffCreateBooking,
  staffUpdateBookingStatus,
} from './bookingStore';
import { resetDemoData } from './tournamentStore';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => {
      map.clear();
    },
  };
}

// Fixed IST morning timestamp: 2026-12-20 10:10 IST (04:40 UTC)
const FIXED_NOW = new Date('2026-12-20T04:40:00Z');

describe('Booking Store (local unconfigured mode + Supabase RPC delegation)', () => {
  beforeEach(() => {
    mockSupabaseState.configured = false;
    mockSupabaseState.rpc.mockReset();
    vi.stubGlobal('localStorage', createMemoryStorage());
    vi.stubGlobal('navigator', { onLine: true });
    resetDemoData();
    resetDemoBookings();
  });

  function futureDate(offsetDays = 2): string {
    return addDaysToDateStr(getVenueTodayDateStr(FIXED_NOW), offsetDays);
  }

  it('saves a guest request as pending with 349/400 totals and supports idempotent retries', async () => {
    const bookingDate = futureDate(2);
    const reqId = '11111111-1111-4111-8111-111111111111';

    const first = await createGuestBookingRequest({
      bookingDate,
      slotIds: [12, 13], // 6-7 PM (349) + 7-8 PM (400)
      customerName: 'Guest Team A',
      customerPhone: '9876543210',
      clientRequestId: reqId,
      notes: 'Pay at turf',
      now: FIXED_NOW,
    });

    expect(first.ok).toBe(true);
    expect(first.code).toBe('SAVED');
    expect(first.idempotent).toBe(false);
    expect(first.booking?.status).toBe('pending');
    expect(first.booking?.source).toBe('guest_web');
    expect(first.booking?.totalAmountInr).toBe(749);
    expect(first.booking?.advanceAmountInr).toBe(300);

    // Retry with same clientRequestId must return existing booking without duplicating
    const retry = await createGuestBookingRequest({
      bookingDate,
      slotIds: [12, 13],
      customerName: 'Guest Team A',
      customerPhone: '9876543210',
      clientRequestId: reqId,
      now: FIXED_NOW,
    });
    expect(retry.ok).toBe(true);
    expect(retry.idempotent).toBe(true);
    expect(retry.booking?.id).toBe(first.booking?.id);

    // Public availability marks both slots as pending and exposes ZERO PII
    const avail = await fetchPublicSlotAvailability(bookingDate, { now: FIXED_NOW });
    const s12 = avail.find((s) => s.slotId === 12);
    const s13 = avail.find((s) => s.slotId === 13);
    expect(s12?.status).toBe('pending');
    expect(s12?.priceInr).toBe(349);
    expect(s13?.status).toBe('pending');
    expect(s13?.priceInr).toBe(400);
    expect(Object.keys(s12 ?? {}).sort()).toEqual([
      'endHour',
      'priceInr',
      'slotId',
      'slotLabel',
      'startHour',
      'status',
    ]);
  });

  it('locks the active 10 AM - 11 AM slot at 10:10 IST in availability', async () => {
    const todayIst = getVenueTodayDateStr(FIXED_NOW);
    const avail = await fetchPublicSlotAvailability(todayIst, { now: FIXED_NOW });
    expect(avail.find((s) => s.slotId === 4)?.status).toBe('past'); // 10 AM - 11 AM locked at 10:10
    expect(avail.find((s) => s.slotId === 5)?.status).toBe('available'); // 11 AM - 12 PM open
  });

  it('allows only ONE winner when two guests request the same slot simultaneously', async () => {
    const bookingDate = futureDate(3);

    const [resA, resB] = await Promise.all([
      createGuestBookingRequest({
        bookingDate,
        slotIds: [14],
        customerName: 'Team Alpha',
        customerPhone: '9111111111',
        clientRequestId: '22222222-2222-4222-8222-222222222221',
        now: FIXED_NOW,
      }),
      createGuestBookingRequest({
        bookingDate,
        slotIds: [14],
        customerName: 'Team Beta',
        customerPhone: '9222222222',
        clientRequestId: '22222222-2222-4222-8222-222222222222',
        now: FIXED_NOW,
      }),
    ]);

    const saved = [resA, resB].filter((r) => r.ok && r.code === 'SAVED');
    const taken = [resA, resB].filter((r) => !r.ok && r.code === 'SLOT_TAKEN');
    expect(saved).toHaveLength(1);
    expect(taken).toHaveLength(1);
    expect(taken[0].conflictingSlotIds).toEqual([14]);
  });

  it('rolls back entire multi-slot booking when one slot conflicts (saves nothing)', async () => {
    const bookingDate = futureDate(4);

    const initial = await createGuestBookingRequest({
      bookingDate,
      slotIds: [13],
      customerName: 'Existing Holder',
      customerPhone: '9333333333',
      clientRequestId: '33333333-3333-4333-8333-333333333331',
      now: FIXED_NOW,
    });
    expect(initial.ok).toBe(true);

    const partialConflict = await createGuestBookingRequest({
      bookingDate,
      slotIds: [12, 13],
      customerName: 'Second Team',
      customerPhone: '9444444444',
      clientRequestId: '33333333-3333-4333-8333-333333333332',
      now: FIXED_NOW,
    });
    expect(partialConflict.ok).toBe(false);
    expect(partialConflict.code).toBe('SLOT_TAKEN');
    expect(partialConflict.conflictingSlotIds).toEqual([13]);

    const avail = await fetchPublicSlotAvailability(bookingDate, { now: FIXED_NOW });
    expect(avail.find((s) => s.slotId === 12)?.status).toBe('available');
    expect(avail.find((s) => s.slotId === 13)?.status).toBe('pending');
  });

  it('never grants fake staff access without Supabase configured', async () => {
    const bookingDate = futureDate(5);
    expect((await checkBookingStaffAccess()).isStaff).toBe(false);
    await expect(fetchStaffBookings()).rejects.toThrow(/UNAUTHORIZED/i);
    expect(
      (
        await staffCreateBooking({
          bookingDate,
          slotIds: [10],
          customerName: 'Unauthorized Walk-In',
          customerPhone: '9555555555',
          clientRequestId: '44444444-4444-4444-8444-444444444441',
          source: 'staff_walkin',
          initialStatus: 'confirmed',
          paymentStatus: 'paid_offline',
          paymentMethod: 'cash',
          now: FIXED_NOW,
        })
      ).code
    ).toBe('UNAUTHORIZED');
    expect(
      (
        await staffUpdateBookingStatus({
          bookingId: 'bk-demo-pending-1',
          newStatus: 'confirmed',
        })
      ).code
    ).toBe('UNAUTHORIZED');
  });

  it('delegates staff access, walk-in creation, approvals, and cancellations to Supabase RPCs', async () => {
    mockSupabaseState.configured = true;
    const bookingDate = futureDate(5);

    mockSupabaseState.rpc
      .mockResolvedValueOnce({ data: { is_staff: true, role: 'owner' }, error: null })
      .mockResolvedValueOnce({
        data: {
          ok: true,
          code: 'SAVED',
          booking: {
            id: 'bk-rpc-1',
            booking_date: bookingDate,
            status: 'confirmed',
            source: 'staff_walkin',
            total_amount_inr: 349,
            advance_amount_inr: 150,
            slot_labels: ['4 PM - 5 PM'],
          },
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { ok: true, code: 'UPDATED' },
        error: null,
      })
      .mockResolvedValueOnce({
        data: [
          {
            id: 'bk-rpc-1',
            turf_id: 'kn-box-alampur',
            booking_date: bookingDate,
            customer_name: 'Real Walk-In',
            customer_phone: '9876543210',
            source: 'staff_walkin',
            status: 'confirmed',
            payment_status: 'paid_offline',
            payment_method: 'cash',
            total_amount_inr: 349,
            advance_amount_inr: 150,
            slot_ids: [10],
            slot_labels: ['4 PM - 5 PM'],
            created_at: FIXED_NOW.toISOString(),
            updated_at: FIXED_NOW.toISOString(),
          },
        ],
        error: null,
      });

    expect(await checkBookingStaffAccess()).toEqual({ isStaff: true, role: 'owner' });
    const created = await staffCreateBooking({
      bookingDate,
      slotIds: [10],
      customerName: 'Real Walk-In',
      customerPhone: '9876543210',
      clientRequestId: '44444444-4444-4444-8444-444444444444',
      source: 'staff_walkin',
      initialStatus: 'confirmed',
      paymentStatus: 'paid_offline',
      paymentMethod: 'cash',
      now: FIXED_NOW,
    });
    expect(created.ok).toBe(true);
    expect(created.booking?.totalAmountInr).toBe(349);

    const updated = await staffUpdateBookingStatus({
      bookingId: 'bk-rpc-1',
      newStatus: 'cancelled',
      cancelReason: 'Cancelled by phone',
    });
    expect(updated.ok).toBe(true);

    const rows = await fetchStaffBookings();
    expect(rows).toHaveLength(1);
    expect(rows[0].customerName).toBe('Real Walk-In');
    expect(mockSupabaseState.rpc).toHaveBeenCalledWith('staff_check_access');
    expect(mockSupabaseState.rpc).toHaveBeenCalledWith(
      'staff_create_booking',
      expect.objectContaining({ p_slot_ids: [10], p_source: 'staff_walkin' })
    );
    expect(mockSupabaseState.rpc).toHaveBeenCalledWith(
      'staff_update_booking_status',
      expect.objectContaining({ p_booking_id: 'bk-rpc-1', p_new_status: 'cancelled' })
    );
    expect(mockSupabaseState.rpc).toHaveBeenCalledWith('staff_list_bookings', {
      p_turf_id: 'kn-box-alampur',
    });
  });

  it('rejects wrong inputs and refuses reads/writes when offline', async () => {
    const bookingDate = futureDate(2);

    const badPhone = await createGuestBookingRequest({
      bookingDate,
      slotIds: [8],
      customerName: 'Valid Name',
      customerPhone: '12345',
      clientRequestId: '55555555-5555-4555-8555-555555555551',
      now: FIXED_NOW,
    });
    expect(badPhone.ok).toBe(false);
    expect(badPhone.code).toBe('INVALID_INPUT');

    const tooFar = await createGuestBookingRequest({
      bookingDate: futureDate(45),
      slotIds: [8],
      customerName: 'Valid Name',
      customerPhone: '9876543210',
      clientRequestId: '55555555-5555-4555-8555-555555555552',
      now: FIXED_NOW,
    });
    expect(tooFar.ok).toBe(false);
    expect(tooFar.code).toBe('INVALID_DATE');

    vi.stubGlobal('navigator', { onLine: false });
    await expect(
      fetchPublicSlotAvailability(bookingDate, { now: FIXED_NOW })
    ).rejects.toThrow(/offline/i);

    const offlineGuest = await createGuestBookingRequest({
      bookingDate,
      slotIds: [8],
      customerName: 'Offline Team',
      customerPhone: '9876543210',
      clientRequestId: '55555555-5555-4555-8555-555555555553',
      now: FIXED_NOW,
    });
    expect(offlineGuest.ok).toBe(false);
    expect(offlineGuest.code).toBe('OFFLINE');

    vi.stubGlobal('navigator', { onLine: true });
    const avail = await fetchPublicSlotAvailability(bookingDate, { now: FIXED_NOW });
    expect(avail.find((s) => s.slotId === 8)?.status).toBe('available');
  });
});
