# Part A v3 Diagnostic Stop-Gate Correction & Freshly Pinned Packet — Handoff (2026-12-02)

- **Owner / Author:** `Antigravity` (sole Stage 8 implementation owner), returned for `Codex` re-review
- **Review Basis:** `docs/CODEX-R2-V7-DIAG-PART-A-V2-REVIEW-2026-12-02.md` (`d93c359a2dceb44371e9d374c7d90af5f518c642622b7d68f1af4e5263326025`)
- **Milestone / Stage 8 Status:** `S8-M1` remains **ACTIVE** (awaiting Codex v3 re-review -> separate exact owner diagnostic authorization). Stage 8 remains **incomplete** (`29 passed, 9 failed, 4 inconclusive of 42`).
- **Scope Compliance:** **STRICTLY ADDITIVE SOURCE-ONLY** — archived reviewed v2 baseline under `baseline/`; preserved all 33 V7 pins, frozen V7 binaries, V7 receipts/markers/evidence, and v1/v2 packets/guides/audits untouched byte-for-byte; zero native execution, zero rebuild, zero receipt activation, zero 50 ms Part B drain, zero commit/push.

## Deliverables & Exact SHA-256 Hashes

| Artifact | SHA-256 |
|---|---|
| `calibration/region-lab/lib/timing-r2-diag-part-a-observer.mjs` | `adcce786c208f11d0a18d8b0d2375eaf04e8fa2578649f34b6c5295695a08ed3` |
| `calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a.mjs` | `36cfbe0e675d559aadc7b734dcc7394c22f431b988e480116c8e8df932e70611` |
| `calibration/region-lab/test/timing-r2-diag-part-a.test.mjs` | `416555782567e75f93e4ba19c28926dfa2271807aeaa3ebda5b921b294919e5d` |
| `calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a-v3.proposed.json` | `0b9815a8bf457a52f51034ef95d0e0323668b49c801501be7e5f3e334c6ca11a` |
| **Complete 36-File Closure Inventory SHA-256** (`33` V7 + `3` additive; `31` local ESM modules, `0` missing) | `7032d91ea5a02c4142cac2e66a981aede0fda4776ad6e617cfb95850c8df5234` |
| `docs/REGION-LAB-TIMING-R2-STAGE-B-V7-DIAG-PART-A-V3-PROPOSAL.md` | `9993ec862a6ac741c7c2d101cb510491fb0e6fef63c4dead4fe55f6eff23f693` |
| `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-v3-20261202/run-diag-part-a-v3-checks.mjs` | `6c3e5b8ac5f1a4973930469821b5ec2aff89954dc6841a4d632a52a2a9576d1b` |
| `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-v3-20261202/mutant-loader.mjs` | `c4ef73ec6ecfc58106f83da7443fcd6a4c8008c6ff8b432812ca62b766f3eb5b` |
| `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-v3-20261202/diag-part-a-v3-verification.json` | `a7a345ad769ae4135ff3d9b7d5394118d3063c81f79cc5c617c74fdb674aca4e` |

## Verification Summary
- **Syntax Checks:** `3/3` PASS.
- **Part A Test Suite (`9/9` PASS, disposable in-memory receipts only):** `DA-1`..`DA-4`, `DA-6`, `DA-7` unchanged + PASS; owner-approved updated `DA-5` (stops after sample 0 with 1 launch, all cleanup/ownership/invalid-diagnostic assertions preserved); new `DA-8` (strict AC Online positive, Offline, Unknown-from-first, Online-to-Unknown through actual CLI + direct 30-Unknown classifier guard); new `DA-9` (otherwise-clean budget-only regression through actual CLI + direct observer launch fence without external `abortSignal`).
- **Targeted Assertion Mutations (`16/16` caught via `AssertionError`, `exitStatus=1`, `timedOut=false`):** `11/11` runtime mutations (`DPM1`–`DPM8` + new `DPM9_ALLOW_UNKNOWN_POWER_INCONCLUSIVE`, `DPM10_SKIP_POWER_STOP_GATE`, `DPM11_SKIP_BUDGET_STOP_GATE`) + `5/5` finalized v3 packet mutations (`PM1`–`PM5`). (Recorded honest initial `DPM9` `TypeError` vs `AssertionError` polish on optional chaining in new `DA-8`.)
- **Live Deferred Diagnostic CLI Check:** exits `2` with `{"allowed":false,"error":"TIMING_R2_DIAG_PART_A_RECEIPT_MISSING","r2LedgerExists":false}` and empty stderr.
- **Preservation:** `33/33` V7 pins, `36/36` v3 closure pins, v1 & v2 packets/guides/audits, archived v2 baseline, `2/2` frozen V7 binaries (`f515a59e...`/`2ccd7299...`), `13/13` saved V7 files, activated V7 receipt (`eecf342e...`), absent distinct diagnostic receipt & run dir, absent R2 ledger, frozen V1/V2 brokers, `13/13` `screen1` manifest files, and `44/44` frozen V4 pins intact. Existing `58/60` live-tree test visibility preserved.
