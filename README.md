# Repair Cafe Silicon Valley — Check-In App

A mobile-friendly check-in system for Repair Cafe Silicon Valley events. Clients check in their items on their phones, volunteers at the front desk manage the queue and print tickets, and fixers claim tickets and record outcomes by scanning the ticket's QR code.

For what the app's terms mean (statuses, outcomes, codes, access levels), see [glossary.md](./glossary.md).

## Tech Stack

- **Frontend:** React 19 + Vite
- **Routing:** React Router DOM v7
- **Database & Auth:** [Supabase](https://supabase.com) (Postgres + Realtime + Auth + one Edge Function)
- **Text messages:** [Twilio](https://www.twilio.com), sent from the `claim-and-notify` Edge Function
- **Hosting:** [Vercel](https://vercel.com) (free tier)
- **Styling:** Inline CSS (no framework — no Tailwind, no CSS modules)
- **QR Codes:** qrcode.react
- **Tests:** pgTAP (database), `node:test` (unit), Playwright (browser)

## Getting Started

### Prerequisites

- Node.js (v18+)
- npm
- For the local database (recommended): [Docker](https://www.docker.com) and the
  [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started)
- Or: access to the **DEV** Supabase project (ask the project owner)

### Setup

```bash
git clone https://github.com/RepairCafeSiliconValley/CheckInSystem.git
cd CheckInSystem
npm install
```

The app reads its Supabase connection from a `.env.local` file in the project root (gitignored;
never commit keys). Point it at **the local stack** (recommended) or the **DEV** project — never PROD.

#### Option A — local Supabase stack (recommended)

Everything runs on your machine, so you can wipe and reseed it freely, and it's what the automated
tests use.

```bash
supabase start      # from the repo root; first run downloads the Docker images
```

The stack runs as `project_id = "checkinsystem"` with every port shifted +10 from Supabase's
defaults (API `54331`, DB `54332`, Studio `54333`, Mailpit `54334`), so it can run alongside
another project's stack. `supabase status` prints the anon key. Then create `.env.local`:

```
VITE_SUPABASE_URL=http://127.0.0.1:54331
VITE_SUPABASE_ANON_KEY=<anon key from supabase status>
# LOCAL_VOLUNTEER_PASSWORD=<pick one>
```

The commented `LOCAL_VOLUNTEER_PASSWORD=` line is read by `npm run db:reset` (to create the
volunteer login) and by the browser tests. Build the database:

```bash
npm run db:reset    # WIPES the local database: migrations in order, seed, volunteer login
```

Stop the stack with `supabase stop`.

#### Option B — the DEV Supabase project

```
VITE_SUPABASE_URL=<dev-supabase-project-url>
VITE_SUPABASE_ANON_KEY=<dev-supabase-anon-key>
```

Get the URL and anon key from the DEV project's dashboard (Settings > API) or the project owner.
DEV is shared, so don't reseed or bulk-edit it without checking with the team.

### Run locally

```bash
npm run dev
```

App runs at `http://localhost:5173`.

## Environments & Branching

There are two Supabase projects — **PROD** (live event data) and **DEV** (shared, safe to
experiment, seeded with mock data) — plus the local stack on your own machine. The branch decides
which project a deployment uses:

| Branch | Vercel deployment | Supabase project |
|--------|-------------------|------------------|
| `main` | Production | PROD |
| `dev` | Preview | DEV |
| `feature/*` (PR into `dev`) | Preview | DEV |

Workflow:

1. Branch off `dev` for your work (`feature/...`).
2. Open a PR into `dev`. Vercel builds a Preview deployment wired to the **DEV** Supabase project.
3. When `dev` is ready for a release, maintainers open a PR from `dev` → `main`.
4. Merging to `main` triggers the Vercel Production deployment, which is the **only** environment
   configured with the PROD Supabase keys.

Because the PROD keys live only in Vercel's Production environment, nothing on `dev` or a feature
branch can read or write production data — locally or in Preview.

### All scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start dev server with hot reload |
| `npm run build` | Production build to `dist/` |
| `npm run preview` | Preview production build locally |
| `npm run lint` | Run ESLint |
| `npm run db:reset` | Rebuild the **local** database (wipes it): migrations, seed, volunteer login |
| `npm run test:db` | pgTAP tests in `supabase/tests/` against the local stack |
| `npm run test:unit` | `node:test` unit tests in `tests/unit/` |
| `npm run test:e2e` | Playwright browser tests in `e2e/` against the local stack |
| `npm test` | All three test suites |

The tests only ever run against the local stack (`scripts/local-stack.mjs` refuses any other URL).
What they can't reach — real Google sign-in, physical printing, scanning with a phone, phone-sized
layout, deploys — is in the [manual test playbook](./docs/manual-test-playbook.md).

## Project Structure

```
src/
├── components/       # Reusable UI pieces (Button, Card, Input, …) and larger parts:
│   ├── SignInGate.jsx      # One sign-in card: volunteer password + Continue with Google
│   ├── PortalShell.jsx     # Portal header, banner and bottom tab bar
│   ├── PrintTickets.jsx    # Thermal ticket print layout
│   ├── ClaimPanel.jsx      # Ticket page: a fixer claims an item
│   ├── OutcomePanel.jsx    # Ticket page: a fixer records the outcome
│   ├── RecordOutcome.jsx   # Front desk: record an outcome
│   ├── OutcomeChoices.jsx  # The four outcome buttons, shared by the two above
│   ├── ItemActions.jsx     # Front desk: the row of five actions on an item's card
│   ├── AssignFixer.jsx     # Front desk: assign a printed item to a fixer
│   ├── TextOptInStep.jsx   # Check-in: "Get a text when it's your turn"
│   └── WaiverStep.jsx      # Check-in: waiver acceptance
├── pages/
│   ├── Landing.jsx                    # / — sends clients to the open event's check-in
│   ├── CheckIn.jsx                    # /checkin — client check-in form
│   ├── Ticket.jsx                     # /T/:code — claim or record an outcome, by status
│   ├── Portal.jsx                     # /admin — the one portal: sign-in and which tabs the session gets
│   ├── CoordinatorQueue.jsx           # Queue tab: clients by item status
│   ├── CoordinatorVisitorDetail.jsx   # Client detail: edit, print, assign, outcomes, cancel
│   ├── Metrics.jsx                    # Metrics tab
│   ├── Events.jsx                     # Events tab: create, open/close, configure, QR, client export
│   └── AdminAccounts.jsx              # Admins tab: invite and manage admins
├── lib/
│   ├── supabase.js    # Supabase client init
│   ├── store.js       # All database queries, RPC calls and CSV exports
│   ├── metrics.js     # All metric aggregation (pure; unit-tested)
│   ├── constants.js   # Categories, statuses, outcomes, reasons, waiver text
│   ├── ticketLink.js  # The short /T/<code> ticket link
│   └── textMessage.js # Text message template tokens and length maths
├── App.jsx            # Router setup
└── main.jsx           # Entry point
supabase/
├── functions/claim-and-notify/   # Edge Function: claim an item and text the client
├── tests/                        # pgTAP database tests
└── config.toml                   # Local stack config
e2e/                  # Playwright browser tests
tests/unit/           # node:test unit tests
scripts/              # db-reset.mjs, local-stack.mjs
supabase-*.sql        # Hand-run migrations (order: MIGRATIONS in scripts/db-reset.mjs) and the seed
```

## Routes

The app has three access levels: **client** (no login), **volunteer** (the shared volunteer
password) and **admin** (a personal Google login).

### Client (no login)

| Route | Page | Description |
|-------|------|-------------|
| `/` | Landing | Picks the open event and sends clients to check-in |
| `/checkin?event=<id>` | CheckIn | Client check-in form (opened via the event's QR code) |
| `/T/:code` | Ticket | What a printed ticket's QR opens. `code` is the first 16 hex digits of the work-order id. Shows the claim form or the outcome form depending on the item's status |
| `/fix/:id`, `/claim/:id` | Ticket | The same page by full work-order UUID. Printed on older tickets; kept for good |

The ticket page is used by fixers, who are volunteers, but needs no login: the code on the paper
ticket is the only credential, and it reaches only narrow RPCs.

### Volunteer and admin (signed in)

| Route | Page | Description |
|-------|------|-------------|
| `/admin` | Portal | The one portal. `?tab=` and `?event=` seed the initial tab and event |

Both kinds of sign-in happen here, on one card: the shared volunteer password, or a personal Google
login for approved admins (see [Auth](#auth)). The session decides which tabs exist:

| Tab | Who sees it | Description |
|-----|-------------|-------------|
| Queue | volunteer, admin | The front-desk queue, client detail and ticket printing |
| Metrics | volunteer, admin | Per-event and multi-event numbers, summary text, work-order CSV |
| Events | admin | Create events, open/close check-in, settings, check-in QR, client export |
| Admins | admin | Invite admins by email, pending invites, and manage admins |

A volunteer can't reach the admin tabs: they aren't rendered, `?tab=events` falls back to the Queue,
and row-level security refuses the data either way.

`/queue` redirects to `/admin`, keeping its query string — it was a second portal with its own tab
bar until the two merged. All other routes redirect to `/`.

## Key Workflows

### Client check-in
1. The client scans the event's QR code, which opens `/checkin?event=<id>` (or `/`, which finds the
   open event).
2. Enters name and ZIP code, plus email if the event collects it (`collect_email`).
3. Adds up to the event's item limit (`max_items`, 1–10, default 2): item name, category, and
   what's wrong with it.
4. If the event collects phone numbers (`collect_phone`), chooses whether to get a text when a
   fixer is ready, and gives a cell number if so (`text_message_opt_in`).
5. Reads and accepts the waiver.
6. Sees their ID (a three-character code such as `A3K`) and an item code for each item (`A3K-1`,
   `A3K-2`), and goes to the check-in desk. Their items now have status **Submitted**.

### Front desk (Queue tab)
1. Sign in at `/admin` with the volunteer password (or as an admin), and pick the event.
2. The queue lists clients, newest first, updating live. Filter chips count items by status:
   **Submitted / Checked-In / With Fixer / Completed / Cancelled**. Search matches name, email,
   phone, ZIP, code, item or fixer.
3. Open a client to review and edit their details and items — including weight in kg when the
   event has `collect_weight` on. Every item needs a category before printing.
4. **Approve & Print** previews one ticket per item. Pressing **Print** there prints them and moves
   the items to **Checked-In**. The tickets go on the board for fixers. **Reprint Ticket** on an item prints that one again, **Reprint All
   Tickets** prints every Checked-In one; **Add one more item** adds an item at
   the desk, with no item limit. Leaving a client who still has a **Submitted** item (never approved
   and printed) shows a **Ticket not printed** warning.
5. The desk can also **Assign to Fixer** (the same as a fixer claiming it), **Add Back to Board** to
   undo a claim, record an outcome, or cancel an item with a reason.

### Fixer
1. Takes a ticket off the board and scans its QR code (`/T/<code>`).
2. **Claims** it by entering their name. The item moves to **With Fixer**, and if the client opted
   in and the event has a text message template, the client is texted to come over.
3. When done, scans the same QR again and records the outcome: **Fixed / Diagnosed / Not Fixed /
   Taken Home**. Not Fixed needs a reason. The item moves to **Completed**.

The status and outcome model is described in
[docs/status-outcome-overhaul.md](./docs/status-outcome-overhaul.md); the lists of values live in
`src/lib/constants.js`.

## Database (Supabase)

Event tables:

- **`events`** — id, name, date, location, is_open, first_opened_at, max_items, collect_email, collect_phone, collect_weight, text_message_template, created_at
- **`attendees`** (one row per client per event) — id, event_id, first_name, last_name, email, phone, zip_code, is_volunteer, newsletter_opt_in, text_message_opt_in, created_at
- **`work_orders`** (one row per item) — id, code, attendee_id, event_id, item_name, category, description, weight_kg, priority, status, outcome, cancel_reason, cancel_note, not_fixed_reason, not_fixed_note, fixer_name, created_at, printed_at, assigned_at, completed_at
- **`waiver_acceptances`** — id, attendee_id, waiver_version, waiver_text, content_hash, accepted_at
- **`sms_notifications`** — a log of every text sent (or attempted), which also stops a second text for the same item

Admin tables:

- **`admin_allowlist`** — emails invited to become admins (pending invites)
- **`app_users`** — one row per admin who has signed in; `disabled` turns an admin off

Postgres RPC functions handle everything the public pages write, and a few desk actions:

- **`checkin_visitor`** — creates the attendee, work orders and waiver record in one transaction (public check-in form).
- **`get_fixer_work_order`** / **`resolve_ticket_code`** — what the ticket page reads (public).
- **`submit_fixer_outcome`** — records a fixer's outcome (public ticket page).
- **`add_extra_work_order`** / **`unclaim_work_order`** — the desk's "Add one more item" and "Add Back to Board".
- **`set_user_disabled`** / **`delete_app_user`** — managing admins.

Claiming an item goes through the **`claim-and-notify`** Edge Function, which also sends the text.
The queue uses **Supabase Realtime** subscriptions for live updates.

### Migrations and seeding

Schema changes are hand-written `supabase-*.sql` files at the repo root, run manually in the
Supabase SQL Editor (DEV first, then PROD). The order they apply in is the `MIGRATIONS` list in
[`scripts/db-reset.mjs`](./scripts/db-reset.mjs), which `npm run db:reset` replays on the local stack.

[`supabase-seed.sql`](./supabase-seed.sql) fills a database with realistic mock data (events across
past/today/upcoming, clients, items covering every status and outcome, waiver records). It truncates
the event tables first. **DEV and local only — never run it against PROD.**

### Auth
Both logins live on one card (`SignInGate`) at `/admin`.
- **Volunteers:** a single shared password. Sign-in calls Supabase
  Auth's `supabase.auth.signInWithPassword()` with a fixed email (`volunteer@repaircafe.app`,
  `VOLUNTEER_ACCOUNT_EMAIL` in `src/lib/constants.js`) and the password the user types.
- **Admins:** personal Google logins. Only emails an admin has added to the
  `admin_allowlist` table can sign up; Supabase Auth's Before User Created hook rejects everyone else.
  The first admin in each environment is added with SQL (see `supabase-admin-auth-migration.sql`).
  `signInWithGoogle()` redirects back to `<origin>/admin`, which is why the portal lives at that
  path: moving it means updating the Redirect URLs in every Supabase project.

An admin's tabs stay open for as long as the session does, so **Logout is the only way to lock a
shared front-desk device** (and on a shared device, sign out of Google in the browser too).

The database enforces the same split with row-level security, because the anon key ships to every browser.
See [`docs/admin-auth-plan.md`](./docs/admin-auth-plan.md).

## Deployment

Hosted on Vercel. SPA routing is configured in `vercel.json` (all routes rewrite to `index.html`).

Deployments follow the branch model in [Environments & Branching](#environments--branching):

- **Production** — merging to `main` auto-deploys the production site, using the PROD Supabase keys
  (set in Vercel's Production environment).
- **Preview** — pushes to `dev` and feature-branch PRs auto-deploy Preview builds, using the DEV
  Supabase keys (set in Vercel's Preview environment).

So the normal release path is: feature branch → PR into `dev` (Preview) → PR `dev` → `main` (Production).

Database migrations and the Edge Function are not deployed by Vercel: run migrations in each
project's SQL Editor, and deploy `claim-and-notify` (with `verify_jwt = false`) and its Twilio
secrets per project.

## Useful Links

- **GitHub repo:** https://github.com/RepairCafeSiliconValley/CheckInSystem
- **Supabase dashboard:** https://supabase.com/dashboard — ask the project owner for access to the DEV and PROD projects
- **Vercel dashboard:** https://vercel.com (find the project under the team/account that owns it)
