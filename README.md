# KN Box Cricket — Live Scoreboard & Slot Booking

A unified, mobile-first web app combining **Live Tournament Scoring** and **Turf Slot Booking** in one **React + Vite + Tailwind CSS + Supabase + Cloudflare Pages** build and deployment.

## Routes
- Public: `/` (Book a Slot — default view; `/book` & `/slots` redirect here). Clicking **Tournament Live Scorecard** opens `/scores`, with `/matches`, `/matches/:id`, and `/teams`.
- Admin (Supabase Auth): `/admin/login`, `/admin` (Booking Approvals — first priority; `/admin/bookings` redirects here, gated by `public.booking_staff`), `/admin/matches` (Matches & Scoring), `/admin/teams`, `/admin/score/:id` (gated by `public.score_staff`), `/admin/admins` (Owner-only Manage Admins)

## Local Development (Isolated Demo Mode — Never Touches Production `.env`)

```bash
npm install
npm run dev:demo
```

`npm run dev:demo` loads `.env.demo` (`VITE_LOCAL_DEMO_MODE=true`), running public booking and scoreboard reads in browser `localStorage` + cross-tab `BroadcastChannel` with dummy seed records.
- **Admin Login:** Uses **only** your real Supabase Auth email and password (no test/demo admin login is enabled). Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local` (with `VITE_LOCAL_DEMO_MODE=false`) to sign in locally.

To test against a **local or staging Supabase** project instead, create `.env.local` (never committed) with `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_LOCAL_DEMO_MODE=false`, then run `npm run dev`.

## Supabase Setup (Staging First, Then Approved Production Rollout)

### 1. Existing Scoreboard Schema (Keep Untouched on Production)
- New projects only: open **SQL Editor** -> paste and run [`supabase/schema.sql`](./supabase/schema.sql).
- Disable public email signups in **Authentication -> Sign In / Providers -> Email**, then add staff accounts manually under **Authentication -> Users**.

### 2. Additive Booking Migration (Does Not Touch Scoring Tables)
1. Apply [`supabase/migrations/20261219_add_bookings.sql`](./supabase/migrations/20261219_add_bookings.sql) in a **local or staging** Supabase SQL Editor first.
2. Grant booking staff access to an existing admin Auth user:
   ```sql
   insert into public.booking_staff (user_id, role, display_name)
   select id, 'owner', email
   from auth.users
   where email = 'ADMIN_EMAIL_HERE'
   on conflict (user_id) do nothing;
   ```
3. Run [`supabase/tests/booking_verification.sql`](./supabase/tests/booking_verification.sql) against staging/local Postgres (it runs inside a transaction and rolls back dummy records).
4. Only after verifying staging, apply the same migration to production and confirm `/book` + `/admin/bookings` before retiring the legacy Google Sheets app.

### 3. Owner-Managed Admins (Booking Admin & Live Score Admin)
1. Run [`supabase/migrations/20261221_add_owner_admin_management.sql`](./supabase/migrations/20261221_add_owner_admin_management.sql) in **SQL Editor**. This creates `public.score_staff`, auto-seeds existing `owner` accounts so you keep scoring access, and tightens scoring/storage write policies to `public.is_score_staff()`.
2. Deploy [`supabase/functions/manage-admins/index.ts`](./supabase/functions/manage-admins/index.ts) in **Supabase Dashboard → Edge Functions → Deploy a new function → Via Editor** with name `manage-admins`. (Uses Supabase's server-side `SUPABASE_SERVICE_ROLE_KEY` automatically — never put service keys in Vercel or `.env`.)
3. Owners can then open **`/admin/admins` (Manage Admins)** to add/remove email+password admins for Booking Approvals & Exceptions, Live Score Admin, or both.

## Verification & Deploy Notes
- Tests: `npm test`
- Build: `npm run build` (outputs `dist/` with SPA fallback configured in `wrangler.jsonc`)
- Cloudflare Pages / Workers Static Assets settings:
  - Build command: `npm run build`
  - Build output directory: `dist`
  - Environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (never expose a `service_role` / secret key in frontend env vars)

### Rollback Plan
- **Frontend:** Revert the commit / redeploy the prior Cloudflare deployment.
- **Database:** `20261219_add_bookings.sql` is strictly additive; if needed, leave the tables in place unused, or explicitly drop only the `booking_*` / `bookings` / `_create_booking_tx` / `*_booking*` objects after exporting any accepted reservations. Scoring tables remain completely untouched.
