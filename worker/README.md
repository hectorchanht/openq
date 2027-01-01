# openq-auth worker

OpenQ's auth backend: the Dawn app-auth standard via
[`@dawn-studio/auth`](https://www.npmjs.com/package/@dawn-studio/auth)
on a standalone Cloudflare Worker + D1. The OpenQ web app is hosted on
Cloudflare Pages, so it calls this worker cross-origin with Bearer sessions
(`src/libs/auth.js` in the app).

## Routes

| Route | Purpose |
| --- | --- |
| `POST /auth/request-link` | Email the sign-in button + 6-digit code (one intent) |
| `POST /auth/verify` | Redeem the magic-link token (from the app's `/auth/magic` page) |
| `POST /auth/verify-code` | Redeem the 6-digit code typed into the app |
| `GET /auth/session` | Current user for a Bearer token |
| `POST /auth/logout` | Destroy the session |
| `POST /auth/claim` | Claim a private-page name (Bearer) |
| `GET /auth/me-aliases` | My claimed page names (Bearer) |
| `GET /auth/alias?alias=x` | Public claimed check (never leaks the email) |
| `GET /health` | Liveness, the deployed commit (`build`) and the migrated columns; 503 while one is missing |

## Deploy

```bash
npm install
npx wrangler d1 create openq-accounts        # once; put the id in wrangler.toml
npx wrangler d1 execute openq-accounts --remote --file=schema.sql   # once, new DB
npx wrangler secret put RESEND_API_KEY       # dawnstudio.app-scoped sending key
npm run deploy   # = wrangler d1 migrations apply openq-accounts --remote && wrangler deploy
```

In production `.github/workflows/deploy-worker.yml` does this: tests, migrations
(rehearsed on the live schema, restore point recorded, columns read back),
deploy, live check, rollback on red. Run it by hand with mode `check` (read only)
or `deploy`; a `check` run reports as `worker-d1-check`, so its red never reads
as a failed deploy. With the repo variable `WORKER_DEPLOY` set to `on`, every push to
main that touches `worker/` deploys.

It uses the secret `CLOUDFLARE_WORKERS_TOKEN` (Account > D1 > Edit and Workers
Scripts > Edit) if there is one, else `CLOUDFLARE_API_TOKEN`. That one has no D1
access, so the lane's migration step only warns, and the worker adds the missing
columns through its own binding on the first request (`src/schema.js`). It also
records them in `d1_migrations`, so wrangler does not apply them twice. A new
migration needs an entry in `src/schema.js`; a test compares the two.

## Data retention

- `alias_claims` is **soft-deleted** (Dawn-App-Playbook §A): a released page
  name keeps its row with `deleted_at` set (migration
  `migrations/0001_alias_claims_deleted_at.sql`); every read filters
  `deleted_at IS NULL` and a re-claim revives the row. Schema changes go in
  `migrations/` (applied in name order by `npm run deploy`, and by the test
  D1 shim), never by editing a live table by hand.
- `users` is **soft-deleted** too (`migrations/0002_users_deleted_at.sql`, the
  column `@dawn-studio/auth` 0.4.0 defines):
  `UPDATE users SET deleted_at = <epoch ms> WHERE id = ?` ends that user's
  sessions at once. Signing in again with the same email opens a new account;
  the old row stays, its email renamed to `deleted:<id>:<email>`. The page
  names the old account claimed stay with it until they are released.
  A soft-deleted row still holds the email, so an erasure request (GDPR
  Art. 17) must really delete the row, with a `hard-delete: <reason>` on
  that line.
- `magic_tokens`, `sessions`, `rate_limits` are ephemeral by design.

`@dawn-studio/auth` is pinned to a commit of `hectorchanht/dawn-auth`, because
npm still serves 0.2.1 and the `users` filter came in 0.4.0. Once 0.4.0 is on
npm, change the dependency to `^0.4.0`.

Sending identity: `OpenQ <login@dawnstudio.app>` (the verified
dawnstudio.app Resend domain — OpenQ has no verified domain of its
own, so it uses the fleet pattern).

## Tests

```bash
npm test   # node:test against the real handler + lib + schema on a
           # node:sqlite D1 shim; the mailer is a capture stub
```
