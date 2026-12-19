import { Check, Clock, Moon, Sun } from 'lucide-react';
import type { PublicSlotAvailability } from '../../types/booking';

export function SlotCard({
  slot,
  isSelected,
  disabled,
  onToggle,
}: {
  slot: PublicSlotAvailability;
  isSelected: boolean;
  disabled?: boolean;
  onToggle: (slot: PublicSlotAvailability) => void;
}) {
  const isAvailable = slot.status === 'available' && !disabled;
  const isBooked = slot.status === 'booked';
  const isPending = slot.status === 'pending';
  const isPast = slot.status === 'past';
  const isNight = slot.startHour >= 19;

  const statusText = isPast
    ? 'Past'
    : isBooked
      ? 'Booked'
      : isPending
        ? 'Pending Approval'
        : isSelected
          ? 'Selected'
          : 'Available';

  return (
    <button
      type="button"
      disabled={!isAvailable}
      onClick={() => isAvailable && onToggle(slot)}
      aria-pressed={isSelected}
      aria-label={`${slot.slotLabel}, ${statusText}, ₹${slot.priceInr} per hour`}
      className={`relative w-full overflow-hidden rounded-2xl border p-4 text-left transition-colors ${
        isPast
          ? 'border-white/10 bg-black/25 opacity-45 cursor-not-allowed'
          : isBooked
            ? 'border-rose-500/40 bg-rose-950/35 opacity-80 cursor-not-allowed'
            : isPending
              ? 'border-amber-400/45 bg-amber-950/30 opacity-90 cursor-not-allowed'
              : isSelected
                ? 'border-amber-300 bg-gradient-to-br from-emerald-500/35 to-teal-600/30 ring-2 ring-amber-300/60 shadow-lg tap-feedback cursor-pointer'
                : 'border-emerald-400/30 bg-black/40 card-hover tap-feedback cursor-pointer'
      }`}
    >
      {/* Top status bar */}
      <div
        aria-hidden
        className={`absolute inset-x-0 top-0 h-1 ${
          isPast
            ? 'bg-slate-600'
            : isBooked
              ? 'bg-rose-500'
              : isPending
                ? 'bg-amber-400'
                : isSelected
                  ? 'bg-amber-300'
                  : 'bg-emerald-400'
        }`}
      />

      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
              isPast
                ? 'border-white/10 bg-white/5 text-slate-400'
                : isBooked
                  ? 'border-rose-400/30 bg-rose-500/20 text-rose-300'
                  : isPending
                    ? 'border-amber-400/30 bg-amber-500/20 text-amber-300'
                    : isSelected
                      ? 'border-amber-200 bg-emerald-400 text-black'
                      : 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300'
            }`}
          >
            <Clock className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate font-display text-sm sm:text-base font-extrabold text-white">
              {slot.slotLabel}
            </div>
            <div
              className={`mt-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                isPast
                  ? 'text-slate-400'
                  : isBooked
                    ? 'text-rose-300'
                    : isPending
                      ? 'text-amber-300'
                      : isSelected
                        ? 'text-amber-200'
                        : 'text-emerald-300'
              }`}
            >
              {statusText}
            </div>
          </div>
        </div>

        {/* Selection indicator for available slots */}
        {slot.status === 'available' && !disabled && (
          <span
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${
              isSelected
                ? 'border-amber-200 bg-emerald-400 text-black'
                : 'border-white/25 bg-white/5'
            }`}
          >
            {isSelected && <Check className="h-3.5 w-3.5" strokeWidth={3.5} />}
          </span>
        )}
      </div>

      <div className="mt-4 flex items-center justify-between gap-2 text-xs">
        <span className="font-mono font-bold text-white tabular-nums">
          ₹{slot.priceInr}/hr
        </span>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
            isNight
              ? 'bg-sky-500/20 text-sky-200 border border-sky-400/30'
              : 'bg-amber-400/15 text-amber-200 border border-amber-300/25'
          }`}
        >
          {isNight ? <Moon className="h-3 w-3" /> : <Sun className="h-3 w-3" />}
          {isNight ? 'Night' : 'Day'}
        </span>
      </div>
    </button>
  );
}
