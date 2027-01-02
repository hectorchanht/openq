# ❓ OpenQ

**[繁體中文](README.md) | [English](README.en.md)**

**A forum in a queue** — live Q&A for events. Open a queue, share the
link, the audience queues their questions and upvotes the best to the front. No signup, no app, no friction.

Live demo: [openq.hectorchan.com](https://openq.hectorchan.com)

## How it works

Text data is stored with [Gun.js](https://gun.eco), a decentralized graph
database, in 3 levels:

1. **Public landing page** — anything goes, visible to everyone.
2. **A queue** — type a queue name and hit the green arrow
   (or visit `/queue-name`) to join a queue only people with the name can find.
3. **A private page** — sign in with your email (link + 6-digit code,
   see Auth below) and claim a page name. It opens your own private
   page, `u/<name>`. Press `Esc` to leave a queue.

## The URL is the state

Everything shareable lives in the URL (`src/libs/url.js` is the one
place that builds/parses these — `test/url.test.mjs` pins the contract):

- `/<queue>` — a queue; entering/leaving is real navigation, so Back,
  refresh and shared links all land in the right room. Names that
  collide with real routes/files (`settings`, `auth`, `api`, `u`,
  `og.png`, …) are reserved and refused at entry.
- `/u/<name>` — a private page (deep-linkable, not a room named
  `u/<name>`).
- `?sort=newest&filter=answered` — shareable view state (defaults are
  omitted); `?present=1` is the projector view.
- `#q-<postKey>` — a deep link to one question: it scrolls into view
  and is highlighted. Every question card has a 🔗 button copying it.
- Sign-in is reachable everywhere via the 🔑 button (full header keeps
  the inline panel). After a magic-link sign-in you return to the page
  you requested it from; the 6-digit code auto-submits on the 6th digit.

## Hosting & deploy — Cloudflare Pages

The web app is hosted on **Cloudflare Pages** (project `openq`,
https://openq.pages.dev), migrated off Vercel on 2026-11-29. It is a
**static export** (`output: 'export'` in `next.config.js` → `out/`):
the app is 100% client-side, so there is no server runtime. Unknown
paths serve `404.html` — the app shell (`src/pages/404.js` re-exports
Home) — which preserves client-side room routing (`/<queue>`,
`/u/<alias>`); `functions/_middleware.js` answers those paths with 200,
while a missing file stays 404. The one former API route lives on as a Pages Function
at `functions/api/verify-tip.js`, so `POST /api/verify-tip` is
unchanged for the client. The auth backend stays the separate
`openq-auth` Worker + D1 in `worker/` (untouched by the migration).

Custom domains on the Pages project: `openq.hectorchan.com`,
`openq.dawnstudio.app`, plus aliases `openforum.hectorchan.com`,
`openmic.hectorchan.com` and `www.openq.hectorchan.com`.

Deploys: `.github/workflows/deploy.yml` runs on every push to `main` —
tests, build, `wrangler pages deploy`, then a live check with rollback. It
deploys only while the repo variable `PROD_DEPLOY` is `on` and the secrets
`CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` are set; until then the run
is red and production is unchanged. By hand (direct upload — the Pages
project is not GitHub-connected):

```bash
npm ci
npm run test:verify-tip   # failing-if-broken tests for the Pages Function
npm run deploy:pages      # = npm run build && npx wrangler pages deploy out --project-name openq
```

The 2026-11-29 migration deploy itself used the equivalent Direct
Upload API route (no wrangler login on the build machine): build, run
`npm run dist:deploy` to stage `deploy-dist/` (`out/` + a `_worker.js`
generated from `functions/api/verify-tip.js` by
`scripts/build-deploy-dist.mjs`), then create the deployment via the
Pages Direct Upload API with `_worker.js` sent as its own multipart
field (sending it as a regular asset file does NOT activate it).
Both routes produce the same site; `functions/` stays the canonical
source for the API route either way.

Wrangler needs a Cloudflare API token (or `wrangler login`) with
Pages edit permission on the account. After deploying, purge the
`hectorchan.com` and `dawnstudio.app` zone caches and live-verify the
custom domains (homepage, `/auth/magic`, a room path, and
`POST /api/verify-tip` with a bogus key → `{"ok":false}`).

## Auth — Dawn standard sign-in (for page ownership only)

Queues are anonymous by design and stay that way: no sign-in to ask,
vote, or host a queue. Sign-in exists for exactly one thing — **owning
a private page name** — and it is the Dawn app-auth standard
(`@dawn-studio/auth`), not a home-grown scheme:

- Email → **one email carrying both** a sign-in button (magic link)
  and a **6-digit code**; either credential burns the other, both are
  single-use and expire in **15 minutes**; the code dies after **5
  wrong tries**; sign-in emails are rate-limited to **3 per email per
  10 minutes**.
- The code is typed into the app itself, so sign-in works inside the
  installed home-screen web app (whose cookie jar the email link,
  opened in a browser, cannot reach). The link lands on `/auth/magic`,
  which POSTs the token from JS so mail-scanner prefetch can't burn it.
- Backend: `worker/` in this repo — a standalone Cloudflare Worker +
  D1 (`openq-auth`), because this web app is hosted on Cloudflare Pages. Sessions
  are Bearer tokens the app persists and sends as
  `Authorization: Bearer …` (no cross-origin cookies).
- **No migration from the old Gun password accounts exists, honestly:**
  those accounts were Gun keypairs with no email attached — there is
  nothing to map from. Page names are claimed fresh by signed-in
  users, first come first served.

## Event Q&A features

Threads double as live Q&A queues:

- **Upvotes** — every question has a big ▲ button with a vote count. Click to vote,
  click again to retract. Votes are stored per post at
  `t/<thread>/v/<postKey>` as `{voterId: 1}`; your anonymous voter id lives in
  `localStorage` (`rg_vid`). Cards animate as they re-sort.
- **Host controls** — the first visitor to a queue with no host becomes the
  host by creating it (`t/<thread>/meta` = `{hostId, createdAt, expiresAt, closed}`).
  The host id is kept in `localStorage` (`rg_host_<thread>`). Hosts can pin one
  post to the top, delete posts (votes and status are cleared too), and close/reopen the
  queue. All host controls are client-enforced (see caveat below).
- **Mark answered** — the host taps ✓ on a question to mark it answered
  (stored at `t/<thread>/st/<postKey>` as `{answered, hidden, flags: {voterId: 1}}`).
  Answered questions get a green badge; filter tabs switch between
  🟢 Open / ✅ Answered / 📋 All.
- **Spotlight + present mode** — the host spotlights a question ("🎙 now discussing",
  stored as `meta.discussingKey`) and it renders as a teleprompter-style banner
  in the queue. Open `/<queue>?present=1` on a projector/second screen for a
  full-screen live view showing only the spotlighted question — it updates
  automatically as the host moves on.
- **Search & sort** — a search box filters questions as they arrive; sort by
  🔥 Top votes or 🕐 Newest (pinned questions always stay first).
- **Duplicate guard** — while typing, a fuzzy token-overlap match warns
  "Similar question already asked" so the audience upvotes instead of re-posting.
- **Audience flagging** — any viewer can flag a question; 3 flags auto-hide it
  from non-hosts. The host sees flagged posts (dimmed, with flag count) and can
  unhide or delete them. Client-enforced.
- **Slow mode** — the host can set a 15/30/60s per-browser cooldown between posts
  (`meta.slowModeSec`, localStorage-enforced). Client-enforced — noted in the UI.
- **Host notifications** — opt-in toggle: a browser notification + subtle ping
  whenever a new question arrives (permission asked on toggle, choice persisted).
- **Live stats** — question count, total votes, and ~participants
  (distinct voter ids from votes + author ids) in the queue header.
- **CSV export** — the host downloads every question with author pseudonym,
  votes, status (answered/open/hidden), flag count, and timestamp.
- **Queue title & description** — host-editable (`meta.title`, `meta.desc`),
  shown at the top of the queue.
- **Anonymous avatars** — each post gets a deterministic emoji+color badge
  derived from the asker's anonymous id (stored additively at
  `t/<thread>/a/<postKey>`; old posts just show a default).
- **Pseudonymous authors** — every author id deterministically maps to a
  friendly pseudonym like "Clever Fox-7Q2" (same browser always gets the same
  name). Everyone sees the emoji avatar; the **host sees the pseudonym** next to
  it, and every viewer sees it as a tooltip. Your own questions get a cyan ring
  + "you" badge so you can spot them, and the 🙋 **Mine** chip filters the list
  to just your questions.
- **Host Authors panel** — lists every distinct author in the queue with their
  question count and total votes received. Click a row to filter the question
  list to that author (combines with the Open/Answered/All tabs and search).
  Each row has a **Mute** button: muted authors' questions are hidden from the
  audience (the host still sees them, dimmed, and can unmute). Mutes are stored
  at `t/<thread>/meta/mutedAuthors` and are client-enforced.
- **Host replies (visible answers)** — the host can reply to any question; replies
  render threaded under the question card for everyone, with a HOST badge. One
  level only (no nested replies). Stored at `t/<thread>/r/<postKey>/<replyKey>`,
  host-only writes (client-enforced, same trust model as pin/delete).
- **Audience replies (threaded discussion)** — anyone can reply to a question,
  not just the host: tap Reply, join the discussion. Replies collapse under a
  "💬 N replies" toggle; host replies keep the HOST badge, audience replies show
  the author's pseudonym avatar (your own show "you"). The host can delete any
  reply; authors can delete their own. New replies are stored as
  `t/<thread>/r/<postKey>/<replyKey>` = `{text, by}` (legacy plain-text replies
  from the host-only era render as HOST). Slow mode applies to replies too.
  Client-enforced — and replies post directly (they don't go through the
  pre-moderation queue).
- **📊 Live polls** — the host launches single-choice polls (question + 2–6
  options) from the queue header. Poll defs live at `t/<thread>/polls/<pollId>` =
  `{q, options, by, createdAt, closed}`; votes at
  `t/<thread>/polls/<pollId>/votes/<voterId>` = option index — one vote per
  browser, changeable while the poll is open. The audience sees animated result
  bars with counts and %, plus a "✓ you voted" state. The host can close (freeze
  results) / reopen / delete a poll. Polls render in a collapsible section above
  the question list and are included in the CSV export. Client-enforced.
- **🗳️ Vote budget** — each browser gets a vote budget per queue: default 5, the
  host can set 1–10 or Unlimited (`meta.voteBudget`; missing = 5). Upvoting
  spends one, retracting refunds one. The header shows "🗳️ N votes left"; at zero
  the ▲ buttons disable with a hint to retract a vote. The spent count is derived
  honestly from the graph — `t/<thread>/v/<postKey>` entries containing your
  voter id — not a localStorage counter. Client-enforced.
- **Host key / co-hosts** — the host id lives in `localStorage` (`rg_host_<thread>`),
  so clearing site data orphans the queue. The queue header's **🔑 Host key** panel
  shows the key with a copy button: save it, enter it on another device to regain
  host (**🔑 Have a host key?** claim box), or share it to add a co-host. Anyone
  holding the key can moderate the queue. Note: the key is a *shared secret*, not
  cryptographic auth — any client that can write to the Gun graph could overwrite
  `meta.hostId` directly (last-writer-wins), so treat it like a password.
- **Pre-moderation mode** — host toggle (`meta.moderated`). When on, audience
  questions go to a pending queue (`t/<thread>/p/<postKey>`) instead of the visible
  list; the asker gets a "Sent for review 👀" toast and the host gets a
  "⏳ Pending review (n)" queue with Approve / Reject per item. Approving copies the
  text into the main node (votes/flags/answered then apply); rejecting drops it.
  Author ids are still recorded at `a/<postKey>` so the host sees who asked.
  Client-enforced.
- **Merge duplicates** — the host can merge a question into another ("🔀 Merge" →
  searchable picker). The merged question disappears from the list and its votes
  are added to the target's displayed total (stored at `st/<sourceKey>` as
  `{mergedInto: <targetKey>}`). The target card shows a "🔀 +N merged" badge for
  the host — click it to see the merged questions and Unmerge them. Edge case: if
  the target is deleted, merged sources stay hidden from the audience; the host
  still sees them flagged ("merged into a deleted question") with an Unmerge
  button, so nothing is ever permanently stuck. Client-enforced.
- **Expiring queues** — when opening a queue, the host picks a lifetime:
  1 hour, 24 hours, 7 days, or never. The queue view shows a live countdown.
  Expired or closed queues are read-only (posting and voting disabled, posts
  still readable).
- **🧠 Thought Heap** — a private quick-capture scratchpad. Hit the 🧠 icon in
  the header (count badge shows parked thoughts), type, Enter — the thought is
  parked instantly, tagged with the queue you were in. When it's your turn,
  hit **→ Question** on any item: it loads into the composer as a *draft*
  (never auto-posts) — navigating to the tagged queue first if you're elsewhere.
  Items can be edited inline, deleted, or cleared in bulk. **Heap items live in
  localStorage (`openq-heap`) only and are never written to the Gun graph —
  half-formed thoughts stay on your device.**

All moderation state (`st/` nodes, `r/` replies, `p/` pending, `meta.discussingKey`,
`meta.slowModeSec`, `meta.moderated`, `meta.title`, `meta.desc`,
`meta.mutedAuthors`, `a/` author ids, `st/<key>.mergedInto`) is **additive**:
rooms created by older versions keep working, they just don't have the new fields.

> **Pseudonymity model (read this):** OpenQ is *pseudonymous*, not
> unlinkably anonymous. Your browser gets a random id (`rg_vid` in
> localStorage); every question you ask is stamped with it (at
> `t/<thread>/a/<postKey>`) and deterministically mapped to a public
> pseudonym like "Clever Fox-7Q2" so the app and host can correlate which
> questions came from the same sender. The audience never sees your real
> identity — but anyone who can read the Gun graph (it's decentralized and
> public to peers) can correlate a browser's posts, and clearing localStorage
> gives you a fresh identity. If you need true unlinkability, don't rely on
> this.
>
> **Client-enforced caveat:** Gun has no server-side TTL or auth, so expiry,
> close, slow mode, hiding, muting, flagging, pre-moderation, merging, replies
> (host and audience), live polls, and vote budget are UX features enforced by
> each client — a modified client could still read/write. The host key is a shared secret, not cryptographic auth: anyone who
> can write to the graph can overwrite `meta.hostId` (last-writer-wins) and seize
> host. Treat all of it as moderation conveniences, not a security boundary.

## Getting started

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Browser tests (also gates in `deploy.yml`): opening a queue makes you its host
at once, with no reload. They need Playwright for Python; on localhost they block
the relay, so nothing is written to the live graph.

```bash
npm run build
python3 test/serve-static.py 8977 out &
python3 test/host-controls.py http://localhost:8977
python3 test/room-interactions.py http://localhost:8977   # votes, replies, polls, hide, answered and mute show for everyone
python3 test/hydration.py http://localhost:8977   # no React error at first load, whatever year the visitor's clock says
```

## Configuration

By default the app syncs through Dawn's own Gun relay,
`https://openmic-relay.gowithin.workers.dev/gun` (`src/libs/peers.js`). Point
it at your own relay(s) instead:

```bash
# .env.local
NEXT_PUBLIC_GUN_PEERS=https://your-relay.example.com/gun
```

(Comma-separated for multiple relays — Gun's mesh uses whichever are reachable.)
The value is baked in at build time. The GitHub deploy sets none, so production
runs on the defaults: change the relay in `src/libs/peers.js`, not in a hosting
dashboard. Do not list third-party community relays; the four listed before all
died unnoticed.

`npm run relay:check` reads the relay out of the live sites' JavaScript, writes
through one WebSocket and waits for the value on a second. It exits 1 when no
relay syncs. `.github/workflows/relay-watch.yml` runs it every 30 minutes and
after every deploy. A site whose page or files cannot be read (a deploy still
spreading) is read again for up to 2 minutes before that counts as red.

## Self-hosting a relay

The relay is [openmic-relay](https://github.com/hectorchanht/openmic-relay) — a
Cloudflare Worker + Durable Object running a real Gun mesh, with the graph
journaled to DO storage so history survives restarts. Pushing to its `main`
deploys it. `GET /healthz` reports its state. To run your own:

1. Deploy [openmic-relay](https://github.com/hectorchanht/openmic-relay)
   to your Cloudflare account (`npx wrangler deploy`, no build step).
2. Set `NEXT_PUBLIC_GUN_PEERS` to `https://your-relay/gun` and rebuild.

## Tech

- [Next.js](https://nextjs.org) 14 + React 18
- [Chakra UI](https://chakra-ui.com) for layout (custom dark-first glassmorphism theme)
- [@dawn-studio/components](https://www.npmjs.com/package/@dawn-studio/components) for every control: buttons, fields, badges, tooltips, dialogs, toasts (colours in `src/styles/kit.css`)
- [Gun.js](https://gun.eco) (+ SEA for user auth) for decentralized storage
- [Jotai](https://jotai.org) for state
- [Framer Motion](https://www.framer.com/motion/) for card animations

## License

MIT — see [LICENSE](LICENSE).
