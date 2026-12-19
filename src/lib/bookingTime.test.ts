import { describe, expect, it } from 'vitest';
import {
  addDaysToDateStr,
  calcTotalForSlotIds,
  getNextVenueDates,
  getVenueNowParts,
  getVenueTodayDateStr,
  isSlotPastInVenueTz,
  isValidDateStr,
  validateBookingRequestInput,
} from './bookingTime';

describe('bookingTime (Asia/Kolkata venue rules)', () => {
  it('handles UTC -> IST midnight rollover accurately', () => {
    // 2026-12-19 18:29:59 UTC == 2026-12-19 23:59:59 IST
    const beforeMidnight = new Date('2026-12-19T18:29:59Z');
    const beforeParts = getVenueNowParts(beforeMidnight);
    expect(beforeParts.dateStr).toBe('2026-12-19');
    expect(beforeParts.hour).toBe(23);
    expect(beforeParts.minute).toBe(59);

    // 2026-12-19 18:30:00 UTC == 2026-12-20 00:00:00 IST (never hour 24)
    const atMidnight = new Date('2026-12-19T18:30:00Z');
    const midnightParts = getVenueNowParts(atMidnight);
    expect(midnightParts.dateStr).toBe('2026-12-20');
    expect(midnightParts.hour).toBe(0);
    expect(midnightParts.minute).toBe(0);
    expect(getVenueTodayDateStr(atMidnight)).toBe('2026-12-20');
  });

  it('evaluates past slots strictly using endHour <= current IST hour', () => {
    // 2026-12-19 06:15 UTC == 11:45 IST (hour 11)
    const middayIst = new Date('2026-12-19T06:15:00Z');
    // 10 AM - 11 AM (endHour 11 <= 11) is past
    expect(isSlotPastInVenueTz('2026-12-19', 11, middayIst)).toBe(true);
    // 11 AM - 12 PM (endHour 12 > 11) stays open
    expect(isSlotPastInVenueTz('2026-12-19', 12, middayIst)).toBe(false);
    // Previous calendar day is always past
    expect(isSlotPastInVenueTz('2026-12-18', 23, middayIst)).toBe(true);
    // Tomorrow early slot is always open
    expect(isSlotPastInVenueTz('2026-12-20', 8, middayIst)).toBe(false);

    // 2026-12-19 17:30 UTC == 23:00 IST (hour 23) -> all slots past for today
    const closingIst = new Date('2026-12-19T17:30:00Z');
    expect(isSlotPastInVenueTz('2026-12-19', 23, closingIst)).toBe(true);

    // 2026-12-19 18:30 UTC == 2026-12-20 00:00 IST -> all slots open for new day
    const newDayIst = new Date('2026-12-19T18:30:00Z');
    expect(isSlotPastInVenueTz('2026-12-20', 8, newDayIst)).toBe(false);
  });

  it('computes calendar day arithmetic and date picker options without DST drift', () => {
    expect(isValidDateStr('2026-02-28')).toBe(true);
    expect(isValidDateStr('2026-02-29')).toBe(false);
    expect(isValidDateStr('2026-13-01')).toBe(false);
    expect(addDaysToDateStr('2026-12-30', 3)).toBe('2027-01-02');

    const options = getNextVenueDates(7, new Date('2026-12-19T18:30:00Z'));
    expect(options).toHaveLength(7);
    expect(options[0].dateStr).toBe('2026-12-20');
    expect(options[0].isToday).toBe(true);
    expect(options[1].dateStr).toBe('2026-12-21');
    expect(options[1].isTomorrow).toBe(true);
    expect(options[6].dateStr).toBe('2026-12-26');
  });

  it('calculates day (250) and night (300) totals and advance (150/hr) accurately', () => {
    // Deduplicates slot IDs: slot 12 (6-7 PM = 250) + slot 13 (7-8 PM = 300)
    const totals = calcTotalForSlotIds([12, 13, 12]);
    expect(totals).toEqual({ totalAmountInr: 550, advanceAmountInr: 300 });
  });

  it('rejects invalid input, past dates/slots, and out-of-range dates', () => {
    // 2026-12-19 10:00 IST
    const now = new Date('2026-12-19T04:30:00Z');
    const valid = {
      bookingDate: '2026-12-20',
      slotIds: [12, 13],
      customerName: 'Rahul Test',
      customerPhone: '9876543210',
      maxDaysAhead: 30,
      now,
    };

    expect(validateBookingRequestInput(valid)).toBeNull();
    expect(validateBookingRequestInput({ ...valid, customerName: 'A' })?.code).toBe(
      'INVALID_INPUT'
    );
    expect(validateBookingRequestInput({ ...valid, customerPhone: '98765' })?.code).toBe(
      'INVALID_INPUT'
    );
    expect(validateBookingRequestInput({ ...valid, slotIds: [] })?.code).toBe(
      'INVALID_INPUT'
    );
    expect(validateBookingRequestInput({ ...valid, slotIds: [99] })?.code).toBe(
      'INVALID_INPUT'
    );
    expect(validateBookingRequestInput({ ...valid, bookingDate: '2026-12-18' })?.code).toBe(
      'INVALID_DATE'
    );
    expect(validateBookingRequestInput({ ...valid, bookingDate: '2027-02-01' })?.code).toBe(
      'INVALID_DATE'
    );
    // Slot 2 (8 AM - 9 AM, endHour 9 <= 10 IST) is past on 2026-12-19
    expect(
      validateBookingRequestInput({ ...valid, bookingDate: '2026-12-19', slotIds: [2] })
        ?.code
    ).toBe('PAST_SLOT');
  });
});
