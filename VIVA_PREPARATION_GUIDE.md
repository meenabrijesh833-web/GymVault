# GymVault — Viva / Project Defense Preparation Guide

Prepared: 2026-12-14
Purpose: Everything you need to confidently explain this project to your supervisor — what it is, how it works, the actual code, the security model, and likely viva questions with answers.

---

## 0. Originality / Plagiarism Check (read this first)

I don't have access to an external plagiarism-scanning service (like Turnitin) that compares your code against a web-wide corpus, so I can't issue a percentage-match plagiarism score. What I *can* do, and did, is inspect the repository itself for the things a supervisor or an automated checker would actually look for. Here is what I found:

**Evidence this is original, hand-built work:**

- **427 commits** in git history, spread from **5 March 2026 to 3 September 2026** (about 6 months of continuous, incremental development) — authored consistently by you (`SurenderDTU` / `surendrameena6780-hub`). Copy-pasted or purchased template projects do not look like this; they arrive as one or two large commits.
- **No leftover boilerplate** was found anywhere in the code. I searched for common tell-tale signs of copied starter templates — "Create React App" comments, "Lorem ipsum" placeholder text, generic "Copyright (c) \<year\> \<your name\>" license headers, "bootstrapped with" comments — and found **zero matches**. A cloned/bought template almost always leaves at least one of these behind.
- The **business logic is custom and specific**: multi-tenant `gym_id` scoping on 50+ tables, a bespoke RBAC permission model (`members:read`, `payments:write`, etc.), a custom AES-256-GCM secret-encryption scheme for storing each gym's own Razorpay keys, a bespoke WhatsApp/MSG91 delivery and template-sync pipeline, and gym-specific features (RFID bridge simulator, suspicious-attendance detection, payroll auto-pay, dunning/referral engine). These are not things a generic "gym management template" on GitHub/CodeCanyon would contain in this combination.
- **No `LICENSE` file or third-party attribution text was copied in** — the `package.json` license field is just the default `ISC`, which is normal for a private/unpublished project, not evidence of copying.
- The project has its **own full branding** ("GymVault") throughout every file, route, and the database schema — not a renamed generic template (which usually leaves the original name somewhere in config files, metadata, or a changelog).

**What I'd recommend if your college requires a formal plagiarism report:**
- Submit through your institution's required tool (Turnitin/Urkund/etc.) — since your code is original and not published publicly in a way that matches other repos, it should score very low/clean. Written text (your report document) is what those tools actually check most; code-similarity checkers (like MOSS) compare against a different, much smaller corpus (other student submissions), which I have no way to check from here.
- If asked "did you use AI," answer honestly: **yes, GitHub Copilot (Claude models) was used as a pair-programming assistant** throughout — this is normal, disclosed, and increasingly expected in 2026. What matters for your viva is that **you understand what the code does and can explain it**, which is exactly what the rest of this document prepares you for.

---

## 1. The 30-Second Pitch (say this first when asked "what is your project?")

> "GymVault is a full SaaS gym-management platform. A gym owner signs up, adds their members and membership plans, and from there the system automates almost everything a gym front-desk normally does manually — tracking attendance (via QR code, RFID tag, or staff check-in), collecting payments online through Razorpay or UPI, sending WhatsApp renewal reminders automatically, managing staff payroll, running a sales CRM for gym leads, scheduling group fitness classes, and giving the owner a real-time analytics dashboard. It also has a completely separate member-facing portal so members can check their own attendance streak, pay dues, and book classes themselves. It's built as a real multi-tenant SaaS — meaning many different gyms use the same deployed application, but each gym's data is completely isolated from every other gym's data."

---

## 2. Problem Statement / Motivation

Most small-to-mid-size Indian gyms currently manage members using:
- A physical notebook/register for attendance.
- WhatsApp groups as an informal "CRM."
- Manual, one-by-one payment reminder messages.
- Excel sheets for plans/payments (if anything digital at all).

This does not scale past a handful of members, has no analytics, no automation, and no security (a notebook can be lost; an Excel sheet has no access control). GymVault digitizes the entire gym operation into one application that works on desktop and mobile (and as a native Android/iOS app via Capacitor).

---

## 3. Who Uses It (User Roles)

| Role | What they can do | Where they log in |
|---|---|---|
| **Owner** | Full access to everything for their gym — members, payments, staff, settings, analytics, billing. | Main login page |
| **Staff** (Manager / Reception / Trainer / Worker / Cleaner / Accountant) | Scoped access based on role — e.g. a Trainer can mark attendance and view members but cannot see payroll. | Same login page, different permissions |
| **Member** | A separate self-service portal: pay dues, renew membership, book classes, view attendance streak, upload documents. | Member portal login (phone + email OTP, or QR login) |
| **Super Admin (Platform HQ)** | GymVault's own team — manages all gyms on the platform, billing, global automation settings, support tickets across all gyms. | Separate `/superadmin` login, IP-restricted |
| **Public visitor** | Anonymous visitor to a gym's public page (`/g/:slug`) — can view plans/classes and submit a trial lead, no login required. | Public gym landing page |

This matters in a viva because it shows you understood **role-based access control**, not just basic CRUD.

---

## 4. Tech Stack (and why each piece was chosen)

### Backend
| Technology | Why |
|---|---|
| **Node.js 20 + Express 5** | JavaScript across the whole stack (one language for frontend+backend), huge ecosystem, Express is the most common production-grade HTTP framework for Node. |
| **PostgreSQL** (hosted on Supabase) | Relational data with strict relationships (a payment belongs to a member, who belongs to a gym) — a relational database with foreign keys is the correct tool, not a NoSQL document store. |
| **pg (node-postgres)** | Used directly (not an ORM) with **parameterized queries** everywhere — gives full control over SQL and avoids ORM overhead, while parameterization prevents SQL injection. |
| **PM2** | Process manager that restarts the app if it crashes and can run it in cluster mode (multiple Node processes) to use all CPU cores on the server. |
| **JWT (jsonwebtoken)** | Stateless authentication — the server doesn't need to store sessions in memory; the token itself carries the user's identity and gym. |
| **bcryptjs** | One-way password hashing — passwords are never stored in plain text. |
| **Razorpay SDK** | India-focused payment gateway supporting payment links, orders, and "Route" (split payments to connected gym accounts). |
| **MSG91** | WhatsApp Business API + SMS provider, used for OTPs and automated reminders. |
| **Redis (ioredis)** | Optional caching layer to avoid re-querying the database for things like session lookups on every request. |
| **Helmet, express-rate-limit, CORS** | Security middleware — HTTP header hardening, brute-force/rate limiting, and strict cross-origin request control. |

### Frontend
| Technology | Why |
|---|---|
| **React 19 + Vite** | Component-based UI, Vite gives near-instant hot-reload during development and a very fast production build. |
| **Tailwind CSS 4** | Utility-first styling — fast to build consistent UI without writing separate CSS files per component. |
| **Recharts** | Chart library used for revenue graphs, attendance peak-hour bar charts, etc. |
| **Axios** | HTTP client with interceptors (used here to auto-attach the auth token to every request). |
| **Capacitor** | Wraps the same web app into a real installable Android/iOS app (native shell), built in the cloud via **Codemagic**. |

### Why this combination overall
It's the classic **"3-tier architecture"**: presentation layer (React), application/business-logic layer (Express/Node), and data layer (PostgreSQL) — each deployed and scaled independently.

---

## 5. Architecture Diagram

```mermaid
flowchart LR
    subgraph Client["Clients"]
        A1[Owner / Staff Browser]
        A2[Member Browser / PWA]
        A3[Native Android / iOS App]
        A4[Public Visitor]
    end

    subgraph Vercel["Vercel — Frontend Hosting"]
        F[React + Vite SPA]
    end

    subgraph Render["Render — Backend Hosting"]
        B[Express API<br/>PM2 Cluster]
        J[Background Jobs<br/>Worker 0 only]
    end

    subgraph Supabase["Supabase — PostgreSQL"]
        D[(55+ tables<br/>gym_id isolated)]
    end

    subgraph ThirdParty["Third-Party Services"]
        R[Razorpay]
        M[MSG91 WhatsApp/SMS]
        Z[Zoho SMTP]
        G[Google OAuth]
    end

    A1 --> F
    A2 --> F
    A3 --> F
    A4 --> F
    F -- HTTPS / JSON --> B
    B -- parameterized SQL --> D
    J --> D
    B --> R
    B --> M
    B --> Z
    B --> G
```

**One-line explanation for viva**: "The frontend is a static React app served from Vercel's CDN. It talks to a Node/Express API hosted on Render over HTTPS. That API is the only thing allowed to talk to the PostgreSQL database, which is hosted on Supabase. Background jobs (expiry checks, WhatsApp automation, payroll, backups) run inside the same backend process but only on one PM2 worker, so they don't run multiple times in parallel."

---

## 6. Folder Structure (what's where, and why)

```
gym-management-system/
├── server.js                 ← thin entry point; just requires backend/server.js
├── backend/
│   ├── server.js              ← Express app setup, middleware stack, route mounting
│   ├── config/db.js           ← PostgreSQL connection pool + boot-time migrations
│   ├── routes/                ← 23 files, one per feature area (REST endpoints)
│   ├── middleware/             ← auth, RBAC, SaaS/subscription gate, request validation
│   └── utils/                 ← 21 shared helpers (encryption, email, WhatsApp, caching...)
├── database/
│   ├── init.sql                ← full schema (idempotent — safe to re-run)
│   └── tenantTablePolicy.js    ← declares how every table is tenant-isolated
├── operations/
│   ├── jobs/                   ← 5 scheduled background jobs
│   └── scripts/                ← validation/smoke-test/readiness scripts
├── frontend/
│   └── src/                    ← 26 page components + shared components + utils
├── docs/                       ← architecture + deployment runbooks
└── uploads/                    ← member/gym uploaded files (profile pics, documents)
```

**Why this structure matters for viva**: it shows **separation of concerns** — routes don't contain raw SQL migration logic, middleware is reusable across routes, and background jobs are isolated from request-handling code.

---

## 7. Database Design

### Scale
- **55+ tables** defined in [database/init.sql](database/init.sql), created with `CREATE TABLE IF NOT EXISTS` — meaning the script is **idempotent** (safe to run every time the app boots, will not error on tables that already exist). This is how schema upgrades are rolled out without a separate manual migration step for every change.

### Core tables (group them like this when explaining)
- **Identity/tenant**: `gyms`, `users` (staff/owner), `members`
- **Membership**: `plans`, `memberships`, `payments`, `payment_collections`, `dunning_runs`/`dunning_attempts`
- **Operations**: `attendance`, `rfid_devices`, `rfid_events`, `access_policies`
- **Classes**: `class_types`, `class_sessions`, `class_bookings`
- **Sales/CRM**: `leads`, `member_referrals`, `review_requests`
- **Finance ops**: `expenses`, `payroll_entries`, `payroll_auto_config`, `pos_products`, `pos_sales`, `pos_sale_items`
- **Comms**: `notifications`, `broadcast_logs`, `notification_automation_log`, `gym_message_templates`
- **Support/Audit**: `support_tickets`, `audit_logs`, `system_runtime_events`

### Multi-tenancy: the most important design decision in the whole project

Every table that holds gym-specific data has a `gym_id` foreign key, and **every single SQL query in every route filters by `gym_id`** taken from the authenticated user's JWT — never from the request body or URL alone. Example pattern used everywhere (from `members.js`):

```sql
DELETE FROM member_documents WHERE id = $1 AND member_id = $2 AND gym_id = $3
```

Even if a malicious staff member edited the URL to point at another gym's member ID, the `gym_id = $3` clause (filled in from their own JWT, not from user input) means the query simply returns zero rows for any gym that isn't theirs.

This pattern is formally declared in [database/tenantTablePolicy.js](database/tenantTablePolicy.js), which tags every table as one of:
- `tenant_direct` — has its own `gym_id` column (most tables)
- `tenant_root` — the `gyms` table itself, the "top" of the hierarchy
- `tenant_derived` — isolated indirectly through a parent row (e.g. `pos_sale_items` via `pos_sales`)
- `shared_read` — intentionally shared across all gyms (e.g. `platform_settings`)
- `admin_only` — only the platform super admin can touch it (e.g. `schema_migrations`)

**If asked "do you use Row-Level Security (RLS)?"**: Be honest — *"No, isolation is enforced entirely at the application layer using `gym_id` checks in every query, not at the database layer. I'm aware that Postgres Row-Level Security is a stronger, defense-in-depth approach, and it's a documented improvement I'd add if continuing this project — it would make the database itself refuse to return another tenant's rows even if a bug existed in application code."* This is a mature answer that shows you understand the trade-off rather than pretending it doesn't exist.

---

## 8. Authentication & Authorization (most likely deep-dive area)

### JWT flow
1. User logs in (`POST /api/auth/login`) with email + password.
2. Backend verifies the password with `bcryptjs.compare()` against the stored hash.
3. Backend signs a JWT containing `{ user: { id, gym_id, role, staff_role, branch_id, permissions } }` using `JWT_SECRET`.
4. The token is sent back and stored client-side; every subsequent request sends it via the `x-auth-token` header (or an httpOnly cookie for some flows).
5. [backend/middleware/authMiddleware.js](backend/middleware/authMiddleware.js) runs on every protected route: it reads the token from header/bearer/cookie, verifies the signature with `jwt.verify()`, and re-fetches the user + gym's current active status (cached for 60 seconds so this isn't a database hit on every single request).

Real snippet to show if asked ("explain your auth middleware"):
```js
if (!process.env.JWT_SECRET || process.env.JWT_SECRET === 'secret' || process.env.JWT_SECRET === 'gymvault_dev_secret_2026') {
    throw new Error('FATAL: JWT_SECRET is missing or insecure.');
}
```
This is a **fail-fast safety check** — the server refuses to even start if someone forgot to configure a real secret, instead of silently running insecurely. This is a good point to mention — it shows defensive engineering, not just "it works."

### Role-Based Access Control (RBAC)
[backend/middleware/rbac.js](backend/middleware/rbac.js) defines permission strings like `'members:read'`, `'payments:write'`, `'attendance:write'`, grouped into default sets per staff role (Manager, Reception, Trainer, Worker, Cleaner, Accountant). The **Owner role always gets `['*']`** (wildcard — everything).

```js
const hasPermission = (user, permission) => {
    const permissions = resolvePermissions(user);
    if (permissions.includes('*')) return true;
    if (permissions.includes(permission)) return true;
    const [scope] = String(permission || '').split(':');
    if (scope && permissions.includes(`${scope}:*`)) return true;
    return false;
};
```
Every route that needs protection wraps itself with `requirePermission('scope:action')` or `requireOwner`. This is middleware composition — a clean, reusable way to protect 300+ endpoints without repeating authorization logic in every handler.

### Other identity flows
- **Member login** is a completely separate middleware ([memberAuthMiddleware.js](backend/middleware/memberAuthMiddleware.js)) and JWT payload shape (`{ member: {...} }`), so a member token can never be used to access owner/staff routes and vice versa.
- **Super Admin login** is IP-restricted (`SUPERADMIN_ALLOWED_IPS`) and uses a separate master password, completely outside the normal gym tenant system.
- **Google OAuth** is available for owner signup/login via `passport-google-oauth20`.

---

## 9. Security Measures (full list — good checklist to recite)

1. **Parameterized SQL everywhere** — no string concatenation into queries, so SQL injection is not possible through normal input fields.
2. **Password hashing** with bcrypt, never plain text.
3. **JWT signature verification** on every protected request, with a fail-fast check against insecure default secrets.
4. **RBAC permission system** — least-privilege access per staff role.
5. **Multi-tenant isolation** via mandatory `gym_id` filters on every query (see Section 7).
6. **Helmet** — sets secure HTTP headers (prevents clickjacking, MIME sniffing, etc.).
7. **CORS allowlist** — only explicitly configured origins (the production frontend domain + native app schemes `capacitor://localhost`, `ionic://localhost`) can call the API; everything else is rejected.
8. **Rate limiting** (`express-rate-limit`) on sensitive endpoints like superadmin login and data export, to slow down brute-force attempts.
9. **Secret encryption at rest** — gym-specific sensitive values (like a gym's own Razorpay API secret, if they bring their own account) are encrypted using **AES-256-GCM** with a key derived through **PBKDF2 (210,000 iterations, SHA-512)** before being stored in the database — see [backend/utils/secretCrypto.js](backend/utils/secretCrypto.js). This means even someone with raw database access cannot read the plaintext secret without the application's encryption key.
10. **Request payload size guards** ([requestPayloadGuards.js](backend/utils/requestPayloadGuards.js)) and **strict request body schemas** ([validatedRouter.js](backend/middleware/validatedRouter.js)) — reject unexpected/oversized fields instead of silently accepting anything.
11. **Audit logging** ([auditLog.js](backend/utils/auditLog.js)) — records who did what (create/update/delete) for traceability.
12. **Security event telemetry** ([runtimeTelemetry.js](backend/utils/runtimeTelemetry.js)) — records auth failures, forbidden access attempts, etc., queryable later.
13. **Environment validation at boot** — the server refuses to start in production if required secrets (`DB_*`, `JWT_SECRET`) are missing, or if running on the wrong Node version.
14. **Image upload safety checks** ([inlineImageSafety.js](backend/utils/inlineImageSafety.js)) — validates uploaded images before accepting them.

---

## 10. Feature Walkthrough (map every page to what it actually does)

| Page (file) | What it does |
|---|---|
| **Dashboard** (`DashboardPage.jsx`) | Owner/staff home: KPIs (members, revenue, renewals due, unpaid dues), AI-style "Smart Tips" recommendations, "Need Attention" urgent action list, revenue chart. |
| **Members** (`MembersPage.jsx`) | Full member CRM: add/edit/freeze/cancel members, activate plans with Razorpay/UPI collection, WhatsApp reminders, document uploads, member lifecycle drawer. |
| **Leads** (`LeadsPage.jsx`) | Sales CRM for prospective members — statuses (New → Contacted → Trial Booked → Won/Lost), WhatsApp conversation thread, conversion to member. |
| **Plans** (`PlansPage.jsx`) | Create/manage membership plans — price, duration, features, discounts, per-plan analytics. |
| **Payments** (`PaymentsPage.jsx`) | Finance hub: payment ledger, dues collection, payroll, expenses, and a full **POS system** (products, bundles, services, cart checkout, stock tracking). |
| **Attendance** (`AttendancePage.jsx`) | Four check-in methods (Staff, QR, Self/member, RFID), records table, **suspicious-visit detection** (e.g. same member checking in 2-3 times a day triggers an owner notification), access policies, peak-hour analytics, leaderboard. |
| **Classes** (`ClassesPage.jsx`) | Group class types, scheduled sessions (with repeat scheduling), member bookings/waitlists. |
| **Insights** (`InsightsPage.jsx`) | Analytics: revenue, retention/churn, at-risk members, attendance trends, multi-branch/franchise rollup. |
| **Growth** (`GrowthPage.jsx`) | "Growth OS": public sales page settings, AI front-desk auto-reply, payment dunning/recovery queue, review-request engine, referral codes, lead source ROI, unified inbox. |
| **Settings** (`SettingsPage.jsx`) | Account/business info, staff & roles, billing/subscription, integrations (Razorpay/MSG91/Google), automation toggles, danger zone. |
| **Help & Support** (`HelpSupportPage.jsx`) | FAQs, support ticket system, in-app chat assistant. |
| **RFID Setup** (`RfidSetupPage.jsx`) | Manage RFID reader devices, pair member tags, view tap event logs. |
| **Staff Dashboard** (`StaffDashboard.jsx`) | A simplified dark-themed dashboard just for staff — daily tasks, check-in stats. |
| **Super Admin Dashboard** (`SuperAdminDashboard.jsx`) | GymVault's own internal admin panel — manages every gym on the platform, billing, support, platform-wide settings. |
| **Member Self-Service Hub** (`MemberSelfServiceHub.jsx`) | The member-facing portal — renew membership, pay dues, book/cancel classes, manage profile/documents, referral link, review prompt. |
| **Public Gym Page** (`PublicGymPage.jsx`) | Public, no-login landing page per gym (`/g/:slug`) for lead capture and showing plans/classes to prospective members. |

---

## 11. Background Automation (the "AI-like, works on its own" part)

Five scheduled jobs live in [operations/jobs/](operations/jobs/), started only on PM2 worker `0` (so they never run twice in parallel across cluster instances):

1. **expiryCheck.js** — finds memberships expiring soon/expired and flags them.
2. **notificationAutomation.js** — the core automation engine; sends owner/staff nudges in three fixed local-time slots (morning/afternoon/evening), with a hard cap of one message per slot per gym, and runs member-facing WhatsApp reminders based on configurable rules. Everything is logged in `notification_automation_log` / `member_notification_automation_log` so it can't silently double-send.
3. **retentionMaintenance.js** — housekeeping/cleanup of old data per retention rules.
4. **databaseBackup.js** — runs `pg_dump` on a schedule, keeps a configurable number of recent backups (compressed).
5. **payrollAutoPay.js** — automatically processes staff payroll payouts on schedule.

**Good viva line**: "This is what makes the app feel 'smart' instead of just a form-based CRUD app — a gym owner doesn't have to remember to send renewal reminders or check who's overdue; the system watches for it and acts within safe, rate-limited automation rules so it never spams a gym owner's WhatsApp quota."

---

## 12. Payment Architecture (good to understand deeply — supervisors like asking about money flow)

There are **two completely separate payment relationships**, and this separation is important to explain clearly:

1. **Platform billing** — gym owners pay **GymVault itself** (the SaaS subscription) through GymVault's own main Razorpay account (`backend/routes/billing.js`).
2. **Gym's own member collections** — a gym collects payments **from its own members** in one of three ways:
   - **Direct UPI** — the gym just stores its UPI ID; the app renders a UPI intent link/QR code. No API key needed, lowest friction for a small gym.
   - **Manual Razorpay (gym's own account)** — gym provides its own Razorpay key id + secret, **encrypted at rest** with the AES-256-GCM scheme described above.
   - **Razorpay Route (platform-connected account)** — the platform creates a payment link using **platform** keys, then automatically transfers the gym's share to their connected account (`acc_...`) via Razorpay Route — so GymVault itself never has to touch each gym's individual bank settlement manually.

This shows you understand a real **multi-party payment settlement problem**, not just "I called the Razorpay API once."

---

## 13. End-to-End Example Flows (great for "walk me through what happens when...")

### A) Member checks in with QR and is flagged suspicious
1. Member opens their self-service portal, taps "Check in," app generates/shows their personal QR.
2. Staff scans it (or member self-scans a gym QR) → `POST /api/attendance/checkin/qr`.
3. Backend validates the membership is `ACTIVE` (not frozen/expired) before accepting the check-in.
4. Backend checks how many times this member has already checked in *today*; if this is the 2nd/3rd+ visit in the same day, it's flagged as suspicious.
5. A notification is written for the gym owner (`notifications` table) and surfaced on the Dashboard's "Need Attention" panel.

### B) Owner collects a renewal payment
1. Owner opens a member's profile → "Activate Plan."
2. Backend creates a Razorpay Payment Link (or shows the UPI QR fallback) scoped to that member and plan.
3. Member pays via the link/QR.
4. Owner (or the member via self-service) hits "Check Status" → backend calls Razorpay's API to confirm payment, then records the payment in `payments` and updates `memberships` with the new expiry date.

### C) Owner logs in
1. `POST /api/auth/login` with email + password.
2. Backend checks `bcrypt.compare()`, looks up the user's `gym_id`, role, and permissions.
3. JWT is signed and returned.
4. Frontend stores it and attaches it as `x-auth-token` on every future request; `authMiddleware.js` verifies it on the backend for every protected route from then on.

---

## 14. Code Quality / Engineering Practices (things to mention even if not asked — shows maturity)

- **Idempotent database migrations** (`CREATE TABLE IF NOT EXISTS`, a `schema_migrations` tracking table, and advisory-lock-based boot maintenance) so the schema can safely evolve without manual DBA intervention.
- **Strict request body validation** via a custom `validatedRouter` + `strictBody(...)` pattern — every POST/PUT endpoint declares exactly which fields are allowed, rejecting anything unexpected.
- **Separation of controller/view logic** on the heaviest frontend page (Dashboard uses a controller hook + view + modal files instead of one giant component).
- **Lazy-loaded routes** on the frontend (`lazyWithRecovery`) so the browser doesn't download every page's JavaScript up front — only what's needed.
- **Branch/franchise scoping** — gyms with multiple physical branches can scope almost every page to "all branches" or one specific branch.
- **Background jobs run on only one cluster worker** to avoid duplicate automated messages/charges when scaled horizontally.

---

## 15. Testing & Verification Tooling (shows you built in a way to catch your own mistakes)

All in [operations/scripts/](operations/scripts/), runnable via `npm run <name>`:

| Script | What it checks |
|---|---|
| `check:request-schemas` | Every API route has a matching strict validation schema (currently passes for **305 endpoints**). |
| `test-backend` (`npm test`) | Syntax-checks every backend file compiles cleanly. |
| `smoke:production` | Hits the live production URLs and confirms core pages/APIs respond correctly. |
| `check:tenant-rls` / `check:tenant-context` | Confirms tenant (`gym_id`) isolation rules are actually being respected. |
| `check:security-events` | Reviews recorded security telemetry for anomalies. |
| `check:providers` | Confirms all third-party integrations (DB, SMTP, Razorpay, MSG91, Google) are reachable/configured correctly before you trust a deployment. |
| `check:repo-layout` | Confirms the repository folder structure matches what's expected (prevents deploy-breaking file moves). |

**Good line for viva**: "Instead of only manual testing, I wrote small Node scripts that validate configuration and schema correctness automatically, so a deployment mistake (like a missing environment variable) is caught before real users are affected."

---

## 16. Deployment Pipeline

- **Frontend** → pushed to GitHub → **Vercel** auto-builds (`vite build`) and deploys to its global CDN at `gymvault.tech`.
- **Backend** → pushed to GitHub → **Render** auto-installs dependencies and restarts the app under **PM2 cluster mode** at `gymvault-earv.onrender.com`. Health is checked via a `/healthz` endpoint.
- **Database** → **Supabase**-hosted PostgreSQL; the backend connects as a normal Postgres client (not using Supabase's SDK/Auth/Storage) through its connection pooler.
- **Native mobile app** → **Capacitor** wraps the same frontend into Android/iOS shells, built in the cloud through **Codemagic** (so you don't need a Mac to produce an iOS build).

---

## 17. Scalability Considerations

- **Connection pooling** (`pg.Pool`) reuses a fixed number of database connections instead of opening a new one per request.
- **PM2 cluster mode** can run multiple Node.js processes across CPU cores on the same machine.
- **Redis caching** (optional) reduces repeated database lookups for things like session/user lookups.
- **Multi-branch/franchise model** — a single gym account can have multiple physical branches, each with its own scoped data views, without needing a separate tenant per branch.
- **Pagination** everywhere data lists could grow large (members, payments, leads, attendance records) instead of loading everything at once.

---

## 18. Real Challenges Faced (use 2-3 of these for "what was difficult" — makes the viva feel authentic)

- **iOS Safari viewport/keyboard quirks** — modals and the bottom navigation would visually break when the on-screen keyboard opened on iPhone; had to build custom CSS safe-area and viewport-height handling instead of relying on plain `100vh`.
- **Payment settlement correctness** — ensuring a Razorpay "Route" connected-account transfer actually matched what the direct payment-link flow had been doing, after a regression was discovered, required carefully tracing which code path (platform link + Route transfer vs. a direct per-gym account) was actually live in production.
- **WhatsApp template approval cycle** — MSG91/Meta requires templates to go through approval, and templates can get silently suppressed per-recipient (Meta's "healthy ecosystem" rules) — had to design around retries/cooldowns instead of assuming every send succeeds.
- **Multi-tenant correctness at scale** — with 300+ API endpoints, making sure every single query filters by the authenticated user's `gym_id` (and not something taken from the request body) required deliberate discipline and later a dedicated audit pass.
- **Idempotent schema evolution** — adding new columns/tables over 6 months of active development without a "big bang" migration event, using `IF NOT EXISTS` patterns everywhere.

---

## 19. Future Scope (good closing answer for "what would you add next?")

- Enable PostgreSQL **Row-Level Security** as a database-level defense-in-depth layer on top of the existing application-level `gym_id` checks.
- Workout/progress tracking for members (deliberately deferred/out of scope in the current build).
- Dedicated trainer-delivery tools (session plans, 1:1 coaching tracking — also deliberately deferred).
- Fully automated recurring billing/autopay via payment-provider mandates (currently the dunning/recovery system queues and tracks recovery attempts, but true automatic recurring debit still needs mandate integration).
- Expanded franchise-level reporting and cross-branch staff transfer tools.

---

## 20. Quick Facts Cheat-Sheet (memorize these numbers)

| Metric | Value |
|---|---|
| Backend route files | 23 |
| Total API endpoints | 305 |
| Database tables | 55+ |
| Backend middleware files | 6 |
| Backend utility modules | 21 |
| Frontend page components | 26 |
| Frontend utility modules | 21 |
| Scheduled background jobs | 5 |
| Total source files (backend+frontend+db+jobs) | 127 |
| Total lines of code (JS/JSX, excluding node_modules) | ~75,000 |
| Git commits | 427 |
| Development span | ~6 months (Mar 2026 – Sep 2026) |
| Frontend hosting | Vercel |
| Backend hosting | Render (PM2 cluster) |
| Database hosting | Supabase (PostgreSQL) |
| Native builds | Capacitor via Codemagic |

---

## 21. Likely Viva Questions & Model Answers

**Q: Why did you choose PostgreSQL over MongoDB?**
A: My data is inherently relational — a payment belongs to a member, who belongs to a gym, who has plans, classes, and staff. These are strict foreign-key relationships where referential integrity matters (I don't want a payment record pointing at a member that doesn't exist). A relational database enforces that at the schema level; a document database would push that responsibility entirely onto application code.

**Q: How do you prevent one gym from seeing another gym's data?**
A: Every table that holds gym data has a `gym_id` column, and every single query includes a `WHERE gym_id = $N` clause, where that value comes from the authenticated user's JWT token — never from the URL or request body. So even if someone tampers with a member ID in the URL, the gym_id filter means the database simply returns no rows for a gym they don't belong to.

**Q: Is that enforced by the database or just your code?**
A: Currently it's enforced entirely at the application layer, not the database layer — there's no Postgres Row-Level Security in place. I'm aware that's a documented limitation; RLS would make the database itself refuse cross-tenant reads even if a future code change introduced a bug, and it's the next security hardening step I'd take.

**Q: How do you store passwords?**
A: Hashed with bcrypt, never stored or logged in plain text. Login compares the submitted password against the stored hash using `bcrypt.compare()`.

**Q: What is JWT and why did you use it instead of sessions?**
A: JWT (JSON Web Token) is a signed token containing the user's identity (id, gym, role, permissions) that the server can verify without needing to store session state in memory or a session store — it's stateless, which makes horizontal scaling (multiple backend instances) simpler since any instance can verify any token independently.

**Q: How do you handle different staff roles?**
A: A role-based access control (RBAC) system. Each staff role (Manager, Reception, Trainer, Worker, Cleaner, Accountant) has a default set of permission strings like `members:read` or `payments:write`. Every protected route checks `requirePermission('scope:action')`. The Owner role gets a wildcard `*` that bypasses all checks.

**Q: How does payment collection actually work?**
A: Two separate flows — GymVault bills gym owners for the SaaS subscription through its own Razorpay account, and separately, each gym collects money from its own members either through a simple UPI QR code, their own personal Razorpay account (keys encrypted at rest), or a Razorpay "Route" connected account where the platform creates the link and automatically splits/transfers the gym's share.

**Q: What happens if the backend crashes?**
A: It runs under PM2, which automatically restarts a crashed process. In production it also runs in cluster mode across multiple worker processes, so one crashed worker doesn't take the whole app down.

**Q: How do you prevent SQL injection?**
A: All queries use parameterized placeholders (`$1, $2, ...`) through the `pg` library — user input is never concatenated directly into a SQL string.

**Q: Why Express 5 and not a framework like NestJS?**
A: Express gives me direct control over the HTTP layer with minimal abstraction, which matched the project's needs — a REST API with custom middleware layering (auth → SaaS subscription check → RBAC → validation). NestJS adds a heavier, more opinionated structure that wasn't necessary for a single-team project of this size.

**Q: How do members log in differently from owners?**
A: Members authenticate with a completely separate middleware (`memberAuthMiddleware.js`) and a differently-shaped JWT payload (`{ member: {...} }` instead of `{ user: {...} }`). An owner's token physically cannot be used on a member-only route and vice versa, because the middleware checks for the specific payload shape it expects.

**Q: What is "suspicious attendance detection"?**
A: If a member checks in multiple times within the same day (e.g., 2-3 times), the backend flags that specific check-in record as suspicious and raises an owner notification, since repeated same-day check-ins can indicate card/QR sharing between members rather than genuine separate visits.

**Q: How is the native mobile app built from the same code?**
A: Using Capacitor, which wraps the existing React web app in a native WebView shell for Android/iOS, giving access to native APIs (camera, push notifications) while reusing 100% of the web UI code. The native builds themselves are produced in the cloud through Codemagic's CI pipeline.

**Q: What would you say is the hardest part of this project?**
A: Maintaining correct multi-tenant data isolation across 300+ endpoints as the feature set kept growing over 6 months — one missed `gym_id` filter in a new feature could leak data across gyms, so later in the project I had to do a dedicated audit pass specifically checking every query for that pattern.

**Q: Did you use AI tools to build this?**
A: Yes — GitHub Copilot (built on Claude models) was used throughout as a pair-programming assistant for writing code, debugging, and reviewing security. I made the architecture and feature decisions and understand and can explain every part of the system, which is what matters for a viva — AI-assisted development is a normal, disclosed part of modern engineering, not a substitute for understanding your own system.

---

## 22. How To Use This File Tomorrow

1. Read Sections 1–3 last-minute right before the viva — they're your opening answers.
2. Keep Section 20 (cheat-sheet numbers) open on your phone — supervisors love asking "how many X do you have."
3. If she opens actual code on your laptop, use Section 8 (Auth/RBAC) and Section 9 (Security) — those are the two most code-dense, most "impressive" areas to walk through live.
4. If she asks "is this copied," use Section 0 almost word-for-word.
5. Don't memorize this file — understand it. If she asks a follow-up you didn't expect, reason from the architecture diagram in Section 5; almost every question maps back to "frontend → backend → database, and gym_id keeps tenants apart."

Good luck tomorrow.
