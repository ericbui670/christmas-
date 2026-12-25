# Christmas Together — backend setup

The backend is built for Supabase. GitHub Pages can host the static frontend, but it cannot host a private database or safely store secret keys.

## 1. Create the Supabase project
1. Create a project at https://supabase.com/dashboard.
2. Choose a strong database password and keep it private.
3. In Project Settings → API, copy the Project URL and the publishable (or anon) key.
4. Put those two public values into `supabase-config.js`.
   - Never put a `service_role` key in this repository or browser code.

## 2. Create the database
1. Open SQL Editor in the Supabase dashboard.
2. Run the complete migration in `supabase/migrations/001_initial_schema.sql`.
3. Check that the tables and RLS policies were created.

## 3. Configure authentication
In Authentication → URL Configuration, set:
- Site URL: `https://ericbui670.github.io/christmas-/`
- Redirect URL: `https://ericbui670.github.io/christmas-/**`

Enable Email authentication. Set up Google and Apple providers separately using their provider credentials and callback URLs shown by Supabase. Do not enable a provider until its credentials are configured and tested.

## 4. Important current scope
This migration establishes the secure account, family, membership, invitation, annual event, schedule, announcement, RSVP, contribution, wishlist and audit foundations. It does **not** yet implement the annual organiser draw, private Kris Kringle assignment engine, payment/budget ledger, push/SMS delivery, media upload policies, or Platform Owner cross-family authority. Those require additional server-side functions and explicit policy tests before they should be enabled.

Invited members enter as `pending`; the Funding Host must approve them by changing their membership status to `active`. Only the database function can create a family and its first Funding Host. A normal member cannot promote themselves.

## 5. Test before inviting family
Create a test account, verify email, sign in, create a test family, then use a second test account to verify that it cannot read the first family's data without an invitation. Review RLS policies before adding real family information.
