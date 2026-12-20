# STRESSFORGE — CSC4161 Figma Screen-by-Screen Design Specification

This blueprint maps directly to **Section 2.4 (Figma Requirements)** and **Section 3.9** of the CSC4161 Final Project Proposal, using the exact real visual tokens from `web/src/styles/proto.css` so your Figma design matches the live STRESSFORGE Next.js application.

---

## 1. Figma File Structure & Naming Convention

Create one Figma file named **`STRESSFORGE — CSC4161 Final Project`** with **4 Pages**:

1. `00 — Style Guide & Components` (colours, typography, reusable buttons, inputs, cards, badges, states)
2. `01 — Desktop Screens (1440px)` (all 17 desktop screens named strictly `Screen Name — /route`)
3. `02 — Mobile Screens (390px)` (5 responsive mobile frames — exceeds the 3-frame minimum)
4. `03 — Error, Empty & Prototype States` (explicit form error states, list empty states, and `403` role-guard state)

**Frame Naming Rule (PDF §2.4#1):** Always name every top-level frame `Page Name — /route` (for example: `Login — /login`, `Designs Library — /designs`, `Design Workspace — /designs/[id]`).

**Sharing Rule (PDF §2.4#6):** Click **Share → Anyone with the link → can view**. Copy both the **file link** and the **Prototype (Play) link**, and paste them + 3–4 exported PNG screenshots into **Section 3.9** of the Word proposal (`CSC4161-STRESSFORGE-FINAL-PROJECT-PROPOSAL.docx`).

---

## 2. Page 00: Style Guide & Reusable Components

### 2.1 Colour Palette (Exact Tokens from `web/src/styles/proto.css`)

| Token | Light Mode Hex | Dark Mode Hex | Usage |
|---|---|---|---|
| `bg` | `#F2F4F7` | `#0B0F15` | Page canvas background |
| `surface` | `#FFFFFF` | `#121821` | Cards, TopBar (`52px`), modals, inputs |
| `sunken` | `#E8ECF1` | `#0A0D12` | Secondary button hover, table headers, inset areas |
| `canvas` | `#F7F9FB` | `#0E131A` | Graph-paper architecture canvas rig |
| `ink` | `#111722` | `#E6EAF0` | Primary text & headings |
| `ink-2` | `#3E4858` | `#B0B9C6` | Body prose, labels, secondary icons |
| `ink-3` | `#5E6979` | `#8691A0` | Muted helper text, eyebrows, timestamps |
| `line` | `#D4DAE2` | `#262F3C` | Primary 1 px borders & dividers |
| `line-soft` | `#E4E8EE` | `#1B222D` | Subtle inner table/card dividers |
| `accent` | `#2446D2` | `#7D95FF` | Primary CTAs, active tabs, focus rings, links |
| `accent-soft` | `#E4E9FB` | `#19223F` | Selected badge / active nav highlight |
| `ok` / `ok-soft` | `#1E9A61` / `#DEF2E7` | `#36C384` / `#10281D` | Healthy node, PASS verdict, success toast |
| `warn` / `warn-soft` | `#D99A12` / `#FBF0D4` | `#EFB03A` / `#2B220F` | Elevated utilization, warning banner |
| `fail` / `fail-soft` | `#D63B2B` / `#FBE3DF` | `#FF6450` / `#331718` | Saturated bottleneck, FAIL verdict, form errors |

### 2.2 Typography Scale (Google Fonts — All Available in Figma)

| Style Name | Font Family | Weight / Width | Size / Line-Height | Usage |
|---|---|---|---|---|
| `Display / H1` | **Archivo** | Bold (700–760), SemiExpanded | `30px / 33px` (`-1.5%`) | Page titles |
| `H2` | **Archivo** | Bold (700) | `20px / 24px` (`-1%`) | Section & card headings |
| `H3` | **Instrument Sans** | SemiBold (600) | `15px / 20px` | Sub-headings, modal titles |
| `Body` | **Instrument Sans** | Regular (400) | `14px / 21px` | Paragraphs, table cells |
| `Label / Small` | **Instrument Sans** | SemiBold (600) | `12.5px / 18px` | Form labels, helper captions |
| `Eyebrow / Mono` | **JetBrains Mono** | SemiBold (600) | `11px / 15px` (`+8%`, UPPER) | Section tags, routes, tabular KPI numbers (`p95`, `RPS`) |

### 2.3 Core Reusable Component Set (Auto-Layout Components)

Build these 8 components on Page 00 and reuse instances across every screen:
1. **`TopBar` (`1440 × 52px`, `surface`, bottom `1px line`):** Left: STRESSFORGE wordmark + nav links (`Dashboard`, `Designs`, `Region Lab`, `Challenges`, `Gallery`, plus role-gated `Reviews` / `Instructor` / `Support` / `Admin`). Right: `Ctrl+K` search pill, theme toggle (sun/moon), notifications bell, user avatar menu.
2. **`Button` (`34px` height, `6px` radius, `13px` SemiBold):** Variants: `Primary` (`#2446D2` fill, `#FFFFFF` ink), `Secondary` (`#FFFFFF` fill, `1px #D4DAE2` border), `Ghost` (transparent), `Danger` (`#B1271B` text), plus `Disabled` (`50%` opacity).
3. **`Input / Field` (`36px` height, `6px` radius):** Label (`12.5px` `#3E4858`) + input box + helper/error row. Variants: `Default` (`1px #D4DAE2`), `Focus` (`2px #2446D2`), `Error` (`1px #D63B2B` border + `#FBE3DF` subtle tint + red inline message below).
4. **`Card` (`surface`, `1px line`, `10px` radius, `16–20px` padding, subtle shadow):** Variants: `KPI Metric Card` (eyebrow + large mono metric + status pill), `Design Card`, `Alert Banner` (`ok` / `warn` / `fail` / `accent` soft fills).
5. **`Status Pill / Badge` (`22px` height, `999px` radius, `11px` mono):** `Healthy / PASS`, `Warning`, `Bottleneck / FAIL`, Role badges (`USER`, `INSTRUCTOR`, `REVIEWER`, `SUPPORT`, `ADMIN`).
6. **`Canvas Node` (`176 × 72px`, `8px` radius, `surface`, `1.5px` health border):** Type icon + Node label + region tag (`us-east`) + live utilization meter bar (`ok` / `warn` / `fail`).
7. **`Empty State Card`:** Centered icon (`40px` muted), `H3` title, 1-line helper description, primary CTA button.
8. **`Toast Notification` (`sf-toast`):** Dark pill (`#111722` bg, `#FFFFFF` text, `9px` radius) anchored bottom-right.

---

## 3. Page 01: Desktop Screens (`1440 px` Wide — 17 Screens)

Use a **12-column grid** (`margin: 32px`, `gutter: 20px`) inside `1440 × 900` (extend height vertically where needed).

| # | Exact Figma Frame Name | Role | Layout & Required UI Sections |
|---|---|---|---|
| 1 | `Landing — /` | Public | Public TopBar (`Sign in`, `Create account`) → Hero split (left: `Archivo` H1 *"Draw a system architecture. Stress-test it before you deploy."*, primary CTA `Start Designing`, secondary `Explore Gallery`; right: static interactive-style architecture preview card with `p95: 42 ms` & bottleneck readout) → 3-column feature strip (`Visual Canvas`, `Deterministic Engine`, `Region Lab Outages`) → Footer. |
| 2 | `Login — /login` | Public | Centered `420px` card on `#F2F4F7` bg with subtle graph-paper pattern: STRESSFORGE mark, `H2` *"Sign in"*, `Email` input, `Password` input (show/hide toggle), `Sign in` full-width cobalt CTA, divider *"or continue with"* OAuth buttons, footer link *"New here? Create an account → /register"*. |
| 3 | `Register — /register` | Public | Centered `440px` card: `Display Name`, `Username` (with live green *"Available"* / red *"Taken"* mono indicator), `Email`, `Password` (strength requirements hint), `Create account` CTA, link back to `/login`. |
| 4 | `Dashboard — /dashboard` | User | Authenticated `TopBar` → Greeting header + quick actions (`+ New Design`, `Open Region Lab`, `Browse Challenges`) → 4 KPI cards (`Total Designs`, `Simulation Runs`, `Challenges Completed`, `Unread Notifications`) → 2-column body: Left (8 cols) `Recent Designs` list with latest verdict pills; Right (4 cols) `Challenge Progress` + `Recent Activity`. |
| 5 | `Designs Library — /designs` | User | Header (`Designs` + `+ New Design` CTA) → Filter bar (URL-synced Search input, `Active / Archived` segmented toggle, Sort dropdown) → Responsive 3-column card grid (each card shows mini topology thumbnail, name, `v3` revision badge, last updated, actions menu: `Open`, `Duplicate`, `Archive`, `Delete`) → Pagination bar (`Page 1 of 4`). |
| 6 | `Create Design — /new` | User | Centered 3-card creation hub (`Start Blank Canvas`, `Choose a Template` — e.g., E-Commerce / Microservices / Queue Worker, `Import JSON` with validation preview) + `Create & Open` CTA. |
| 7 | `Design Workspace — /designs/[id]` | User | Full-bleed **Test Bench** layout (`calc(100vh - 52px)`): Top workspace toolbar (design name, `v2` badge, Undo/Redo, `Save`, cobalt `Run Stress Test` CTA, tabs: `Canvas \| Versions \| Notes \| Runs \| Report \| Share`). Left rail (`220px`): draggable Component Palette (`Client`, `CDN`, `LB`, `Gateway`, `App`, `Cache`, `Queue`, `Worker`, `DB`). Center: `#F7F9FB` graph-paper SVG canvas with connected nodes & health utilization badges. Right inspector (`320px`): selected node properties + Traffic RPS slider + bottom `Simulation Summary` drawer (`Throughput`, `Error Rate`, `p50/p95/p99`, top bottleneck callout). |
| 8 | `Compare Revisions — /compare` | User | Dual revision selector bar (`Revision v1` vs `Revision v2`, comparability badge `Comparable` / `Non-comparable: workload changed`) → Side-by-side metric delta table (`p95 Latency -38%`, `Error Rate -12.4%`, `Throughput +420 RPS`) + topology diff highlights. |
| 9 | `Design Report — /designs/[id]/report` | User | Clean printable report sheet (`840px` centered white surface): Report title, revision & timestamp metadata, architecture snapshot diagram, KPI summary cards, per-node bottleneck table, engineering notes, top-right `Export PDF` & `Download JSON` buttons. |
| 10 | `Share & Reviews — /designs/[id]/share` | User | Two-column layout: Left — **Public Read-Only Share Links** (`Create Share Link`, copyable `/share/:token` URL, `Revoke` button); Right — **Grant Reviewer Access** (enter reviewer email/username, active reviewer grants table with `Revoke` action). |
| 11 | `Community Gallery — /gallery` | Public / User | Filter bar (Search + Tag chips: `High Traffic`, `Queue`, `Caching`, `Multi-Tier`) → 3-column community cards (author handle, node count, peak RPS badge, `Inspect` & `Remix to My Designs` CTAs). *(Add a small `Gallery Detail — /gallery/[id]` variant or overlay showing full read-only canvas + `Remix` button.)* |
| 12 | `Region Lab — /region-lab/experiments/[id]` | User | Header (Experiment name, revision, `Run Baseline vs Outage` CTA) → Region-grouped topology view (`us-east`, `eu-west`, `ap-south` frames with directed network latency badges) → Tabbed config panels (`Workload`, `Network Matrix`, `Routing & Failover`, `Outage`, `JSON`) → Bottom/linked `Run Results` (`Baseline vs Outage` comparison cards, regional error-rate timeline, `Export PDF/JSON`). |
| 13 | `Challenges — /challenges` | User | Header + Difficulty filter chips (`Beginner`, `Intermediate`, `Advanced`) → Challenge cards showing target SLOs (`p95 < 120 ms`, `Error < 1%`), completion status badge, and `Start / Continue Attempt` CTA. *(Include detail layout preview for `/challenges/[id]` with SLO checklist + `Submit Design` button.)* |
| 14 | `Instructor Challenges — /instructor/challenges` | Instructor | Role badge `INSTRUCTOR` → Header + `+ New Challenge` CTA → Table of authored challenges (`Title`, `Status: Draft/Published/Archived`, `Submissions`, Actions: `Edit`, `Publish`, `Duplicate`, `Review Submissions`) → Slide-over/detail pane for grading a learner submission with structured feedback form. |
| 15 | `Reviewer Queue — /reviews` | Reviewer | Role badge `REVIEWER` → List of designs explicitly shared with this reviewer (`Design Name`, `Owner`, `Granted Date`, `Open Review`) → Split-view `/reviews/[id]` layout: Read-only architecture canvas (left) + threaded `Review Comments` panel with `Post Comment` / `Edit` / `Delete` controls (right). |
| 16 | `Support & Inbox — /support` | User / Support | Tabbed/role-aware layout: User view shows `Report a Problem` button + own ticket list; Support view shows **Support Inbox** (filter by `Open / Pending / Resolved`, priority badges, ticket list left + message thread right with `Public Reply` vs amber `Internal Note` toggle + `Insert Saved Reply` drawer). |
| 17 | `Admin Dashboard & Users — /admin/dashboard` & `/admin/users` | Admin | Role badge `ADMIN` + privacy banner (*"Aggregate metrics only — private design content is never accessible"*). `/admin/dashboard`: 4 live KPI cards + throughput/activity time-series charts + `Wall Mode` button & `Export Metrics`. `/admin/users`: Search bar + Users table (`Email`, `Status`, `Granted Roles` pills, Actions: `Manage Roles` modal with checkboxes for `instructor`/`reviewer`/`support`/`admin`, `Suspend/Restore`) + bottom immutable `Role Audit Log` table. |

*(Optional compact frame `Account Settings — /settings` can sit beside `/admin/users` showing Profile, Change Password, OAuth Links, and Export/Delete Data sections.)*

---

## 4. Page 02: Mobile Screens (`390 × 844` — 5 Main Pages)

Create 5 mobile frames (`390px` wide, `16px` horizontal padding, hamburger menu replacing desktop nav):
1. **`Landing — / (Mobile)`**: Stacked hero headline, primary CTA full-width, condensed preview card below.
2. **`Login — /login (Mobile)`**: Full-width card, `44px` touch-friendly inputs and full-width `Sign in` button.
3. **`Register — /register (Mobile)`**: Stacked fields with inline username availability status and full-width `Create account` CTA.
4. **`Dashboard — /dashboard (Mobile)`**: Compact 52 px TopBar with menu drawer trigger, 2×2 KPI metric grid, stacked `Recent Designs` cards.
5. **`Designs Library — /designs (Mobile)`**: Full-width search bar, scrollable filter pills, single-column stacked design cards with bottom pagination controls.

---

## 5. Page 03: Required Error & Empty States (PDF §2.4#4)

Design at least these **4 dedicated state frames** (at `1440px` or `440px` card width) so you can screenshot them directly into the proposal:
1. **`Login — /login (Error State)`**: Red `fail` border on `Email` (*"Enter a valid email address"*) AND top `fail-soft` (`#FBE3DF`) API alert banner: *"401 Unauthorized — Invalid email or password."*
2. **`Register — /register (409 Conflict State)`**: Inline red error on `Username` (*"409 Conflict — That username is already taken"*) with disabled submit button until corrected.
3. **`Designs Library — /designs (Empty State)`**: Centered `Empty State Card` inside the page body: graph icon, *"No designs yet"*, *"Create your first architecture from scratch or start from a proven template."*, cobalt `+ Create First Design` button + secondary `Browse Templates`.
4. **`Admin Dashboard — /admin/dashboard (403 Forbidden State)`**: Clean access-denied card shown to non-Admin users: *"403 Forbidden — Admin permission (`admin.metrics.read`) is required to view this page."* + `Return to Dashboard` button.

---

## 6. Clickable Prototype Wiring (PDF §2.4#5)

In Figma's **Prototype** tab, connect the main end-to-end journey with `On Click → Navigate To (Smart Animate / Instant 200ms)`:

1. **`Landing — /`**: `Sign in` button → **`Login — /login`**; `Explore Gallery` → **`Community Gallery — /gallery`**.
2. **`Login — /login`**: `Sign in` CTA → **`Dashboard — /dashboard`**; `Create an account` link → **`Register — /register`**; small helper link (or icon) → **`Login — /login (Error State)`** (optional demo branch).
3. **`Dashboard — /dashboard`**: `Designs` nav link (or `View all`) → **`Designs Library — /designs`**; `+ New Design` → **`Create Design — /new`**; `Region Lab` nav → **`Region Lab — /region-lab/experiments/[id]`**.
4. **`Designs Library — /designs`**: Click first Design Card → **`Design Workspace — /designs/[id]`**; `+ New Design` → **`Create Design — /new`**.
5. **`Design Workspace — /designs/[id]`**: `Run Stress Test` CTA → shows simulation results readout (or variant frame with bottleneck highlighted); `Compare` button → **`Compare Revisions — /compare`**; `Report` tab → **`Design Report — /designs/[id]/report`**; `Share` tab → **`Share & Reviews — /designs/[id]/share`**.
6. **`TopBar` (global interactive component)**: Wire `Dashboard`, `Designs`, `Region Lab`, `Challenges`, `Gallery`, `Reviews`, `Support`, `Admin` links once inside the master `TopBar` component so every screen navigates seamlessly!

---

## 7. Quick Pre-Submission Checklist (PDF §2.4)

- [ ] Every screen from Proposal §3.8(a) has a `1440px` desktop frame named `Screen Name — /route`.
- [ ] At least 3 main pages (5 recommended above) have `390px` mobile frames.
- [ ] `00 — Style Guide & Components` page includes colours, typography, buttons, inputs, and cards.
- [ ] At least one form error state (`Login / Register`) and one list empty state (`Designs Library`) are designed.
- [ ] Main user flow (`Login → Dashboard → Designs → Workspace → Report/Share`) is linked as a clickable prototype.
- [ ] File sharing is set to **"Anyone with the link can view"**; file URL, prototype URL, and 3–4 exported PNG screenshots are pasted into **Section 3.9** of the Word proposal.
