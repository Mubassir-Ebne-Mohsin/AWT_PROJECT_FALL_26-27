# Region Lab Stage 8 (S8-M4) — Same-Host Typed Integration V2 Corrections (F1–F5)

- **Date:** 2026-12-06
- **Addresses:** [CODEX-TYPED-HOST-V2-REVIEW-2026-12-06.md](CODEX-TYPED-HOST-V2-REVIEW-2026-12-06.md) (all 5 P1 findings: F1–F5)
- **Scope:** Source-only, solo, no subagents. Zero native compilation/loading/execution, zero real Workers, zero PostgreSQL/SQL, zero ETW, zero preflight, zero receipt activation, zero fitting/measurements, zero commit/push.
- **Status:** Ready for **Codex's narrow independent re-review** (`complete: false`, `physicalQualified: false`, `stage8Complete: false`). **M4 remains ACTIVE; Stage 8 remains INCOMPLETE; historical accuracy remains 29 passed, 9 failed, 4 inconclusive of 42.**

## Corrections Summary (F1–F5)

1. **F1 — Genuine private source-closure binding preserved:**
   - [pgcpu1-typed-campaign-session-v3.mjs](../calibration/region-lab/lib/pgcpu1-typed-campaign-session-v3.mjs): validates `isPgCpu1SourceClosure(sourceBinding)` when supplied and returns the genuine deeply-frozen WeakSet-branded object in `typedWorkloadDescriptor()` without `structuredClone`.
   - [pgcpu1-typed-parent-entry-v2.mjs](../calibration/region-lab/lib/pgcpu1-typed-parent-entry-v2.mjs): enforces `isPgCpu1SourceClosure(configuration.binding)` inside `workload(...)` as well as `createTypedPgCpu1WorkloadV2(...)` and avoids cloning `configuration.binding`.
2. **F2 — Bounded normal PostgreSQL shutdown through the same typed host:**
   - [pgcpu1-acquisition-kernel-v5.cs](../calibration/region-lab/native/pgcpu1-acquisition-kernel-v5.cs): adds `FixedLaunchProfile.DeriveNormalShutdownProfile(...)` (deriving pinned `pg_ctl -D "<dataDir>" -m fast -t <sec> stop` from pinned `pgctl-start`) and `HeldLaunch.RunBoundedNormalShutdown(...)` (atomic Job list, non-reparse image/fileId/SHA-256 verification, bounded grace cutoff `<` original hard cutoff).
   - [pgcpu1-acquisition-private-host-v5.cs](../calibration/region-lab/native/pgcpu1-acquisition-private-host-v5.cs): normal `stop-postgres` executes bounded normal `pg_ctl stop` first, reserves safe `StopUntil(dl)` fallback ONLY if processes survive after grace, NEVER deletes `postmaster.pid` manually, and reports truthful `normalShutdownInvoked`, `normalShutdownExitCode`, and `fallbackJobTerminated`.
   - [pgcpu1-acquisition-host-provider-v6.mjs](../calibration/region-lab/lib/pgcpu1-acquisition-host-provider-v6.mjs), [pgcpu1-typed-campaign-session-v3.mjs](../calibration/region-lab/lib/pgcpu1-typed-campaign-session-v3.mjs), [pgcpu1-typed-ownership-v2.mjs](../calibration/region-lab/lib/pgcpu1-typed-ownership-v2.mjs): require `normalShutdownInvoked === true && normalShutdownExitCode === 0 && fallbackJobTerminated === false` for normal mode and `normalShutdownInvoked === false && fallbackJobTerminated === false` for emergency mode.
3. **F3 — Actual ownership-marker byte hashing and file-identity checks across prepare, adopt, and cleanup:**
   - [pgcpu1-acquisition-private-host-v5.cs](../calibration/region-lab/native/pgcpu1-acquisition-private-host-v5.cs) & [pgcpu1-acquisition-host-provider-v6.mjs](../calibration/region-lab/lib/pgcpu1-acquisition-host-provider-v6.mjs): define non-self-referential canonical marker bytes (`format: "pgcpu1-owned-cluster-marker-v1"`, `context`, `clusterKey`, normalized `dataDir`, `port`; `markerSha256` is NEVER embedded inside the bytes).
   - Host computes actual SHA-256 of canonical bytes (`MARKER_CONTENT_HASH_MISMATCH`), writes exclusively via `FileMode.CreateNew`, records `OwnedMarkerFileId`, and calls `VerifyOwnedMarkerOnDisk(...)` (reparse check, `FileId` match, exact byte equality, actual SHA-256 recomputation) at `prepare-dir`, `adopt-postgres`, and `stop-postgres`. JS provider pins expected canonical hash before `prepare-dir` (`PROVIDER_MARKER_PIN`) and verifies `markerFileId` + `ownerSha256` at `prepare-dir`, `adopt-postgres`, and `stop-postgres`.
4. **F4 — Actual Worker nested exit record and real pending-RPC propagation:**
   - [pgcpu1-typed-campaign-session-v3.mjs](../calibration/region-lab/lib/pgcpu1-typed-campaign-session-v3.mjs) & [pgcpu1-typed-parent-entry-v2.mjs](../calibration/region-lab/lib/pgcpu1-typed-parent-entry-v2.mjs): read actual nested `res.exit` (`threadId`, `code`, `observedParentMs`) and `res.threadExited === true` from `pgcpu1-typed-runtime-worker-v1.mjs`, and read actual `worker.transport.snapshot()` (`pendingIds`, `records` with `'unconfirmed'` / `'worker-exited'`, `failed`, `closed`) from `PgCpu1MessageTransport`. Missing facts stay `null` / `false` (never defaulted to `0` or success).
5. **F5 — Strict emergency proof validation without synthesized verification:**
   - [pgcpu1-typed-parent-entry-v2.mjs](../calibration/region-lab/lib/pgcpu1-typed-parent-entry-v2.mjs) & [pgcpu1-typed-campaign-session-v3.mjs](../calibration/region-lab/lib/pgcpu1-typed-campaign-session-v3.mjs): removed the synthesized `verified: true` fallback when `descendants` / `window` / `accounting` are absent. Missing or incomplete emergency evidence remains `verified: false, pending: true, proofSha256: null, cleanupComplete: false, heldWorkloadEvidenceConsistent: false`. Complete evidence validates **exact unmodified** source frames, actual `emergencyRoot.exit.exitCode`, actual `stopped.*`, and actual supplied Job `accounting` through frozen `validateAcquisitionEmergencyProof` + `assertAcquisitionEmergencyProof`.

## Verification Evidence & Initial Failures Recorded

- **New regression suite ([review-corrections.test.mjs](../calibration/region-lab/test/pgcpu1-typed-host-v2/review-corrections.test.mjs)):** **8/8 passed** covering F1–F5 (including exact reproductions of Codex's F1, F4 `exit.code: 7`, and F5 no-evidence counterexamples, plus F2 dishonest-host `forceStoppedTrue` cases, F3 tampered/swapped marker cases at prepare/adopt/stop, and F5 dirty-accounting rejection).
- **Task-owned test updates (recorded transparently per AGENTS.md; 0 prior/frozen tests modified):**
  - Updated two assertions in our uncommitted [typed-host.test.mjs](../calibration/region-lab/test/pgcpu1-typed-host-v2/typed-host.test.mjs): added strengthened F2 fields (`normalShutdownInvoked`, `fallbackJobTerminated`) to `baseProof.postgres` in the `PgCpu1TypedOwnershipV2.verifyScope` test, and updated the planned emergency test to supply exact unmodified source evidence via `resolveEvidence` instead of the F5 no-evidence/retimed pattern flagged by Codex.
- **Full combined offline suite ([combined-tests-v2.txt](audit/region-lab-calibration-2026-11-28/pgcpu1-typed-host-20261206/combined-tests-v2.txt)):** **512/512 passed across all 18 files** (including `pgcpu1-inactive-review-v3.test.mjs` and `pgcpu1-typed-campaign-session-v1.test.mjs`), 0 failed, 0 cancelled, 0 skipped.
- **Syntax checks:** **17/17** `.mjs` files in the 19-file inventory pass `node --check`.
- **Source-fault mutation checks ([check-pgcpu1-typed-host-v2.mjs](../calibration/region-lab/tools/check-pgcpu1-typed-host-v2.mjs)):** **28/28 syntax-valid faults detected** (25 JS + 3 native C# TEXT, including 8 dedicated F1–F5 faults; 0 missed, 0 timeouts, 0 cancelled; saved in [source-faults.json](audit/region-lab-calibration-2026-11-28/pgcpu1-typed-host-20261206/source-faults.json)). Initial 28-fault run detected 26/28 (`F07` and `F22` were masked because the fake host returned `stopped: false`); adding `forceStoppedTrue` dishonest-host assertions raised detection to **28/28**.
- **Prior source pins ([prior-pins-v2.json](audit/region-lab-calibration-2026-11-28/pgcpu1-typed-host-20261206/prior-pins-v2.json)):** **209/209 prior source pins** (all prior `pgcpu1-*` inventories including Codex's 164-pin baseline + `docs/REGION-LAB-QUALIFICATION-REVIEW3-2026-12-06.json` `1b6d228723a7839c5f34afde883a9176ef02b7c7a73ba409e7614388b45921fe`) verified **unchanged** with 0 faults; `git diff --name-only` contains only the 4 shared docs.
- **Exact 19-file source inventory ([source-inventory-v2.json](audit/region-lab-calibration-2026-11-28/pgcpu1-typed-host-20261206/source-inventory-v2.json), SHA-256 `10bf5628f5f26801acf990ce8d36fa900a22aacdcda02d1a1eca07a6a291918d`)**:

| Path | Bytes | SHA-256 |
|---|---|---|
| `calibration/region-lab/native/pgcpu1-acquisition-kernel-v5.cs` | 37479 | `b4d73b80c00c63b7b0b62a1ca7813a6b86970c14453b96573bf587d5d7f01b2b` |
| `calibration/region-lab/native/pgcpu1-acquisition-private-host-v5.cs` | 30790 | `2c1986b8f2dd62fba3f563488c2e8cf3be28ecccb7d1e84d31dd3e9c25a75dd0` |
| `calibration/region-lab/lib/pgcpu1-acquisition-private-pipe-v6.mjs` | 17383 | `1a0a16ee3ef2bd7f7511aa49d38b24c482b92d3f043012faeba7edc2a815a5d4` |
| `calibration/region-lab/lib/pgcpu1-acquisition-host-provider-v6.mjs` | 13459 | `878f5671a69cda1ae2d53da3baa17948cb1db2df278db50e2ba75368cdb87ec1` |
| `calibration/region-lab/lib/pgcpu1-coverage-provider-lifecycle-v6.mjs` | 9214 | `49a4bb6b18a924fd25357cdd0321dd1ed60304dc1df5cf03dca87b7e56bd6cc8` |
| `calibration/region-lab/lib/pgcpu1-observer-provider-bridge-v3.mjs` | 8290 | `40189812e876084df351c71817336c613674b15aba1f13e85b6368d7b9153823` |
| `calibration/region-lab/lib/pgcpu1-typed-runtime-collector-v2.mjs` | 17276 | `966152ad2bcc9ab1462b010d30bd93a268d4901499682b6c3434b3ef32bfb2cd` |
| `calibration/region-lab/lib/pgcpu1-typed-campaign-session-v3.mjs` | 26795 | `2ca4e7cb46e6ff3a1e6aeb562654108d7379314bc3fe589cba529b2619f4c9cb` |
| `calibration/region-lab/lib/pgcpu1-typed-ownership-v2.mjs` | 8040 | `46df539a2ecf4b641b333b36b249f871719ea5f0b1c739cb65a13e074ab7e737` |
| `calibration/region-lab/lib/pgcpu1-observed-coordinator-v3.mjs` | 19519 | `8ca0684d23579c73d3c6626dda2c0efd89e050beed01e7ec1609728f5003be30` |
| `calibration/region-lab/lib/pgcpu1-typed-campaign-result-v2.mjs` | 2515 | `1e85b895c452bb2e6417eeba3943c0bc0879638fcbcb46a13a9ba918f56472b9` |
| `calibration/region-lab/lib/pgcpu1-saved-cell-verifier-v2.mjs` | 8091 | `daafded73cfa0d6eed400edc13c8029ccfdb3a200643ef61ebb5f1729baa853a` |
| `calibration/region-lab/lib/pgcpu1-typed-parent-entry-v2.mjs` | 33768 | `d54170bb6f630ea3350b47258794b21a2f945425f6b6e3990523a10bac0d14d5` |
| `calibration/region-lab/lib/pgcpu1-typed-campaign-cell-v3.mjs` | 3574 | `db422b10a837b55c6b7d87c8c508d5f9d61a11f59af3be2cd2186633a420a5a5` |
| `calibration/region-lab/lib/pgcpu1-observed-campaign-v4.mjs` | 11168 | `12ce907261bdc1597084f522f85e8a14c5f7380a23483bb1928c61c2c257336e` |
| `calibration/region-lab/test/pgcpu1-typed-host-v2/fixture.mjs` | 33138 | `f801660e09f9ee6707b3babc72954df24db5cc2a9904c2ce0c9c1c2535fc3f21` |
| `calibration/region-lab/test/pgcpu1-typed-host-v2/typed-host.test.mjs` | 28666 | `a80f4a4b119e62b4111e3c879892ec20bb82d1092fbc610762ec8be5d5560029` |
| `calibration/region-lab/test/pgcpu1-typed-host-v2/review-corrections.test.mjs` | 15007 | `e7292fbc038795054f2934eca4b6c9a88c1023c5ff4122161ff8e851cd3b079f` |
| `calibration/region-lab/tools/check-pgcpu1-typed-host-v2.mjs` | 12902 | `56270830b7d26bc1dfaf127b3d23f8231c2fa0e567497c0efc3bc7b289b4cdd8` |

## Next Step

Hand off to **Codex for narrow independent re-review** of F1–F5. Do not advance to qualification-package acceptance, native compilation, or physical execution authorization before that re-review passes.
