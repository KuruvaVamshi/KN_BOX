-- ============================================================================
-- KN BOX Cricket - Update Day/Night Lights Pricing & Active-Slot Lock Rule
-- File: supabase/migrations/20261221_update_prices_and_slot_lock.sql
--
-- Run this in Supabase SQL Editor if 20261219_add_bookings.sql was already applied:
--   * Day slots (7 AM - 7 PM, slot_id 1..12): ₹349 / hr
--   * Night lights slots (7 PM - 11 PM, slot_id 13..16): ₹400 / hr
--   * Locks any slot whose start hour has begun in Asia/Kolkata
--     (e.g., at 10:10 AM IST, "10 AM - 11 AM" is locked immediately).
--   * Leaves all existing bookings and scoring tables untouched.
-- ============================================================================

update public.booking_turfs
set
  day_price_inr = 349,
  night_price_inr = 400
where id = 'kn-box-alampur';

update public.booking_slot_definitions
set price_inr = case
  when slot_id <= 12 then 349
  else 400
end
where turf_id = 'kn-box-alampur';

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

  select count(*), coalesce(sum(d.price_inr), 0), array_agg(d.slot_label order by d.slot_id)
    into v_valid_count, v_total_inr, v_slot_labels
  from public.booking_slot_definitions d
  where d.turf_id = p_turf_id
    and d.is_active = true
    and d.slot_id = any(v_unique_slot_ids);

  if v_valid_count <> array_length(v_unique_slot_ids, 1) then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'message', 'One or more selected slots do not exist.');
  end if;

  -- Lock any slot whose start hour has begun in Asia/Kolkata (e.g., 10:10 locks 10 AM - 11 AM)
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
