# StressForge Stage 9 M5 — `INV-02` (`s9-m5-perf-a11y-run5`) Saved-Evidence Audit & Acceptance Result

- **Date:** 2026-12-13
- **Invocation:** `INV-02` (standalone PowerShell, isolated Next.js on `127.0.0.1:3027`, zero Docker/PG/Redis, zero owner port `3000`/`5001` contact)
- **Run ID:** `s9-m5-perf-a11y-run5` (prior diagnostic/failed `run1`–`run4` preserved untouched)
- **Protocol SHA-256:** `21e8b1c65efe579a8e2e70ccbb62c96cd39a33b732fe8d3036761f5359f86267` (`12/12` source pins + `3/3` frozen baselines Stage 8 / V20 / V23 verified untouched)
- **Audit Artifacts:**
  - `docs/audit/s9-m5-perf-a11y-run5-result-20261213/artifact-inventory.json` (`7` files, SHA-256 `d5d31b5dda74a25201806ddb15a19dcb5d69bb0415bf4c242fc979edcbfae32b`)
  - `docs/audit/s9-m5-perf-a11y-run5-result-20261213/result-verification.json` (SHA-256 `968415b472934286607f57c24202f214454438f19df9ad2392ef4c9a596cecbf`)
- **Verdict:** **`INV02_ACCEPTED_M5_G1_CLOSED_M5_G2_AUTOMATED_CLOSED`** (`productionCalibrated: false`, `sixtyFpsGuaranteed: false`, `Stage 9 INCOMPLETE`)

---

## 1. Host Preflight & Teardown Verification

| Check | Measured | Requirement | Verdict |
| --- | --- | --- | --- |
| Free Physical RAM | `3,736 MiB` (`+1,688 MiB` margin) | `>= 2,048 MiB` | PASS |
| Logical CPUs | `12` | `>= 4` | PASS |
| AC Power | `true` (`Online`) | `true` | PASS |
| Isolated Port | `127.0.0.1:3027` | Never touch `3000` / `5001` | PASS |
| Next.js `stderr` | `0` bytes | Clean isolated server run | PASS |
| Post-run Teardown | `port3027Free: true` (`2026-12-13T12:25:39.42Z`) | Clean stop & port release | PASS |

---

## 2. Phase A — Measured Real-Chrome Canvas Performance (`M5-G1` CLOSED)

Executed on real Google Chrome (`SF_BROWSER_CHANNEL=chrome`, `1440×900` dark viewport, `workers: 1`, `retries: 0`, `NODE_OPTIONS=--max-old-space-size=768`, `5.5s` test duration):

| Fixture | Gesture | Samples | Frame Delta p50 (Limit) | Frame Delta p95 (Limit) | Input→Paint p95 (Limit) | Mid-Drag Workspace Rerenders | Undo / Drag | Sim Requests | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Representative (`6n / 3e`) | Drag (`48` steps) | `84` | `10.0 ms` (`<= 20.0`) | `10.4 ms` (`<= 33.4`) | `0.0 ms` (`<= 40.0`) | `0` (`<= 0`) | `1` (`<= 1`) | `0` (`= 0`) | **PASS** |
| Representative (`6n / 3e`) | Pan (`48` steps) | `51` | `10.0 ms` (`<= 20.0`) | `10.2 ms` (`<= 33.4`) | `0.0 ms` | — | — | `0` (`= 0`) | **PASS** |
| Max-Supported (`36n / 120e`) | Drag (`48` steps) | `69` | `10.0 ms` (`<= 25.0`) | `20.1 ms` (`<= 50.0`) | `0.0 ms` (`<= 60.0`) | `0` (`<= 0`) | `1` (`<= 1`) | `0` (`= 0`) | **PASS** |
| Max-Supported (`36n / 120e`) | Pan (`48` steps) | `49` | `10.0 ms` (`<= 25.0`) | `10.3 ms` (`<= 50.0`) | `0.0 ms` | — | — | `0` (`= 0`) | **PASS** |

- `pageErrors: []` across both fixtures.
- Frame-coalesced local drag/pan preview in `RegionalCanvas` + `React.memo` on `RegionalCanvas` and `RegionPropertiesPanel` achieved zero whole-workspace rerenders during drag on both `6n/3e` and `36n/120e`.
- **Honest scope statement:** Measured on this declared 8 GiB Windows laptop under isolated conditions (`sixtyFpsGuaranteed: false`).

---

## 3. Phase B — Accessibility, Responsive Themes, 7 UI States & M4 Topology-Result Linkage (Automated `M5-G2` CLOSED)

Executed sequentially after Phase A (`3.7s` + `4.4s`):

1. **6 Responsive Dark/Light Viewports (`a11y-viewports.json`):**
   - `desktop-dark` (`1440×900`), `desktop-light` (`1440×900`), `tablet-dark` (`768×1024`), `tablet-light` (`768×1024`), `mobile-dark` (`390×844`), `mobile-light` (`390×844`): **6/6 PASS** with exact `scrollWidth === innerWidth` (zero horizontal overflow), `prefers-reduced-motion: reduce` respected, keyboard focus + `Enter` activation verified, real Chrome `Back`/`Forward` traversal verified, and `0` page errors.
2. **All 7 UI States + Non-Color Verdict + M4 Linkage (`a11y-verification.json`):**
   - Verified `empty`, `loading`, `offline` (banner + disabled Save/Run), `forbidden (403)`, `failed`, `cancelled`, and `stale` revision states.
   - Verified non-color-only verdict badge (`FAIL`), interactive `Topology and result linkage` region, explicit `Recorded telemetry` vs `Derived indicator` distinction, `Focus bottleneck` (`US DB pool`, `94%`), component selection (`US app`), and `0` page errors.

---

## 4. Gate Status & Remaining Work

- **`INV-02`: CLOSED** (do NOT repeat). **3 standalone invocations remain (`INV-03`, `INV-04`, `INV-05`).**
- **`M5-G1` (Canvas performance):** **CLOSED.**
- **`M5-G2` (Accessibility & UI quality):** **AUTOMATED CHROME/UI/A11Y CLOSED**; brief manual owner screen-reader/visual spot-check (`MAN-01`, `10–15 min`, Narrator/NVDA) remains before marking `S9-M5` 100% closed.
- **Stage 8:** COMPLETE (`1baef714...`, `productionCalibrated: false`).
- **Stage 9:** **INCOMPLETE** (`M1`–`M3e` offline COMPLETE; `M4-G1` CLOSED, `M4-G2` pending; `M5-G1` CLOSED, `M5-G2` automated CLOSED / `MAN-01` pending; `M6`–`M7` pending).
- **Next Recommended Task:** Source-only **`OFF-03`** (`S9-M6` security/reliability/containment + `M4-G2` real-backend workflow prep + `INV-03` standalone launcher), confirming owner decision **`OD-02`** (recommended: Linux release-target per-job OS containment matching `deploy/compose.yml`, `+0` extra invocations).
