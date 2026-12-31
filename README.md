# lawoffice.tech

**AI-Assisted Legal Intake & Case Workspace** — built by combining `lawoffice-tech/main`'s visual design, copy, and route structure with the full-stack Next.js application from `lawfirm-test`.

Runs out of the box in **zero-key local mode** (local SQLite via `node:sqlite`, local disk archive under `DATA_DIR`, and deterministic AI mode). Designed to pair with **Google Cloud SQL (PostgreSQL)** and **Google Cloud Storage** when moving to cloud infrastructure.

Every extracted fact, timeline entry, dispute element, and figure is linked directly back to its original uploaded file and page, with immutable local evidence preservation and matter-scoped access control.

**[Documentation](docs/README.md)**: architecture, permissions, review steps, operations, payments and court records research.

---

## Core Capabilities

- **Evidence-First Intake & Preservation**
  - Public 10-step guided case intake funnel (`src/components/start/StartIntakeFunnel.tsx`) and authenticated workspace intake wizard (`src/components/intake/IntakeWizard.tsx`) supporting single files and full folder trees (preserving `relativePath`).
  - SHA-256 content hashing and duplicate detection per matter (`src/lib/pipeline/ingest.ts`).
  - Untouched original files are archived locally under `DATA_DIR/originals/<matterId>/`, while AI processing reads isolated working copies in `DATA_DIR/working/<matterId>/`.
- **Claude Document Pipeline**
  - Uses **Claude** (`@anthropic-ai/sdk`, `src/lib/ai/claude.ts`), **Gemini** for local testing (`src/lib/ai/gemini.ts`), or zero-key **deterministic** mode (`AI_PROVIDER=auto` in `src/lib/domain/runtime-config.ts`).
  - Holds every date, title, quotation, amount and deadline against the files each time a case is read (`src/lib/evidence/`). Unsupported wording is withheld and listed for counsel.
  - Handles PDFs, images, `.docx`, `.eml`, `.csv`, and plain-text documents (`src/lib/pipeline/extractor.ts`).
  - Runs bounded-concurrency, retry-aware extraction (`src/lib/pipeline/ai-throttle.ts`), builds dispute elements, flags contradictions, generates client clarification questions, assesses client role (`src/lib/pipeline/client-role.ts`) and opposing party details (`src/lib/pipeline/opposing-party.ts`), and recommends client next steps (`src/lib/pipeline/client-steps.ts`).
  - Preserves prior attorney review decisions across re-analysis runs (`src/lib/pipeline/rerun-safety.ts`).
- **One case page for clients and attorneys** (`src/components/workspace/`)
  - Clients see a summary, an evidence-based strength measure, key facts with sources, a file index, a document viewer and one timeline of events, tasks and deadlines.
  - Attorneys also get review requests, an Attorney Memo, Evidence Review and Drafting. Someone other than the author verifies a draft, then an attorney approves it. Clients see it only after that (`isDeliveredToClient` in `src/lib/domain/db.ts`).
  - Attorney strategy, internal notes and unapproved drafts are removed on the server before a client's page is built (`getMatterWorkspaceForUser`).
- **Steve, the assistant** (`src/components/steve/`, `src/lib/assistant/`)
  - Answers from the open case with sources, asks clients one question at a time, and raises deadlines and requests as standard, important or urgent notices.
  - Client answers are stored word for word as unverified statements.
- **Messages** between the people on a case (`src/components/messages/`). Steve never writes in them.
- **Plans and billing** (`src/lib/billing/`) through Stripe's hosted pages. Card details never reach this server.
- **Courtroom Binder & Intake Packet PDF Exports**
  - Generates downloadable **Intake Packet** (`?type=intake`) and **Courtroom / Small-Claims Binder** (`?type=binder`) PDFs (`src/lib/export/court-packets.ts`, `src/app/api/matters/[id]/export/route.ts`).
- **Local Authentication, Matter Isolation & Admin Oversight**
  - Salted `scrypt` password hashing, SHA-256 hashed HTTP-only session cookies, per-IP rate limiting (`auth_rate_limits`), temporary account lockouts after repeated failed logins, and security audit logging (`src/lib/auth/auth.ts`, `src/lib/auth/api-guard.ts`).
  - Public self-registration (`/api/auth/register`) creates `client` accounts only. An initial admin account can be bootstrapped once via `ADMIN_BOOTSTRAP_*` environment variables, the firm's owner manages people who work here, and admins manage client accounts, case assignments, security logs, and pilot telemetry in `src/components/admin/` (`/api/admin/users`, `/api/admin/access`). Non-production demo accounts can also be seeded when `ENABLE_DEMO_USERS=true`.

---

## Tech Stack

- **Framework:** Next.js 16 (App Router, Turbopack), React 19, TypeScript
- **Styling:** Tailwind CSS v4, Lucide icons (`lucide-react`)
- **Database:** Local SQLite fallback via Node.js built-in `node:sqlite` (`DatabaseSync`) by default; PostgreSQL (`pg` via `DATABASE_URL`) planned for **Google Cloud SQL** later. *(Current SQL files under `supabase/migrations/` are pure standard PostgreSQL DDL with no Supabase-specific dependencies.)*
- **Document & PDF Processing:** `pdfjs-dist`, `pdf-lib`, `mammoth`
- **AI SDK:** `@anthropic-ai/sdk`
- **Testing:** Vitest (unit tests), Playwright (end-to-end tests)

---

## Prerequisites

- **Node.js 22.5+** (required for the built-in `node:sqlite` module; tested on Node.js 24 and 26)
- **npm** (bundled with Node.js)
- *(Optional, for E2E tests only)* **Playwright Chromium** browser binary

### Installing Prerequisites

1. **Install Node.js (which includes `npm`):**
   - **Windows:** Download the LTS installer from [nodejs.org](https://nodejs.org/), or install via `winget`:
     ```powershell
     winget install OpenJS.NodeJS.LTS
     ```
   - **macOS:** Download the LTS installer from [nodejs.org](https://nodejs.org/), or install via Homebrew:
     ```bash
     brew install node
     ```
   - **Linux:** Install Node.js 22.5+ using [nvm](https://github.com/nvm-sh/nvm) or your distribution's package manager:
     ```bash
     nvm install --lts
     ```

2. **Verify your installation** in a new terminal:
   ```bash
   node -v   # Should print v22.5.0 or higher
   npm -v
   ```

3. *(Optional)* **Install Playwright's Chromium browser** if you plan to run end-to-end tests (run this after `npm install` below):
   ```bash
   npx playwright install chromium
   ```

---

## Getting Started

1. **Install dependencies:**
   ```bash
   npm install
   ```
   *(This also runs the `postinstall` script to copy `pdf.worker.min.mjs` into `public/`.)*

2. **Configure environment variables:**
   Copy `.env.example` to `.env.local` (or `.env`) and customize as needed:
   ```bash
   cp .env.example .env.local
   ```
   *(In PowerShell, `Copy-Item .env.example .env.local` also works.)*

   Out of the box, the app runs without any AI API keys in deterministic mode. To enable live AI scanning and analysis, set `ANTHROPIC_API_KEY`. Check it with `node scripts/check-ai-access.mjs`. To bootstrap an initial administrator account on first launch, set `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD` (at least 12 characters).

3. **Start the development server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000):
   - `/` — `lawoffice.tech` marketing landing page
   - `/start` — 10-step guided case intake funnel (supports file uploads and account creation/sign-in)
   - `/login` — Sign in or create a client account
   - `/portal` — Authenticated workspace for clients, attorneys and administrators. Signed-out visitors go to `/login`
   - `/legal` — Terms, privacy, cookies, AI and service notices (`/terms` and `/privacy` lead here)
   - `/attorney` and `/admin` lead to `/portal`

4. **Try it with demo data** (keeps your own database untouched):
   ```bash
   DATA_DIR=./data-demo JA_DB_PATH=./data-demo/demo.db node scripts/seed-demo.mjs
   DATA_DIR=./data-demo JA_DB_PATH=./data-demo/demo.db npm run dev
   ```
   Sign in as `client@demo.local`, `attorney@demo.local` or `admin@demo.local`. The password is `DEMO_PASSWORD` in `scripts/seed-demo.mjs`.

---

## Environment Variables

All configuration is read on the server (see `.env.example`, `src/lib/domain/runtime-config.ts`, and `src/lib/auth/auth.ts`):

| Variable | Default | Description |
| --- | --- | --- |
| `AI_PROVIDER` | `auto` | Provider selection: `auto` \| `anthropic` \| `gemini` \| `deterministic`. `auto` uses Claude when it has a key. `gemini` is for testing and works only under `npm run dev` |
| `ANTHROPIC_API_KEY` | — | Anthropic API key |
| `ANTHROPIC_MODEL` | `claude-opus-5-6` | Claude model ID. `claude-opus-5-6` needs 30-day data retention on the Anthropic account; `claude-opus-5-5` does not |
| `ANTHROPIC_EFFORT` | `medium` | `low` \| `medium` \| `high` \| `xhigh` \| `max` |
| `GEMINI_API_KEY` | — | Google key, for testing with made-up files |
| `GEMINI_MODEL` | `gemini-3.8-flash` | Gemini model ID |
| `GEMINI_THINKING_LEVEL` | — | `low` \| `medium` \| `high`; some models also take `minimal` or `xhigh` |
| `COURTLISTENER_API_TOKEN` | — | Lets Steve search published court opinions for attorneys and administrators (`src/lib/legal/courtlistener.ts`) |
| `AI_MAX_CONCURRENT_REQUESTS` | `5` | Max concurrent AI scan requests across uploads |
| `AI_MIN_REQUEST_INTERVAL_MS` | `0` | Optional minimum delay between request starts |
| `AI_MAX_RETRIES` | `4` | Per-task retries on transient errors |
| `AI_RETRY_BASE_DELAY_MS` | `1500` | Initial retry backoff (ms) |
| `AI_RETRY_MAX_DELAY_MS` | `15000` | Maximum retry backoff (ms) |
| `UPLOAD_MAX_FILES` | `500` | Max files per upload request |
| `UPLOAD_MAX_FILE_MB` | `50` | Max size per uploaded file (MB) |
| `UPLOAD_MAX_TOTAL_MB` | `300` | Max total upload payload size per request (MB) |
| `DATA_DIR` | `./data` | Local directory for SQLite DB and archived evidence files |
| `DATABASE_URL` | — | Optional PostgreSQL connection string (`SUPABASE_DB_URL`, `POSTGRES_URL`, `POSTGRES_PRISMA_URL`, and `POSTGRES_URL_NON_POOLING` are also supported); when set and `JA_DB_PATH` is unset, connects to Postgres instead of local SQLite (also supplies user/password/database for `CLOUD_SQL_CONNECTION_NAME` when set) |
| `CLOUD_SQL_CONNECTION_NAME` | — | Optional Google Cloud SQL instance connection name (`<project>:<region>:<instance>`). When set (and `JA_DB_PATH` is unset), connects via `@google-cloud/cloud-sql-connector` using the shared GCP Workload Identity / service account credentials so `0.0.0.0/0` does not need to be opened in Cloud SQL Authorized Networks |
| `CLOUD_SQL_IP_TYPE` | `PUBLIC` | Cloud SQL Connector IP type (`PUBLIC` \| `PRIVATE` \| `PSC`) |
| `CLOUD_SQL_AUTH_TYPE` | `PASSWORD` | Cloud SQL Connector auth mode (`PASSWORD` \| `IAM`) |
| `CLOUD_SQL_USER` / `CLOUD_SQL_PASSWORD` / `CLOUD_SQL_DATABASE` | — | Optional DB credential overrides for `CLOUD_SQL_CONNECTION_NAME` (otherwise parsed from `DATABASE_URL` or `PGUSER`/`PGPASSWORD`/`PGDATABASE`) |
| `JA_DB_PATH` | `<DATA_DIR>/justice-amplified.db` | Optional override for the SQLite database file path (also keeps local tests isolated when `DATABASE_URL` is set) |
| `GCS_BUCKET_NAME` | — | Optional Google Cloud Storage bucket name for uploaded evidence files (falls back to local `DATA_DIR` when unset) |
| `GCS_PROJECT_ID` | — | Optional GCP project ID (`GCP_PROJECT_ID` is also supported) |
| `GCS_CLIENT_EMAIL` | — | Service account email for GCS signed uploads and server reads/writes (`GCP_SERVICE_ACCOUNT_EMAIL` is also supported) |
| `GCS_WORKLOAD_IDENTITY_AUDIENCE` | — | Keyless Workload Identity Provider audience (`//iam.googleapis.com/projects/.../workloadIdentityPools/.../providers/...`); alternatively set `GCP_PROJECT_NUMBER`, `GCP_WORKLOAD_IDENTITY_POOL_ID`, and `GCP_WORKLOAD_IDENTITY_PROVIDER_ID` |
| `GCS_OIDC_AUDIENCE` | — | Optional OIDC audience override passed to `@vercel/oidc` when exchanging tokens |
| `GCS_PRIVATE_KEY` | — | Optional static service account PEM private key (not needed with Workload Identity Federation) |
| `GCS_SERVICE_ACCOUNT_JSON` | — | Alternative single-variable static service account JSON (raw or base64-encoded) |
| `ENABLE_DEMO_USERS` | `false` | Set to `true` outside `NODE_ENV=production` to allow seeding demo users |
| `ADMIN_BOOTSTRAP_EMAIL` | — | Optional one-time admin bootstrap email (runs when zero admin accounts exist) |
| `ADMIN_BOOTSTRAP_PASSWORD` | — | Password for the bootstrapped admin account (minimum 12 characters) |
| `ADMIN_BOOTSTRAP_NAME` | `Platform Administrator` | Display name for the bootstrapped admin account |
| `ADMIN_BOOTSTRAP_ORG` | — | Optional organization name for the bootstrapped admin account |
| `SUPPORT_EMAIL` / `SUPPORT_PHONE` | see `.env.example` | Shown in the footer and Contact. The phone number is left out until it is set |
| `STRIPE_SECRET_KEY` | — | Stripe key. Without it, choosing a plan sends a request to the team and charges nothing |
| `STRIPE_WEBHOOK_SECRET` | — | Checks that updates sent to `/api/billing/webhook` come from Stripe |
| `STRIPE_ALLOW_LIVE` | `false` | Live keys are refused until this is `true` |
| `STRIPE_EXPECTED_ACCOUNT` | — | The Stripe account you mean to use. Checked by `scripts/check-stripe.mjs` |
| `OUTBOUND_MAIL_ENABLED` | `false` | Allows contact form copies and notes to a case team |
| `REMINDERS_ENABLED` | `false` | Allows reminder emails, for people who turned them on in Account Settings |
| `RESEND_API_KEY` / `MAIL_FROM` | — | Mail service key and sender. `REMINDER_FROM_EMAIL` is still read |
| `LIKELIHOOD_VALIDATED_METHOD` | — | Lets an attorney's reviewed assessment replace Steve's estimate. Leave empty until the firm has tested that method on past results |
| `CRON_SECRET` | — | Bearer token the reminder job must send |

### Super administrators

No account gets this level automatically. Grant the first one on the server with `node scripts/grant-super-admin.mjs`; after that, a super administrator can grant others from a user's page. Each change needs their password and a reason, and is written to an audit log that cannot be edited.

### GitHub sign-in

GitHub is no longer offered. People who already connected it can still use it from "Trouble signing in?" on the sign-in page while the GitHub keys stay set. Keep those keys until they have all set a password.

---

## Local Data Storage Layout

All user data, case records, and uploaded evidence stay on local disk under `DATA_DIR` (defaults to `./data`):

```text
data/
├── justice-amplified.db       # SQLite database (WAL mode, foreign keys enabled)
├── originals/<matterId>/      # Immutable archived copies of uploaded files
└── working/<matterId>/        # Isolated working copies read during AI extraction
```

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Next.js development server |
| `npm run build` | Build production bundle (`next build`) |
| `npm run start` | Start production server (`next start`) |
| `npm run typecheck` | Run TypeScript type checking (`tsc`, without a saved cache) |
| `npm test` | Run Vitest unit test suite (`vitest run`) |
| `npm run test:e2e` | Run Playwright end-to-end tests (`playwright test`) against a built app (`npm run build` first) and local mock AI server. Set `E2E_BROWSER=msedge` to use Edge |

---

## Project Structure

```text
src/
├── app/
│   ├── api/
│   │   ├── admin/             # admin user management & matter access endpoints
│   │   ├── auth/              # login, logout, register, me (profile/settings)
│   │   ├── matters/           # matter CRUD, upload, documents, facts, questions, contradictions, deadlines, chat, next-steps, opposing-party, client-role, export
│   │   ├── samples/           # sample matter generator endpoint
│   │   └── security/          # attorney/staff/admin security audit log endpoint
│   ├── legal/                 # terms, privacy and service notices
│   ├── login/                 # authentication page
│   ├── portal/                # authenticated workspace entry
│   ├── start/                 # 10-step public guided intake funnel
│   └── page.tsx               # marketing landing page
├── components/
│   ├── AppShell.tsx           # authenticated workspace shell & mode switcher
│   ├── admin/                 # admin oversight, user management, security & telemetry views
│   ├── auth/                  # sign-in & client registration UI
│   ├── dashboard/             # case folders, clients & search
│   ├── client/                # case summary, facts, timeline, viewer
│   ├── counsel/               # memo, evidence review, drafts, review requests
│   ├── intake/                # file/folder upload & intake wizard
│   ├── marketing/             # public landing page UI
│   ├── metrics/               # pilot timing & trust metrics view
│   ├── messages/              # messages between people on a case
│   ├── settings/              # account settings window
│   ├── shell/                 # header, footer & contact
│   ├── start/                 # 10-step public intake funnel UI
│   ├── steve/                 # the assistant
│   └── workspace/             # attorney review workspace, evidence, memo & drafting
└── lib/
    ├── ai/                    # AI calls & house writing style
    ├── assistant/             # what Steve asks and raises
    ├── auth/                  # session auth, scrypt hashing, rate limiting & API guards
    ├── domain/                # Supabase Postgres / SQLite schema & queries, types, validation & runtime config
    ├── export/                # intake packet & courtroom binder PDF generation
    ├── pipeline/              # file ingestion, AI extraction, throttling, provenance & re-run safety
    ├── samples/               # sample contract-dispute cases
    └── errors.ts              # shared user-facing error helpers
tests/
├── unit/                      # Vitest unit & integration tests
└── e2e/                       # Playwright workflow specs & mock Claude server setup
```
