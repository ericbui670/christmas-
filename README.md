# Christmas Together

A private family space for planning Christmas. Static site on GitHub Pages with a Supabase backend.

## Works once Supabase is connected
Sign up, log in, password reset, create a family, invite by code, approve and remove members, schedule,
family updates with Host approval, food contributions, RSVP with guests, private wishlist, profile,
family name, date and location.

## Not built yet
Organiser draw, Kris Kringle, budget, gallery, notifications, AI assistant, Platform Owner and delegated
administrator roles.

## Setup
See [BACKEND_SETUP.md](BACKEND_SETUP.md). Without it the public page loads and sign-in is switched off.

## Run locally
`python -m http.server 8000`, then open http://localhost:8000

## Test the database rules
See the header of `supabase/tests/access_rules_test.sql`.
