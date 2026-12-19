import type { SlotDefinition } from '../types/booking';

/**
 * Venue configuration ported from KN-BOX-Booking-main/lib/constants.ts.
 * Rates match the live source code: ₹250 day (7 AM–7 PM), ₹300 night (7 PM–11 PM), ₹150 advance/hr info.
 */
export const VENUE_CONFIG = {
  turfId: 'kn-box-alampur',
  name: 'KN BOX Cricket',
  tagline: 'The Ultimate Turf Experience',
  timezone: 'Asia/Kolkata',
  address: 'Beside Sangameshwara Temple, Alampur, TG',
  openingHours: '7:00 AM – 11:00 PM (Mon – Sun)',
  dayPriceInr: 250,
  nightPriceInr: 300,
  advanceAmountInr: 150,
  contactPhones: ['9392454506', '7569521993'],
  whatsappPrimary: '919392454506',
  whatsappSecondary: '917569521993',
  mapsUrl: 'https://maps.app.goo.gl/NLfb5XS3hHtDnQHt8?g_st=aw',
  mapsEmbedUrl:
    'https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d3647.730558944073!2d78.1293261!3d15.8769549!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x3bb5e988338e58d1%3A0x506295cc96630579!2sKN%20BOX%20CRICKET!5e1!3m2!1sen!2sin!4v1776667067974!5m2!1sen!2sin',
  guestMaxDaysAhead: 30,
  staffMaxDaysAhead: 90,
} as const;

export const BOOKING_SLOTS: readonly SlotDefinition[] = [
  { slotId: 1, slotLabel: '7 AM - 8 AM', startHour: 7, endHour: 8, priceInr: 250 },
  { slotId: 2, slotLabel: '8 AM - 9 AM', startHour: 8, endHour: 9, priceInr: 250 },
  { slotId: 3, slotLabel: '9 AM - 10 AM', startHour: 9, endHour: 10, priceInr: 250 },
  { slotId: 4, slotLabel: '10 AM - 11 AM', startHour: 10, endHour: 11, priceInr: 250 },
  { slotId: 5, slotLabel: '11 AM - 12 PM', startHour: 11, endHour: 12, priceInr: 250 },
  { slotId: 6, slotLabel: '12 PM - 1 PM', startHour: 12, endHour: 13, priceInr: 250 },
  { slotId: 7, slotLabel: '1 PM - 2 PM', startHour: 13, endHour: 14, priceInr: 250 },
  { slotId: 8, slotLabel: '2 PM - 3 PM', startHour: 14, endHour: 15, priceInr: 250 },
  { slotId: 9, slotLabel: '3 PM - 4 PM', startHour: 15, endHour: 16, priceInr: 250 },
  { slotId: 10, slotLabel: '4 PM - 5 PM', startHour: 16, endHour: 17, priceInr: 250 },
  { slotId: 11, slotLabel: '5 PM - 6 PM', startHour: 17, endHour: 18, priceInr: 250 },
  { slotId: 12, slotLabel: '6 PM - 7 PM', startHour: 18, endHour: 19, priceInr: 250 },
  { slotId: 13, slotLabel: '7 PM - 8 PM', startHour: 19, endHour: 20, priceInr: 300 },
  { slotId: 14, slotLabel: '8 PM - 9 PM', startHour: 20, endHour: 21, priceInr: 300 },
  { slotId: 15, slotLabel: '9 PM - 10 PM', startHour: 21, endHour: 22, priceInr: 300 },
  { slotId: 16, slotLabel: '10 PM - 11 PM', startHour: 22, endHour: 23, priceInr: 300 },
];

export const SLOT_BY_ID: Record<number, SlotDefinition> = Object.fromEntries(
  BOOKING_SLOTS.map((s) => [s.slotId, s])
);
