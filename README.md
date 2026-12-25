# Neon 2.1

Node.js/Express + Neon PostgreSQL version of Neon.

## Included

- Server-side user accounts, roles (`admin` / `user`) and account status.
- Admin-issued accounts only; no public registration.
- Password hashing with bcryptjs.
- Opaque server-side sessions stored as HMAC hashes in PostgreSQL.
- `HttpOnly`, `Secure` (production), `SameSite=Strict` session cookie.
- Per-user favorites and browsing history in Neon PostgreSQL.
- Admin-only account listing, creation, suspension/reactivation and deletion.
- Payment Handler / Payment Request experiment with a user-activation-safe launch call and a Service Worker/page readiness handshake.

## Render configuration

Create a **Web Service** from this repository:

- Runtime: Node
- Build Command: `npm install`
- Start Command: `npm start`
- Health Check Path: `/health`

Environment variables:

- `DATABASE_URL`: the full Neon PostgreSQL connection string (pooled connection is suitable for runtime use).
- `SESSION_SECRET`: a random secret of at least 32 characters. Render can generate this value.
- `NODE_ENV`: `production`

Do not commit `.env`, database passwords, or session secrets.

## First administrator

After the Web Service is deployed and `DATABASE_URL` is configured, open Render's Shell for the service and run:

```bash
npm run create-admin -- your-admin-id
```

Enter a password of at least 12 characters when prompted. The password is hashed before it is stored. Do not put an administrator password in source code or a public environment variable.

If the Render plan does not provide Shell access, run the same command locally with `DATABASE_URL` set temporarily in your terminal environment. Do not paste the real connection string into chat or commit it.

## User management

- Administrators can open `/admin`.
- Administrators issue user IDs and passwords manually.
- Ordinary users can only see their own favorites and history.
- Ordinary users receive a 404 for admin routes and admin APIs.
- Suspending or deleting an account revokes its sessions; deleting also cascades its favorites and history.

## Database tables

- `users`
- `sessions`
- `favorites`
- `history`

The server creates these tables and indexes on startup.

## Important limitations / verification

- This project has not yet been deployed or tested against the user's live Neon project or Render service.
- The Payment Handler API is experimental and browser-dependent. The handler returns a zero-value acknowledgement after starting the URL handoff; it is not a real payment processor and does not charge money. Actual window behavior must still be verified in the target Chrome version.
- The URL launcher opens destinations in the browser. It does not proxy, translate, or rewrite destination pages.
- The admin HTML is served only after server-side admin authorization. The JavaScript and CSS delivered to a browser are still inspectable; no web application can hide code that it sends to a client.
- The service uses HTTPS on Render for production cookies and secure context APIs.


## Uptime monitoring

Use `https://YOUR-DOMAIN/health` as the UptimeRobot HTTP(s) monitor URL. The endpoint is public and returns HTTP 200 with `{ "status": "ok", "database": "connected" }` when the app and database are reachable, or HTTP 503 when the database check fails. The existing `/api/health` endpoint remains available as an alias.
