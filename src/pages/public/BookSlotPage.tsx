import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  MapPin,
  Phone,
  RefreshCw,
  Trash2,
  Trophy,
  Wallet,
  WifiOff,
} from 'lucide-react';
import { VENUE_CONFIG } from '../../lib/bookingConstants';
import {
  calcTotalForSlotIds,
  formatVenueDateDisplay,
  getNextVenueDates,
  getVenueTodayDateStr,
} from '../../lib/bookingTime';
import {
  fetchPublicSlotAvailability,
  subscribeToBookingAvailability,
} from '../../services/bookingStore';
import type { PublicSlotAvailability } from '../../types/booking';
import { DateSelector } from '../../components/booking/DateSelector';
import { GuestBookingModal } from '../../components/booking/GuestBookingModal';
import { SlotCard } from '../../components/booking/SlotCard';

export function BookSlotPage() {
  const dates = useMemo(() => getNextVenueDates(7), []);
  const [selectedDateStr, setSelectedDateStr] = useState<string>(() =>
    getVenueTodayDateStr()
  );
  const [slots, setSlots] = useState<PublicSlotAvailability[]>([]);
  const [selectedSlotIds, setSelectedSlotIds] = useState<number[]>([]);
  const [filter, setFilter] = useState<'all' | 'available'>('all');
  const [loading, setLoading] = useState(true);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [lastSavedSummary, setLastSavedSummary] = useState<{
    bookingId: string;
    bookingDate: string;
    slotLabels: string[];
    totalAmountInr: number;
    customerName: string;
  } | null>(null);

  const loadAvailability = useCallback(async (dateStr: string) => {
    setLoading(true);
    setAvailabilityError(null);
    try {
      const data = await fetchPublicSlotAvailability(dateStr);
      setSlots(data);
      // Drop any selected slots that are no longer available
      setSelectedSlotIds((prev) =>
        prev.filter((id) => data.find((s) => s.slotId === id)?.status === 'available')
      );
    } catch (err) {
      setAvailabilityError(
        err instanceof Error
          ? err.message
          : 'Unable to check live slot availability right now.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAvailability(selectedDateStr);
    return subscribeToBookingAvailability(selectedDateStr, () => {
      loadAvailability(selectedDateStr);
    });
  }, [selectedDateStr, loadAvailability]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      loadAvailability(selectedDateStr);
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [selectedDateStr, loadAvailability]);

  const handleDateChange = (dateStr: string) => {
    setSelectedDateStr(dateStr);
    setSelectedSlotIds([]);
  };

  const toggleSlot = (slot: PublicSlotAvailability) => {
    setSelectedSlotIds((prev) =>
      prev.includes(slot.slotId)
        ? prev.filter((id) => id !== slot.slotId)
        : [...prev, slot.slotId].sort((a, b) => a - b)
    );
  };

  const selectedSlots = useMemo(
    () => slots.filter((s) => selectedSlotIds.includes(s.slotId)),
    [slots, selectedSlotIds]
  );
  const { totalAmountInr } = calcTotalForSlotIds(selectedSlotIds);

  const visibleSlots = useMemo(() => {
    if (filter === 'available') return slots.filter((s) => s.status === 'available');
    return slots;
  }, [slots, filter]);

  const counts = useMemo(
    () => ({
      available: slots.filter((s) => s.status === 'available').length,
      pending: slots.filter((s) => s.status === 'pending').length,
      booked: slots.filter((s) => s.status === 'booked').length,
      past: slots.filter((s) => s.status === 'past').length,
    }),
    [slots]
  );

  const bookingDisabled = !isOnline || Boolean(availabilityError);

  return (
    <div className="space-y-5 pb-24">
      {/* Venue Hero Card */}
      <section
        style={{
          borderColor: 'var(--turf-border)',
          background:
            'linear-gradient(155deg, var(--turf-hero-from), var(--turf-hero-via) 55%, var(--turf-hero-to))',
        }}
        className="relative overflow-hidden rounded-2xl border-2 p-4 sm:p-5 shadow-2xl"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-emerald-400 via-amber-400 to-sky-400"
        />

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/kn-logo.jpeg"
              alt="KN BOX Cricket"
              className="h-12 w-12 shrink-0 rounded-xl border-2 border-amber-300/50 object-cover bg-black/40"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-widest text-amber-300">
                <CalendarDays className="h-3 w-3" /> Slot Reservations · IST
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-black tracking-tight text-white">
                Book a Slot
              </h1>
              <p className="text-xs text-slate-200">{VENUE_CONFIG.address}</p>
            </div>
          </div>

          <Link
            to="/scores"
            className="group inline-flex items-center gap-2.5 rounded-2xl border-2 border-amber-300/60 bg-gradient-to-r from-emerald-500/30 via-teal-500/25 to-amber-400/30 px-3.5 py-2.5 shadow-lg tap-feedback transition-transform hover:scale-[1.02] hover:border-amber-300"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300 border border-amber-300/40">
              <Trophy className="h-4 w-4" />
            </div>
            <div className="text-left leading-tight">
              <div className="text-xs font-black text-white">
                Tournament Live Scorecard
              </div>
              <div className="text-[10px] font-semibold text-emerald-100">
                Scores, matches & teams
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-amber-300 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>

        {/* Pricing + Offline payment info + Direct Call */}
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          <div className="rounded-xl border border-emerald-400/30 bg-black/40 px-3 py-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
              Day Slots (7 AM – 7 PM)
            </div>
            <div className="font-display text-xl font-black text-white tabular-nums">
              ₹{VENUE_CONFIG.dayPriceInr}
              <span className="text-xs font-semibold text-slate-300"> / hour</span>
            </div>
          </div>
          <div className="rounded-xl border border-sky-400/30 bg-black/40 px-3 py-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-sky-300">
              Night Slots (7 PM – 11 PM)
            </div>
            <div className="font-display text-xl font-black text-white tabular-nums">
              ₹{VENUE_CONFIG.nightPriceInr}
              <span className="text-xs font-semibold text-slate-300"> / hour</span>
            </div>
          </div>
          <div className="rounded-xl border border-amber-400/30 bg-black/40 px-3 py-2.5">
            <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-amber-300">
              <Wallet className="h-3 w-3" /> Offline / Manual Payment
            </div>
            <div className="mt-0.5 text-xs font-semibold text-slate-200">
              No online payment or UPI ID required to request.
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-300">Direct phone booking:</span>
          {VENUE_CONFIG.contactPhones.map((num) => (
            <a
              key={num}
              href={`tel:+91${num}`}
              className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 font-mono text-[11px] font-bold text-white hover:bg-emerald-400 hover:text-black transition-colors"
            >
              <Phone className="h-3 w-3" />
              {num}
            </a>
          ))}
        </div>
      </section>

      {/* Saved Confirmation Banner */}
      {lastSavedSummary && (
        <div className="rounded-2xl border border-amber-300/50 bg-amber-500/15 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-amber-300 mt-0.5" />
            <div className="text-xs text-amber-100">
              <div className="font-extrabold text-white">
                Pending Approval — Ref {lastSavedSummary.bookingId.slice(0, 8).toUpperCase()}
              </div>
              <div className="mt-0.5">
                {lastSavedSummary.customerName} · {lastSavedSummary.slotLabels.join(', ')} on{' '}
                {formatVenueDateDisplay(lastSavedSummary.bookingDate)} · ₹
                {lastSavedSummary.totalAmountInr} offline
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLastSavedSummary(null)}
            className="text-[11px] font-bold text-amber-200 hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Offline / Availability Error Banner */}
      {bookingDisabled && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-400/50 bg-rose-500/20 p-4 text-xs text-rose-100">
          <div className="flex items-start gap-2.5">
            <WifiOff className="h-5 w-5 shrink-0 text-rose-300" />
            <div>
              <div className="font-extrabold text-white">
                {!isOnline ? 'You Are Offline' : 'Live Availability Unavailable'}
              </div>
              <p className="mt-0.5">
                {availabilityError ||
                  'Cannot verify open slots without internet. New bookings are paused so no request is falsely shown as saved.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => loadAvailability(selectedDateStr)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 font-bold text-white hover:bg-white/25"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </button>
        </div>
      )}

      {/* Date Selector (IST) */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-extrabold text-white">
            Select Date <span className="text-xs font-medium text-emerald-300">(Asia/Kolkata)</span>
          </h2>
          <button
            type="button"
            onClick={() => loadAvailability(selectedDateStr)}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-black/35 px-2.5 py-1.5 text-[11px] font-bold text-slate-200 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        <DateSelector
          dates={dates}
          selectedDateStr={selectedDateStr}
          onSelect={handleDateChange}
        />
      </section>

      {/* Status Legend & Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-y border-white/10 py-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-bold text-slate-200">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
            Available ({counts.available})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
            Pending ({counts.pending})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
            Booked ({counts.booked})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-500" />
            Past ({counts.past})
          </span>
        </div>

        <div className="inline-flex rounded-xl border border-white/15 bg-black/35 p-1">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`rounded-lg px-3 py-1 text-xs font-bold ${
              filter === 'all' ? 'bg-emerald-400 text-black' : 'text-slate-300'
            }`}
          >
            All Slots
          </button>
          <button
            type="button"
            onClick={() => setFilter('available')}
            className={`rounded-lg px-3 py-1 text-xs font-bold ${
              filter === 'available' ? 'bg-emerald-400 text-black' : 'text-slate-300'
            }`}
          >
            Available Only
          </button>
        </div>
      </div>

      {/* Slots Grid */}
      {loading && slots.length === 0 ? (
        <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-28 rounded-2xl bg-black/35 animate-pulse" />
          ))}
        </div>
      ) : visibleSlots.length === 0 ? (
        <div className="rounded-2xl border border-white/15 bg-black/35 p-8 text-center space-y-2">
          <Clock className="mx-auto h-9 w-9 text-slate-400" />
          <div className="font-display text-lg font-bold text-white">
            No {filter === 'available' ? 'available ' : ''}slots on{' '}
            {formatVenueDateDisplay(selectedDateStr)}
          </div>
          <p className="text-xs text-slate-300">
            Try switching to All Slots or selecting another date.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
          {visibleSlots.map((slot) => (
            <SlotCard
              key={slot.slotId}
              slot={slot}
              isSelected={selectedSlotIds.includes(slot.slotId)}
              disabled={bookingDisabled}
              onToggle={toggleSlot}
            />
          ))}
        </div>
      )}

      {/* Venue Info & Map */}
      <section
        style={{ backgroundColor: 'var(--turf-card)' }}
        className="rounded-2xl border border-white/15 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-400/20 text-emerald-300">
              <MapPin className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-white">
                Venue Location & Hours
              </h2>
              <p className="text-xs text-slate-300">
                {VENUE_CONFIG.address} · {VENUE_CONFIG.openingHours}
              </p>
            </div>
          </div>
          <a
            href={VENUE_CONFIG.mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-xl border border-emerald-400/40 bg-emerald-400/15 px-3 py-1.5 text-xs font-bold text-emerald-200 hover:bg-emerald-400/25"
          >
            Open in Google Maps
          </a>
        </div>

        <div className="overflow-hidden rounded-xl border border-white/10 h-56 bg-black/40">
          <iframe
            title="KN BOX Cricket Location Map"
            src={VENUE_CONFIG.mapsEmbedUrl}
            width="100%"
            height="100%"
            style={{ border: 0 }}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
      </section>

      {/* Floating Multi-Slot Action Bar */}
      {selectedSlots.length > 0 && !modalOpen && (
        <div className="fixed inset-x-0 bottom-4 z-40 px-4">
          <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 rounded-2xl border-2 border-amber-300/70 bg-[#0A2B1B]/95 p-3 shadow-2xl backdrop-blur-md">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setSelectedSlotIds([])}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-slate-300 hover:bg-rose-500/20 hover:text-rose-200"
                title="Clear selection"
                aria-label="Clear selected slots"
              >
                <Trash2 className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                <div className="truncate font-display text-sm font-black text-white">
                  {selectedSlots.length} {selectedSlots.length === 1 ? 'Slot' : 'Slots'} Selected
                </div>
                <div className="font-mono text-xs font-bold text-amber-300 tabular-nums">
                  ₹{totalAmountInr} total (offline)
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={bookingDisabled}
              onClick={() => setModalOpen(true)}
              className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider text-black tap-feedback hover:bg-emerald-300 disabled:opacity-50"
            >
              <span>Request Booking</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {modalOpen && (
        <GuestBookingModal
          slots={selectedSlots}
          bookingDate={selectedDateStr}
          onClose={() => setModalOpen(false)}
          onSaved={(summary) => {
            setLastSavedSummary({
              bookingId: summary.bookingId,
              bookingDate: summary.bookingDate,
              slotLabels: summary.slotLabels,
              totalAmountInr: summary.totalAmountInr,
              customerName: summary.customerName,
            });
            setSelectedSlotIds([]);
            loadAvailability(selectedDateStr);
          }}
          onConflict={(conflictingIds) => {
            setSelectedSlotIds((prev) =>
              prev.filter((id) => !conflictingIds.includes(id))
            );
            loadAvailability(selectedDateStr);
          }}
        />
      )}
    </div>
  );
}
