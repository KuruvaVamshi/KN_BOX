import type { VenueDateOption } from '../../lib/bookingTime';

export function DateSelector({
  dates,
  selectedDateStr,
  onSelect,
}: {
  dates: VenueDateOption[];
  selectedDateStr: string;
  onSelect: (dateStr: string) => void;
}) {
  return (
    <div
      className="flex gap-2.5 overflow-x-auto pb-2"
      role="tablist"
      aria-label="Select booking date (IST)"
    >
      {dates.map((d) => {
        const active = d.dateStr === selectedDateStr;
        return (
          <button
            key={d.dateStr}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelect(d.dateStr)}
            className={`shrink-0 flex flex-col items-center min-w-[74px] rounded-2xl border px-3 py-3 tap-feedback transition-colors ${
              active
                ? 'border-amber-300 bg-gradient-to-b from-emerald-400 to-emerald-500 text-black shadow-lg'
                : 'border-white/15 bg-black/35 text-slate-200 hover:border-emerald-400/40'
            }`}
          >
            <span
              className={`text-[10px] font-extrabold uppercase tracking-wider ${
                active ? 'text-black/80' : 'text-amber-300'
              }`}
            >
              {d.isToday ? 'Today' : d.isTomorrow ? 'Tmrw' : d.weekday}
            </span>
            <span className="mt-0.5 font-display text-2xl font-black leading-none tabular-nums">
              {d.dayNum}
            </span>
            <span
              className={`mt-0.5 text-[10px] font-bold uppercase ${
                active ? 'text-black/75' : 'text-slate-400'
              }`}
            >
              {d.month}
            </span>
          </button>
        );
      })}
    </div>
  );
}
