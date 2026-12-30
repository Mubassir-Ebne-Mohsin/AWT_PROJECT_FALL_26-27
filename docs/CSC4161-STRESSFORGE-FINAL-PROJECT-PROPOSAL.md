# CSC4161 Final Project Proposal

---

## 3.1 Cover Details

**Project title:** STRESSFORGE — Full-Stack System Architecture Stress-Testing & Multi-Region Failure Simulation Platform

**Group number:** `[Group No.]` &nbsp;&nbsp; **Semester:** `[Fall 2026–2027]` &nbsp;&nbsp; **Submitted to:** `[Faculty Name]`

| Class SL | Student ID | Name | Section | Main responsibility (frontend / backend / both) |
|---|---|---|---|---|
| `[1]` | `[XX-XXXXX-X]` | `[Member 1 Name]` | `[Section]` | `[Both / Backend / Frontend]` |
| `[2]` | `[XX-XXXXX-X]` | `[Member 2 Name]` | `[Section]` | `[Both / Backend / Frontend]` |
| `[3]` | `[XX-XXXXX-X]` | `[Member 3 Name]` | `[Section]` | `[Both / Backend / Frontend]` |
| `[4]` | `[XX-XXXXX-X]` | `[Member 4 Name]` | `[Section]` | `[Both / Backend / Frontend]` |

---

## 3.2 Problem Statement

Software engineers, system-design learners, and engineering teams regularly design distributed backend architectures—combining API gateways, load balancers, application servers, caches, queues, workers, and relational databases—without a fast, reproducible way to test how those designs behave under traffic spikes, resource saturation, or regional outages before writing infrastructure code. Today, teams rely on static diagramming tools (such as draw.io or Lucidchart) that cannot calculate latency or failure cascades, or they spend significant time and cloud budget provisioning staging environments and running live load tests only to discover obvious bottlenecks late in development. Meanwhile, computer-science instructors and reviewers lack a unified web platform where learners can visually build architectures, run deterministic stress simulations, compare design revisions, submit graded challenge solutions, and receive structured peer review in one place.

---

## 3.3 Objectives

1. **Full-Stack Visual Architecture Modeling & Deterministic Simulation:** A registered user can log in via the Next.js web app, create a multi-component architecture design on the interactive canvas, save it to PostgreSQL through the NestJS API, run a deterministic stress simulation, and inspect real calculated throughput, error rates, bottleneck nodes, and latency percentiles (p50/p95/p99).
2. **Immutable Versioning, Side-by-Side Comparison & Export:** Every design save atomically increments its revision and records an immutable version snapshot so users can restore prior versions, compare any two revisions with server-computed comparability checks, annotate designs with notes, and export JSON/PDF reports.
3. **Multi-Region Outage Simulation (Region Lab):** Users can configure multi-region topologies (`us-east`, `eu-west`, `ap-south`), network latencies, routing failover policies, and regional deployment outages, submit PostgreSQL-leased simulation runs, and inspect baseline-versus-outage results.
4. **Role-Based Workflows with Strict Least Privilege:** Five database-backed non-inheriting roles (`User`, `Instructor`, `Reviewer`, `Support`, `Admin`) are enforced on both NestJS guards and Next.js routes—enabling Instructors to publish and grade challenges, Reviewers to inspect and comment only on explicitly granted designs, Support staff to triage user reports, and Admins to manage user roles/suspensions and view live aggregate metrics without accessing private design content.
5. **Responsive, Real-Data Frontend Backed by Documented API:** At least 16 distinct Next.js App Router pages consume exclusively real NestJS API endpoints (documented in Swagger/OpenAPI) with browser and server validation, loading/empty/error states, httpOnly cookie session management, and desktop/mobile Figma alignment.

---

## 3.4 Scope

**In scope:**
- User registration, email/password login, OAuth linking, httpOnly refresh-cookie session persistence, profile/settings management, and role-based access control (`User`, `Instructor`, `Reviewer`, `Support`, `Admin`).
- Full CRUD, archiving, duplication, immutable version history, version restore, version comparison, notes, revocable read-only share links, and PDF/JSON reporting for architecture designs.
- Interactive visual architecture canvas, deterministic discrete-event simulation engine, load-ladder testing, verified deterministic fix suggestions, and Region Lab multi-region outage experiments.
- Community Gallery (browse, inspect, remix public designs), Instructor-authored Challenges with learner attempt submissions and feedback, Reviewer grants and threaded design comments, User Support ticket reporting and Support Inbox triage, and Admin user/role/audit management with a live aggregate metrics dashboard.
- Full Swagger/OpenAPI documentation (`/docs`, `/docs-json`), PostgreSQL/TypeORM relational persistence with transactions and migrations, Redis-backed rate limiting, and responsive Next.js App Router UI.

**Out of scope:**
- Provisioning live cloud infrastructure (AWS/GCP/Kubernetes/Terraform) or executing real network load tests against external production servers.
- Billing, paid subscription tiers, or payment gateway integration.
- Unvalidated or always-on generative AI features (any optional AI assistant endpoints remain strictly disabled by default and gated behind explicit server configuration; deterministic simulation and core workflows operate 100% without AI).
- Native desktop/mobile applications (delivery is a responsive web application).

---

## 3.5 Users and Roles

STRESSFORGE enforces **non-inheriting, database-backed account roles** (`user_roles` table) checked by `PermissionGuard` on every privileged API request. Holding `Admin` does **not** inherit `Reviewer`, `Instructor`, or `Support` permissions and never grants read access to private user designs.

| Role | What they can do in the API | Pages they can see |
|---|---|---|
| **Guest (Public)** | Register (`POST /v1/auth/register`), login (`POST /v1/auth/login`), check username availability, browse public gallery (`GET /v1/gallery`), view public shared designs (`GET /v1/shares/:token`), read health/docs. | `/`, `/login`, `/register`, `/gallery`, `/gallery/[id]`, `/share/[token]`, `/templates`, `/examples`, `/components`, `/learn`, `/about`, `/how-it-works`, `/privacy`, `/terms` |
| **User (Base Member)** | Full CRUD on own designs, versions, notes, shares, and simulation runs; compare revisions; run Region Lab experiments; publish/remix gallery posts; attempt challenges and view progress; grant/revoke reviewers on own designs; submit and reply to own support reports; manage own account/password. | All public pages + `/dashboard`, `/designs`, `/new/*`, `/designs/[id]`, `/designs/[id]/[tab]`, `/designs/[id]/report`, `/designs/[id]/share`, `/compare`, `/reports`, `/reports/[id]`, `/region-lab/*`, `/challenges`, `/challenges/[id]`, `/progress`, `/support`, `/support/[id]`, `/settings`, `/settings/[section]` |
| **Instructor** | All `User` permissions + `CHALLENGE_MANAGE`: create, edit, publish, archive, and duplicate own challenges (`/v1/instructor/challenges`), list learner submissions, and post structured grading feedback. | All `User` pages + `/instructor/challenges`, `/instructor/challenges/[id]` |
| **Reviewer** | All `User` permissions + `REVIEW_READ`: list designs explicitly shared with them (`GET /v1/reviews/shared-with-me`), read granted design snapshots, and create/edit/delete review comments. | All `User` pages + `/reviews`, `/reviews/[id]` |
| **Support** | All `User` permissions + `SUPPORT_INBOX_READ` / `SUPPORT_INBOX_REPLY`: view all user support reports, post replies and internal notes, set status/priority, merge/unmerge duplicates, and manage saved reply templates. | All `User` pages + `/support` (Support Inbox mode), `/support/[id]` |
| **Admin** | All `User` permissions + `ADMIN_USERS_READ`, `ADMIN_ROLES_GRANT`, `ADMIN_AUDIT_READ`, `ADMIN_USERS_SUSPEND`, `ADMIN_METRICS_READ`: search/suspend/restore users, grant/revoke roles with immutable audit logging, view/export live aggregate metrics (never private designs). | All `User` pages + `/admin/dashboard`, `/admin/dashboard/wall`, `/admin/users` |

---

## 3.6 System Architecture

```mermaid
flowchart LR
    B["Browser (Desktop / Mobile)"]
    N["Next.js 16 App Router (TypeScript)<br/>- Server Component route shells<br/>- Client UI + TanStack Query<br/>- AuthGate redirects anon to /login<br/>- Access JWT kept in memory<br/>- httpOnly cookie sf_refresh sent to /v1/auth"]
    A["NestJS 11 REST API (/v1/*)<br/>- Helmet, CORS (credentials: true), cookie-parser<br/>- Global Guard Chain:<br/>  1. ThrottlerGuard (Redis)<br/>  2. AuthGuard (verifies JWT)<br/>  3. RolesGuard & PermissionGuard (DB roles)<br/>- ZodValidationPipe + AllExceptionsFilter<br/>- AuthService creates JWT + httpOnly sf_refresh<br/>- Simulation & Region Lab Engines"]
    DB[("PostgreSQL 17 (TypeORM)<br/>Users, Roles, Audit, Designs,<br/>Versions, Runs, Challenges,<br/>Reviews, Region Lab, Support")]
    R[("Redis<br/>Rate-limit store &<br/>Bull job queues")]

    B -- "HTTPS / UI interaction" --> N
    N -- "REST JSON + Authorization: Bearer JWT<br/>+ httpOnly Cookie sf_refresh (/v1/auth)" --> A
    A -- "TypeORM Repositories &<br/>ACID Transactions" --> DB
    A -- "Throttle & Queues" --> R
```

**Authentication Lifecycle Summary:**
1. **JWT Creation:** On `POST /v1/auth/register` or `POST /v1/auth/login`, NestJS `AuthService` hashes/verifies passwords using **Argon2** (`argon2`), signs a short-lived JWT access token (`@nestjs/jwt`), and sets an **`httpOnly`, `SameSite=Lax` refresh cookie (`sf_refresh`, scoped strictly to `/v1/auth`)**.
2. **Frontend Storage:** The browser stores `sf_refresh` in an inaccessible `httpOnly` cookie (protected against XSS). `AuthProvider` stores the short-lived access JWT only in React client memory and restores sessions on reload via `POST /v1/auth/refresh` (with `credentials: "include"`).
3. **Verification & Protection:** On every protected API call, NestJS executes `ThrottlerGuard` → `AuthGuard` (verifies JWT signature, expiry, and `sessionsRevokedAt`) → `RolesGuard` → `PermissionGuard` (reads granted roles live from PostgreSQL `user_roles`). On the frontend, `AuthGate` redirects unauthenticated users on protected routes to `/login?next=<path>`.

---

## 3.7 Backend Description

### (a) Entities and Relationships

All tables live in PostgreSQL and are managed via TypeORM entities and versioned migrations (containing both **one-to-many** and **many-to-many** relationships):

| Entity (Table) | Main Fields | Relationships |
|---|---|---|
| `User` (`users`) | `id` (UUID PK), `email` (unique), `passwordHash`, `displayName`, `username`, `role`, `accountStatus`, `sessionsRevokedAt`, `createdAt`, `updatedAt` | **1:N** to `SavedDesign`, `DesignRun`, `GalleryPost`, `RegionLabExperiment`, `ReviewComment`, `RoleAudit`; **M:N** with `SavedDesign` (as Reviewer via `review_grants`) and **M:N** with `Challenge` (via `challenge_attempts`). |
| `UserRole` (`user_roles`) | `userId` (UUID PK), `role` (`instructor\|reviewer\|support\|admin` PK), `grantedBy` (UUID FK), `grantedAt` | **M:N join** linking `users` to non-inheriting grantable roles; `grantedBy` references `users.id`. |
| `RoleAudit` (`role_audit`) | `id` (UUID PK), `actorId`, `targetUserId`, `action`, `role`, `createdAt` | **N:1** to `users` (actor and target); immutable compliance trail for every role/suspension change. |
| `SavedDesign` (`designs`) | `id` (UUID PK), `ownerId` (UUID FK), `name`, `description`, `source`, `templateId`, `schemaVersion`, `graph` (JSONB), `traffic` (JSONB), `revision`, `archivedAt`, `createdAt`, `updatedAt` | **N:1** to `users`; **1:N** to `DesignVersion`, `DesignRun`, `DesignNote`, `DesignShare`, `ReviewGrant`, `ReviewComment`. |
| `DesignVersion` (`design_versions`) | `id` (UUID PK), `designId` (UUID FK), `revision`, `graph` (JSONB), `traffic` (JSONB), `fingerprint`, `createdAt` | **N:1** to `designs` (immutable revision snapshots supporting restore and comparison). |
| `DesignRun` (`design_runs`) | `id` (UUID PK), `designId` (UUID FK), `ownerId`, `revision`, `result` (JSONB), `status`, `createdAt` | **N:1** to `designs` and `users` (persisted deterministic simulation outcomes). |
| `DesignNote` & `DesignShare` (`design_notes`, `design_shares`) | Note: `id`, `designId`, `body` (<=2000 chars), `updatedAt`; Share: `id`, `designId`, `tokenHash`, `revokedAt` | **N:1** to `designs` (notes and revocable read-only public share tokens). |
| `ReviewGrant` (`review_grants`) | `id` (UUID PK), `designId` (UUID FK), `reviewerId` (UUID FK), `grantedBy`, `revokedAt`, `createdAt` | **Explicit M:N join table** between `designs` and reviewer `users` (one design can have multiple reviewers; one reviewer can review multiple designs). |
| `ReviewComment` (`review_comments`) | `id` (UUID PK), `grantId` (UUID FK), `designId`, `authorId`, `body`, `createdAt`, `updatedAt` | **N:1** to `review_grants`, `designs`, and `users`. |
| `GalleryPost` (`gallery_posts`) | `id` (UUID PK), `designId`, `authorId`, `title`, `summary`, `tags`, `snapshot` (JSONB), `publishedAt` | **N:1** to `users` and `designs` (published templates/examples eligible for remixing). |
| `Challenge` & `ChallengeAttempt` (`challenges`, `challenge_attempts`) | Challenge: `id`, `instructorId`, `title`, `status`, `spec` (JSONB); Attempt: `id`, `challengeId`, `learnerId`, `designId`, `verdict`, `feedback` | **1:N** from Instructor `users` to `challenges`; **M:N** between Learner `users` and `challenges` through `challenge_attempts`. |
| `RegionLabExperiment` / `Version` / `Run` (`region_lab_*`) | Experiment: `id`, `ownerId`, `name`; Version: `revision`, `inputHash`, `snapshot` (JSONB); Run: `status`, `leaseExpiresAt`, `result` (JSONB) | **1:N** `users -> region_lab_experiments -> region_lab_versions / region_lab_runs`. |
| `SupportTicket` & `SupportMessage` (`support_*`) | Ticket: `id`, `reporterId`, `assigneeId`, `status`, `priority`, `subject`; Message: `id`, `ticketId`, `authorId`, `isInternal`, `body` | **1:N** `users -> support_tickets -> support_messages`; `support_saved_replies` scoped per Support agent. |

### (b) Planned Endpoints (Grouped by Module, Global Prefix `/v1`)

| Module | Method | Path | Purpose | Role Required |
|---|---|---|---|---|
| **Auth** | `POST` | `/v1/auth/register`, `/v1/auth/login` | Register account / authenticate & set `sf_refresh` cookie | Public |
| **Auth** | `POST` | `/v1/auth/refresh`, `/v1/auth/logout` | Refresh JWT access token / revoke session & clear cookie | Public (cookie) |
| **Auth / Account** | `GET` / `PATCH` | `/v1/auth/me`, `/v1/account/roles`, `/v1/account/profile` | Fetch current user, granted roles, and update profile | Authenticated (`User`) |
| **Designs** | `GET` / `POST` | `/v1/designs` | Paginated list (search/archive filter) & create design | `User` (owner) |
| **Designs** | `GET` / `PATCH` / `DELETE` | `/v1/designs/:id` | Read, update (with revision lock), or delete own design | `User` (owner) |
| **Designs** | `POST` | `/v1/designs/:id/archive`, `/unarchive`, `/duplicate` | Archive/restore or duplicate a design | `User` (owner) |
| **Designs** | `GET` / `POST` | `/v1/designs/:id/versions`, `/:revision/restore`, `/compare` | List/restore immutable revisions & compare two versions | `User` (owner) |
| **Designs** | `GET` / `POST` / `PATCH` / `DELETE` | `/v1/designs/:id/notes`, `/notes/:noteId` | Full CRUD on design engineering notes | `User` (owner) |
| **Designs** | `GET` / `POST` | `/v1/designs/:id/runs`, `/shares`, `/report` | List runs, create/revoke share links, generate report | `User` (owner) |
| **Simulation** | `POST` | `/v1/simulation/preview` | Run deterministic bottleneck & latency simulation | `User` |
| **Gallery** | `GET` / `POST` | `/v1/gallery`, `/v1/gallery/:id`, `/v1/gallery/:id/remix` | Browse public designs, publish, or remix into own library | Public (read) / `User` (write) |
| **Region Lab** | `GET` / `POST` / `PATCH` / `DELETE` | `/v1/region-lab/experiments`, `/experiments/:id` | CRUD & duplicate multi-region failure experiments | `User` (owner) |
| **Region Lab** | `POST` / `GET` | `/v1/region-lab/experiments/:id/runs`, `/runs/:id/results`, `/compare`, `/report` | Submit/cancel leased runs, fetch results, compare, export PDF/JSON | `User` (owner) |
| **Challenges** | `GET` / `POST` | `/v1/challenges`, `/v1/challenges/:id/attempt`, `/v1/attempts/:id/submissions` | Browse published challenges, start attempt, submit solution | `User` |
| **Instructor** | `GET` / `POST` / `PATCH` | `/v1/instructor/challenges`, `/:id/publish`, `/submissions/:id/feedback` | Author/publish/archive challenges & grade submissions | `Instructor` |
| **Reviews** | `POST` / `GET` / `PATCH` / `DELETE` | `/v1/designs/:id/reviews`, `/v1/reviews/shared-with-me`, `/v1/reviews/:id/comments` | Grant/revoke reviewers; inspect granted designs & comment | `User` (grant) / `Reviewer` |
| **Support** | `POST` / `GET` / `PATCH` | `/v1/support/reports`, `/v1/support/inbox`, `/v1/support/saved-replies` | Submit issue tickets; triage, reply, merge, saved replies | `User` (own) / `Support` (inbox) |
| **Admin / Roles** | `GET` / `POST` / `DELETE` | `/v1/admin/metrics`, `/v1/admin/users`, `/:id/roles`, `/:id/suspend`, `/v1/admin/audit` | Live aggregate metrics, user lookup, role grant/revoke, audit log | `Admin` |

### (c) Transaction Scenario

1. **Atomic Design Save & Immutable Version Snapshot (`DesignsService` / `DesignVersionsService`):** Inside `DataSource.transaction(async (m) => ...)`, updating a design atomically locks and verifies the expected `revision` in `designs`, increments `revision` and writes the updated `graph`/`traffic` JSONB, and inserts a matching immutable snapshot row into `design_versions`. If a concurrent edit causes a revision conflict (`409 CONFLICT`), or if the version insert or per-design version limit check fails, the entire transaction rolls back so `designs` and `design_versions` can never drift out of sync.
2. **Atomic Privileged Role Grant/Revoke & Audit Trail (`AccountRolesService`):** Inside a single TypeORM transaction, granting/revoking a role or suspending an account updates `user_roles` (and `users.accountStatus` / `sessionsRevokedAt` when revoking access) AND inserts an immutable entry into `role_audit`. If the audit write fails, the role change rolls back—guaranteeing zero unaudited privilege mutations.

### (d) Backend Bonus Features

- **TypeORM Migrations (`migration:run` / `migration:rollback`):** Reproducible relational schema evolution across all modules.
- **Immutable Audit Logs & Custom Decorators:** `role_audit` and support audit tables plus `@Public()`, `@CurrentUser()`, and `@RequirePermission(...)` metadata decorators.
- **Global Interceptors, Filters & Middleware:** `ResponseEnvelopeInterceptor` (uniform success envelope), `AllExceptionsFilter` (single `ErrorResponseDto` contract with zero leaked stack traces), and `RequestLoggerMiddleware`.
- **Redis Rate Limiting & Bull Queues:** `@nestjs/throttler` with Redis storage (`ReliableThrottlerStorage` with dedicated live-preview bucket) and `@nestjs/bull` background workers.
- **OpenAPI/Swagger & PDF Export:** `@nestjs/swagger` mounted at `/docs` and `/docs-json` (driving TypeScript API client generation) plus server-side PDF report generation via `pdf-lib` and optional `MailsModule` (`nodemailer`).
- *Note on rubric alignment:* Password hashing uses **`argon2`** (modern memory-hard successor to `bcrypt`) and DTO validation uses **`nestjs-zod` + global `ZodValidationPipe`** with strict separate Create/Update DTO schemas (providing equivalent strict runtime validation and shared OpenAPI/frontend schema typing).

---

## 3.8 Frontend Description

### (a) Page List (16 Distinct Core Pages Across All Roles)

| Page | Route | Role | Server or Client | Main Components | API Endpoints Called |
|---|---|---|---|---|---|
| **Landing / Home** | `/` | Public | Server shell + Client CTA | `LandingHero`, `FeatureHighlights`, `TopBar` | None (static marketing) |
| **Login** | `/login` | Public | Server shell + Client form | `LoginForm`, `SocialButtons` | `POST /v1/auth/login`, `GET /v1/auth/providers` |
| **Register** | `/register` | Public | Server shell + Client form | `RegisterForm`, `UsernameCheck` | `POST /v1/auth/register`, `POST /v1/auth/username-availability` |
| **User Dashboard** | `/dashboard` | `User` | Server shell + Client view | `Dashboard`, `RecentDesigns`, `QuickActions`, `ProgressSummary` | `GET /v1/designs`, `GET /v1/progress/challenges`, `GET /v1/notifications` |
| **Designs Library** | `/designs` | `User` | Server shell + Client list | `DesignsList`, `SearchBar`, `ArchiveFilter`, `Pagination` | `GET /v1/designs`, `POST /v1/designs/:id/archive`, `/duplicate`, `DELETE /v1/designs/:id` |
| **Create Design** | `/new`, `/new/template`, `/new/import` | `User` | Server shell + Client flow | `NewDesignHub`, `TemplatePicker`, `JsonImporter` | `POST /v1/designs`, `POST /v1/designs/prepare` |
| **Design Workspace** | `/designs/[id]`, `/designs/[id]/[tab]` | `User` | Server shell + Client canvas | `ArchitectureCanvas`, `Inspector`, `TrafficEditor`, `SimResults`, `NotesDrawer`, `VersionHistory` | `GET/PATCH /v1/designs/:id`, `POST /v1/simulation/preview`, `GET/POST /v1/designs/:id/notes`, `/versions` |
| **Compare & Reports** | `/compare`, `/designs/[id]/report` | `User` | Server shell + Client view | `VersionCompare`, `ReportView`, `PdfExporter` | `GET /v1/designs/:id/compare`, `GET /v1/designs/:id/report` |
| **Design Share & Public View** | `/designs/[id]/share`, `/share/[token]` | `User` / Public | Server shell + Client view | `ShareManager`, `ReviewGrantForm`, `ReadOnlyCanvas` | `GET/POST /v1/designs/:id/shares`, `POST /v1/designs/:id/reviews`, `GET /v1/shares/:token` |
| **Community Gallery** | `/gallery`, `/gallery/[id]` | Public / `User` | Server shell + Client list | `GalleryGrid`, `TagFilter`, `RemixButton` | `GET /v1/gallery`, `GET /v1/gallery/:id`, `POST /v1/gallery/:id/remix` |
| **Region Lab** | `/region-lab/experiments`, `/experiments/[id]`, `/runs/[id]` | `User` | Server shell + Client lab | `RegionLabList`, `RegionLabWorkspace`, `RegionResultsView`, `RunCompare` | `GET/POST/PATCH /v1/region-lab/experiments`, `POST .../runs`, `GET .../results`, `/report` |
| **Challenges & Progress** | `/challenges`, `/challenges/[id]`, `/progress` | `User` | Server shell + Client view | `ChallengeList`, `ChallengeDetail`, `AttemptSubmitter`, `ProgressChart` | `GET /v1/challenges`, `POST /v1/challenges/:id/attempt`, `POST /v1/attempts/:id/submissions`, `GET /v1/progress/challenges` |
| **Instructor Challenges** | `/instructor/challenges`, `/instructor/challenges/[id]` | `Instructor` | Server shell + Client view | `InstructorChallengeList`, `ChallengeEditorForm`, `SubmissionGrader` | `GET/POST/PATCH /v1/instructor/challenges`, `GET .../submissions`, `POST .../feedback` |
| **Reviewer Queue & Detail** | `/reviews`, `/reviews/[id]` | `Reviewer` | Server shell + Client view | `SharedWithMeList`, `ReviewViewer`, `CommentThread` | `GET /v1/reviews/shared-with-me`, `GET /v1/reviews/:id`, `GET/POST/PATCH/DELETE /v1/reviews/:id/comments` |
| **Support & Inbox** | `/support`, `/support/[id]` | `User` / `Support` | Server shell + Client view | `ReportDialog`, `SupportList`, `SupportInbox`, `SavedRepliesPanel` | `GET/POST /v1/support/reports`, `GET/PATCH /v1/support/inbox`, `/v1/support/saved-replies` |
| **Admin Dashboard & Users** | `/admin/dashboard`, `/admin/dashboard/wall`, `/admin/users` | `Admin` | Server shell + Client view | `AdminMetricsCharts`, `WallBoard`, `UserSearchTable`, `RoleManager`, `AuditTable` | `GET /v1/admin/metrics`, `/v1/admin/users`, `POST/DELETE .../roles`, `POST .../suspend`, `GET /v1/admin/audit` |
| **Account Settings** | `/settings`, `/settings/[section]` | `User` | Server shell + Client form | `ProfileForm`, `PasswordForm`, `OAuthLinks`, `ExportDeletePanel` | `PATCH /v1/account/profile`, `POST /v1/auth/password`, `GET /v1/account/export` |

*(Additional static reference pages also exist in `web/src/app/`: `/templates`, `/examples`, `/components`, `/learn/[topic]`, `/about`, `/how-it-works`, `/privacy`, `/terms`.)*

### (b) Folder Structure (`web/src/app/`)

```text
web/src/app/
├── layout.tsx                  # Root layout (fonts, Providers, AppShell, AuthGate)
├── globals.css
├── not-found.tsx
├── page.tsx                    # Public landing page (/)
├── login/page.tsx              # Sign in (/login)
├── register/page.tsx           # Registration (/register)
├── auth/complete/page.tsx      # OAuth callback completion
├── dashboard/page.tsx          # Authenticated user dashboard
├── new/
│   ├── page.tsx                # New design chooser
│   ├── blank/page.tsx
│   ├── template/page.tsx
│   └── import/page.tsx
├── designs/
│   ├── page.tsx                # Paginated designs library (URL search/filter)
│   └── [id]/
│       ├── page.tsx            # Interactive architecture canvas & simulation
│       ├── [tab]/page.tsx      # Dynamic workspace tabs (versions, notes, runs)
│       ├── report/page.tsx     # Printable / PDF architecture report
│       └── share/page.tsx      # Share links & reviewer grants
├── compare/page.tsx            # Side-by-side version comparison
├── gallery/
│   ├── page.tsx                # Community gallery
│   └── [id]/page.tsx           # Gallery detail & remix
├── region-lab/
│   ├── page.tsx                # Region Lab overview
│   ├── experiments/
│   │   ├── page.tsx            # Experiments list
│   │   └── [id]/page.tsx       # Experiment editor & run launcher
│   └── runs/[id]/page.tsx      # Multi-region run results & export
├── challenges/
│   ├── page.tsx                # Published challenges list
│   └── [id]/page.tsx           # Challenge detail & submission
├── progress/page.tsx           # Learner progress summary
├── instructor/
│   └── challenges/
│       ├── page.tsx            # Instructor challenge manager
│       └── [id]/page.tsx       # Challenge editor & learner submissions
├── reviews/
│   ├── page.tsx                # Designs shared with Reviewer
│   └── [id]/page.tsx           # Read-only design review + comments
├── support/
│   ├── page.tsx                # User tickets / Support agent inbox
│   └── [id]/page.tsx           # Ticket conversation & internal notes
├── admin/
│   ├── dashboard/
│   │   ├── page.tsx            # Live aggregate admin metrics charts
│   │   └── wall/page.tsx       # Full-screen wallboard mode
│   └── users/page.tsx          # User search, suspend/restore, role grant, audit
├── settings/
│   ├── page.tsx                # Account settings
│   └── [section]/page.tsx      # Dynamic settings sections (profile, security, data)
├── share/[token]/page.tsx      # Public read-only shared design
└── templates/ | examples/ | components/ | learn/[topic]/ | about/ | how-it-works/
```

### (c) Forms and Validation Rules

All forms validate in the browser (Zod schemas + controlled React form state) before submission and surface server API error envelopes (`400` field errors, `401` invalid credentials, `403` insufficient role, `409` duplicate email/username or optimistic revision conflict):

| Form | Fields | Validation Rules |
|---|---|---|
| **Register** | `displayName`, `username`, `email`, `password` | `displayName` trimmed 1–60 chars; `username` alphanumeric/underscore 3–30 chars + live availability check; valid email <=254 chars; strong password min length; maps `409` email/username conflict inline. |
| **Login** | `email`, `password` | Non-empty valid email and password; surfaces `401` credential error and `403` suspended account notice without leaking which field failed. |
| **Design Create / Save & Traffic** | `name`, `description`, `graph` nodes/edges, `traffic` RPS/mix | `name` 1–100 chars; strict node/edge schema caps; finite non-negative RPS/latency bounds; `409` stale revision banner with reload/merge guidance. |
| **Design Note** | `body` | Trimmed non-empty string, max 2,000 chars; max 100 notes per design; `409 NOTE_CHANGED` conflict warning. |
| **Challenge Editor (Instructor)** | `title`, `description`, `difficulty`, `targetMetrics`, `starterGraph` | Required title/prompt; valid numeric p95/error-rate grading targets; valid architecture graph JSON before publish. |
| **Review Comment (Reviewer)** | `body` | Non-empty trimmed text within character cap; restricted to active non-revoked `ReviewGrant`. |
| **Support Report & Agent Reply** | `subject`, `category`, `body`, (`status`, `priority`, `isInternal` for Support) | Non-empty subject & body; allowed status/priority enums; explicit visual badge for internal Support-only notes. |
| **Admin Role Grant / Suspend** | `userId`, `role` (`instructor\|reviewer\|support\|admin`) | Valid UUID target; grantable role enum only (`user` immutable); confirmation modal before suspend/revoke. |

### (d) Authentication on the Frontend

- **Login & Registration:** Forms submit to `POST /v1/auth/login` or `POST /v1/auth/register` with `credentials: "include"`. NestJS returns the user profile + short-lived JWT access token in the JSON envelope and sets the `httpOnly`, `SameSite=Lax` refresh cookie `sf_refresh` (path `/v1/auth`).
- **Session Restoration:** `AuthProvider` stores the access token in memory only (never `localStorage`) and calls `POST /v1/auth/refresh` on app load whenever a session hint is present to silently restore the session.
- **Protected Routes & Role Guards:** `AppShell` wraps routes in `AuthGate`. If `isProtected(route)` is true and `status === "anon"`, `AuthGate` immediately redirects via `router.replace("/login?next=" + encodeURIComponent(path))`. Role-specific navigation and views (`/admin/*`, `/instructor/*`, `/reviews/*`, `/support` inbox) query `GET /v1/account/roles` and render an access-denied screen (`403`) if the user lacks the required permission (backed by hard server-side `PermissionGuard` enforcement).
- **Logout:** Calling `signOut()` sends `POST /v1/auth/logout` (clearing `sf_refresh` server-side), clears in-memory auth state, and calls `queryClient.clear()` so no private cached data persists across accounts.

### (e) Rendering Choices

- **Server Components (SSR / Static Generation):** Every `app/**/page.tsx` file and `app/layout.tsx` is a Server Component shell by default. Public reference and marketing routes (`/`, `/about`, `/how-it-works`, `/components`, `/learn/[topic]`, `/templates`, `/examples`, `/privacy`, `/terms`) render clean HTML on the server for fast initial paint and SEO without shipping unnecessary client JS.
- **Client Components (`"use client"`):** Interactive application workspaces—`AppShell`, `AuthProvider`, `LoginForm`, `RegisterForm`, `ArchitectureCanvas`, `RegionLabWorkspace`, `DesignsList`, `ChallengeDetail`, `ReviewViewer`, `SupportInbox`, and `AdminMetricsCharts`—opt into `"use client"` because they require pointer/keyboard canvas manipulation, React state, TanStack Query caching/polling, browser-side form validation, theme toggling, and live session handling.

### (f) Frontend Bonus Features

- **URL-Synced Search, Filter & Pagination:** `/designs`, `/gallery`, and `/challenges` persist search queries, filters (e.g., archived/tag), and page state in URL query parameters.
- **Dashboard Charts & Wall Mode:** Live aggregate system charts on `/admin/dashboard` (plus full-screen `/admin/dashboard/wall`) and latency/throughput visualizers in Designs and Region Lab.
- **Dark / Light Theme:** Persisted theme toggle via `next-themes`.
- **Toast Notifications & Command Palette:** Non-blocking action feedback via `sonner` and global keyboard command palette (`Ctrl+K`) via `cmdk`.
- **Client/Server PDF Export:** Downloadable architecture and multi-region simulation PDF reports via `pdf-lib`.

---

## 3.9 Figma Design

**Figma file SS:** `[Paste "Anyone with the link can view" Figma file screenshot / URL here]`  
**Prototype link:** `[Paste clickable Figma prototype URL here]`

*Style Guide Page Included:* Colour palette (light & dark tokens), typography (`Archivo` display, `Instrument Sans` body, `JetBrains Mono` metrics/code), buttons, form inputs (default/focus/error), cards, badges, and empty/loading state components.

| Screen | Route | Desktop Frame (1440 px) | Mobile Frame (390 px) | Error / Empty State |
|---|---|---|---|---|
| Style Guide & Components | *(Figma Page 0)* | Yes | N/A | Yes (form error + empty list components) |
| Landing / Home | `/` | Yes | **Yes** | N/A |
| Login | `/login` | Yes | **Yes** | **Yes** (validation & 401 error state) |
| Register | `/register` | Yes | **Yes** | **Yes** (validation & 409 conflict state) |
| User Dashboard | `/dashboard` | Yes | **Yes** | Yes (first-time empty state) |
| Designs Library | `/designs` | Yes | **Yes** | **Yes** (empty search & no-designs state) |
| Create New Design | `/new` | Yes | No | Yes |
| Design Canvas & Simulation | `/designs/[id]` | Yes | No | Yes (invalid graph / API error banner) |
| Version Compare & Report | `/compare`, `/designs/[id]/report` | Yes | No | Yes (non-comparable banner) |
| Share & Reviewer Grants | `/designs/[id]/share` | Yes | No | Yes |
| Community Gallery & Detail | `/gallery`, `/gallery/[id]` | Yes | No | Yes (empty filter state) |
| Region Lab & Run Results | `/region-lab/experiments/[id]` | Yes | No | Yes (admission error / empty runs) |
| Challenges & Progress | `/challenges`, `/challenges/[id]` | Yes | No | Yes |
| Instructor Challenges | `/instructor/challenges` | Yes | No | Yes (empty submissions state) |
| Reviewer Queue & Comments | `/reviews`, `/reviews/[id]` | Yes | No | Yes (no shared designs empty state) |
| Support Reports & Inbox | `/support`, `/support/[id]` | Yes | No | Yes (empty inbox state) |
| Admin Dashboard & Users | `/admin/dashboard`, `/admin/users` | Yes | No | Yes (403 & no-user-match state) |
| Account Settings | `/settings` | Yes | No | Yes (form validation state) |

**Key Screen Previews:**  
`[Paste screenshots of 3–4 key Figma screens here: (1) Login / Register with error state, (2) Designs Library with empty state, (3) Design Architecture Canvas & Simulation Results, (4) Admin Dashboard / Role Management.]`

---

## 3.10 User Flows

1. **Core Architect Flow (Build, Simulate, Version, Compare & Export):**  
   Login (`/login` → `POST /v1/auth/login`) → Dashboard (`/dashboard` → `GET /v1/designs`) → New Design (`/new/template` → `POST /v1/designs`) → Architecture Workspace (`/designs/:id` → edit canvas & traffic → `PATCH /v1/designs/:id` atomically creating revision `v2`) → Run Stress Simulation (`POST /v1/simulation/preview` → inspect bottlenecks & p95 latency) → Compare Revisions (`/compare` → `GET /v1/designs/:id/compare`) → Generate Report (`/designs/:id/report` → `GET /v1/designs/:id/report` → export PDF).
2. **Instructor–Learner–Reviewer Flow (Challenges & Peer Review):**  
   Instructor logs in → Instructor Challenges (`/instructor/challenges` → `POST /v1/instructor/challenges` → `POST .../publish`) → Learner opens Challenges (`/challenges` → `GET /v1/challenges`) → Starts Attempt (`POST /v1/challenges/:id/attempt`) → Builds & submits solution (`POST /v1/attempts/:id/submissions`) → Learner grants a Reviewer on their design (`/designs/:id/share` → `POST /v1/designs/:id/reviews`) → Reviewer logs in → Reviews Queue (`/reviews` → `GET /v1/reviews/shared-with-me`) → Opens granted design (`/reviews/:id` → `GET /v1/reviews/:id`) → Posts feedback (`POST /v1/reviews/:id/comments`) → success toast.
3. **Support & Admin Governance Flow:**  
   User submits a bug report (`/support` → `POST /v1/support/reports`) → Support Agent opens Support Inbox (`/support` → `GET /v1/support/inbox` → `GET /v1/support/inbox/:id`) → Applies a saved reply and resolves ticket (`POST /v1/support/inbox/:id/messages`, `PATCH /v1/support/inbox/:id`). Separately, Admin signs in → Admin Dashboard (`/admin/dashboard` → `GET /v1/admin/metrics`) → Admin Users (`/admin/users` → `GET /v1/admin/users`) → Grants `reviewer` role (`POST /v1/admin/users/:id/roles`, transactionally logged in `role_audit`) → Verifies entry in Audit Log (`GET /v1/admin/audit`).

---

## 3.11 Tools and Libraries

| Concern | Tool / Library |
|---|---|
| **Backend** | NestJS 11 (`@nestjs/core`, `@nestjs/platform-express`), TypeScript 5.9 |
| **Database and ORM** | PostgreSQL 17 with TypeORM 0.3 (`@nestjs/typeorm`, `pg`, SQL migrations) |
| **Caching & Queues** | Redis (`ioredis`), `@nestjs/throttler` (Redis storage), `@nestjs/bull` |
| **Authentication & Security** | `@nestjs/jwt`, `jose`, `argon2`, `cookie-parser` (httpOnly `sf_refresh`), `helmet`, CORS |
| **Validation & API Docs** | `zod` v4, `nestjs-zod` (`ZodValidationPipe`), `@nestjs/swagger` (`/docs`, `/docs-json`), `openapi-typescript` |
| **Frontend** | Next.js 16.4 (App Router), React 19, TypeScript 5 |
| **Styling & UI** | Tailwind CSS v4, custom CSS design tokens (`Archivo`, `Instrument Sans`, `JetBrains Mono`), `next-themes`, `sonner`, `cmdk` |
| **Data Fetching & Reports** | `@tanstack/react-query` v5, `fetch` API (`credentials: "include"`), `pdf-lib`, `hdr-histogram-js` |
| **Design & Diagrams** | Figma (desktop 1440 px + mobile 390 px + clickable prototype), Mermaid / draw.io |
| **Testing** | Jest 30 + Supertest (backend unit & E2E), Node test runner (frontend unit), Playwright (browser E2E) |
| **Version Control** | Git & GitHub (monorepo / branch-based PRs with commits from every member on both frontend and backend) |

---

## 3.12 Work Plan

| Member | Backend Modules | Frontend Pages | Due Week |
|---|---|---|---|
| `[Member 1]` | `AuthModule`, `UsersModule`, `AccountModule`, `RolesModule` (JWT, `sf_refresh` cookie, `PermissionGuard`, `role_audit`) | `/`, `/login`, `/register`, `/settings/*`, `/admin/dashboard`, `/admin/users` | Week 1–2 |
| `[Member 2]` | `DesignsModule`, `SimulationModule` (CRUD, transactional versions, notes, shares, compare, deterministic preview engine) | `/dashboard`, `/designs`, `/new/*`, `/designs/[id]/*`, `/compare`, `/share/[token]` | Week 2–4 |
| `[Member 3]` | `GalleryModule`, `ChallengesModule`, `ProgressModule`, `ReviewsModule` (publish/remix, instructor challenges, M:N review grants/comments) | `/gallery/*`, `/challenges/*`, `/progress`, `/instructor/challenges/*`, `/reviews/*` | Week 3–5 |
| `[Member 4]` | `RegionLabModule`, `SupportModule`, `HealthModule`, Swagger/PDF exports, integration & E2E verification | `/region-lab/*`, `/support/*`, `/reports/*`, Figma alignment & responsive polish | Week 4–6 |
