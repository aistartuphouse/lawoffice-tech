# lawoffice.tech

**AI-Assisted Legal Intake & Case Workspace** — built by combining `lawoffice-tech/main`'s visual design, copy, and route structure with the full-stack Next.js application from `lawfirm-test`.

Runs out of the box in **zero-key local mode** (local SQLite via `node:sqlite`, local disk archive under `DATA_DIR`, and deterministic AI mode). Designed to pair with **Google Cloud SQL (PostgreSQL)** and **Google Cloud Storage** when moving to cloud infrastructure.

Every extracted fact, timeline entry, dispute element, and figure is linked directly back to its original uploaded file and page, with immutable local evidence preservation and matter-scoped access control.

---

## Core Capabilities

- **Evidence-First Intake & Preservation**
  - Public 10-step guided case intake funnel (`src/components/start/StartIntakeFunnel.tsx`) and authenticated workspace intake wizard (`src/components/intake/IntakeWizard.tsx`) supporting single files and full folder trees (preserving `relativePath`).
  - SHA-256 content hashing and duplicate detection per matter (`src/lib/pipeline/ingest.ts`).
  - Untouched original files are archived locally under `DATA_DIR/originals/<matterId>/`, while AI processing reads isolated working copies in `DATA_DIR/working/<matterId>/`.
- **Multi-Provider AI Document Pipeline**
  - Supports **Google Gemini** (`@google/genai`), **OpenAI** (`openai`), **Anthropic** (`@anthropic-ai/sdk`), or zero-key **deterministic** mode (`AI_PROVIDER=auto` in `src/lib/domain/runtime-config.ts`).
  - Handles PDFs, images, `.docx`, `.eml`, `.csv`, and plain-text documents (`src/lib/pipeline/extractor.ts`).
  - Runs bounded-concurrency, retry-aware extraction (`src/lib/pipeline/ai-throttle.ts`), builds dispute elements, flags contradictions, generates client clarification questions, assesses client role (`src/lib/pipeline/client-role.ts`) and opposing party details (`src/lib/pipeline/opposing-party.ts`), and recommends client next steps (`src/lib/pipeline/client-steps.ts`).
  - Preserves prior attorney review decisions across re-analysis runs (`src/lib/pipeline/rerun-safety.ts`).
- **Attorney Verification Workspace, Deadlines & Source Viewer**
  - Structured review of extracted facts, contradiction alerts, dispute elements, deadlines & calendar (`DeadlinesTab.tsx`, `DeadlineCalendarTab.tsx`), next legal steps (`NextLegalStepsTab.tsx`), opposing party & client role panels, matter Q&A chat (`MatterChatBox.tsx`), and pilot stage timings (`src/components/workspace/AttorneyWorkspace.tsx`).
  - Side-by-side document & page inspector (`src/components/workspace/SourceViewer.tsx`).
  - Redacts attorney-only strategy notes when matters are viewed or exported by client accounts (`redactMatterForUser`).
- **Courtroom Binder & Intake Packet PDF Exports**
  - Generates downloadable **Intake Packet** (`?type=intake`) and **Courtroom / Small-Claims Binder** (`?type=binder`) PDFs (`src/lib/export/court-packets.ts`, `src/app/api/matters/[id]/export/route.ts`).
- **Local Authentication, Matter Isolation & Admin Oversight**
  - Salted `scrypt` password hashing, SHA-256 hashed HTTP-only session cookies, per-IP rate limiting (`auth_rate_limits`), temporary account lockouts after repeated failed logins, and security audit logging (`src/lib/auth/auth.ts`, `src/lib/auth/api-guard.ts`).
  - Public self-registration (`/api/auth/register`) creates `client` accounts only. An initial admin account can be bootstrapped once via `ADMIN_BOOTSTRAP_*` environment variables, and admins manage user accounts, roles, matter access, security logs, and pilot telemetry in `AdminView.tsx` (`/api/admin/users`, `/api/admin/access`). Non-production demo accounts can also be seeded when `ENABLE_DEMO_USERS=true`.

---

## Tech Stack

- **Framework:** Next.js 16 (App Router, Turbopack), React 19, TypeScript
- **Styling:** Tailwind CSS v4, Lucide icons (`lucide-react`)
- **Database:** Local SQLite fallback via Node.js built-in `node:sqlite` (`DatabaseSync`) by default; PostgreSQL (`pg` via `DATABASE_URL`) planned for **Google Cloud SQL** later. *(Current SQL files under `supabase/migrations/` are pure standard PostgreSQL DDL with no Supabase-specific dependencies.)*
- **Document & PDF Processing:** `pdfjs-dist`, `pdf-lib`, `mammoth`
- **AI SDKs:** `@google/genai`, `openai`, `@anthropic-ai/sdk`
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

   Out of the box, the app runs without any AI API keys in deterministic mode. To enable live AI scanning and analysis, add at least one provider key (`GEMINI_API_KEY`, `OPENAI_API_KEY`, or `ANTHROPIC_API_KEY`). To bootstrap an initial administrator account on first launch, set `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD` (at least 12 characters).

3. **Start the development server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000):
   - `/` — `lawoffice.tech` marketing landing page
   - `/start` — 10-step guided case intake funnel (supports file uploads and account creation/sign-in)
   - `/login` — Sign in or create a client account
   - `/portal` — Authenticated workspace (client dashboard, intake wizard, attorney verification workspace, source viewer, and admin oversight console; unauthenticated requests redirect to `/login`)
   - `/attorney` — Attorney Pro dashboard preview (with direct link to sign in / open live workspace)
   - `/admin` — Admin console preview (with direct link to sign in / open live console)

---

## Environment Variables

All configuration is read on the server (see `.env.example`, `src/lib/domain/runtime-config.ts`, and `src/lib/auth/auth.ts`):

| Variable | Default | Description |
| --- | --- | --- |
| `AI_PROVIDER` | `auto` | Provider selection: `auto` \| `gemini` \| `openai` \| `anthropic` \| `deterministic` |
| `GEMINI_API_KEY` | — | Google Gemini API key |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Gemini model ID |
| `GEMINI_THINKING_LEVEL` | `medium` | `minimal` \| `low` \| `medium` \| `high` |
| `OPENAI_API_KEY` | — | OpenAI API key |
| `OPENAI_MODEL` | `gpt-4.1-mini` | OpenAI model ID |
| `OPENAI_BASE_URL` | — | Optional custom OpenAI-compatible API base URL |
| `OPENAI_REASONING_EFFORT` | — | Reasoning effort for reasoning models (`none` \| `minimal` \| `low` \| `medium` \| `high` \| `xhigh` \| `max`) |
| `ANTHROPIC_API_KEY` | — | Anthropic API key |
| `ANTHROPIC_MODEL` | `claude-opus-5-5` | Anthropic model ID |
| `ANTHROPIC_EFFORT` | `medium` | `low` \| `medium` \| `high` \| `xhigh` \| `max` |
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
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm test` | Run Vitest unit test suite (`vitest run`) |
| `npm run test:e2e` | Run Playwright end-to-end tests (`playwright test`) against a built app (`npm run build` first) and local mock AI server |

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
│   ├── admin/                 # admin console preview page
│   ├── attorney/              # attorney dashboard preview page
│   ├── login/                 # authentication page
│   ├── portal/                # authenticated workspace entry
│   ├── start/                 # 10-step public guided intake funnel
│   └── page.tsx               # marketing landing page
├── components/
│   ├── AppShell.tsx           # authenticated workspace shell & mode switcher
│   ├── admin/                 # admin oversight, user management, security & telemetry views
│   ├── auth/                  # sign-in & client registration UI
│   ├── dashboard/             # case queue & triage dashboard
│   ├── intake/                # file/folder upload & intake wizard
│   ├── marketing/             # public landing page UI
│   ├── metrics/               # pilot timing & trust metrics view
│   ├── previews/              # public attorney & admin preview screens
│   ├── settings/              # account profile, avatar & preference modal
│   ├── start/                 # 10-step public intake funnel UI
│   └── workspace/             # attorney review workspace, deadlines, chat, client role, opposing party & source viewer
└── lib/
    ├── auth/                  # session auth, scrypt hashing, rate limiting & API guards
    ├── domain/                # Supabase Postgres / SQLite schema & queries, types, validation & runtime config
    ├── export/                # intake packet & courtroom binder PDF generation
    ├── pipeline/              # file ingestion, AI extraction, throttling, provenance & re-run safety
    ├── samples/               # sample contract-dispute cases
    └── errors.ts              # shared user-facing error helpers
tests/
├── unit/                      # Vitest unit & integration tests
└── e2e/                       # Playwright workflow specs & mock OpenAI server setup
```
