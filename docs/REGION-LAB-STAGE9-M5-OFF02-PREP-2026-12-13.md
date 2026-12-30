# Stage 9 M4/M5 `OFF-02` Source-Only Preparation & Preregistered `INV-02` Protocol

- **Date:** 2026-12-13
- **Scope:** Source-only M4 UI topology-result linkage, M5 canvas drag/pan rerender isolation, M5 accessibility/contrast/UI-state gaps, preregistered representative (`6n/3e`) & max-supported (`36n/120e`) V2 performance fixtures & thresholds, expanded Playwright `INV-02` suite, and standalone PowerShell launcher.
- **Status:** **`OFF-02 COMPLETE (SOURCE-ONLY); INV-02 READY FOR SEPARATE STANDALONE EXECUTION`** (`measuredOnTargetHardware: false`, `sixtyFpsGuaranteed: false`, `productionCalibrated: false`; zero live browser timing claims made here).
- **Protocol SHA-256 (`m5-perf-protocol.proposed.json`):** `3e01ad2160d0520ca581bb374cf6765fb1d7917a550087b2369fb5b9d5f63969` (`12` source pins + `3` historical baselines verified; updated after Phase B Playwright SPA history & `.rl`-scoped alert locator fix — `run1`–`run3` preserved untouched, fresh run targets `s9-m5-perf-a11y-run4`)
- **Audit Directory:** `docs/audit/s9-m5-perf-a11y-prep-20261213/`

---

## 1. What Was Implemented

1. **M4 UI Topology-to-Result Linkage (`web/src/lib/region-lab/result-linkage.ts`, `region-lab.tsx`, `regional-canvas.tsx`):**
   - Pure `buildTopologyResultLinkage()` maps every topology node & region to recorded telemetry (`provenance: "recorded"`), links attached V2 pools/breakers/autoscalers/retry budgets/DNS paths, and computes a deterministic server bottleneck (`provenance: "derived"`, strictly excluding `client` nodes).
   - Run Results view adds an interactive **`Topology & result linkage`** panel with explicit **`Recorded telemetry`** vs **`Derived indicator`** badges, a **`Focus bottleneck`** button, clickable component chips, and a polite `aria-live="polite"` linked detail view.
   - `RegionalCanvas` supports optional `resultLinkage` highlights displaying non-color-only **`Bottleneck (derived)`** and recorded utilization badges.

2. **M5 Whole-Workspace Rerender Prevention & Screen-Reader Live Announcements (`regional-canvas.tsx`, `properties-panel.tsx`):**
   - Moved active pan (`localViewport`) and node-drag (`localGesture`) previews into local `RegionalCanvas` state driven by `createFrameCoalescer` (`requestAnimationFrame`), committing ONE `SET_VIEWPORT` or ONE `MOVE_NODE_POSITION`/`MOVE_NODE_REGION` on `pointerUp` (and discarding cleanly on `pointerCancel`).
   - Wrapped `RegionalCanvas` and `RegionPropertiesPanel` in `React.memo` and exposed `data-rl-workspace-renders` on `.rl` so `INV-02` Phase A objectively asserts `0` whole-workspace rerenders during drag.
   - Added a polite screen-reader live region (`role="status"`, `aria-live="polite"`, `aria-atomic="true"`) announcing drag moves, pans, and cancellations.

3. **M5 Non-Color-Only Verdicts, WCAG AA Contrast & All 7 Required UI States (`result-linkage.ts`, `region-lab.tsx`, `region-lab.css`):**
   - `formatVerdictBadge()` renders explicit text symbols (`PASS`, `FAIL`, `INCONCLUSIVE`, `UNAVAILABLE`) and `aria-label` descriptions — never color-only.
   - `classifyRegionLabUiState()` explicitly models and renders all 7 required M5 states: **`empty`**, **`loading`**, **`offline`** (live `online`/`offline` listeners blocking save/run mutations with `role="alert"`), **`forbidden`** (`403` `role="alert"`), **`failed`**, **`cancelled`**, and **`stale`** (earlier revision or unsaved local changes).
   - Verified 15 dark and light theme text/panel/badge color pairs against exact W3C WCAG 2.1 luminance (`>= 4.5:1` AA across all pairs).

4. **Preregistered M5 Performance Fixtures, Objective Thresholds & Standalone `INV-02` Suite (`m5-perf-fixtures.ts`, `region-lab-m5-perf-a11y.spec.ts`, `Run-M5PerfAndA11y.ps1`):**
   - **Representative fixture (`m5-representative-v2`):** `6` nodes, `3` edges, 2 regions, all 5 V2 extensions — validated by `validateRegionLabScenario()`.
   - **Max-supported fixture (`m5-max-36n-120e-v2`):** `36` nodes, `120` edges, 3 active regions (`us-east`/`eu-west`/`ap-south`), 1 client/region, 1 primary DB + pool, reachable DAG, all 5 V2 extensions — validated by `validateRegionLabScenario()`.
   - **Preregistered thresholds (`1440×900`, `8 GiB` RAM laptop, `>= 2,048 MiB` free RAM, `>= 4` CPUs, AC online, zero Docker/PG/Redis, `workers: 1`, `retries: 0`):**
     - Representative (`6n/3e`): drag/pan `frameDelta p50 <= 20.0 ms`, `p95 <= 33.4 ms`, `inputToPaint p95 <= 40.0 ms`, `1` undo/drag, `0` simulation requests, `0` workspace rerenders mid-drag.
     - Max-supported (`36n/120e`): drag/pan `frameDelta p50 <= 25.0 ms`, `p95 <= 50.0 ms`, `inputToPaint p95 <= 60.0 ms`, `1` undo/drag, `0` simulation requests, `0` workspace rerenders mid-drag.
   - **Phase B (`M5-G2`):** 6 light/dark viewports (`1440×900`, `768×1024`, `390×844`), zero overflow, reduced motion, keyboard focus/Enter, Chrome Back/Forward traversal, all 7 UI states, non-color-only verdicts, and M4 topology-result linkage.

---

## 2. Offline Verification Evidence & Initial Failures Recorded

- **Full Web Unit Suite (`pnpm --dir web test`):** **`662/662` PASS** (`0` fail, `0` skip; includes `6/6` new `region-lab-m5-off02.test.cjs` tests and `14/14` `region-lab-m2-editor.test.cjs`).
- **Web TypeScript (`tsc --noEmit`, 768 MiB heap):** **PASS (`0` errors)**.
- **Deliberate Source-Fault Detection (`faults-off02.mjs`):** **`10/10` faults detected (`repoBytesUnchanged: true`)** (`docs/audit/s9-m5-perf-a11y-prep-20261213/faults.json`).
- **Protocol & Negative Verification (`verify-m5-protocol.mjs`):** **`12/12` source pins**, **`3/3` historical baselines** (Stage 8 `1baef714...`, V20 `50643b7d...`, V23 `e024c103...`), and **`8/8` negative protocol mutations rejected** (`protocol-verification.json`).
- **PowerShell Review-Only Launcher (`Run-M5PerfAndA11y.ps1`):** **PASS** (`Review only. No Next.js server, Chrome launch, host sampling, or measurement.`, `standalone-review-only.log`).
- **Initial Failures Honestly Recorded & Fixed:**
  1. Initial `m5-perf-fixtures.ts` used draft-style keys (`engineContract: "region-lab-event-v2"`, `waitingCapacity`/`setupTime`, missing pool→DB edge); caught immediately by real `validateRegionLabScenario()` and corrected to exact strict V2 contract (`region-lab-event-v2-draft`, `maxWaitingRequests`/`connectionSetupTime`, sync/all pool→DB edge).
  2. Initial `formatVerdictBadge(null)` emitted `"unknown"` instead of `"unavailable"` in `ariaLabel`; fixed in `result-linkage.ts`.
  3. Initial `FAULT-02_SELECT_CLIENT_AS_BOTTLENECK` escaped because `us_pool` outscored `us_clients` even without client exclusion; strengthened Test 3 fixture (`us_clients` error rate `0.95`) so `FAULT-02` is caught reliably.
  4. Initial `navigator.onLine` check (`navigator.onLine` is `undefined` in jsdom) disabled `Save revision` in existing `F1 regression` (`region-lab-m2-editor.test.cjs:877`); fixed to `navigator.onLine !== false` (`662/662` PASS).

---

## 3. Standalone Execution Command (`INV-02`, Run Once After Authorization)

Close unused apps/agents, keep AC connected (`>= 2,048 MiB` free RAM, zero Docker/PG/Redis needed, isolated port `127.0.0.1:3027`), and run once in standalone Windows PowerShell 5.1 (`~4–7 min`):

```powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
& '.\docs\audit\s9-m5-perf-a11y-prep-20261213\Run-M5PerfAndA11y.ps1' -Execute
```
