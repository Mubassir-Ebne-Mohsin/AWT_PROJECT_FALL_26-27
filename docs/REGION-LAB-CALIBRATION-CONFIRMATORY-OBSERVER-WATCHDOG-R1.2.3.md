# Region Lab Confirmatory R1.2.3 Verifier Hardening (Source-Only)

- **Date:** 2026-12-28
- **Namespace:** [`calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3/)
- **Audit directory:** [`docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.3/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.3/)
- **Overall verdict:** **`PASS — R1.2.3 SOURCE-ONLY VERIFIER & WATCHDOG VERIFIED UNDER ORIGINAL TIMEOUTS`**
- **Scope disclosures:** `liveOsEnforcement: UNVERIFIED` · `liveProducerCompatibility: UNVERIFIED` · `realEngineInvoked: false` · `realProcessesSpawned: false` · `jobObjectsCreated: false` · frozen P12 inactive (`authorized: false`, `attemptsAuthorized: 0`, `runs/` and `attempts/` absent). Option C storage policy remains the only owner-approved policy change.

## 1. Summary

R1.2.3 isolates the TAP verifier correction discovered during the independent review of R1.2.2. All 9 runtime candidate modules (`contract.mjs`, `engine-adapter.mjs`, `evaluator.mjs`, `parent-watchdog.mjs`, `planner.mjs`, `pooled-fit.mjs`, `runner.mjs`, `storage-store.mjs`, `v6-host-adapter.mjs`) are byte-for-byte identical to R1.2.2; only `confirmatory.test.mjs` changed inside the candidate directory to retarget its `fault-matrix.mjs` import to R1.2.3 (`changedFilesVsR122: ["confirmatory.test.mjs"]`).

## 2. Before / After Table (TAP Verifier Defects)

Reproduced pre-fix against untouched R1.2.2 [`verifier-gate.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.2/verifier-gate.mjs) ([repro-r1.2.2-verifier-defects.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.3/repro-r1.2.2-verifier-defects.json), SHA-256 `ccaf587719d5b392f2a045111f996aec70117f0fd719e1898e2536711267d259`, `allReproduced: true`):

| Case | Untouched R1.2.2 | R1.2.3 [`verifier-gate.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.3/verifier-gate.mjs) |
|---|---|---|
| Duplicate test number (test 2 replaced with duplicate of test 1, both 47-test and 23/24-test suites) | `ok: true`, `PASS` | Rejected: `TAP_DUPLICATE_TEST_NUMBER:1`, overall verdict `BLOCKED` |
| `Bail out! synthetic failure` appended (both suites) | `ok: true`, `PASS` | Rejected: `TAP_BAIL_OUT_DETECTED`, overall verdict `BLOCKED` |
| Bare `Bail out!` appended (both suites) | `ok: true`, `PASS` | Rejected: `TAP_BAIL_OUT_DETECTED`, overall verdict `BLOCKED` |
| Non-sequential order (`2, 1, 3, ...`), out-of-range (`0`, `N+1`), unnumbered / leading-zero lines, `# SKIP`/`# TODO` directives, duplicate `TAP version 13` header | Not strictly validated | Rejected (`TAP_TEST_ORDER_NONSEQUENTIAL`, `TAP_RESULT_LINE_MALFORMED`, `TAP_TEST_NUMBER_OUT_OF_RANGE`, `TAP_RESULT_DIRECTIVE_FORBIDDEN`, `TAP_HEADER_MISSING_OR_DUPLICATE`) |

## 3. Verification Results (First Run Clean)

Evidence record: [verification.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.3/verification.json) (SHA-256 `d0af8d863f6ed8a5e68eb76cfcf395c19e727d8d0918ae06dbfc6aca9165d188`, `verifiedAt: 2026-12-28T14:42:41.786Z`).

- **Host readiness:** `1,419.9 MiB` free / `7,916.1 MiB` total RAM, `12` logical CPUs.
- **Module isolation:** `ok: true` (`checkedFiles: 15`, `violations: []`).
- **Syntax checks:** **`12/12 PASS`** (`30,000 ms` timeout).
- **Inherited confirmatory suite (`candidate-r1.2.3.tap`):** **`47/47 PASS`** (`0` fail/cancelled/skipped/todo), `parentElapsedMs: 142,315.322 ms`, `tapDurationMs: 142,195.2763 ms` (`<= 180,000 ms`).
- **Watchdog suite (`watchdog-r1.2.3.tap`, `W01`–`W24`):** **`24/24 PASS`** (`0` fail/cancelled/skipped/todo), `parentElapsedMs: 51,792.46 ms`, `tapDurationMs: 51,697.4471 ms` (`<= 180,000 ms`).
  - Added `W24` testing duplicate numbers, bailouts (appended reason, bare, indented middle, before plan), swapped order, out-of-range numbers, malformed lines, `# SKIP`/`# TODO` directives, duplicate headers, and clean positive controls across both 47-test and 24-test shapes.
- **Behavioral mutations (`mutations.json`):** **`42/42 BEHAVIORAL`** (`0` survivors/syntax/timeout/infra; baseline `59,540 ms` under unchanged `heapMiB: 256`, `concurrency: 1`, `baselineTimeoutMs: 180,000`, `syntaxTimeoutMs: 30,000`, `targetedTimeoutMs: 120,000`).
  - All 39 R1.2.2 mutants + 3 new targeted mutants caught by `W24`: `verifier-allow-duplicate-test-number`, `verifier-allow-bailout`, `verifier-allow-nonsequential-order`.

## 4. Candidate File Hashes (`service-variability-confirmatory-r1-p13-r1.2.3/`)

| File | SHA-256 | Vs R1.2.2 |
|---|---|---|
| **`confirmatory.test.mjs`** | **`722375a5d69856935256c9f3607f56806666945cc6e9d34444eecd9b9863ed9f`** | **modified** (retargeted `fault-matrix.mjs` path only) |
| `contract.mjs` | `61be234cff77fa7f7c21d33a6dcd89ed18e10e4db04766502ea77a6770b0e56e` | unchanged |
| `engine-adapter.mjs` | `5d0b79981620f52662e7055e4ed906dd9db2b74cc8cbe384ad2ebba6199c3449` | unchanged |
| `evaluator.mjs` | `8d139610dfc083f3df5a03b9231394f3aa7e69ca8acce12ff23b9d666f97b32d` | unchanged |
| `parent-watchdog.mjs` | `39003f0505f64115c258c7408468d5602b0ce62df799061ebfd52b563db5ce75` | unchanged |
| `planner.mjs` | `15c6cfe0facc5ac5246cfd72b6503a54cfb248dd84a666f4607c341216d82652` | unchanged |
| `pooled-fit.mjs` | `ee72f3f28c277876ef4d2903b5df9f562647482fae7efca4ee66cd32f5f0571d` | unchanged |
| `runner.mjs` | `601a72c2ece1c0e9a92dfc0fbffa9d5cde017845e86029c15d3325d2aac851ad` | unchanged |
| `storage-store.mjs` | `7196c994be63f60bf5cdec8cfefd47e9e43482d78854867287fae8b233ccba10` | unchanged |
| `v6-host-adapter.mjs` | `485952977ea98022cd45d9a101dd867269b2cc85ac2431d92c5c524e21e0dfda` | unchanged |

## 5. Audit Artifact Hashes (`docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.3/`)

| Artifact | SHA-256 |
|---|---|
| `baseline-manifest.json` | `09e1a7085458811d1690dbb8016ffaebebd00f75a3354d7841f86ccf1099ef09` |
| `candidate-r1.2.3.tap` | `a577753b210b783a40a9b47ddc9be2ecedd8f0558ce5799ec445809fccfbaad9` |
| `fault-matrix.mjs` | `b2720a7ac2d19ebf20ecb38b9458d00b48fea4a353fdd1d9f5b4b4f5840bcc40` |
| `fixtures.mjs` | `ec86d49e2a61ad905847fd1c73db2288ea5befca9b95b0c5472bc9b3af861601` |
| `mutation-check.mjs` | `aae1dffce240bb04da1634f5c2690e65a4abc9f1a6a3e0c1831af5e9113b9d3b` |
| `mutations.json` | `9f0d859aca5842ddff308f91edb344f1af5c4e3546f6b262a28f6dbaf5b9c0e9` |
| `repro-r1.2.2-verifier-defects.json` | `ccaf587719d5b392f2a045111f996aec70117f0fd719e1898e2536711267d259` |
| `repro-r1.2.2-verifier-defects.mjs` | `8b20525efbd11134415cb534e21e9af6a8d4dbb8d34079794c4a0284efe5c3d6` |
| `run-r1.2.3-verify.mjs` | `2f8851583a29d3e4107d010a29b7caf013f61963d659af715f73433c4c4c507d` |
| `verifier-gate.mjs` | `e06244c49b71d021626431344f4eb982c2664e731eed60b7293a5077106591a5` |
| `watchdog-r1.2.3.tap` | `4e480126f37c48e0910da9b86df42e84dfa1d59c0bb693638f816345d95326fc` |
| `watchdog.test.mjs` | `d376c1904c67d12d065f61a7f1c73a8fc4ce26eeff3468eb518417cad1d619e5` |
| `verification.json` | `d0af8d863f6ed8a5e68eb76cfcf395c19e727d8d0918ae06dbfc6aca9165d188` |

## 6. Preservation Table

| Check | Status |
|---|---|
| R1.2.2 candidate (`10` files) & audit (`18` files) | `r122CandBad: 0`, `r122AudBad: 0` (before & after) |
| R1.2.1 candidate (`10` files) & verification | `r121CandBad: 0`, `r121VerBad: 0` |
| R1.2 candidate (`10` files) & R1.1 candidate (`8` files) | `r12Bad: 0`, `r11Bad: 0` |
| Frozen P12 (`a72af3d5...`, `37/37` pins, `6/6` inactive templates, `authorized: false`, `attemptsAuthorized: 0`, `runs/` & `attempts/` absent) | `p12Bad: 0`, `badPins: 0`, `badTemplates: 0` |
| Archives (`14` archives / `365` files) | `badArchives: 0` |
| Protected files (`599`) | `protectedBad: 0` |
| External qualified V6 DLL | `dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a` (`v6Matches: true`) |
| V9 packet pins (`21`) | `v9Bad: 0` |
| Follow-up records (`912`) & `attempt.slot-3.json` absent | `912` / `attemptSlot3Absent: true` |
| `empirical-analysis.json` | `267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d` (`true`) |
| `verify-design.mjs` | `designSha256: a242cc97077bb4840dc33ecf03dbab3df6cfa9e94d6d3b1eb6a2da915b573bac`, `27/27`, `45/45` |

## 7. Next Step

Independent read-only review of R1.2.3 before authorizing any live Windows port design, native qualification, prediction work, or physical execution.
