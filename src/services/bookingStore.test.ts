import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/supabase', () => ({
  isLocalDemoMode: true,
  isSupabaseConfigured: false,
  supabase: null,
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
import {
  DEMO_ADMIN_EMAIL,
  DEMO_ADMIN_PASS,
  resetDemoData,
  signInAdmin,
  signOutAdmin,
} from './tournamentStore';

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

// Fixed IST morning timestamp: 2026-12-20 08:00 IST (02:30 UTC)
const FIXED_NOW = new Date('2026-12-20T02:30:00Z');

describe('Booking Store (Demo Mode parity with Supabase RPCs)', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    vi.stubGlobal('navigator', { onLine: true });
    resetDemoData();
    resetDemoBookings();
  });

  function futureDate(offsetDays = 2): string {
    return addDaysToDateStr(getVenueTodayDateStr(FIXED_NOW), offsetDays);
  }

  it('saves a guest request as pending with server-computed totals and supports idempotent retries', async () => {
    const bookingDate = futureDate(2);
    const reqId = '11111111-1111-4111-8111-111111111111';

    const first = await createGuestBookingRequest({
      bookingDate,
      slotIds: [12, 13], // 6-7 PM (250) + 7-8 PM (300)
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
    expect(first.booking?.totalAmountInr).toBe(550);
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
    expect(s13?.status).toBe('pending');
    expect(Object.keys(s12 ?? {}).sort()).toEqual([
      'endHour',
      'priceInr',
      'slotId',
      'slotLabel',
      'startHour',
      'status',
    ]);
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

    // Multi-slot [12, 13] conflicts on 13 -> neither 12 nor 13 may be reserved by second team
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

  it('enforces staff auth, walk-in conflict rule, approval, and cancel slot release', async () => {
    const bookingDate = futureDate(5);

    // Signed-out caller cannot access staff APIs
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

    // Guest holds slot 11 pending
    const guestReq = await createGuestBookingRequest({
      bookingDate,
      slotIds: [11],
      customerName: 'Pending Guest',
      customerPhone: '9666666666',
      clientRequestId: '44444444-4444-4444-8444-444444444442',
      now: FIXED_NOW,
    });
    expect(guestReq.ok).toBe(true);

    // Sign in as authorized booking staff
    await signInAdmin(DEMO_ADMIN_EMAIL, DEMO_ADMIN_PASS);
    expect((await checkBookingStaffAccess()).isStaff).toBe(true);

    // Staff walk-in cannot double-book guest's pending slot 11
    const walkInConflict = await staffCreateBooking({
      bookingDate,
      slotIds: [11],
      customerName: 'Walk-in Conflict',
      customerPhone: '9777777777',
      clientRequestId: '44444444-4444-4444-8444-444444444443',
      source: 'staff_walkin',
      initialStatus: 'confirmed',
      paymentStatus: 'paid_offline',
      paymentMethod: 'cash',
      now: FIXED_NOW,
    });
    expect(walkInConflict.ok).toBe(false);
    expect(walkInConflict.code).toBe('SLOT_TAKEN');

    // Staff walk-in on open slot 10 succeeds immediately as confirmed/booked
    const walkIn = await staffCreateBooking({
      bookingDate,
      slotIds: [10],
      customerName: 'Walk-in Team',
      customerPhone: '9777777777',
      clientRequestId: '44444444-4444-4444-8444-444444444444',
      source: 'staff_walkin',
      initialStatus: 'confirmed',
      paymentStatus: 'paid_offline',
      paymentMethod: 'cash',
      now: FIXED_NOW,
    });
    expect(walkIn.ok).toBe(true);
    expect(walkIn.booking?.status).toBe('confirmed');

    // Approve guest request -> becomes booked
    const approved = await staffUpdateBookingStatus({
      bookingId: guestReq.booking!.id,
      newStatus: 'confirmed',
      paymentStatus: 'paid_offline',
      paymentMethod: 'upi_manual',
    });
    expect(approved.ok).toBe(true);

    let avail = await fetchPublicSlotAvailability(bookingDate, { now: FIXED_NOW });
    expect(avail.find((s) => s.slotId === 10)?.status).toBe('booked');
    expect(avail.find((s) => s.slotId === 11)?.status).toBe('booked');

    // Cancel guest booking -> releases slot 11 back to available immediately
    const cancelled = await staffUpdateBookingStatus({
      bookingId: guestReq.booking!.id,
      newStatus: 'cancelled',
      cancelReason: 'Guest cancelled by phone',
    });
    expect(cancelled.ok).toBe(true);

    avail = await fetchPublicSlotAvailability(bookingDate, { now: FIXED_NOW });
    expect(avail.find((s) => s.slotId === 11)?.status).toBe('available');
    expect(avail.find((s) => s.slotId === 10)?.status).toBe('booked');

    const staffList = await fetchStaffBookings();
    expect(staffList.some((b) => b.id === walkIn.booking?.id)).toBe(true);

    await signOutAdmin();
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

    // Go back online and verify nothing was saved during offline attempt
    vi.stubGlobal('navigator', { onLine: true });
    const avail = await fetchPublicSlotAvailability(bookingDate, { now: FIXED_NOW });
    expect(avail.find((s) => s.slotId === 8)?.status).toBe('available');
  });
});
