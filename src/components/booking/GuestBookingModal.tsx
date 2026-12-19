import { useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  MessageCircle,
  Phone,
  StickyNote,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { VENUE_CONFIG } from '../../lib/bookingConstants';
import {
  calcTotalForSlotIds,
  formatVenueDateDisplay,
} from '../../lib/bookingTime';
import { createGuestBookingRequest } from '../../services/bookingStore';
import type { PublicSlotAvailability } from '../../types/booking';
import {
  alertError,
  alertWarning,
} from '../../utils/sweetAlert';

export function GuestBookingModal({
  slots,
  bookingDate,
  onClose,
  onSaved,
  onConflict,
}: {
  slots: PublicSlotAvailability[];
  bookingDate: string;
  onClose: () => void;
  onSaved: (summary: {
    bookingId: string;
    bookingDate: string;
    slotLabels: string[];
    totalAmountInr: number;
    advanceAmountInr: number;
    customerName: string;
  }) => void;
  onConflict: (conflictingSlotIds: number[]) => void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentRef, setPaymentRef] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // Stable idempotency key for this form session so retries never create duplicates
  const [clientRequestId] = useState(() => crypto.randomUUID());
  const [confirmedResult, setConfirmedResult] = useState<{
    bookingId: string;
    slotLabels: string[];
    totalAmountInr: number;
    advanceAmountInr: number;
    bookingDate: string;
  } | null>(null);

  if (slots.length === 0) return null;

  const slotIds = slots.map((s) => s.slotId);
  const slotText = slots.map((s) => s.slotLabel).join(', ');
  const { totalAmountInr, advanceAmountInr } = calcTotalForSlotIds(slotIds);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const cleanPhone = phone.replace(/\D/g, '');
    if (name.trim().length < 2) {
      await alertWarning('Enter Name', 'Please enter your full name (at least 2 characters).');
      return;
    }
    if (!/^[0-9]{10}$/.test(cleanPhone)) {
      await alertWarning('Invalid Mobile Number', 'Please enter a valid 10-digit mobile number.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await createGuestBookingRequest({
        bookingDate,
        slotIds,
        customerName: name.trim(),
        customerPhone: cleanPhone,
        clientRequestId,
        notes: notes.trim() || null,
        paymentReference: paymentRef.trim() || null,
      });

      if (!res.ok) {
        if (res.code === 'SLOT_TAKEN') {
          await alertError(
            'Slot Already Taken',
            res.message ||
              'One or more selected slots were just booked. Availability has been refreshed and nothing was saved.'
          );
          onConflict(res.conflictingSlotIds ?? slotIds);
          onClose();
          return;
        }
        if (res.code === 'PAST_SLOT' || res.code === 'INVALID_DATE') {
          await alertWarning('Slot Unavailable', res.message || 'Please pick another date or slot.');
          onConflict(slotIds);
          onClose();
          return;
        }
        if (res.code === 'OFFLINE') {
          await alertError(
            'No Internet Connection',
            res.message || 'Booking was NOT saved. Please reconnect and try again.'
          );
          return;
        }
        await alertError(
          'Booking Not Saved',
          res.message || 'Could not confirm your request right now. Please try again.'
        );
        return;
      }

      if (!res.booking) {
        await alertError(
          'Unconfirmed Response',
          'Did not receive booking confirmation from server. Refresh availability before retrying.'
        );
        return;
      }

      setConfirmedResult({
        bookingId: res.booking.id,
        slotLabels: res.booking.slotLabels,
        totalAmountInr: res.booking.totalAmountInr,
        advanceAmountInr: res.booking.advanceAmountInr,
        bookingDate: res.booking.bookingDate,
      });

      onSaved({
        bookingId: res.booking.id,
        bookingDate: res.booking.bookingDate,
        slotLabels: res.booking.slotLabels,
        totalAmountInr: res.booking.totalAmountInr,
        advanceAmountInr: res.booking.advanceAmountInr,
        customerName: name.trim(),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={() => !submitting && onClose()}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-emerald-400/40 bg-[#0A2518] p-5 shadow-2xl animate-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        {confirmedResult ? (
          <div className="space-y-4 text-center py-2">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-amber-400/20 border-2 border-amber-300 text-amber-300">
              <CheckCircle2 className="h-9 w-9" />
            </div>

            <div>
              <span className="inline-block rounded-full border border-amber-300/45 bg-amber-400/15 px-3 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-200">
                Pending Approval
              </span>
              <h2 className="mt-2 font-display text-2xl font-extrabold text-white">
                Request Saved!
              </h2>
              <p className="mt-1 text-xs text-slate-300">
                Your slot request is saved and blocked pending venue confirmation.
              </p>
            </div>

            <div className="rounded-xl border border-white/10 bg-black/40 p-3.5 text-left text-xs space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Date (IST)</span>
                <span className="font-bold text-white">
                  {formatVenueDateDisplay(confirmedResult.bookingDate)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Slots</span>
                <span className="font-bold text-emerald-300 text-right">
                  {confirmedResult.slotLabels.join(', ')}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Total (Pay Offline)</span>
                <span className="font-mono font-extrabold text-amber-300">
                  ₹{confirmedResult.totalAmountInr}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Ref ID</span>
                <span className="font-mono text-[11px] text-slate-300">
                  {confirmedResult.bookingId.slice(0, 8).toUpperCase()}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 p-3 text-xs text-slate-200 space-y-2.5">
              <p className="font-medium">
                No online payment required now. Call or WhatsApp the venue to confirm your slot & arrange offline payment:
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {VENUE_CONFIG.contactPhones.map((num, idx) => {
                  const msg = encodeURIComponent(
                    `Hi KN BOX Cricket, I'm ${name.trim()}. I requested slots (${confirmedResult.slotLabels.join(', ')}) for ${confirmedResult.bookingDate} (Ref: ${confirmedResult.bookingId.slice(0, 8).toUpperCase()}). Please confirm my booking!`
                  );
                  return (
                    <div key={num} className="flex items-center gap-1.5">
                      <a
                        href={`https://wa.me/91${num}?text=${msg}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-400 px-3 py-2 text-[11px] font-extrabold text-black hover:bg-emerald-300"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        WhatsApp {idx + 1}
                      </a>
                      <a
                        href={`tel:+91${num}`}
                        className="inline-flex items-center justify-center rounded-xl border border-white/15 bg-white/10 p-2 text-white hover:bg-white/20"
                        aria-label={`Call ${num}`}
                      >
                        <Phone className="h-3.5 w-3.5 text-emerald-300" />
                      </a>
                    </div>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-xl bg-white py-2.5 text-xs font-extrabold uppercase tracking-wider text-black tap-feedback hover:bg-emerald-300"
            >
              Back to Slots
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-3">
              <div>
                <h2 className="font-display text-xl font-extrabold text-white">
                  Request Slot Booking
                </h2>
                <p className="mt-0.5 text-xs text-emerald-300">
                  {formatVenueDateDisplay(bookingDate)} · {slots.length}{' '}
                  {slots.length === 1 ? 'hour' : 'hours'}
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                aria-label="Close booking modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 rounded-xl border border-amber-300/30 bg-black/40 p-3 text-xs space-y-1">
              <div className="font-bold text-white">{slotText}</div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-slate-300">
                <span className="inline-flex items-center gap-1">
                  <Wallet className="h-3.5 w-3.5 text-amber-300" />
                  Manual / Offline payment at venue
                </span>
                <span className="font-mono font-extrabold text-amber-300 tabular-nums">
                  Total ₹{totalAmountInr}
                  {advanceAmountInr > 0 && (
                    <span className="ml-1 text-[10px] font-normal text-slate-400">
                      (₹{advanceAmountInr} adv. info)
                    </span>
                  )}
                </span>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-200">
                  Your Name *
                </label>
                <div className="relative mt-1">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Full name or team name"
                    className="w-full rounded-xl border border-white/15 bg-black/45 pl-9 pr-3 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-200">
                  10-Digit Mobile Number *
                </label>
                <div className="relative mt-1">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="tel"
                    inputMode="numeric"
                    required
                    maxLength={10}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder="9876543210"
                    className="w-full rounded-xl border border-white/15 bg-black/45 pl-9 pr-3 py-2.5 font-mono text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-200">
                  Notes (Optional)
                </label>
                <div className="relative mt-1">
                  <StickyNote className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <textarea
                    rows={2}
                    maxLength={300}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Friendly match, paying cash at turf"
                    className="w-full rounded-xl border border-white/15 bg-black/45 pl-9 pr-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300">
                  Payment Ref / Note (Optional — no UPI ID required)
                </label>
                <input
                  type="text"
                  maxLength={64}
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="Optional reference if advance paid offline"
                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/45 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                />
              </div>

              <p className="text-[11px] text-slate-300">
                No account or online payment needed. Your slots are marked{' '}
                <strong className="text-amber-300">Pending Approval</strong> only after the database confirms your request.
              </p>

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-400 py-3 text-sm font-extrabold text-black tap-feedback hover:bg-emerald-300 disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Checking & Saving...
                  </>
                ) : (
                  <>Submit Request (₹{totalAmountInr} Offline)</>
                )}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
