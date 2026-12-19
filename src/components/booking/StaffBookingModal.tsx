import { useEffect, useState } from 'react';
import { Loader2, Plus, X } from 'lucide-react';
import {
  calcTotalForSlotIds,
  getVenueTodayDateStr,
} from '../../lib/bookingTime';
import {
  fetchPublicSlotAvailability,
  staffCreateBooking,
} from '../../services/bookingStore';
import type {
  PaymentMethod,
  PaymentStatus,
  PublicSlotAvailability,
} from '../../types/booking';
import { alertError, alertWarning, toastSuccess } from '../../utils/sweetAlert';

export function StaffBookingModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: () => void;
}) {
  const [bookingDate, setBookingDate] = useState(() => getVenueTodayDateStr());
  const [slots, setSlots] = useState<PublicSlotAvailability[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(true);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [selectedSlotIds, setSelectedSlotIds] = useState<number[]>([]);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [source, setSource] = useState<'staff_walkin' | 'staff_phone'>('staff_walkin');
  const [initialStatus, setInitialStatus] = useState<'confirmed' | 'pending'>('confirmed');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('unpaid');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [paymentRef, setPaymentRef] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [clientRequestId, setClientRequestId] = useState(() => crypto.randomUUID());

  const loadAvailability = async (dateStr: string) => {
    setLoadingSlots(true);
    setSlotsError(null);
    try {
      const avail = await fetchPublicSlotAvailability(dateStr);
      setSlots(avail);
      setSelectedSlotIds((prev) =>
        prev.filter((id) => avail.find((s) => s.slotId === id)?.status === 'available')
      );
    } catch (err) {
      setSlotsError(err instanceof Error ? err.message : 'Unable to load availability');
      setSlots([]);
    } finally {
      setLoadingSlots(false);
    }
  };

  useEffect(() => {
    loadAvailability(bookingDate);
  }, [bookingDate]);

  const toggleSlot = (id: number) => {
    setSelectedSlotIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].sort((a, b) => a - b)
    );
  };

  const { totalAmountInr } = calcTotalForSlotIds(selectedSlotIds);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedSlotIds.length === 0) {
      await alertWarning('Select Slots', 'Choose at least one available slot.');
      return;
    }
    const cleanPhone = customerPhone.replace(/\D/g, '');
    if (!/^[0-9]{10}$/.test(cleanPhone)) {
      await alertWarning('Invalid Phone', 'Enter a valid 10-digit mobile number.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await staffCreateBooking({
        bookingDate,
        slotIds: selectedSlotIds,
        customerName: customerName.trim(),
        customerPhone: cleanPhone,
        clientRequestId,
        source,
        initialStatus,
        paymentStatus,
        paymentMethod,
        paymentReference: paymentRef.trim() || null,
        notes: notes.trim() || null,
      });

      if (!res.ok) {
        await alertError(
          res.code === 'SLOT_TAKEN' ? 'Slot Conflict' : 'Booking Not Saved',
          res.message || 'Could not save booking.'
        );
        if (res.code === 'SLOT_TAKEN' || res.code === 'PAST_SLOT') {
          setClientRequestId(crypto.randomUUID());
          await loadAvailability(bookingDate);
        }
        return;
      }

      toastSuccess('Walk-in / phone booking saved!');
      onCreated();
      onClose();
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
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-white/15 bg-[#0E1813] p-5 shadow-2xl animate-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-3">
          <div>
            <h2 className="font-display text-lg font-extrabold text-white">
              Add Walk-in / Phone Booking
            </h2>
            <p className="text-xs text-slate-400">
              Uses the exact same database conflict check as guest bookings.
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
            aria-label="Close staff booking modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Customer / Team Name *
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="e.g. Ramesh XI"
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#070D0A] px-3 py-2 text-sm text-white focus:border-emerald-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300">
                10-Digit Phone *
              </label>
              <input
                type="tel"
                inputMode="numeric"
                required
                maxLength={10}
                value={customerPhone}
                onChange={(e) =>
                  setCustomerPhone(e.target.value.replace(/\D/g, '').slice(0, 10))
                }
                placeholder="9876543210"
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#070D0A] px-3 py-2 font-mono text-sm text-white focus:border-emerald-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Date (IST) *
              </label>
              <input
                type="date"
                required
                min={getVenueTodayDateStr()}
                value={bookingDate}
                onChange={(e) => setBookingDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#070D0A] px-3 py-2 text-sm text-white focus:border-emerald-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Booking Source
              </label>
              <select
                value={source}
                onChange={(e) =>
                  setSource(e.target.value as 'staff_walkin' | 'staff_phone')
                }
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#070D0A] px-3 py-2 text-sm text-white"
              >
                <option value="staff_walkin">Walk-in</option>
                <option value="staff_phone">Phone Call</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Initial Status
              </label>
              <select
                value={initialStatus}
                onChange={(e) =>
                  setInitialStatus(e.target.value as 'confirmed' | 'pending')
                }
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#070D0A] px-3 py-2 text-sm text-white"
              >
                <option value="confirmed">Confirmed</option>
                <option value="pending">Pending Approval</option>
              </select>
            </div>
          </div>

          {/* Slot Picker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-300">
                Select Available Slots *
              </span>
              {selectedSlotIds.length > 0 && (
                <span className="font-mono font-bold text-emerald-300">
                  {selectedSlotIds.length} hr · ₹{totalAmountInr}
                </span>
              )}
            </div>

            {loadingSlots ? (
              <div className="h-24 rounded-xl bg-[#070D0A] animate-pulse" />
            ) : slotsError ? (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                {slotsError}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {slots.map((s) => {
                  const avail = s.status === 'available';
                  const picked = selectedSlotIds.includes(s.slotId);
                  return (
                    <button
                      key={s.slotId}
                      type="button"
                      disabled={!avail}
                      onClick={() => toggleSlot(s.slotId)}
                      className={`rounded-xl border px-2 py-2 text-left text-[11px] font-semibold transition-colors ${
                        !avail
                          ? 'border-white/5 bg-[#070D0A]/50 text-slate-500 cursor-not-allowed'
                          : picked
                            ? 'border-amber-300 bg-emerald-500/25 text-white'
                            : 'border-white/10 bg-[#070D0A] text-slate-200 hover:border-emerald-400/50'
                      }`}
                    >
                      <div className="truncate font-bold">{s.slotLabel}</div>
                      <div className="flex justify-between text-[10px] mt-0.5">
                        <span>₹{s.priceInr}</span>
                        <span className="uppercase">{s.status}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Payment Status
              </label>
              <select
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#070D0A] px-3 py-2 text-sm text-white"
              >
                <option value="unpaid">Unpaid</option>
                <option value="advance_received">Advance Received</option>
                <option value="paid_offline">Paid Offline</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Payment Method
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#070D0A] px-3 py-2 text-sm text-white"
              >
                <option value="cash">Cash</option>
                <option value="upi_manual">UPI (Manual)</option>
                <option value="pending_manual">Pay Later (Offline)</option>
                <option value="offline">Offline</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Ref ID (Optional)
              </label>
              <input
                type="text"
                maxLength={64}
                value={paymentRef}
                onChange={(e) => setPaymentRef(e.target.value)}
                placeholder="Receipt / UTR"
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#070D0A] px-3 py-2 text-sm text-white focus:border-emerald-400 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300">
              Notes (Optional)
            </label>
            <input
              type="text"
              maxLength={300}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Any extra note"
              className="mt-1 w-full rounded-xl border border-white/10 bg-[#070D0A] px-3 py-2 text-sm text-white focus:border-emerald-400 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || Boolean(slotsError) || selectedSlotIds.length === 0}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-sm font-extrabold text-black tap-feedback hover:bg-emerald-400 disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Saving...
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" /> Save Booking ({selectedSlotIds.length} hr · ₹{totalAmountInr})
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
