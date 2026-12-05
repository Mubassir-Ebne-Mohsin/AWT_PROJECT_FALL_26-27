# Part A Telemetry-Only Bounded Phase-1 Diagnostic Contract — Handoff (2026-12-02)

- **Owner / Author:** `Antigravity` (sole Stage 8 implementation owner), returned for `Codex` contract review
- **Review Basis:** `docs/CODEX-R2-STAGE-B-V7-DIAGNOSIS-REVIEW-2026-12-02.md` (`5bf4120801b06d95689ab5696e37eb70733d45e99a7e98eb38ac60c24f67e97e`)
- **Mode:** **PART A CONTRACT / SCHEMA / NON-EXECUTABLE PROPOSED PACKET ONLY** — zero edits to any of the 33 pinned V7 files, zero Part B 50 ms drain, zero native rebuild, zero native execution, zero receipt activation/reset, zero commit/push.
- **Stage 8 Status:** Remains **incomplete** (`29 passed, 9 failed, 4 inconclusive of 42`).

## Artifacts Delivered

| Artifact | SHA-256 |
|---|---|
| `docs/REGION-LAB-TIMING-R2-STAGE-B-V7-DIAG-PART-A-CONTRACT-2026-12-02.md` | `86f5f9bb999901631fa43b7ac2765461833a3b2864ebc7382ddc03b2dd42b520` |
| `calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a.proposed.json` | `848a5f1f2e3b34492c38aa79a23c88fb4df1c5ff67a5f598300f833c7d1c9a2b` |
| `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-contract-20261202/verify-diag-part-a-contract.mjs` | `8d4822ae7c400e9bd5db27bc22399374b50c3954d062bd1e6222cfa7b98b5010` |
| `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-contract-20261202/diag-part-a-contract-verification.json` | `acf735daae32ed33564aad87afb15be52232d0fe38f22c549de38b2dad344d96` |

## Contract Highlights
1. **Strict Behavioral Invariance:** Preserves verification behavior completely — no new retry, no new poll/grace interval, **no 50 ms drain**, no changed termination rule or `OWNED_QUERY_TERMINATED` gate, no changed cadence/watchdog/cleanup/host/power gates, and diagnostic timings are explicitly non-acceptance diagnostic data only.
2. **Reuses Frozen V7 Binaries Unchanged:** Reuses frozen `timing-r2-win32-power-status.exe` (`f515a59e...`) and `timing-r2-win32-job-broker-v4.exe` (`2ccd7299...`) with JS-side raw wire capture before normalization (`win32Error: null`, `win32ErrorProvenance: "unavailable_in_frozen_broker_v4_wire"`, never inventing `0`).
3. **Complete Telemetry Capture Schema:** Captures raw initial `verify` reply before normalization, derived proof, `role`/`generation`/`scopeId`/`jobId`/`rootPid`/`identityToken`, `reqId`, monotonic request/receipt timestamps, forced escalation cause, raw + derived `terminate` reply, raw + derived post-terminate `verify` reply, cleanup outcome, honest missing/malformed field retention, and bounded `instrumentationOverheadMs`.
4. **Bounded Phase-1-Only Execution & Non-Speculative Taxonomy:** 1 session, Phase 1 only (`<= 30` anchored `1000ms` samples, `60s` watchdog, `5s` immutable cleanup cutoff, `2048/1536 MiB` RAM, `>= 4` CPUs, AC `Online`), stops on first non-affirmative initial verify (after existing required owned cleanup), host/power/overlap/watchdog fault, or 30 clean samples (`INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES`), with 8 mutually exclusive non-speculative outcome classes (`H1_COMPATIBLE_ROOT_ONLY_SNAPSHOT` explicitly does not claim spontaneous drain).
5. **Distinct Receipt, Exclusive Outputs & Preservation:** Distinct receipt `approval.timing-feasibility-r2-v7-diag-part-a.json` (absent), exclusive `wx` run dir `timing-r2-stage-b-v7-diag-part-a-run-20261202/` (absent), and planned additive JS modules (`timing-r2-diag-part-a-observer.mjs`, `timing-feasibility-r2-stage-b-v7-diag-part-a.mjs`, `timing-r2-diag-part-a.test.mjs` using disposable in-memory receipt fixtures) deferred until after Codex contract review.
6. **Verification (`0` initial failures):** `verify-diag-part-a-contract.mjs` passed all contract/schema assertions, `8/8` outcome taxonomy probes, negative `win32Error: 0` rejection, `33/33` V7 pins (`0` missing local imports), `2/2` frozen V7 binaries, `13/13` saved V7 files, live activated V7 receipt (`eecf342e...`), absent R2 ledger, `13/13` `screen1` manifest files, and `44/44` frozen V4 pins.
