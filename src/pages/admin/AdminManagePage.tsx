import { useCallback, useEffect, useState } from 'react';
import {
  CalendarCheck,
  Crown,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Radio,
  RefreshCw,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useOutletContext } from 'react-router-dom';
import {
  createManagedAdmin,
  listManagedAdmins,
  removeManagedAdmin,
  updateManagedAdmin,
  type AdminPermissions,
  type ManagedAdmin,
} from '../../services/adminManagement';
import {
  alertError,
  alertWarning,
  confirmAction,
  toastSuccess,
} from '../../utils/sweetAlert';

interface AdminOutletContext {
  email: string;
  permissions: AdminPermissions;
}

export function AdminManagePage() {
  const ctx = useOutletContext<AdminOutletContext | null>();
  const isOwner = Boolean(ctx?.permissions?.isOwner);

  const [admins, setAdmins] = useState<ManagedAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [setupError, setSetupError] = useState<string | null>(null);

  // Create form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [canManageBookings, setCanManageBookings] = useState(true);
  const [canManageScores, setCanManageScores] = useState(true);
  const [creating, setCreating] = useState(false);

  // Row actions
  const [actingId, setActingId] = useState<string | null>(null);
  const [resetTarget, setResetTarget] = useState<ManagedAdmin | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [savingReset, setSavingReset] = useState(false);

  const loadAdmins = useCallback(async () => {
    if (!isOwner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setSetupError(null);
    const res = await listManagedAdmins();
    if (!res.ok) {
      setSetupError(res.message || 'Could not load admin accounts.');
      setAdmins([]);
    } else {
      setAdmins(res.data?.admins ?? []);
    }
    setLoading(false);
  }, [isOwner]);

  useEffect(() => {
    loadAdmins();
  }, [loadAdmins]);

  const applyPreset = (preset: 'booking' | 'score' | 'both') => {
    setCanManageBookings(preset === 'booking' || preset === 'both');
    setCanManageScores(preset === 'score' || preset === 'both');
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageBookings && !canManageScores) {
      await alertWarning(
        'Select Access',
        'Pick at least one role: Booking Admin and/or Live Score Admin.'
      );
      return;
    }
    if (password.length < 8) {
      await alertWarning(
        'Weak Password',
        'Password must be at least 8 characters long.'
      );
      return;
    }

    setCreating(true);
    try {
      const res = await createManagedAdmin({
        email: email.trim(),
        password,
        displayName: displayName.trim(),
        canManageBookings,
        canManageScores,
      });
      if (!res.ok) {
        if (
          res.code === 'FUNCTION_NOT_DEPLOYED' ||
          res.code === 'MIGRATION_REQUIRED'
        ) {
          setSetupError(res.message || null);
        }
        await alertError(
          'Could Not Add Admin',
          res.message || 'Admin account was not created.'
        );
        return;
      }

      toastSuccess(`Admin added for ${email.trim().toLowerCase()}`);
      setEmail('');
      setPassword('');
      setDisplayName('');
      await loadAdmins();
    } finally {
      setCreating(false);
    }
  };

  const handleTogglePermission = async (
    admin: ManagedAdmin,
    field: 'canManageBookings' | 'canManageScores'
  ) => {
    if (admin.isOwner) return;
    const nextBookings =
      field === 'canManageBookings'
        ? !admin.canManageBookings
        : admin.canManageBookings;
    const nextScores =
      field === 'canManageScores'
        ? !admin.canManageScores
        : admin.canManageScores;

    if (!nextBookings && !nextScores) {
      await alertWarning(
        'At Least One Role Required',
        'Use Remove Admin if you want to revoke all access for this account.'
      );
      return;
    }

    setActingId(admin.userId);
    try {
      const res = await updateManagedAdmin({
        userId: admin.userId,
        canManageBookings: nextBookings,
        canManageScores: nextScores,
      });
      if (!res.ok) {
        await alertError('Update Failed', res.message || 'Could not update role.');
        return;
      }
      toastSuccess('Admin permissions updated');
      await loadAdmins();
    } finally {
      setActingId(null);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (newPassword.length < 8) {
      await alertWarning(
        'Weak Password',
        'New password must be at least 8 characters long.'
      );
      return;
    }
    setSavingReset(true);
    try {
      const res = await updateManagedAdmin({
        userId: resetTarget.userId,
        password: newPassword,
      });
      if (!res.ok) {
        await alertError('Reset Failed', res.message || 'Could not update password.');
        return;
      }
      toastSuccess(`Password updated for ${resetTarget.email}`);
      setResetTarget(null);
      setNewPassword('');
    } finally {
      setSavingReset(false);
    }
  };

  const handleRemove = async (admin: ManagedAdmin) => {
    const ok = await confirmAction({
      title: `Remove ${admin.email}?`,
      text: 'This immediately revokes their Booking/Live Score access and deletes their login account.',
      confirmText: 'Remove Admin',
      danger: true,
    });
    if (!ok) return;
    setActingId(admin.userId);
    try {
      const res = await removeManagedAdmin(admin.userId);
      if (!res.ok) {
        await alertError('Remove Failed', res.message || 'Could not remove admin.');
        return;
      }
      toastSuccess('Admin removed');
      await loadAdmins();
    } finally {
      setActingId(null);
    }
  };

  if (!isOwner) {
    return (
      <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-6 text-center space-y-3">
        <ShieldAlert className="mx-auto h-10 w-10 text-amber-300" />
        <h1 className="font-display text-xl font-extrabold text-white">
          Owner Access Required
        </h1>
        <p className="mx-auto max-w-md text-xs text-amber-100 leading-relaxed">
          Only the turf owner (<code className="font-mono">role = owner</code> in{' '}
          <code className="font-mono">public.booking_staff</code>) can create, edit,
          or remove admin accounts.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">
            Manage Admins
          </h1>
          <p className="text-xs text-slate-400">
            Create email &amp; password logins for Booking Exception Admins and Live Score Admins.
          </p>
        </div>

        <button
          type="button"
          onClick={loadAdmins}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {setupError && (
        <div className="rounded-2xl border border-amber-400/45 bg-amber-500/15 p-4 text-xs text-amber-100 space-y-2">
          <div className="flex items-center gap-2 font-bold text-amber-200">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            Server Setup Required
          </div>
          <p className="leading-relaxed">{setupError}</p>
          <p className="text-[11px] text-amber-200/90">
            Required once in Supabase Dashboard: run{' '}
            <code className="font-mono">supabase/migrations/20261221_add_owner_admin_management.sql</code>{' '}
            in <strong>SQL Editor</strong> and deploy{' '}
            <code className="font-mono">supabase/functions/manage-admins/index.ts</code>{' '}
            under <strong>Edge Functions</strong> (name: <code className="font-mono">manage-admins</code>).
          </p>
        </div>
      )}

      {/* Add Admin Form */}
      <section className="rounded-2xl border border-white/10 bg-[#0E1813] p-5 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-400/35 bg-sky-500/15 text-sky-300">
              <UserPlus className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-extrabold text-white">
                Add New Admin
              </h2>
              <p className="text-[11px] text-slate-400">
                Created securely on Supabase Auth (no public signup enabled).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => applyPreset('booking')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                canManageBookings && !canManageScores
                  ? 'bg-amber-400 text-black'
                  : 'border border-white/10 bg-white/5 text-slate-300 hover:text-white'
              }`}
            >
              Booking Only
            </button>
            <button
              type="button"
              onClick={() => applyPreset('score')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                !canManageBookings && canManageScores
                  ? 'bg-emerald-400 text-black'
                  : 'border border-white/10 bg-white/5 text-slate-300 hover:text-white'
              }`}
            >
              Live Score Only
            </button>
            <button
              type="button"
              onClick={() => applyPreset('both')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                canManageBookings && canManageScores
                  ? 'bg-sky-400 text-black'
                  : 'border border-white/10 bg-white/5 text-slate-300 hover:text-white'
              }`}
            >
              Both Admins
            </button>
          </div>
        </div>

        <form onSubmit={handleCreate} className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Admin Email *
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="staff@example.com"
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#070D0A] px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Password * (min 8 chars)
              </label>
              <div className="relative mt-1">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Strong password"
                  className="w-full rounded-xl border border-white/10 bg-[#070D0A] pl-3 pr-10 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-white"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Name / Label (optional)
              </label>
              <input
                type="text"
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Evening Manager"
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#070D0A] px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <label
              className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition-colors ${
                canManageBookings
                  ? 'border-amber-400/50 bg-amber-500/10'
                  : 'border-white/10 bg-black/25'
              }`}
            >
              <input
                type="checkbox"
                checked={canManageBookings}
                onChange={(e) => setCanManageBookings(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-amber-400"
              />
              <div>
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-200">
                  <CalendarCheck className="h-3.5 w-3.5" />
                  Booking Approvals &amp; Exceptions
                </div>
                <p className="mt-0.5 text-[11px] text-slate-300">
                  Approve/cancel requests, add walk-in or phone bookings, and mark offline payments.
                </p>
              </div>
            </label>

            <label
              className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition-colors ${
                canManageScores
                  ? 'border-emerald-400/50 bg-emerald-500/10'
                  : 'border-white/10 bg-black/25'
              }`}
            >
              <input
                type="checkbox"
                checked={canManageScores}
                onChange={(e) => setCanManageScores(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-emerald-400"
              />
              <div>
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-200">
                  <Radio className="h-3.5 w-3.5" />
                  Live Score &amp; Tournament Admin
                </div>
                <p className="mt-0.5 text-[11px] text-slate-300">
                  Manage teams, players, matches, toss setup, and ball-by-ball live scoring.
                </p>
              </div>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[11px] text-slate-400">
              Passwords go straight to Supabase Auth over HTTPS and are never saved in tables or browser storage.
            </p>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-400 px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider text-black tap-feedback hover:bg-sky-300 disabled:opacity-60"
            >
              {creating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
              {creating ? 'Creating...' : 'Create Admin Login'}
            </button>
          </div>
        </form>
      </section>

      {/* Current Admins List */}
      <section className="rounded-2xl border border-white/10 bg-[#0E1813] p-5 shadow-xl space-y-3">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-emerald-300" />
          <h2 className="font-display text-base font-extrabold text-white">
            Current Admins ({admins.length})
          </h2>
        </div>

        {loading ? (
          <div className="h-24 rounded-xl border border-white/10 bg-black/25 animate-pulse" />
        ) : admins.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-xs text-slate-400">
            {setupError
              ? 'Complete the one-time Supabase setup above to load and manage admins.'
              : 'No admin accounts found yet.'}
          </div>
        ) : (
          <div className="space-y-2.5">
            {admins.map((admin) => {
              const busy = actingId === admin.userId;
              return (
                <div
                  key={admin.userId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/30 p-3.5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm text-white truncate">
                        {admin.displayName || admin.email}
                      </span>
                      {admin.isOwner && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/45 bg-amber-400/20 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-200">
                          <Crown className="h-3 w-3" /> Owner
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-mono text-slate-400 truncate">
                      {admin.email}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={admin.isOwner || busy}
                      onClick={() =>
                        handleTogglePermission(admin, 'canManageBookings')
                      }
                      title={
                        admin.isOwner
                          ? 'Owner always keeps Booking Admin access'
                          : 'Toggle Booking Admin access'
                      }
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors disabled:opacity-75 ${
                        admin.canManageBookings
                          ? 'border border-amber-400/45 bg-amber-400/20 text-amber-200'
                          : 'border border-white/10 bg-white/5 text-slate-400 hover:text-white'
                      }`}
                    >
                      <CalendarCheck className="h-3.5 w-3.5" />
                      Bookings {admin.canManageBookings ? 'ON' : 'OFF'}
                    </button>

                    <button
                      type="button"
                      disabled={admin.isOwner || busy}
                      onClick={() =>
                        handleTogglePermission(admin, 'canManageScores')
                      }
                      title={
                        admin.isOwner
                          ? 'Owner always keeps Live Score Admin access'
                          : 'Toggle Live Score Admin access'
                      }
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors disabled:opacity-75 ${
                        admin.canManageScores
                          ? 'border border-emerald-400/45 bg-emerald-400/20 text-emerald-200'
                          : 'border border-white/10 bg-white/5 text-slate-400 hover:text-white'
                      }`}
                    >
                      <Radio className="h-3.5 w-3.5" />
                      Scores {admin.canManageScores ? 'ON' : 'OFF'}
                    </button>

                    {!admin.isOwner && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setResetTarget(admin);
                            setNewPassword('');
                            setShowNewPassword(false);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-400/30 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-bold text-sky-200 hover:bg-sky-500/20 disabled:opacity-50"
                          title="Reset password"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          Password
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRemove(admin)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-bold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                          title="Remove admin"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Reset Password Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setResetTarget(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-sky-400/35 bg-[#0E1813] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-extrabold text-white">
                Reset Password
              </h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:text-white"
                aria-label="Close reset password modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-400 font-mono truncate">
              {resetTarget.email}
            </p>
            <form onSubmit={handleResetPassword} className="mt-4 space-y-3">
              <div className="relative">
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min 8 chars)"
                  className="w-full rounded-xl border border-white/10 bg-[#070D0A] pl-3 pr-10 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-white"
                  aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                >
                  {showNewPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              <button
                type="submit"
                disabled={savingReset}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-400 py-2.5 text-xs font-extrabold uppercase tracking-wider text-black hover:bg-sky-300 disabled:opacity-60"
              >
                {savingReset && <Loader2 className="h-4 w-4 animate-spin" />}
                Save New Password
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
