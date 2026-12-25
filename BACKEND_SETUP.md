# Christmas Together: backend setup

GitHub Pages hosts the site. Supabase holds accounts and family data.

## 1. Create the Supabase project
1. Create a project at https://supabase.com/dashboard (the Sydney region is closest to Melbourne).
2. Keep the database password private.
3. Copy the Project URL and the **publishable** (or anon) key from the project's API settings into `supabase-config.js`.
   These two values are public by design. **Never** put a `service_role` or secret key in this repository.

## 2. Create the database
In the Supabase SQL Editor, run these in order:
1. `supabase/migrations/001_initial_schema.sql` (once only)
2. `supabase/migrations/002_security_and_access_fixes.sql` (safe to re-run)

Do not run 001 without 002: 001 alone has access-rule holes and will not work on a new project.
Never run anything in `supabase/tests/` on a real project.

## 3. Sign-in settings
In Authentication, URL Configuration:
- Site URL: `https://ericbui670.github.io/christmas-/`
- Redirect URL: `https://ericbui670.github.io/christmas-/**`

## 4. Email (needed before relatives can sign up)
Supabase's built-in email sender only delivers to members of your Supabase team, about 2 emails an hour.
Before inviting family, either:
- add your own SMTP provider in the Authentication email settings (recommended), or
- turn off "Confirm email" for the Email provider. Relatives still need an invite code and your approval,
  but password-reset emails will not reach them until SMTP is set up.

## 5. Optional: Google or Apple sign-in
Set the provider up in Supabase, then add `OAUTH_PROVIDERS: ["google"]` to `supabase-config.js`.
Buttons only appear for providers listed there. Apple needs a paid Apple Developer account.

## 6. Test before inviting family
1. Sign up, create your family, and copy an invite code from Members.
2. In a private window, sign up with a second email and join with the code.
3. Approve that account, then check it cannot see Host controls.

## Free plan note
Free projects pause after 7 days of low activity. Resume from the Supabase dashboard (possible for up to
a year), so check the site in early December each year.
