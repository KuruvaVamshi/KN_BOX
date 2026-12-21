-- ============================================================================
-- KN BOX Cricket - Owner-Managed Admin Permissions (Booking + Live Score)
-- File: supabase/migrations/20261221_add_owner_admin_management.sql
--
-- SAFETY:
--   * Strictly ADDITIVE for tables/data — keeps all matches, teams, players,
--     and bookings intact.
--   * Separates Booking Admin (public.booking_staff) and Live Score Admin
--     (public.score_staff) so a Booking-Only Admin cannot edit live scores,
--     and a Live-Score-Only Admin cannot view customer booking phone numbers.
--   * Auto-seeds existing booking_staff owners into public.score_staff so
--     the owner keeps full Live Score Admin access immediately.
-- ============================================================================

-- 1. LIVE SCORE STAFF TABLE (Mirrors public.booking_staff)
create table if not exists public.score_staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'score_admin' check (role in ('score_admin', 'owner')),
  display_name text,
  created_at timestamptz not null default now()
);

alter table public.score_staff enable row level security;

drop policy if exists "Staff read own score_staff" on public.score_staff;
create policy "Staff read own score_staff"
  on public.score_staff for select
  using (auth.uid() = user_id);

revoke all on public.score_staff from public, anon, authenticated;
grant select on public.score_staff to authenticated;
-- Explicit grants for Edge Functions using service_role when auto-grants are disabled
grant select, insert, update, delete on public.booking_staff, public.score_staff to service_role;

-- 2. SEED EXISTING OWNERS INTO score_staff (no loss of access!)
insert into public.score_staff (user_id, role, display_name)
select user_id, 'owner', display_name
from public.booking_staff
where role = 'owner'
on conflict (user_id) do update
  set role = 'owner';

-- 3. AUTHORIZATION HELPERS
create or replace function public.is_score_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.score_staff
    where user_id = auth.uid()
  );
$$;

revoke all on function public.is_score_staff() from public, anon;
grant execute on function public.is_score_staff() to authenticated;

create or replace function public.score_check_access()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row public.score_staff%rowtype;
begin
  if auth.uid() is null then
    return jsonb_build_object('is_staff', false, 'role', null);
  end if;

  select * into v_row
  from public.score_staff
  where user_id = auth.uid();

  if not found then
    return jsonb_build_object('is_staff', false, 'role', null);
  end if;

  return jsonb_build_object('is_staff', true, 'role', v_row.role);
end;
$$;

revoke all on function public.score_check_access() from public, anon;
grant execute on function public.score_check_access() to authenticated;

-- 4. ENFORCE LEAST PRIVILEGE ON LIVE SCORE TABLES & MEDIA STORAGE
--    Public SELECT policies remain untouched so spectators see live scores freely.
--    Only score_staff (score_admin or owner) can create/edit/delete tournament data.
drop policy if exists "Admin write teams" on public.teams;
create policy "Admin write teams" on public.teams for all
  using (public.is_score_staff()) with check (public.is_score_staff());

drop policy if exists "Admin write players" on public.players;
create policy "Admin write players" on public.players for all
  using (public.is_score_staff()) with check (public.is_score_staff());

drop policy if exists "Admin write matches" on public.matches;
create policy "Admin write matches" on public.matches for all
  using (public.is_score_staff()) with check (public.is_score_staff());

drop policy if exists "Admin write ball_events" on public.ball_events;
create policy "Admin write ball_events" on public.ball_events for all
  using (public.is_score_staff()) with check (public.is_score_staff());

drop policy if exists "Admin manage ball_undo_snapshots" on public.ball_undo_snapshots;
create policy "Admin manage ball_undo_snapshots" on public.ball_undo_snapshots for all
  using (public.is_score_staff()) with check (public.is_score_staff());

drop policy if exists "Admin upload tournament-media" on storage.objects;
create policy "Admin upload tournament-media"
  on storage.objects for insert
  with check (bucket_id = 'tournament-media' and public.is_score_staff());

drop policy if exists "Admin update tournament-media" on storage.objects;
create policy "Admin update tournament-media"
  on storage.objects for update
  using (bucket_id = 'tournament-media' and public.is_score_staff());

drop policy if exists "Admin delete tournament-media" on storage.objects;
create policy "Admin delete tournament-media"
  on storage.objects for delete
  using (bucket_id = 'tournament-media' and public.is_score_staff());

-- Quick check:
-- select u.email, bs.role as booking_role, ss.role as score_role
-- from auth.users u
-- left join public.booking_staff bs on bs.user_id = u.id
-- left join public.score_staff ss on ss.user_id = u.id;
