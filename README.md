# Christmas Together — GitHub Pages starter

A responsive, browser-based prototype for the family Christmas management app.

## Files

- `index.html` — page structure and app entry point.
- `styles.css` — responsive styling and visual design.
- `app.js` — navigation, demo data, interactions and local browser persistence.

## Run locally

Open `index.html` in a modern browser. No build step or package installation is required.

## Publish with GitHub Pages

1. Create a new GitHub repository, for example `christmas-together`.
2. Upload `index.html`, `styles.css`, `app.js` and `README.md` to the repository root.
3. Open **Settings → Pages**.
4. Under **Build and deployment**, choose **Deploy from a branch**.
5. Select the `main` branch and `/ (root)` folder, then save.
6. Wait for GitHub Pages to publish the site. Open the URL shown in the Pages settings.

## Important prototype limitations

This version uses `localStorage`. Data stays in the current browser on the current device. It is not shared with other family members and is not a secure account or database system.

Do not use this prototype for:
- Real passwords or authentication.
- Real family invitations or ownership verification.
- Real private Kris Kringle assignments.
- Sensitive personal or financial information.
- Real payment processing.
- Enforcing Host permissions or temporary admin delegation.
- AI code deployment.

The role, invitation and draw screens are interface prototypes. A production release needs a backend with authentication, server-side authorisation, family-level data isolation, secure invitations, database constraints, audit logs and private storage.

## Next implementation stage

Connect the existing interface to a backend (for example, Supabase or a custom API) without changing the user-facing design unnecessarily. Implement authentication and family membership first, then roles and permissions, annual event records, draw logic, private Kris Kringle, notifications and AI services.
