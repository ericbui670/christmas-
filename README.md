# Christmas Together

A private family space for planning Christmas. A static site on GitHub Pages with a Supabase backend.
This web version is the test run for a later app store release.

## Works once Supabase is connected
- Sign up, log in, password reset
- Create a family, invite by code, approve and remove members
- Schedule, date and place, family updates with approval
- Food and bringing, including taking a "still needed" item
- RSVP with guests, wishlist
- Organiser and assistant draw: this year's assistant is next year's organiser
- Kris Kringle: private draw with budget, exclusions and the buyer's view of the wishlist
- Budget: money in, expenses, paid status and past years
- Private photo album by year
- In-app notifications
- Funding Host control centre with a record of changes, temporary administrators, Platform Owner

## Not built yet
AI assistant, email or push reminders, deleting your own account, reporting or blocking content.

## Before the app store
Apple's [review guidelines](https://developer.apple.com/app-store/review/guidelines/) ask for:
- account deletion inside the app (5.1.1)
- filtering, reporting, blocking and published contact details, because members post content (1.2)
- more than a repackaged website (4.2)
- an equivalent privacy-friendly login if Google or another social login is offered (4.8)

A privacy policy is needed too.

## Setup
See [BACKEND_SETUP.md](BACKEND_SETUP.md). Without it the public page loads and sign-in is switched off.

## Run locally
`python -m http.server 8000`, then open http://localhost:8000

## Test the database rules
With a local PostgreSQL you can create databases on: `sh supabase/tests/run.sh`
