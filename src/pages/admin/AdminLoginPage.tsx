import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Lock, ShieldCheck } from 'lucide-react';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  DEMO_ADMIN_EMAIL,
  DEMO_ADMIN_PASS,
  getSessionEmail,
  signInAdmin,
} from '../../services/tournamentStore';
import { alertError, toastSuccess } from '../../utils/sweetAlert';

function getSafeNextPath(raw: string | null): string {
  if (!raw) return '/admin';
  const isAdminPath =
    raw === '/admin' || raw.startsWith('/admin/') || raw.startsWith('/admin?');
  if (!isAdminPath) return '/admin';
  if (raw.startsWith('//') || raw.includes('\\')) return '/admin';
  if (raw === '/admin/login' || raw.startsWith('/admin/login?')) return '/admin';
  return raw;
}

export function AdminLoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nextPath = getSafeNextPath(searchParams.get('next'));

  useEffect(() => {
    getSessionEmail().then((existing) => {
      if (existing) navigate(nextPath, { replace: true });
    });
  }, [navigate, nextPath]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await signInAdmin(email, password);
      toastSuccess('Signed in to KN Box Cricket Admin');
      navigate(nextPath, { replace: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login failed';
      setError(msg);
      alertError('Admin Login Failed', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#070D0A] px-4 py-10 text-[#F4FAF6]">
      <div className="mx-auto max-w-sm space-y-5">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Live Scoreboard
        </Link>

        <div className="rounded-2xl border border-white/10 bg-[#0E1813] p-6 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-extrabold text-white">
                Admin Login
              </h1>
              <p className="text-xs text-slate-400">
                KN Box Cricket Score & Booking Admin
              </p>
            </div>
          </div>

          {!isSupabaseConfigured && (
            <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              <div className="font-bold">Local Demo Mode Active</div>
              <div className="mt-1 font-mono text-[11px] text-amber-100">
                Email: {DEMO_ADMIN_EMAIL}
                <br />
                Pass: {DEMO_ADMIN_PASS}
              </div>
              <button
                type="button"
                onClick={() => {
                  setEmail(DEMO_ADMIN_EMAIL);
                  setPassword(DEMO_ADMIN_PASS);
                }}
                className="mt-2 rounded-lg bg-amber-400/20 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-400/30"
              >
                Fill Demo Credentials
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Admin Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="scorer@turfhunter.com"
                className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#070D0A] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Password
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#070D0A] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
              />
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-sm font-bold text-black tap-feedback hover:bg-emerald-400 disabled:opacity-60"
            >
              <ShieldCheck className="h-4 w-4" />
              {submitting ? 'Signing in...' : 'Sign In as Admin'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
