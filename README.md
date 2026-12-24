# Christmas Together — first website build

## Included
- Abeto.app-inspired warm beige visual direction, elegant serif headings and restrained green accents.
- Public welcome screen with separate Log in and Create an account choices.
- Email entry and Apple / Google authentication entry points.
- Phone-number prompt, family create/join onboarding.
- Responsive family workspace and navigation for overview, schedule, family updates, food, attendance, Kris Kringle, wishlist, memories, budget, members, annual roles and Host control centre.
- Working local preview interactions for schedule entries, updates, food contributions, RSVP and wishlist entries.

## Run locally
Open `index.html`, or run `python -m http.server 8000` and visit `http://localhost:8000`.

## GitHub Pages
Upload `index.html`, `styles.css`, `app.js` and `README.md` to the repository root. In Settings → Pages, deploy from the `main` branch and `/ (root)`. Relative paths support repository subpaths.

## Important limitations
This is a frontend preview, not a production multi-user app. Browser interactions are local and are not shared between devices. Refreshing may reset preview data. Do not enter sensitive or real family information.

Not yet active: real Apple/Google OAuth, secure email accounts, passkeys, SMS verification, shared database, secure invitations, server-enforced roles, auditable annual draws, private Kris Kringle assignments, protected media storage, push notifications, urgent SMS, financial records, AI integration and AI code deployment.

A backend such as Supabase or Firebase must be selected and configured. Implement authentication, verified account linking, database policies/family isolation, server-side draws, protected storage and server-side secrets before using real family data. Never expose service-role keys or private API keys in browser JavaScript.
