# Christmas Together: backend setup

GitHub Pages hosts the site. Supabase holds accounts, family data and photos.

## 1. Create the Supabase project
1. Create a project at https://supabase.com/dashboard (the Sydney region is closest to Melbourne).
2. Keep the database password private.
3. Copy the Project URL and the **publishable** (or anon) key from the project's API settings into `supabase-config.js`.
   These two values are public by design. **Never** put a `service_role` or secret key in this repository.

## 2. Create the database
In the Supabase SQL Editor, run these in order:
1. `supabase/migrations/001_initial_schema.sql` (once only)
2. `supabase/migrations/002_security_and_access_fixes.sql`
3. `supabase/migrations/003_family_features.sql`

002 and 003 are safe to re-run, but if you re-run 002, run 003 again after it.
Do not stop after 001: on its own it has access-rule holes. The site needs all three.
003 also creates the private `memories` photo bucket, so there is nothing to set up under Storage.
Never run anything in `supabase/tests/` on a real project.

## 3. Sign-in settings
In Authentication, URL Configuration:
- Site URL: `https://ericbui670.github.io/christmas-/`
- Redirect URL: `https://ericbui670.github.io/christmas-/**`

## 4. Email
Supabase's built-in email sender only delivers to members of your Supabase team, about 2 emails an hour.
- **For a test run:** turn off "Confirm email" for the Email provider. Testers can sign up straight away and
  still need an invite code and your approval. Password-reset emails will not reach them.
- **Before real use:** add your own SMTP provider in the Authentication email settings and turn
  "Confirm email" back on.

## 5. Make yourself Platform Owner
Sign up on the site first, then run this in the SQL Editor with your own email address:

```sql
insert into public.platform_owners(user_id)
select id from auth.users where email = 'you@example.com';
```

A "Platform" item then appears in the menu. Nobody can give themselves this role from the site.

## 6. Test before inviting family
1. Sign up, create your family, and copy an invite code from Members.
2. In a private window, sign up with a second email and join with the code.
3. Approve that account, then check it cannot see Host controls.
4. Add a photo from one account and check the other can see it.
5. With three or more people, try the organiser draw and Kris Kringle.

## Optional: Google or Apple sign-in
Set the provider up in Supabase, then add `OAUTH_PROVIDERS: ["google"]` to `supabase-config.js`.
Buttons only appear for providers listed there. Apple needs a paid Apple Developer account.

## Free plan limits
500 MB database, 1 GB of files and 5 GB of downloads a month (checked December 2026, see
https://supabase.com/pricing). Free projects pause after a week of inactivity; resume from the dashboard,
so check the site in early December each year. Keep your own copy of photos that matter.
