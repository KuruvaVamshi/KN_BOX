import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarCheck,
  CalendarDays,
  Lock,
  Palette,
  QrCode,
  Radio,
  ShieldAlert,
  Trophy,
  Users,
} from 'lucide-react';
import { isSupabaseConfigured } from '../lib/supabase';
import { CricketBadgeIcon, CricketPatternBackground } from './CricketArt';
import { QRCodeModal } from './QRCodeModal';

type TurfTheme = 'turf' | 'neon' | 'fire';

const THEMES: { id: TurfTheme; label: string; dot: string }[] = [
  { id: 'turf', label: 'Turf', dot: 'bg-emerald-400' },
  { id: 'neon', label: 'Neon', dot: 'bg-cyan-400' },
  { id: 'fire', label: 'Fire', dot: 'bg-amber-400' },
];

const THEME_KEY = 'kn_box_turf_theme';

export function PublicLayout() {
  const [qrOpen, setQrOpen] = useState(false);
  const { pathname } = useLocation();
  const isTournamentView =
    pathname.startsWith('/scores') ||
    pathname.startsWith('/matches') ||
    pathname.startsWith('/teams');
  const [theme, setTheme] = useState<TurfTheme>(() => {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'neon' || saved === 'fire') return saved;
    if (saved === 'sunset') return 'fire';
    return 'turf';
  });

  useEffect(() => {
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  const cycleTheme = () => {
    const idx = THEMES.findIndex((t) => t.id === theme);
    setTheme(THEMES[(idx + 1) % THEMES.length].id);
  };

  const activeThemeMeta = THEMES.find((t) => t.id === theme) ?? THEMES[0];

  return (
    <div
      data-turf-theme={theme}
      style={{
        background:
          'linear-gradient(180deg, var(--turf-bg) 0%, var(--turf-bg-2) 100%)',
      }}
      className={`relative min-h-screen text-[#F8FFFB] ${
        isTournamentView ? 'pb-20 md:pb-8' : 'pb-8'
      } overflow-x-hidden transition-colors duration-300`}
    >
      {/* Mowed Turf Stripes + Bright Stadium Floodlights + Visible Cricket Gear Pattern */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 bg-turf-stripes"
      />
      <CricketPatternBackground />
      <div
        aria-hidden
        style={{
          background:
            'radial-gradient(ellipse 75% 55% at 10% 0%, var(--turf-beam-1), transparent 70%), radial-gradient(ellipse 75% 55% at 90% 0%, var(--turf-beam-2), transparent 70%)',
        }}
        className="pointer-events-none fixed inset-x-0 top-0 h-[460px]"
      />

      <header
        style={{ backgroundColor: 'var(--turf-header)' }}
        className="sticky top-0 z-30 border-b border-white/15 backdrop-blur-md"
      >
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-2.5">
          <Link to="/" className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-300/50 bg-gradient-to-br from-emerald-400/35 via-teal-500/25 to-amber-400/35 shadow-lg">
              <CricketBadgeIcon className="h-8 w-8" />
            </div>
            <div className="min-w-0">
              <div className="truncate font-display text-sm font-extrabold tracking-tight text-white sm:text-base">
                KN Box Cricket
              </div>
              <div className="truncate text-[10px] font-bold uppercase tracking-widest text-amber-300">
                {isTournamentView ? 'Tournament Live' : 'Turf Slot Booking'}
              </div>
            </div>
          </Link>

          {/* Desktop nav: bookings page stays clean with ONE special Tournament button;
              tournament tabs appear only after opening the Tournament Live Scorecard. */}
          {isTournamentView ? (
            <nav
              className="hidden md:flex items-center gap-1 shrink-0"
              aria-label="Tournament navigation"
            >
              <NavItem
                to="/"
                label="Book a Slot"
                icon={<ArrowLeft className="h-4 w-4" />}
                accent="amber"
                end
              />
              <NavItem
                to="/scores"
                label={
                  <>
                    <span className="lg:hidden">Live</span>
                    <span className="hidden lg:inline">Live Scorecard</span>
                  </>
                }
                icon={<Radio className="h-4 w-4" />}
              />
              <NavItem
                to="/matches"
                label="Matches"
                icon={<CalendarDays className="h-4 w-4" />}
              />
              <NavItem to="/teams" label="Teams" icon={<Users className="h-4 w-4" />} />
            </nav>
          ) : (
            <div className="hidden md:flex items-center shrink-0">
              <Link
                to="/scores"
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl border border-emerald-300/60 bg-gradient-to-r from-emerald-500/25 via-teal-500/20 to-amber-400/25 px-3.5 py-2 text-xs font-extrabold text-white shadow-lg tap-feedback transition-transform hover:scale-[1.02] hover:border-amber-300/80"
              >
                <Trophy className="h-4 w-4 text-amber-300" />
                <span>Tournament Live Scorecard</span>
              </Link>
            </div>
          )}

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={cycleTheme}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300/35 bg-white/10 px-2.5 py-1.5 text-xs font-bold text-white tap-feedback hover:bg-white/15"
              title="Switch Stadium Color Theme"
            >
              <span className={`h-2.5 w-2.5 rounded-full ${activeThemeMeta.dot}`} />
              <Palette className="h-3.5 w-3.5 text-amber-300 hidden lg:inline" />
              <span className="text-[11px]">{activeThemeMeta.label}</span>
            </button>

            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-2.5 py-1.5 text-xs font-bold text-white tap-feedback hover:bg-white/15"
              title="Show QR code for booking & tournament scores"
            >
              <QrCode className="h-4 w-4 text-emerald-300" />
              <span className="hidden lg:inline">QR</span>
            </button>

            <Link
              to="/admin"
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/50 bg-emerald-400/20 px-2.5 py-1.5 text-xs font-bold text-emerald-200 tap-feedback hover:bg-emerald-400/30"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Admin</span>
            </Link>
          </div>
        </div>

        {!isSupabaseConfigured && (
          <div className="border-t border-amber-400/30 bg-amber-500/15 px-4 py-1.5 text-center text-[11px] text-amber-100">
            <span className="inline-flex items-center gap-1.5">
              <ShieldAlert className="h-3.5 w-3.5 text-amber-300" />
              Local Demo Mode (saved in this browser). Add Supabase keys in <code>.env</code> for live multi-device sync.
            </span>
          </div>
        )}
      </header>

      <main className="relative z-10 mx-auto max-w-4xl px-4 py-5">
        <Outlet />
      </main>

      {/* Mobile bottom tab bar — shown only inside the Tournament view so the Bookings homepage stays uncluttered */}
      {isTournamentView && (
        <nav
          style={{ backgroundColor: 'var(--turf-header)' }}
          className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 items-center border-t border-white/15 px-1 py-1.5 backdrop-blur-md md:hidden"
          aria-label="Tournament mobile navigation"
        >
          <MobileTab
            to="/"
            label="Book Slot"
            icon={<CalendarCheck className="h-5 w-5" />}
            end
          />
          <MobileTab to="/scores" label="Live" icon={<Radio className="h-5 w-5" />} />
          <MobileTab to="/matches" label="Matches" icon={<CalendarDays className="h-5 w-5" />} />
          <MobileTab to="/teams" label="Teams" icon={<Users className="h-5 w-5" />} />
        </nav>
      )}

      <QRCodeModal open={qrOpen} onClose={() => setQrOpen(false)} />
    </div>
  );
}

function NavItem({
  to,
  label,
  icon,
  end,
  accent = 'emerald',
}: {
  to: string;
  label: React.ReactNode;
  icon: React.ReactNode;
  end?: boolean;
  accent?: 'emerald' | 'amber';
}) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) => {
        const base =
          'inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-xs font-bold transition-colors lg:px-3';
        if (accent === 'amber') {
          return `${base} ${
            isActive
              ? 'bg-amber-400 text-black shadow-md'
              : 'border border-amber-300/35 bg-amber-400/15 text-amber-100 hover:bg-amber-400/25 hover:text-white'
          }`;
        }
        return `${base} ${
          isActive
            ? 'bg-emerald-400 text-black shadow-md'
            : 'text-slate-200 hover:bg-white/10 hover:text-white'
        }`;
      }}
    >
      {icon}
      {label}
    </NavLink>
  );
}

function MobileTab({
  to,
  label,
  icon,
  end,
}: {
  to: string;
  label: string;
  icon: React.ReactNode;
  end?: boolean;
}) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        `flex flex-col items-center gap-0.5 whitespace-nowrap rounded-xl px-1 py-1.5 text-[11px] font-bold transition-colors ${
          isActive ? 'text-amber-300' : 'text-slate-300'
        }`
      }
    >
      {icon}
      <span>{label}</span>
    </NavLink>
  );
}
