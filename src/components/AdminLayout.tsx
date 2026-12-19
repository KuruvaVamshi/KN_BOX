import { useEffect, useState } from 'react';
import {
  Link,
  NavLink,
  Navigate,
  Outlet,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import {
  CalendarCheck,
  CalendarDays,
  LogOut,
  QrCode,
  Radio,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  getSessionEmail,
  onAuthChange,
  signOutAdmin,
} from '../services/tournamentStore';
import { confirmAction, toastInfo } from '../utils/sweetAlert';
import { QRCodeModal } from './QRCodeModal';

export function AdminLayout() {
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  const [qrOpen, setQrOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    getSessionEmail().then(setEmail);
    return onAuthChange(setEmail);
  }, []);

  if (email === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#070D0A] text-sm text-slate-400">
        Checking admin session...
      </div>
    );
  }

  if (!email) {
    const returnTo = `${location.pathname}${location.search}`;
    const nextParam =
      returnTo && returnTo !== '/admin'
        ? `?next=${encodeURIComponent(returnTo)}`
        : '';
    return <Navigate to={`/admin/login${nextParam}`} replace />;
  }

  const handleLogout = async () => {
    const ok = await confirmAction({
      title: 'Log out of Admin?',
      text: 'You will need your admin password to score matches again.',
      confirmText: 'Log Out',
    });
    if (!ok) return;
    await signOutAdmin();
    toastInfo('Logged out');
    navigate('/admin/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-[#070D0A] text-[#F4FAF6] pb-10">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0B1410]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <div className="font-display text-sm font-extrabold text-white">
                KN Box Cricket Admin
              </div>
              <div className="text-[10px] text-slate-400 truncate max-w-[180px]">
                {email}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
            >
              <QrCode className="h-3.5 w-3.5 text-emerald-400" />
              <span className="hidden sm:inline">QR</span>
            </button>
            <Link
              to="/"
              className="inline-flex items-center gap-1 rounded-xl border border-amber-400/25 bg-amber-400/10 px-2.5 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-400/20"
              title="Open Public Slot Booking"
            >
              <CalendarCheck className="h-3.5 w-3.5 text-amber-300" />
              <span className="hidden sm:inline">Book a Slot</span>
            </Link>
            <Link
              to="/scores"
              className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
              title="Open Public Tournament Scores"
            >
              <Radio className="h-3.5 w-3.5 text-emerald-400" />
              <span className="hidden sm:inline">Tournament Scores</span>
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>

        <nav
          className="mx-auto flex max-w-4xl flex-wrap items-center gap-2 px-4 pb-2.5"
          aria-label="Admin navigation"
        >
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 hidden text-[10px] font-bold uppercase tracking-wider text-amber-300/80 sm:inline">
              Booking Admin
            </span>
            <NavLink
              to="/admin"
              end
              className={({ isActive }) =>
                `inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                  isActive
                    ? 'bg-amber-400 text-black'
                    : 'border border-amber-400/25 bg-amber-400/10 text-amber-100 hover:bg-amber-400/20 hover:text-white'
                }`
              }
            >
              <CalendarCheck className="h-3.5 w-3.5" />
              Booking Approvals
            </NavLink>
          </div>

          <span aria-hidden className="hidden h-5 w-px bg-white/15 sm:block" />

          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 hidden text-[10px] font-bold uppercase tracking-wider text-emerald-400/80 sm:inline">
              Score Admin
            </span>
            <NavLink
              to="/admin/matches"
              className={({ isActive }) =>
                `inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                  isActive
                    ? 'bg-emerald-500 text-black'
                    : 'border border-white/10 bg-white/5 text-slate-300 hover:text-white'
                }`
              }
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Matches & Scoring
            </NavLink>
            <NavLink
              to="/admin/teams"
              className={({ isActive }) =>
                `inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                  isActive
                    ? 'bg-emerald-500 text-black'
                    : 'border border-white/10 bg-white/5 text-slate-300 hover:text-white'
                }`
              }
            >
              <Users className="h-3.5 w-3.5" />
              Teams & Players
            </NavLink>
          </div>
        </nav>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-5">
        <Outlet />
      </main>

      <QRCodeModal open={qrOpen} onClose={() => setQrOpen(false)} />
    </div>
  );
}
