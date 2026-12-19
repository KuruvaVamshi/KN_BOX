import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  CalendarDays,
  CheckCircle2,
  Clock,
  IndianRupee,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Wallet,
} from 'lucide-react';
import {
  formatVenueDateDisplay,
  getVenueTodayDateStr,
} from '../../lib/bookingTime';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  checkBookingStaffAccess,
  fetchStaffBookings,
  resetDemoBookings,
  staffUpdateBookingStatus,
} from '../../services/bookingStore';
import type { BookingRecord, StaffAccess } from '../../types/booking';
import {
  alertError,
  confirmAction,
  toastSuccess,
} from '../../utils/sweetAlert';
import { StaffBookingModal } from '../../components/booking/StaffBookingModal';

type AdminBookingTab = 'pending' | 'upcoming' | 'confirmed' | 'cancelled' | 'all';

export function AdminBookingsPage() {
  const [access, setAccess] = useState<StaffAccess | null>(null);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<AdminBookingTab>('pending');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const staff = await checkBookingStaffAccess();
      setAccess(staff);
      if (!staff.isStaff) {
        setBookings([]);
        return;
      }
      const list = await fetchStaffBookings();
      setBookings(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load bookings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const todayIst = getVenueTodayDateStr();

  const stats = useMemo(() => {
    const confirmed = bookings.filter((b) => b.status === 'confirmed');
    const pending = bookings.filter((b) => b.status === 'pending');
    const confirmedHours = confirmed.reduce((sum, b) => sum + b.slotIds.length, 0);
    const confirmedRevenue = confirmed.reduce(
      (sum, b) => sum + b.totalAmountInr,
      0
    );
    return {
      confirmedCount: confirmed.length,
      confirmedHours,
      pendingCount: pending.length,
      confirmedRevenue,
    };
  }, [bookings]);

  const filteredBookings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bookings.filter((b) => {
      if (tab === 'pending' && b.status !== 'pending') return false;
      if (tab === 'confirmed' && b.status !== 'confirmed') return false;
      if (tab === 'cancelled' && b.status !== 'cancelled') return false;
      if (
        tab === 'upcoming' &&
        (b.bookingDate < todayIst || b.status === 'cancelled')
      ) {
        return false;
      }
      if (!q) return true;
      return (
        b.customerName.toLowerCase().includes(q) ||
        b.customerPhone.includes(q) ||
        b.bookingDate.includes(q) ||
        b.slotLabels.join(' ').toLowerCase().includes(q)
      );
    });
  }, [bookings, tab, search, todayIst]);

  const handleApprove = async (b: BookingRecord) => {
    const ok = await confirmAction({
      title: `Approve booking for ${b.customerName}?`,
      text: `${b.slotLabels.join(', ')} on ${formatVenueDateDisplay(b.bookingDate)} (₹${b.totalAmountInr}).`,
      confirmText: 'Approve Booking',
    });
    if (!ok) return;
    setActingId(b.id);
    try {
      const res = await staffUpdateBookingStatus({
        bookingId: b.id,
        newStatus: 'confirmed',
      });
      if (!res.ok) {
        await alertError('Could Not Approve', res.message || 'Update failed.');
        return;
      }
      toastSuccess('Booking confirmed!');
      await loadAll();
    } finally {
      setActingId(null);
    }
  };

  const handleMarkPaidOffline = async (b: BookingRecord) => {
    const ok = await confirmAction({
      title: 'Mark Paid Offline?',
      text: `Confirm ₹${b.totalAmountInr} received offline from ${b.customerName}.`,
      confirmText: 'Mark Paid',
    });
    if (!ok) return;
    setActingId(b.id);
    try {
      const res = await staffUpdateBookingStatus({
        bookingId: b.id,
        newStatus: b.status,
        paymentStatus: 'paid_offline',
        paymentMethod: b.paymentMethod === 'offline' ? 'cash' : b.paymentMethod,
      });
      if (!res.ok) {
        await alertError('Update Failed', res.message || 'Could not update payment.');
        return;
      }
      toastSuccess('Payment marked paid offline');
      await loadAll();
    } finally {
      setActingId(null);
    }
  };

  const handleCancel = async (b: BookingRecord) => {
    const ok = await confirmAction({
      title: `Cancel ${b.customerName}'s booking?`,
      text: `This releases ${b.slotLabels.join(', ')} on ${formatVenueDateDisplay(b.bookingDate)} so others can book them immediately.`,
      confirmText: 'Cancel & Release Slots',
      danger: true,
    });
    if (!ok) return;
    setActingId(b.id);
    try {
      const res = await staffUpdateBookingStatus({
        bookingId: b.id,
        newStatus: 'cancelled',
        cancelReason: 'Cancelled by staff',
      });
      if (!res.ok) {
        await alertError('Could Not Cancel', res.message || 'Update failed.');
        return;
      }
      toastSuccess('Booking cancelled & slots released');
      await loadAll();
    } finally {
      setActingId(null);
    }
  };

  if (loading && access === null) {
    return (
      <div className="h-48 rounded-2xl border border-white/10 bg-[#0E1813] animate-pulse" />
    );
  }

  if (access && !access.isStaff) {
    return (
      <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-6 text-center space-y-3">
        <ShieldAlert className="mx-auto h-10 w-10 text-amber-300" />
        <h1 className="font-display text-xl font-extrabold text-white">
          Booking Admin Access Not Assigned
        </h1>
        <p className="mx-auto max-w-md text-xs text-amber-100 leading-relaxed">
          Your account can still manage tournament scores if authorized, but it is not yet listed in{' '}
          <code className="font-mono">public.booking_staff</code>. Customer phone numbers and booking
          approvals are strictly restricted on the database server.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">
            Booking Admin
          </h1>
          <p className="text-xs text-slate-400">
            Manage guest requests, walk-ins, phone reservations, and offline payments.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isSupabaseConfigured && (
            <button
              type="button"
              onClick={async () => {
                const ok = await confirmAction({
                  title: 'Reset Demo Bookings?',
                  text: 'Restore dummy sample bookings for local testing.',
                  confirmText: 'Reset',
                  danger: true,
                });
                if (ok) {
                  resetDemoBookings();
                  await loadAll();
                  toastSuccess('Demo bookings reset');
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/20"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset Demo
            </button>
          )}
          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-black tap-feedback hover:bg-emerald-400"
          >
            <Plus className="h-4 w-4" /> Walk-in / Phone Booking
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Stats */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-amber-500/25 bg-[#0E1813] p-4 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300">
            <Clock className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Pending Approvals
            </div>
            <div className="font-display text-2xl font-black text-amber-300 tabular-nums">
              {stats.pendingCount}
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-emerald-500/25 bg-[#0E1813] p-4 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Confirmed Hours
            </div>
            <div className="font-display text-2xl font-black text-white tabular-nums">
              {stats.confirmedHours}
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-sky-500/25 bg-[#0E1813] p-4 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300">
            <IndianRupee className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Confirmed Total
            </div>
            <div className="font-display text-2xl font-black text-emerald-300 tabular-nums">
              ₹{stats.confirmedRevenue.toLocaleString('en-IN')}
            </div>
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {(
            [
              ['pending', `Pending (${stats.pendingCount})`],
              ['upcoming', 'Today & Upcoming'],
              ['confirmed', `Confirmed (${stats.confirmedCount})`],
              ['cancelled', 'Cancelled'],
              ['all', `All (${bookings.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold ${
                tab === key
                  ? 'border-emerald-400 bg-emerald-500 text-black'
                  : 'border-white/10 bg-[#0E1813] text-slate-300 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, phone, date..."
            className="w-full rounded-xl border border-white/10 bg-[#0E1813] pl-8 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
          />
        </div>
      </div>

      {/* Bookings List */}
      {filteredBookings.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#0E1813] p-8 text-center text-xs text-slate-400">
          No bookings match this filter.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredBookings.map((b) => {
            const busy = actingId === b.id;
            return (
              <div
                key={b.id}
                className="rounded-2xl border border-white/10 bg-[#0E1813] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-base font-bold text-white">
                        {b.customerName}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                          b.status === 'confirmed'
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                            : b.status === 'cancelled'
                              ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                              : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {b.status === 'pending' ? 'Pending Approval' : b.status}
                      </span>
                      <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                        {b.source === 'guest_web'
                          ? 'Guest Web'
                          : b.source === 'staff_phone'
                            ? 'Phone Booking'
                            : 'Walk-in'}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
                      <a
                        href={`tel:+91${b.customerPhone}`}
                        className="font-mono text-emerald-300 hover:underline"
                      >
                        {b.customerPhone}
                      </a>
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="h-3.5 w-3.5 text-slate-400" />
                        {formatVenueDateDisplay(b.bookingDate)}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">
                        Ref: {b.id.slice(0, 8).toUpperCase()}
                      </span>
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="font-mono text-lg font-extrabold text-amber-300 tabular-nums">
                      ₹{b.totalAmountInr}
                    </div>
                    <div className="text-[10px] uppercase tracking-wider text-slate-400">
                      {b.paymentStatus.replace('_', ' ')} · {b.paymentMethod.replace('_', ' ')}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-white/5 bg-[#070D0A]/70 px-3 py-2 text-xs">
                  <span className="font-bold text-white">
                    {b.slotLabels.join(', ')}
                  </span>
                  {b.paymentReference && (
                    <span className="ml-2 font-mono text-[11px] text-sky-300">
                      · Pay Ref: {b.paymentReference}
                    </span>
                  )}
                  {b.notes && (
                    <div className="mt-1 text-[11px] text-slate-400">{b.notes}</div>
                  )}
                  {b.cancelReason && (
                    <div className="mt-1 text-[11px] text-rose-300">
                      Cancel note: {b.cancelReason}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {b.status === 'pending' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleApprove(b)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-bold text-black hover:bg-emerald-400 disabled:opacity-50"
                    >
                      {busy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      Approve
                    </button>
                  )}

                  {b.status !== 'cancelled' && b.paymentStatus !== 'paid_offline' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleMarkPaidOffline(b)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/35 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
                    >
                      <Wallet className="h-3.5 w-3.5" />
                      Mark Paid Offline
                    </button>
                  )}

                  {b.status !== 'cancelled' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleCancel(b)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      Cancel (Release Slots)
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <StaffBookingModal
          onClose={() => setModalOpen(false)}
          onCreated={loadAll}
        />
      )}
    </div>
  );
}
