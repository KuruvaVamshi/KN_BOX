-- ============================================================================
-- KN BOX Cricket - Additive Booking Platform Migration
-- File: supabase/migrations/20261219_add_bookings.sql
--
-- SAFETY:
--   * Strictly ADDITIVE — does NOT modify, reset, or drop any scoring tables.
--   * Does NOT import Google Sheets rows or alter existing scorer auth policies.
--   * Apply first to LOCAL Supabase or a STAGING project and verify before prod.
--
-- After applying, grant booking staff access to an existing Supabase Auth user:
--   insert into public.booking_staff (user_id, role, display_name)
--   select id, 'owner', email from auth.users where email = 'ADMIN_EMAIL_HERE'
--   on conflict (user_id) do nothing;
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. VENUE & CANONICAL SLOT DEFINITIONS (Non-PII configuration)
create table if not exists public.booking_turfs (
  id text primary key,
  name text not null,
  timezone text not null default 'Asia/Kolkata',
  address text not null default 'Beside Sangameshwara Temple, Alampur, TG',
  contact_phones text not null default '+91 9392454506, 7569521993',
  whatsapp_number text not null default '919392454506',
  day_price_inr integer not null check (day_price_inr > 0),
  night_price_inr integer not null check (night_price_inr > 0),
  advance_amount_inr integer not null check (advance_amount_inr >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.booking_slot_definitions (
  slot_id integer primary key check (slot_id >= 1 and slot_id <= 24),
  turf_id text not null references public.booking_turfs(id) on delete cascade,
  slot_label text not null,
  start_hour integer not null check (start_hour >= 0 and start_hour <= 23),
  end_hour integer not null check (end_hour >= 1 and end_hour <= 24 and end_hour > start_hour),
  price_inr integer not null check (price_inr > 0),
  is_active boolean not null default true,
  unique (turf_id, slot_label),
  unique (turf_id, start_hour)
);

-- Seed canonical venue & 16 hourly slots (copied from KN-BOX-Booking-main/lib/constants.ts)
insert into public.booking_turfs (
  id, name, timezone, day_price_inr, night_price_inr, advance_amount_inr
) values (
  'kn-box-alampur', 'KN BOX Cricket', 'Asia/Kolkata', 349, 400, 150
)
on conflict (id) do nothing;

insert into public.booking_slot_definitions (
  slot_id, turf_id, slot_label, start_hour, end_hour, price_inr
) values
  (1,  'kn-box-alampur', '7 AM - 8 AM',   7,  8,  349),
  (2,  'kn-box-alampur', '8 AM - 9 AM',   8,  9,  349),
  (3,  'kn-box-alampur', '9 AM - 10 AM',  9,  10, 349),
  (4,  'kn-box-alampur', '10 AM - 11 AM', 10, 11, 349),
  (5,  'kn-box-alampur', '11 AM - 12 PM', 11, 12, 349),
  (6,  'kn-box-alampur', '12 PM - 1 PM',  12, 13, 349),
  (7,  'kn-box-alampur', '1 PM - 2 PM',   13, 14, 349),
  (8,  'kn-box-alampur', '2 PM - 3 PM',   14, 15, 349),
  (9,  'kn-box-alampur', '3 PM - 4 PM',   15, 16, 349),
  (10, 'kn-box-alampur', '4 PM - 5 PM',   16, 17, 349),
  (11, 'kn-box-alampur', '5 PM - 6 PM',   17, 18, 349),
  (12, 'kn-box-alampur', '6 PM - 7 PM',   18, 19, 349),
  (13, 'kn-box-alampur', '7 PM - 8 PM',   19, 20, 400),
  (14, 'kn-box-alampur', '8 PM - 9 PM',   20, 21, 400),
  (15, 'kn-box-alampur', '9 PM - 10 PM',  21, 22, 400),
  (16, 'kn-box-alampur', '10 PM - 11 PM', 22, 23, 400)
on conflict (slot_id) do nothing;

-- 2. BOOKING STAFF AUTHORIZATION TABLE (Separate from scorer permissions)
create table if not exists public.booking_staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'booking_admin' check (role in ('booking_admin', 'owner')),
  display_name text,
  created_at timestamptz not null default now()
);

-- 3. BOOKINGS & BOOKING SLOTS (ATOMIC CONCURRENCY SHIELD)
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  turf_id text not null references public.booking_turfs(id) on delete restrict,
  booking_date date not null,
  customer_name text not null check (char_length(trim(customer_name)) between 2 and 80),
  customer_phone text not null check (customer_phone ~ '^[0-9]{10}$'),
  source text not null check (source in ('guest_web', 'staff_phone', 'staff_walkin')),
  status text not null check (status in ('pending', 'confirmed', 'cancelled')),
  payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'advance_received', 'paid_offline')),
  payment_method text not null default 'offline'
    check (payment_method in ('offline', 'cash', 'upi_manual', 'pending_manual')),
  payment_reference text check (payment_reference is null or char_length(payment_reference) <= 64),
  notes text check (notes is null or char_length(notes) <= 300),
  total_amount_inr integer not null check (total_amount_inr > 0),
  advance_amount_inr integer not null default 0 check (advance_amount_inr >= 0),
  client_request_id uuid not null unique,
  created_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  cancelled_by uuid references auth.users(id) on delete set null,
  cancelled_at timestamptz,
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.booking_slots (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  turf_id text not null references public.booking_turfs(id) on delete restrict,
  booking_date date not null,
  slot_id integer not null references public.booking_slot_definitions(slot_id) on delete restrict,
  slot_label text not null,
  price_inr integer not null check (price_inr > 0),
  slot_status text not null check (slot_status in ('pending', 'confirmed', 'cancelled')),
  created_at timestamptz not null default now(),
  unique (booking_id, slot_id)
);

-- DB-level guarantee: same turf + venue date + slot can have ONLY ONE active booking.
-- Pending and confirmed block the slot; cancelled releases it immediately.
create unique index if not exists idx_booking_slots_one_active
  on public.booking_slots (turf_id, booking_date, slot_id)
  where slot_status in ('pending', 'confirmed');

create index if not exists idx_bookings_turf_date_status
  on public.bookings (turf_id, booking_date, status);

create index if not exists idx_booking_slots_booking_id
  on public.booking_slots (booking_id);

-- 4. ROW LEVEL SECURITY (LEAST PRIVILEGE)
alter table public.booking_turfs enable row level security;
alter table public.booking_slot_definitions enable row level security;
alter table public.booking_staff enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_slots enable row level security;

-- Public read-only access ONLY to venue & slot pricing config
drop policy if exists "Public read booking_turfs" on public.booking_turfs;
create policy "Public read booking_turfs"
  on public.booking_turfs for select using (is_active = true);

drop policy if exists "Public read booking_slot_definitions" on public.booking_slot_definitions;
create policy "Public read booking_slot_definitions"
  on public.booking_slot_definitions for select using (is_active = true);

-- Staff can read only their own membership row
drop policy if exists "Staff read own booking_staff" on public.booking_staff;
create policy "Staff read own booking_staff"
  on public.booking_staff for select
  using (auth.uid() = user_id);

-- NO direct policies for anon or authenticated on bookings / booking_slots:
-- all reads/writes go through validated SECURITY DEFINER RPCs below.

revoke all on public.booking_turfs, public.booking_slot_definitions,
  public.booking_staff, public.bookings, public.booking_slots from public, anon, authenticated;

grant select on public.booking_turfs, public.booking_slot_definitions to anon, authenticated;
grant select on public.booking_staff to authenticated;

-- 5. AUTHORIZATION HELPER
create or replace function public.is_booking_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.booking_staff
    where user_id = auth.uid()
  );
$$;

revoke all on function public.is_booking_staff() from public, anon;
grant execute on function public.is_booking_staff() to authenticated;

-- 6. PUBLIC AVAILABILITY RPC (ZERO PII EXPOSED)
create or replace function public.get_public_slot_availability(
  p_turf_id text default 'kn-box-alampur',
  p_booking_date date default null
)
returns table (
  slot_id integer,
  slot_label text,
  start_hour integer,
  end_hour integer,
  price_inr integer,
  status text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tz text;
  v_now_ist timestamp;
  v_today_ist date;
  v_current_hour_ist integer;
  v_target_date date;
begin
  select t.timezone into v_tz
  from public.booking_turfs t
  where t.id = p_turf_id and t.is_active = true;

  if v_tz is null then
    raise exception 'TURF_NOT_FOUND';
  end if;

  v_now_ist := now() at time zone v_tz;
  v_today_ist := v_now_ist::date;
  v_current_hour_ist := extract(hour from v_now_ist)::integer;
  v_target_date := coalesce(p_booking_date, v_today_ist);

  return query
  select
    d.slot_id,
    d.slot_label,
    d.start_hour,
    d.end_hour,
    d.price_inr,
    case
      when v_target_date < v_today_ist then 'past'
      when v_target_date = v_today_ist and d.start_hour <= v_current_hour_ist then 'past'
      when bs.slot_status = 'confirmed' then 'booked'
      when bs.slot_status = 'pending' then 'pending'
      else 'available'
    end as status
  from public.booking_slot_definitions d
  left join public.booking_slots bs
    on bs.turf_id = d.turf_id
   and bs.booking_date = v_target_date
   and bs.slot_id = d.slot_id
   and bs.slot_status in ('pending', 'confirmed')
  where d.turf_id = p_turf_id
    and d.is_active = true
  order by d.slot_id asc;
end;
$$;

revoke all on function public.get_public_slot_availability(text, date) from public;
grant execute on function public.get_public_slot_availability(text, date) to anon, authenticated;

-- 7. INTERNAL ATOMIC RESERVATION HELPER (shared by guest & staff RPCs)
-- Not granted to anon or authenticated directly.
create or replace function public._create_booking_tx(
  p_turf_id text,
  p_booking_date date,
  p_slot_ids integer[],
  p_customer_name text,
  p_customer_phone text,
  p_client_request_id uuid,
  p_source text,
  p_initial_status text,
  p_payment_status text,
  p_payment_method text,
  p_payment_reference text,
  p_notes text,
  p_max_days_ahead integer,
  p_actor_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_turf public.booking_turfs%rowtype;
  v_existing public.bookings%rowtype;
  v_now_ist timestamp;
  v_today_ist date;
  v_current_hour_ist integer;
  v_clean_name text;
  v_clean_phone text;
  v_clean_ref text;
  v_clean_notes text;
  v_unique_slot_ids integer[];
  v_valid_count integer;
  v_past_count integer;
  v_total_inr integer;
  v_advance_inr integer;
  v_booking_id uuid;
  v_conflicting integer[];
  v_slot_labels text[];
begin
  if p_client_request_id is null then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'Request ID is required.');
  end if;

  -- Idempotency check (safe retry without duplicate booking)
  select * into v_existing
  from public.bookings
  where client_request_id = p_client_request_id;

  if found then
    select coalesce(array_agg(bs.slot_label order by bs.slot_id), array[]::text[])
      into v_slot_labels
    from public.booking_slots bs
    where bs.booking_id = v_existing.id;

    return jsonb_build_object(
      'ok', true,
      'code', 'SAVED',
      'idempotent', true,
      'booking', jsonb_build_object(
        'id', v_existing.id,
        'booking_date', v_existing.booking_date,
        'status', v_existing.status,
        'source', v_existing.source,
        'total_amount_inr', v_existing.total_amount_inr,
        'advance_amount_inr', v_existing.advance_amount_inr,
        'slot_labels', v_slot_labels
      )
    );
  end if;

  select * into v_turf
  from public.booking_turfs
  where id = p_turf_id and is_active = true;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'Venue not found.');
  end if;

  v_now_ist := now() at time zone v_turf.timezone;
  v_today_ist := v_now_ist::date;
  v_current_hour_ist := extract(hour from v_now_ist)::integer;

  v_clean_name := trim(coalesce(p_customer_name, ''));
  v_clean_phone := trim(coalesce(p_customer_phone, ''));
  v_clean_ref := nullif(trim(coalesce(p_payment_reference, '')), '');
  v_clean_notes := nullif(trim(coalesce(p_notes, '')), '');

  if char_length(v_clean_name) < 2 or char_length(v_clean_name) > 80 then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'Enter a valid name (2-80 characters).');
  end if;

  if v_clean_phone !~ '^[0-9]{10}$' then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'Enter a valid 10-digit mobile number.');
  end if;

  if v_clean_ref is not null and char_length(v_clean_ref) > 64 then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'Payment reference must be 64 characters or fewer.');
  end if;

  if v_clean_notes is not null and char_length(v_clean_notes) > 300 then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'Notes must be 300 characters or fewer.');
  end if;

  if p_booking_date is null or p_booking_date < v_today_ist then
    return jsonb_build_object('ok', false, 'code', 'INVALID_DATE', 'message', 'Cannot book a past date.');
  end if;

  if p_booking_date > (v_today_ist + p_max_days_ahead) then
    return jsonb_build_object(
      'ok', false,
      'code', 'INVALID_DATE',
      'message', format('Bookings are allowed up to %s days ahead.', p_max_days_ahead)
    );
  end if;

  if p_slot_ids is null or array_length(p_slot_ids, 1) is null then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'Select at least one slot.');
  end if;

  select array_agg(distinct s order by s)
    into v_unique_slot_ids
  from unnest(p_slot_ids) as s
  where s is not null;

  if v_unique_slot_ids is null or array_length(v_unique_slot_ids, 1) = 0 then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'Select at least one valid slot.');
  end if;

  -- Verify all requested slot IDs exist and are active
  select count(*), coalesce(sum(d.price_inr), 0), array_agg(d.slot_label order by d.slot_id)
    into v_valid_count, v_total_inr, v_slot_labels
  from public.booking_slot_definitions d
  where d.turf_id = p_turf_id
    and d.is_active = true
    and d.slot_id = any(v_unique_slot_ids);

  if v_valid_count <> array_length(v_unique_slot_ids, 1) then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'One or more selected slots do not exist.');
  end if;

  -- Check past slots for today in Asia/Kolkata
  if p_booking_date = v_today_ist then
    select count(*) into v_past_count
    from public.booking_slot_definitions d
    where d.turf_id = p_turf_id
      and d.slot_id = any(v_unique_slot_ids)
      and d.start_hour <= v_current_hour_ist;

    if v_past_count > 0 then
      return jsonb_build_object(
        'ok', false,
        'code', 'PAST_SLOT',
        'message', 'One or more selected slots have already started or passed.'
      );
    end if;
  end if;

  v_advance_inr := v_turf.advance_amount_inr * v_valid_count;

  -- Atomic insert: implicit subtransaction rolls back booking + ALL slots on unique_violation
  begin
    insert into public.bookings (
      turf_id,
      booking_date,
      customer_name,
      customer_phone,
      source,
      status,
      payment_status,
      payment_method,
      payment_reference,
      notes,
      total_amount_inr,
      advance_amount_inr,
      client_request_id,
      created_by,
      approved_by,
      approved_at
    ) values (
      p_turf_id,
      p_booking_date,
      v_clean_name,
      v_clean_phone,
      p_source,
      p_initial_status,
      p_payment_status,
      p_payment_method,
      v_clean_ref,
      v_clean_notes,
      v_total_inr,
      v_advance_inr,
      p_client_request_id,
      p_actor_id,
      case when p_initial_status = 'confirmed' then p_actor_id else null end,
      case when p_initial_status = 'confirmed' then now() else null end
    )
    returning id into v_booking_id;

    insert into public.booking_slots (
      booking_id,
      turf_id,
      booking_date,
      slot_id,
      slot_label,
      price_inr,
      slot_status
    )
    select
      v_booking_id,
      p_turf_id,
      p_booking_date,
      d.slot_id,
      d.slot_label,
      d.price_inr,
      p_initial_status
    from public.booking_slot_definitions d
    where d.turf_id = p_turf_id
      and d.slot_id = any(v_unique_slot_ids)
    order by d.slot_id asc;

    return jsonb_build_object(
      'ok', true,
      'code', 'SAVED',
      'idempotent', false,
      'booking', jsonb_build_object(
        'id', v_booking_id,
        'booking_date', p_booking_date,
        'status', p_initial_status,
        'source', p_source,
        'total_amount_inr', v_total_inr,
        'advance_amount_inr', v_advance_inr,
        'slot_labels', v_slot_labels
      )
    );
  exception
    when unique_violation then
      -- Handle simultaneous duplicate retry with the exact same client_request_id
      select * into v_existing
      from public.bookings
      where client_request_id = p_client_request_id;

      if found then
        select coalesce(array_agg(bs.slot_label order by bs.slot_id), array[]::text[])
          into v_slot_labels
        from public.booking_slots bs
        where bs.booking_id = v_existing.id;

        return jsonb_build_object(
          'ok', true,
          'code', 'SAVED',
          'idempotent', true,
          'booking', jsonb_build_object(
            'id', v_existing.id,
            'booking_date', v_existing.booking_date,
            'status', v_existing.status,
            'source', v_existing.source,
            'total_amount_inr', v_existing.total_amount_inr,
            'advance_amount_inr', v_existing.advance_amount_inr,
            'slot_labels', v_slot_labels
          )
        );
      end if;

      select coalesce(array_agg(bs.slot_id order by bs.slot_id), array[]::integer[])
        into v_conflicting
      from public.booking_slots bs
      where bs.turf_id = p_turf_id
        and bs.booking_date = p_booking_date
        and bs.slot_id = any(v_unique_slot_ids)
        and bs.slot_status in ('pending', 'confirmed');

      return jsonb_build_object(
        'ok', false,
        'code', 'SLOT_TAKEN',
        'message', 'One or more selected slots are no longer available. Nothing was saved.',
        'conflicting_slot_ids', v_conflicting
      );
  end;
end;
$$;

revoke all on function public._create_booking_tx(
  text, date, integer[], text, text, uuid, text, text, text, text, text, text, integer, uuid
) from public, anon, authenticated;

-- 8. GUEST BOOKING REQUEST RPC (NO LOGIN, ALWAYS PENDING, OFFLINE PAYMENT)
create or replace function public.create_booking_request(
  p_turf_id text default 'kn-box-alampur',
  p_booking_date date default null,
  p_slot_ids integer[] default null,
  p_customer_name text default null,
  p_customer_phone text default null,
  p_client_request_id uuid default null,
  p_notes text default null,
  p_payment_reference text default null
)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select public._create_booking_tx(
    p_turf_id,
    p_booking_date,
    p_slot_ids,
    p_customer_name,
    p_customer_phone,
    p_client_request_id,
    'guest_web',
    'pending',
    'unpaid',
    'offline',
    p_payment_reference,
    p_notes,
    30,
    null
  );
$$;

revoke all on function public.create_booking_request(
  text, date, integer[], text, text, uuid, text, text
) from public;
grant execute on function public.create_booking_request(
  text, date, integer[], text, text, uuid, text, text
) to anon, authenticated;

-- 9. STAFF ACCESS CHECK RPC
create or replace function public.staff_check_access()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_row public.booking_staff%rowtype;
begin
  if auth.uid() is null then
    return jsonb_build_object('is_staff', false, 'role', null);
  end if;

  select * into v_row
  from public.booking_staff
  where user_id = auth.uid();

  if not found then
    return jsonb_build_object('is_staff', false, 'role', null);
  end if;

  return jsonb_build_object('is_staff', true, 'role', v_row.role);
end;
$$;

revoke all on function public.staff_check_access() from public, anon;
grant execute on function public.staff_check_access() to authenticated;

-- 10. STAFF CREATE BOOKING RPC (PHONE / WALK-IN — SAME CONFLICT RULE)
create or replace function public.staff_create_booking(
  p_turf_id text default 'kn-box-alampur',
  p_booking_date date default null,
  p_slot_ids integer[] default null,
  p_customer_name text default null,
  p_customer_phone text default null,
  p_client_request_id uuid default null,
  p_source text default 'staff_walkin',
  p_initial_status text default 'confirmed',
  p_payment_status text default 'unpaid',
  p_payment_method text default 'cash',
  p_payment_reference text default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_booking_staff() then
    return jsonb_build_object('ok', false, 'code', 'UNAUTHORIZED', 'message', 'Booking staff access required.');
  end if;

  if p_source not in ('staff_phone', 'staff_walkin') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'Invalid staff booking source.');
  end if;

  if p_initial_status not in ('pending', 'confirmed') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'Initial status must be pending or confirmed.');
  end if;

  if p_payment_status not in ('unpaid', 'advance_received', 'paid_offline') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'Invalid payment status.');
  end if;

  if p_payment_method not in ('offline', 'cash', 'upi_manual', 'pending_manual') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'Invalid payment method.');
  end if;

  return public._create_booking_tx(
    p_turf_id,
    p_booking_date,
    p_slot_ids,
    p_customer_name,
    p_customer_phone,
    p_client_request_id,
    p_source,
    p_initial_status,
    p_payment_status,
    p_payment_method,
    p_payment_reference,
    p_notes,
    90,
    auth.uid()
  );
end;
$$;

revoke all on function public.staff_create_booking(
  text, date, integer[], text, text, uuid, text, text, text, text, text, text
) from public, anon;
grant execute on function public.staff_create_booking(
  text, date, integer[], text, text, uuid, text, text, text, text, text, text
) to authenticated;

-- 11. STAFF UPDATE STATUS RPC (APPROVE / CANCEL / PAYMENT)
create or replace function public.staff_update_booking_status(
  p_booking_id uuid,
  p_new_status text,
  p_payment_status text default null,
  p_payment_method text default null,
  p_cancel_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.bookings%rowtype;
  v_clean_reason text;
begin
  if not public.is_booking_staff() then
    return jsonb_build_object('ok', false, 'code', 'UNAUTHORIZED', 'message', 'Booking staff access required.');
  end if;

  if p_new_status not in ('pending', 'confirmed', 'cancelled') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'Invalid booking status.');
  end if;

  if p_payment_status is not null and p_payment_status not in ('unpaid', 'advance_received', 'paid_offline') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'Invalid payment status.');
  end if;

  if p_payment_method is not null and p_payment_method not in ('offline', 'cash', 'upi_manual', 'pending_manual') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'Invalid payment method.');
  end if;

  select * into v_booking
  from public.bookings
  where id = p_booking_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Booking not found.');
  end if;

  v_clean_reason := nullif(trim(coalesce(p_cancel_reason, '')), '');

  if v_clean_reason is not null and char_length(v_clean_reason) > 200 then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'Cancel reason must be 200 characters or fewer.');
  end if;

  begin
    update public.booking_slots
    set slot_status = p_new_status
    where booking_id = p_booking_id;

    update public.bookings
    set
      status = p_new_status,
      payment_status = coalesce(p_payment_status, payment_status),
      payment_method = coalesce(p_payment_method, payment_method),
      approved_by = case when p_new_status = 'confirmed' then auth.uid() else approved_by end,
      approved_at = case when p_new_status = 'confirmed' then now() else approved_at end,
      cancelled_by = case when p_new_status = 'cancelled' then auth.uid() else null end,
      cancelled_at = case when p_new_status = 'cancelled' then now() else null end,
      cancel_reason = case when p_new_status = 'cancelled' then v_clean_reason else null end,
      updated_at = now()
    where id = p_booking_id;

    return jsonb_build_object(
      'ok', true,
      'code', 'UPDATED',
      'booking_id', p_booking_id,
      'status', p_new_status
    );
  exception
    when unique_violation then
      return jsonb_build_object(
        'ok', false,
        'code', 'SLOT_TAKEN',
        'message', 'Cannot restore booking because one or more of its slots were taken by another booking.'
      );
  end;
end;
$$;

revoke all on function public.staff_update_booking_status(
  uuid, text, text, text, text
) from public, anon;
grant execute on function public.staff_update_booking_status(
  uuid, text, text, text, text
) to authenticated;

-- 12. STAFF LIST BOOKINGS RPC (PII ACCESS STRICTLY GATED BY is_booking_staff)
create or replace function public.staff_list_bookings(
  p_turf_id text default 'kn-box-alampur',
  p_from_date date default null,
  p_to_date date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_booking_staff() then
    raise exception 'UNAUTHORIZED';
  end if;

  return coalesce(
    (
      select jsonb_agg(row_json order by booking_date desc, created_at desc)
      from (
        select
          b.booking_date,
          b.created_at,
          jsonb_build_object(
            'id', b.id,
            'turf_id', b.turf_id,
            'booking_date', b.booking_date,
            'customer_name', b.customer_name,
            'customer_phone', b.customer_phone,
            'source', b.source,
            'status', b.status,
            'payment_status', b.payment_status,
            'payment_method', b.payment_method,
            'payment_reference', b.payment_reference,
            'notes', b.notes,
            'total_amount_inr', b.total_amount_inr,
            'advance_amount_inr', b.advance_amount_inr,
            'approved_at', b.approved_at,
            'cancelled_at', b.cancelled_at,
            'cancel_reason', b.cancel_reason,
            'created_at', b.created_at,
            'updated_at', b.updated_at,
            'slot_ids', coalesce(
              (select jsonb_agg(bs.slot_id order by bs.slot_id)
               from public.booking_slots bs where bs.booking_id = b.id),
              '[]'::jsonb
            ),
            'slot_labels', coalesce(
              (select jsonb_agg(bs.slot_label order by bs.slot_id)
               from public.booking_slots bs where bs.booking_id = b.id),
              '[]'::jsonb
            )
          ) as row_json
        from public.bookings b
        where b.turf_id = p_turf_id
          and (p_from_date is null or b.booking_date >= p_from_date)
          and (p_to_date is null or b.booking_date <= p_to_date)
      ) sub
    ),
    '[]'::jsonb
  );
end;
$$;

revoke all on function public.staff_list_bookings(text, date, date) from public, anon;
grant execute on function public.staff_list_bookings(text, date, date) to authenticated;
