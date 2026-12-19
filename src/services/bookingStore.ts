import { BOOKING_SLOTS, SLOT_BY_ID, VENUE_CONFIG } from '../lib/bookingConstants';
import {
  addDaysToDateStr,
  calcTotalForSlotIds,
  getVenueTodayDateStr,
  isSlotPastInVenueTz,
  normalizeSlotIds,
  validateBookingRequestInput,
} from '../lib/bookingTime';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type {
  BookingMutationResult,
  BookingRecord,
  BookingSource,
  BookingStatus,
  PaymentMethod,
  PaymentStatus,
  PublicSlotAvailability,
  StaffAccess,
} from '../types/booking';
import { DEMO_ADMIN_EMAIL, getSessionEmail } from './tournamentStore';

const DEMO_BOOKINGS_KEY = 'kn_box_demo_bookings_v1';
const DEMO_BOOKING_CHANNEL = 'kn-box-booking-sync';

function getBookingBroadcast(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  return new BroadcastChannel(DEMO_BOOKING_CHANNEL);
}

function isOfflineNow(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function isNetworkError(err: unknown): boolean {
  if (isOfflineNow()) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /fetch|network|timeout|offline|connection|load failed/i.test(msg);
}

function createSeedBookings(now: Date = new Date()): BookingRecord[] {
  const today = getVenueTodayDateStr(now);
  const tomorrow = addDaysToDateStr(today, 1);
  const createdAt = now.toISOString();

  return [
    {
      id: 'bk-demo-confirmed-1',
      turfId: VENUE_CONFIG.turfId,
      bookingDate: today,
      customerName: 'Vikram Cricket Club',
      customerPhone: '9000000101',
      source: 'staff_phone',
      status: 'confirmed',
      paymentStatus: 'paid_offline',
      paymentMethod: 'cash',
      paymentReference: 'DEMO-CASH-01',
      notes: 'Evening match (dummy seed record)',
      totalAmountInr: 600,
      advanceAmountInr: 300,
      slotIds: [13, 14],
      slotLabels: ['7 PM - 8 PM', '8 PM - 9 PM'],
      clientRequestId: '00000000-0000-4000-8000-000000000101',
      approvedAt: createdAt,
      cancelledAt: null,
      cancelReason: null,
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'bk-demo-pending-1',
      turfId: VENUE_CONFIG.turfId,
      bookingDate: tomorrow,
      customerName: 'Suresh XI (Demo)',
      customerPhone: '9000000102',
      source: 'guest_web',
      status: 'pending',
      paymentStatus: 'unpaid',
      paymentMethod: 'offline',
      paymentReference: null,
      notes: 'Will pay at venue',
      totalAmountInr: 250,
      advanceAmountInr: 150,
      slotIds: [11],
      slotLabels: ['5 PM - 6 PM'],
      clientRequestId: '00000000-0000-4000-8000-000000000102',
      approvedAt: null,
      cancelledAt: null,
      cancelReason: null,
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: 'bk-demo-cancelled-1',
      turfId: VENUE_CONFIG.turfId,
      bookingDate: tomorrow,
      customerName: 'Cancelled Dummy Team',
      customerPhone: '9000000103',
      source: 'guest_web',
      status: 'cancelled',
      paymentStatus: 'unpaid',
      paymentMethod: 'offline',
      paymentReference: null,
      notes: 'Released slot example',
      totalAmountInr: 300,
      advanceAmountInr: 150,
      slotIds: [15],
      slotLabels: ['9 PM - 10 PM'],
      clientRequestId: '00000000-0000-4000-8000-000000000103',
      approvedAt: null,
      cancelledAt: createdAt,
      cancelReason: 'Team postponed',
      createdAt,
      updatedAt: createdAt,
    },
  ];
}

function loadDemoBookings(): BookingRecord[] {
  const raw = localStorage.getItem(DEMO_BOOKINGS_KEY);
  if (raw) {
    try {
      return JSON.parse(raw) as BookingRecord[];
    } catch {
      // fall through to reseed
    }
  }
  const seeded = createSeedBookings();
  localStorage.setItem(DEMO_BOOKINGS_KEY, JSON.stringify(seeded));
  return seeded;
}

function saveDemoBookings(records: BookingRecord[], bookingDate?: string) {
  localStorage.setItem(DEMO_BOOKINGS_KEY, JSON.stringify(records));
  const ch = getBookingBroadcast();
  if (ch) {
    ch.postMessage({ type: 'booking_update', bookingDate: bookingDate ?? null, ts: Date.now() });
    ch.close();
  }
}

export function resetDemoBookings(): void {
  saveDemoBookings(createSeedBookings());
}

/**
 * In-process async lock so simulated concurrent calls in Demo Mode serialize
 * identically to Postgres' partial unique index (`idx_booking_slots_one_active`).
 */
let demoTxChain: Promise<unknown> = Promise.resolve();
function runInDemoTx<T>(fn: () => Promise<T>): Promise<T> {
  const next = demoTxChain.then(fn, fn);
  demoTxChain = next.catch(() => {});
  return next;
}

function findActiveConflicts(
  records: BookingRecord[],
  turfId: string,
  bookingDate: string,
  slotIds: number[],
  excludeBookingId?: string
): number[] {
  const requested = new Set(slotIds);
  const conflicting = new Set<number>();
  for (const r of records) {
    if (r.id === excludeBookingId) continue;
    if (r.turfId !== turfId || r.bookingDate !== bookingDate) continue;
    if (r.status !== 'pending' && r.status !== 'confirmed') continue;
    for (const id of r.slotIds) {
      if (requested.has(id)) conflicting.add(id);
    }
  }
  return Array.from(conflicting).sort((a, b) => a - b);
}

function mapRpcMutation(data: any): BookingMutationResult {
  if (!data || typeof data !== 'object') {
    return {
      ok: false,
      code: 'FAILED',
      message: 'Unexpected server response. Booking was not confirmed.',
    };
  }
  return {
    ok: Boolean(data.ok),
    code: data.code ?? (data.ok ? 'SAVED' : 'FAILED'),
    message: data.message,
    idempotent: Boolean(data.idempotent),
    conflictingSlotIds: Array.isArray(data.conflicting_slot_ids)
      ? data.conflicting_slot_ids
      : undefined,
    booking: data.booking
      ? {
          id: data.booking.id,
          bookingDate: data.booking.booking_date,
          status: data.booking.status,
          source: data.booking.source,
          totalAmountInr: data.booking.total_amount_inr,
          advanceAmountInr: data.booking.advance_amount_inr,
          slotLabels: data.booking.slot_labels ?? [],
        }
      : undefined,
  };
}

function mapStaffBookingRow(r: any): BookingRecord {
  return {
    id: r.id,
    turfId: r.turf_id,
    bookingDate: r.booking_date,
    customerName: r.customer_name,
    customerPhone: r.customer_phone,
    source: r.source,
    status: r.status,
    paymentStatus: r.payment_status,
    paymentMethod: r.payment_method,
    paymentReference: r.payment_reference ?? null,
    notes: r.notes ?? null,
    totalAmountInr: r.total_amount_inr,
    advanceAmountInr: r.advance_amount_inr,
    slotIds: Array.isArray(r.slot_ids) ? r.slot_ids : [],
    slotLabels: Array.isArray(r.slot_labels) ? r.slot_labels : [],
    approvedAt: r.approved_at ?? null,
    cancelledAt: r.cancelled_at ?? null,
    cancelReason: r.cancel_reason ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

// ---------- PUBLIC AVAILABILITY (ZERO PII) ----------

export async function fetchPublicSlotAvailability(
  bookingDate: string,
  options?: { now?: Date }
): Promise<PublicSlotAvailability[]> {
  if (isOfflineNow()) {
    throw new Error('You are offline. Cannot verify live slot availability right now.');
  }

  if (!isSupabaseConfigured || !supabase) {
    const records = loadDemoBookings();
    const now = options?.now;
    return BOOKING_SLOTS.map((def) => {
      if (isSlotPastInVenueTz(bookingDate, def.endHour, now)) {
        return { ...def, status: 'past' as const };
      }
      const match = records.find(
        (r) =>
          r.turfId === VENUE_CONFIG.turfId &&
          r.bookingDate === bookingDate &&
          (r.status === 'pending' || r.status === 'confirmed') &&
          r.slotIds.includes(def.slotId)
      );
      if (match?.status === 'confirmed') return { ...def, status: 'booked' as const };
      if (match?.status === 'pending') return { ...def, status: 'pending' as const };
      return { ...def, status: 'available' as const };
    });
  }

  const { data, error } = await supabase.rpc('get_public_slot_availability', {
    p_turf_id: VENUE_CONFIG.turfId,
    p_booking_date: bookingDate,
  });
  if (error) {
    throw new Error(error.message || 'Unable to load slot availability.');
  }

  return ((data ?? []) as any[]).map((row) => ({
    slotId: row.slot_id,
    slotLabel: row.slot_label,
    startHour: row.start_hour,
    endHour: row.end_hour,
    priceInr: row.price_inr,
    status: row.status,
  }));
}

export function subscribeToBookingAvailability(
  bookingDate: string,
  onChange: () => void
): () => void {
  if (!isSupabaseConfigured || !supabase) {
    const ch = getBookingBroadcast();
    const handleMsg = (msg: MessageEvent) => {
      if (!msg.data?.bookingDate || msg.data.bookingDate === bookingDate) {
        onChange();
      }
    };
    ch?.addEventListener('message', handleMsg);
    const handleStorage = (e: StorageEvent) => {
      if (e.key === DEMO_BOOKINGS_KEY) onChange();
    };
    window.addEventListener('storage', handleStorage);
    const handleFocus = () => {
      if (!document.hidden) onChange();
    };
    document.addEventListener('visibilitychange', handleFocus);
    window.addEventListener('online', onChange);

    return () => {
      ch?.removeEventListener('message', handleMsg);
      ch?.close();
      window.removeEventListener('storage', handleStorage);
      document.removeEventListener('visibilitychange', handleFocus);
      window.removeEventListener('online', onChange);
    };
  }

  // Poll gently while visible (no public RLS exposure of booking_slots table needed!)
  const timer = window.setInterval(() => {
    if (!document.hidden && navigator.onLine !== false) {
      onChange();
    }
  }, 15000);
  const handleVisibility = () => {
    if (!document.hidden && navigator.onLine !== false) onChange();
  };
  document.addEventListener('visibilitychange', handleVisibility);
  window.addEventListener('online', onChange);

  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', handleVisibility);
    window.removeEventListener('online', onChange);
  };
}

// ---------- GUEST BOOKING REQUEST ----------

export async function createGuestBookingRequest(params: {
  bookingDate: string;
  slotIds: number[];
  customerName: string;
  customerPhone: string;
  clientRequestId: string;
  notes?: string | null;
  paymentReference?: string | null;
  now?: Date;
}): Promise<BookingMutationResult> {
  if (isOfflineNow()) {
    return {
      ok: false,
      code: 'OFFLINE',
      message:
        'You appear to be offline. Your booking was NOT saved. Reconnect to the internet and try again.',
    };
  }

  const validationErr = validateBookingRequestInput({
    bookingDate: params.bookingDate,
    slotIds: params.slotIds,
    customerName: params.customerName,
    customerPhone: params.customerPhone,
    notes: params.notes,
    paymentReference: params.paymentReference,
    maxDaysAhead: VENUE_CONFIG.guestMaxDaysAhead,
    now: params.now,
  });
  if (validationErr) {
    return { ok: false, code: validationErr.code, message: validationErr.message };
  }

  const uniqueSlotIds = normalizeSlotIds(params.slotIds);

  if (!isSupabaseConfigured || !supabase) {
    return runInDemoTx(async () => {
      const records = loadDemoBookings();

      // Idempotent retry check
      const existing = records.find(
        (r) => r.clientRequestId === params.clientRequestId
      );
      if (existing) {
        return {
          ok: true,
          code: 'SAVED',
          idempotent: true,
          booking: {
            id: existing.id,
            bookingDate: existing.bookingDate,
            status: existing.status,
            source: existing.source,
            totalAmountInr: existing.totalAmountInr,
            advanceAmountInr: existing.advanceAmountInr,
            slotLabels: existing.slotLabels,
          },
        };
      }

      const conflicts = findActiveConflicts(
        records,
        VENUE_CONFIG.turfId,
        params.bookingDate,
        uniqueSlotIds
      );
      if (conflicts.length > 0) {
        return {
          ok: false,
          code: 'SLOT_TAKEN',
          message:
            'One or more selected slots are no longer available. Nothing was saved.',
          conflictingSlotIds: conflicts,
        };
      }

      const { totalAmountInr, advanceAmountInr } = calcTotalForSlotIds(uniqueSlotIds);
      const slotLabels = uniqueSlotIds.map((id) => SLOT_BY_ID[id].slotLabel);
      const nowIso = (params.now ?? new Date()).toISOString();

      const created: BookingRecord = {
        id: crypto.randomUUID(),
        turfId: VENUE_CONFIG.turfId,
        bookingDate: params.bookingDate,
        customerName: params.customerName.trim(),
        customerPhone: params.customerPhone.trim(),
        source: 'guest_web',
        status: 'pending',
        paymentStatus: 'unpaid',
        paymentMethod: 'offline',
        paymentReference: params.paymentReference?.trim() || null,
        notes: params.notes?.trim() || null,
        totalAmountInr,
        advanceAmountInr,
        slotIds: uniqueSlotIds,
        slotLabels,
        clientRequestId: params.clientRequestId,
        approvedAt: null,
        cancelledAt: null,
        cancelReason: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      records.push(created);
      saveDemoBookings(records, params.bookingDate);

      return {
        ok: true,
        code: 'SAVED',
        idempotent: false,
        booking: {
          id: created.id,
          bookingDate: created.bookingDate,
          status: created.status,
          source: created.source,
          totalAmountInr: created.totalAmountInr,
          advanceAmountInr: created.advanceAmountInr,
          slotLabels: created.slotLabels,
        },
      };
    });
  }

  try {
    const { data, error } = await supabase.rpc('create_booking_request', {
      p_turf_id: VENUE_CONFIG.turfId,
      p_booking_date: params.bookingDate,
      p_slot_ids: uniqueSlotIds,
      p_customer_name: params.customerName.trim(),
      p_customer_phone: params.customerPhone.trim(),
      p_client_request_id: params.clientRequestId,
      p_notes: params.notes?.trim() || null,
      p_payment_reference: params.paymentReference?.trim() || null,
    });
    if (error) {
      return {
        ok: false,
        code: isNetworkError(error) ? 'OFFLINE' : 'FAILED',
        message: error.message || 'Could not submit booking request.',
      };
    }
    return mapRpcMutation(data);
  } catch (err) {
    return {
      ok: false,
      code: isNetworkError(err) ? 'OFFLINE' : 'FAILED',
      message: isNetworkError(err)
        ? 'Network connection failed. Booking was NOT saved.'
        : 'Unexpected error while submitting booking.',
    };
  }
}

// ---------- STAFF AUTHORIZATION & ADMIN OPERATIONS ----------

export async function checkBookingStaffAccess(): Promise<StaffAccess> {
  if (!isSupabaseConfigured || !supabase) {
    const email = await getSessionEmail();
    if (email && email.toLowerCase() === DEMO_ADMIN_EMAIL.toLowerCase()) {
      return { isStaff: true, role: 'owner' };
    }
    return { isStaff: false, role: null };
  }

  const { data, error } = await supabase.rpc('staff_check_access');
  if (error || !data) {
    return { isStaff: false, role: null };
  }
  return {
    isStaff: Boolean(data.is_staff),
    role: data.role ?? null,
  };
}

export async function fetchStaffBookings(): Promise<BookingRecord[]> {
  if (isOfflineNow()) {
    throw new Error('You are offline. Cannot load bookings.');
  }

  if (!isSupabaseConfigured || !supabase) {
    const access = await checkBookingStaffAccess();
    if (!access.isStaff) {
      throw new Error('UNAUTHORIZED: Booking staff access required.');
    }
    const records = loadDemoBookings();
    return [...records].sort((a, b) => {
      if (b.bookingDate !== a.bookingDate) {
        return b.bookingDate.localeCompare(a.bookingDate);
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
  }

  const { data, error } = await supabase.rpc('staff_list_bookings', {
    p_turf_id: VENUE_CONFIG.turfId,
  });
  if (error) {
    throw new Error(error.message || 'Failed to load bookings.');
  }
  return ((data ?? []) as any[]).map(mapStaffBookingRow);
}

export async function staffCreateBooking(params: {
  bookingDate: string;
  slotIds: number[];
  customerName: string;
  customerPhone: string;
  clientRequestId: string;
  source: Exclude<BookingSource, 'guest_web'>;
  initialStatus: Exclude<BookingStatus, 'cancelled'>;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  paymentReference?: string | null;
  notes?: string | null;
  now?: Date;
}): Promise<BookingMutationResult> {
  if (isOfflineNow()) {
    return {
      ok: false,
      code: 'OFFLINE',
      message: 'You are offline. Walk-in/phone booking was NOT saved.',
    };
  }

  const validationErr = validateBookingRequestInput({
    bookingDate: params.bookingDate,
    slotIds: params.slotIds,
    customerName: params.customerName,
    customerPhone: params.customerPhone,
    notes: params.notes,
    paymentReference: params.paymentReference,
    maxDaysAhead: VENUE_CONFIG.staffMaxDaysAhead,
    now: params.now,
  });
  if (validationErr) {
    return { ok: false, code: validationErr.code, message: validationErr.message };
  }

  const uniqueSlotIds = normalizeSlotIds(params.slotIds);

  if (!isSupabaseConfigured || !supabase) {
    return runInDemoTx(async () => {
      const access = await checkBookingStaffAccess();
      if (!access.isStaff) {
        return {
          ok: false,
          code: 'UNAUTHORIZED',
          message: 'Booking staff access required.',
        };
      }

      const records = loadDemoBookings();
      const existing = records.find(
        (r) => r.clientRequestId === params.clientRequestId
      );
      if (existing) {
        return {
          ok: true,
          code: 'SAVED',
          idempotent: true,
          booking: {
            id: existing.id,
            bookingDate: existing.bookingDate,
            status: existing.status,
            source: existing.source,
            totalAmountInr: existing.totalAmountInr,
            advanceAmountInr: existing.advanceAmountInr,
            slotLabels: existing.slotLabels,
          },
        };
      }

      const conflicts = findActiveConflicts(
        records,
        VENUE_CONFIG.turfId,
        params.bookingDate,
        uniqueSlotIds
      );
      if (conflicts.length > 0) {
        return {
          ok: false,
          code: 'SLOT_TAKEN',
          message:
            'One or more selected slots are already blocked. Nothing was saved.',
          conflictingSlotIds: conflicts,
        };
      }

      const { totalAmountInr, advanceAmountInr } = calcTotalForSlotIds(uniqueSlotIds);
      const nowIso = (params.now ?? new Date()).toISOString();
      const created: BookingRecord = {
        id: crypto.randomUUID(),
        turfId: VENUE_CONFIG.turfId,
        bookingDate: params.bookingDate,
        customerName: params.customerName.trim(),
        customerPhone: params.customerPhone.trim(),
        source: params.source,
        status: params.initialStatus,
        paymentStatus: params.paymentStatus,
        paymentMethod: params.paymentMethod,
        paymentReference: params.paymentReference?.trim() || null,
        notes: params.notes?.trim() || null,
        totalAmountInr,
        advanceAmountInr,
        slotIds: uniqueSlotIds,
        slotLabels: uniqueSlotIds.map((id) => SLOT_BY_ID[id].slotLabel),
        clientRequestId: params.clientRequestId,
        approvedAt: params.initialStatus === 'confirmed' ? nowIso : null,
        cancelledAt: null,
        cancelReason: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      records.push(created);
      saveDemoBookings(records, params.bookingDate);
      return {
        ok: true,
        code: 'SAVED',
        idempotent: false,
        booking: {
          id: created.id,
          bookingDate: created.bookingDate,
          status: created.status,
          source: created.source,
          totalAmountInr: created.totalAmountInr,
          advanceAmountInr: created.advanceAmountInr,
          slotLabels: created.slotLabels,
        },
      };
    });
  }

  try {
    const { data, error } = await supabase.rpc('staff_create_booking', {
      p_turf_id: VENUE_CONFIG.turfId,
      p_booking_date: params.bookingDate,
      p_slot_ids: uniqueSlotIds,
      p_customer_name: params.customerName.trim(),
      p_customer_phone: params.customerPhone.trim(),
      p_client_request_id: params.clientRequestId,
      p_source: params.source,
      p_initial_status: params.initialStatus,
      p_payment_status: params.paymentStatus,
      p_payment_method: params.paymentMethod,
      p_payment_reference: params.paymentReference?.trim() || null,
      p_notes: params.notes?.trim() || null,
    });
    if (error) {
      return {
        ok: false,
        code: isNetworkError(error) ? 'OFFLINE' : 'FAILED',
        message: error.message || 'Could not create staff booking.',
      };
    }
    return mapRpcMutation(data);
  } catch (err) {
    return {
      ok: false,
      code: isNetworkError(err) ? 'OFFLINE' : 'FAILED',
      message: isNetworkError(err)
        ? 'Network connection failed. Booking was NOT saved.'
        : 'Unexpected error while saving staff booking.',
    };
  }
}

export async function staffUpdateBookingStatus(params: {
  bookingId: string;
  newStatus: BookingStatus;
  paymentStatus?: PaymentStatus;
  paymentMethod?: PaymentMethod;
  cancelReason?: string | null;
}): Promise<BookingMutationResult> {
  if (isOfflineNow()) {
    return {
      ok: false,
      code: 'OFFLINE',
      message: 'You are offline. Status change was NOT saved.',
    };
  }

  if (!isSupabaseConfigured || !supabase) {
    return runInDemoTx(async () => {
      const access = await checkBookingStaffAccess();
      if (!access.isStaff) {
        return {
          ok: false,
          code: 'UNAUTHORIZED',
          message: 'Booking staff access required.',
        };
      }
      const records = loadDemoBookings();
      const idx = records.findIndex((r) => r.id === params.bookingId);
      if (idx === -1) {
        return { ok: false, code: 'NOT_FOUND', message: 'Booking not found.' };
      }

      const cur = records[idx];
      if (params.newStatus === 'pending' || params.newStatus === 'confirmed') {
        const conflicts = findActiveConflicts(
          records,
          cur.turfId,
          cur.bookingDate,
          cur.slotIds,
          cur.id
        );
        if (conflicts.length > 0) {
          return {
            ok: false,
            code: 'SLOT_TAKEN',
            message:
              'Cannot restore booking because one or more slots were already taken.',
            conflictingSlotIds: conflicts,
          };
        }
      }

      const nowIso = new Date().toISOString();
      const updated: BookingRecord = {
        ...cur,
        status: params.newStatus,
        paymentStatus: params.paymentStatus ?? cur.paymentStatus,
        paymentMethod: params.paymentMethod ?? cur.paymentMethod,
        approvedAt: params.newStatus === 'confirmed' ? nowIso : cur.approvedAt,
        cancelledAt: params.newStatus === 'cancelled' ? nowIso : null,
        cancelReason:
          params.newStatus === 'cancelled' ? params.cancelReason?.trim() || null : null,
        updatedAt: nowIso,
      };
      records[idx] = updated;
      saveDemoBookings(records, cur.bookingDate);
      return { ok: true, code: 'SAVED' };
    });
  }

  try {
    const { data, error } = await supabase.rpc('staff_update_booking_status', {
      p_booking_id: params.bookingId,
      p_new_status: params.newStatus,
      p_payment_status: params.paymentStatus ?? null,
      p_payment_method: params.paymentMethod ?? null,
      p_cancel_reason: params.cancelReason?.trim() || null,
    });
    if (error) {
      return {
        ok: false,
        code: isNetworkError(error) ? 'OFFLINE' : 'FAILED',
        message: error.message || 'Could not update booking.',
      };
    }
    return mapRpcMutation(data);
  } catch (err) {
    return {
      ok: false,
      code: isNetworkError(err) ? 'OFFLINE' : 'FAILED',
      message: isNetworkError(err)
        ? 'Network connection failed. Status was NOT updated.'
        : 'Unexpected error while updating booking.',
    };
  }
}
