-- ============================================================================
-- KN BOX Cricket - Booking Migration Verification Script (LOCAL/STAGING ONLY)
-- DO NOT run on production! Run against a staging Supabase project or local DB.
-- ============================================================================

-- 1. Confirm tables & partial unique index exist
select tablename from pg_tables
where schemaname = 'public'
  and tablename in ('booking_turfs', 'booking_slot_definitions', 'booking_staff', 'bookings', 'booking_slots')
order by tablename;

select indexname, indexdef from pg_indexes
where schemaname = 'public' and indexname = 'idx_booking_slots_one_active';

-- 2. Confirm 16 hourly slots seeded with correct Day (349) & Night Lights (400) pricing
select count(*) as slot_count,
       sum(case when slot_id <= 12 and price_inr = 349 then 1 else 0 end) as day_slots_ok,
       sum(case when slot_id >= 13 and price_inr = 400 then 1 else 0 end) as night_slots_ok
from public.booking_slot_definitions;

-- 3. Verify anon cannot read PII tables directly (must return error 42501 when run as anon role)
-- set local role anon;
-- select * from public.bookings limit 1;
-- select * from public.booking_slots limit 1;
-- reset role;

-- 4. Verify public availability RPC returns ONLY non-PII columns
select * from public.get_public_slot_availability('kn-box-alampur', (now() at time zone 'Asia/Kolkata')::date + 1);

-- 5. Verify atomic conflict + multi-slot rollback (wrapped in rollback so zero test data persists)
begin;
  select public.create_booking_request(
    'kn-box-alampur',
    (now() at time zone 'Asia/Kolkata')::date + 2,
    array[12, 13],
    'Test Guest One',
    '9876543210',
    gen_random_uuid(),
    'Staging smoke test',
    null
  ) as first_booking;

  -- Multi-slot overlapping slot 13 must fail with SLOT_TAKEN and NOT reserve slot 14
  select public.create_booking_request(
    'kn-box-alampur',
    (now() at time zone 'Asia/Kolkata')::date + 2,
    array[13, 14],
    'Test Guest Two',
    '9876543211',
    gen_random_uuid(),
    'Should roll back completely',
    null
  ) as conflicting_multi_slot;

  -- Confirm slot 14 stayed available
  select slot_id, status
  from public.get_public_slot_availability('kn-box-alampur', (now() at time zone 'Asia/Kolkata')::date + 2)
  where slot_id in (12, 13, 14);
rollback;
