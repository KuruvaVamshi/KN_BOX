import { BOOKING_SLOTS, SLOT_BY_ID, VENUE_CONFIG } from './bookingConstants';

export interface VenueNowParts {
  dateStr: string;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

/**
 * Computes current wall-clock date/time strictly in Asia/Kolkata regardless of browser timezone.
 */
export function getVenueNowParts(now: Date = new Date()): VenueNowParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: VENUE_CONFIG.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(now);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? '0';

  const year = Number.parseInt(pick('year'), 10);
  const month = Number.parseInt(pick('month'), 10);
  const day = Number.parseInt(pick('day'), 10);
  let hour = Number.parseInt(pick('hour'), 10);
  // Some JS engines emit "24" at midnight in hour12:false mode
  if (hour === 24) hour = 0;
  const minute = Number.parseInt(pick('minute'), 10);

  const dateStr = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { dateStr, year, month, day, hour, minute };
}

export function getVenueTodayDateStr(now: Date = new Date()): string {
  return getVenueNowParts(now).dateStr;
}

export function isValidDateStr(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/** Pure calendar day addition (no local timezone / DST shift) */
export function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = String(dt.getUTCFullYear()).padStart(4, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export interface VenueDateOption {
  dateStr: string;
  weekday: string;
  dayNum: string;
  month: string;
  isToday: boolean;
  isTomorrow: boolean;
}

export function getNextVenueDates(
  count = 7,
  now: Date = new Date()
): VenueDateOption[] {
  const today = getVenueTodayDateStr(now);
  const weekdayFmt = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    timeZone: 'UTC',
  });
  const monthFmt = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    timeZone: 'UTC',
  });

  return Array.from({ length: count }, (_, idx) => {
    const dateStr = addDaysToDateStr(today, idx);
    const [y, m, d] = dateStr.split('-').map(Number);
    const utcDate = new Date(Date.UTC(y, m - 1, d));
    return {
      dateStr,
      weekday: weekdayFmt.format(utcDate),
      dayNum: String(d),
      month: monthFmt.format(utcDate),
      isToday: idx === 0,
      isTomorrow: idx === 1,
    };
  });
}

export function formatVenueDateDisplay(dateStr: string): string {
  if (!isValidDateStr(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(utcDate);
}

/**
 * Locks a slot as soon as its start hour begins strictly in Asia/Kolkata:
 * - At 09:59 AM IST (hour 9): "10 AM - 11 AM" (startHour 10 > 9) stays open.
 * - At 10:10 AM IST (hour 10): "10 AM - 11 AM" (startHour 10 <= 10) is locked; "11 AM - 12 PM" stays open.
 * - At 10:00 PM IST (hour 22): all slots (max startHour 22 <= 22) are locked for today.
 * - At 12:00 AM IST (midnight, hour 0): date rolls over and all 16 slots for the new day are open.
 */
export function isSlotPastInVenueTz(
  bookingDate: string,
  startHour: number,
  now: Date = new Date()
): boolean {
  const venueNow = getVenueNowParts(now);
  if (bookingDate < venueNow.dateStr) return true;
  if (bookingDate === venueNow.dateStr && startHour <= venueNow.hour) return true;
  return false;
}

export function calcTotalForSlotIds(slotIds: number[]): {
  totalAmountInr: number;
  advanceAmountInr: number;
} {
  const unique = Array.from(new Set(slotIds));
  const totalAmountInr = unique.reduce(
    (sum, id) => sum + (SLOT_BY_ID[id]?.priceInr ?? 0),
    0
  );
  return {
    totalAmountInr,
    advanceAmountInr: unique.length * VENUE_CONFIG.advanceAmountInr,
  };
}

export function normalizeSlotIds(slotIds: number[]): number[] {
  return Array.from(new Set(slotIds)).sort((a, b) => a - b);
}

export interface BookingValidationError {
  code: 'INVALID_INPUT' | 'INVALID_DATE' | 'PAST_SLOT';
  message: string;
}

export function validateBookingRequestInput(params: {
  bookingDate: string;
  slotIds: number[];
  customerName: string;
  customerPhone: string;
  notes?: string | null;
  paymentReference?: string | null;
  maxDaysAhead: number;
  now?: Date;
}): BookingValidationError | null {
  const cleanName = params.customerName.trim();
  const cleanPhone = params.customerPhone.trim();
  const cleanRef = params.paymentReference?.trim() ?? '';
  const cleanNotes = params.notes?.trim() ?? '';

  if (cleanName.length < 2 || cleanName.length > 80) {
    return {
      code: 'INVALID_INPUT',
      message: 'Please enter a valid name (2–80 characters).',
    };
  }
  if (!/^[0-9]{10}$/.test(cleanPhone)) {
    return {
      code: 'INVALID_INPUT',
      message: 'Please enter a valid 10-digit mobile number.',
    };
  }
  if (cleanRef.length > 64) {
    return {
      code: 'INVALID_INPUT',
      message: 'Payment reference must be 64 characters or fewer.',
    };
  }
  if (cleanNotes.length > 300) {
    return {
      code: 'INVALID_INPUT',
      message: 'Notes must be 300 characters or fewer.',
    };
  }
  if (!isValidDateStr(params.bookingDate)) {
    return { code: 'INVALID_DATE', message: 'Invalid booking date.' };
  }

  const today = getVenueTodayDateStr(params.now);
  if (params.bookingDate < today) {
    return { code: 'INVALID_DATE', message: 'Cannot book a past date.' };
  }
  if (params.bookingDate > addDaysToDateStr(today, params.maxDaysAhead)) {
    return {
      code: 'INVALID_DATE',
      message: `Bookings are allowed up to ${params.maxDaysAhead} days ahead.`,
    };
  }

  const unique = normalizeSlotIds(params.slotIds);
  if (unique.length === 0) {
    return { code: 'INVALID_INPUT', message: 'Select at least one slot.' };
  }

  for (const id of unique) {
    const def = BOOKING_SLOTS.find((s) => s.slotId === id);
    if (!def) {
      return {
        code: 'INVALID_INPUT',
        message: 'One or more selected slots do not exist.',
      };
    }
    if (isSlotPastInVenueTz(params.bookingDate, def.startHour, params.now)) {
      return {
        code: 'PAST_SLOT',
        message: `Slot "${def.slotLabel}" has already started or passed.`,
      };
    }
  }

  return null;
}
