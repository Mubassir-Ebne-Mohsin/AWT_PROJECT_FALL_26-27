# Stage B V7 Failure Diagnosis — Source-Only Handoff (2026-12-02)

- **Owner / Author:** `Antigravity` (implementation owner), returned for `Codex` review
- **Review Basis:** `docs/CODEX-R2-STAGE-B-V7-NATIVE-RESULT-REVIEW-2026-12-02.md` (`137fed40a32bcc59067179713b5bd63499f5f4396ed7e8697f1c54eba278be2d`)
- **Execution Mode:** **STRICTLY SOURCE-ONLY** — zero edits to any of the 33 pinned V7 files, frozen binaries, activated/archived receipts, markers, or failure evidence; zero native compilation, retries, rebuilds, physical diagnostics, ledger resets, commits, or pushes.
- **Stage 8 Status:** Remains **incomplete** (`29 passed, 9 failed, 4 inconclusive of 42`).

## Artifacts Delivered

| Artifact | SHA-256 |
|---|---|
| `docs/REGION-LAB-TIMING-R2-STAGE-B-V7-FAILURE-DIAGNOSIS-2026-12-02.md` | `fa1d22c0c4b48a548111e33874b4073b04f59cd086714478ba788126ad2e5b8d` |
| `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diagnosis-20261202/reproduce-v7-sample5-diagnosis.mjs` | `699207393334e5f1efa80687a5f08d34b8cf91bf99437aff8618ecb291cfe3f9` |
| `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diagnosis-20261202/v7-diagnosis-verification.json` | `be24765c72399c13d0ce160235be5cd6334d81aedf18f3fe98f593684b9cb97c` |

## Summary of Findings

1. **Confirmed Evidence:** Sample 4 (`sampleIndex: 4`, 5th sample) completed normal power-status execution cleanly (`acPower: true`, `resumeAckToCompleteMs: 34.2246ms`), entered `OwnedHostSamplerR2.cleanupScope` with `force === false`, executed initial `verify` (`reqId=16`), escalated via `timing-r2-host-sampler.mjs:557-561` (`forced = true`), executed `terminate` (`reqId=17`) and post-terminate `verify` (`reqId=18`), and shut down cleanly (`brokerShutdown.reply.reqId === 20`, `unresolvedContainers: 0`, `faults: []`, `completeToCleanupMs: 2.4536ms`). Raw `reqId=16/17/18` payloads are not persisted in `samples[4]` (confirmed observability gap).
2. **Primary Supported Hypothesis (`H1`):** Win32 Job Object process-list rundown lag (`JobObjectBasicProcessIdList`) against Broker V4's zero-wait one-shot `HandleVerify` (`timing-r2-win32-job-broker-v4.cs:1836-1878`), contrasted with `EmergencyCleanupAllJobs` (`2051-2117`), which already uses a bounded `10ms` drain polling loop.
3. **Unexcluded Alternatives (Due to Unpersisted `reqId=16`):** `H2` (transient non-root PID in Job Object) and `H3` (transient `JOB_QUERY_FAILED`). Explicitly ruled out: RAM/CPU/AC gate, timeouts/overlaps/freshness, helper exit/stdout/stderr/budget failure, pre-cleanup failures (`reqId === 19`, `>= 2` reasons), malformed `verify` schema (`TIMING_R2_EXIT_PROOF`, `cleanupComplete: false`), and `rootExited === false` on successful `QueryJobPids`.
4. **Verification:**
   - `reproduce-v7-sample5-diagnosis.mjs`: **`5/5` synthetic reproduction & counterfactual cases PASS** against unmodified live V7 modules; **`33/33`** V7 source pins, **`2/2`** frozen V7 binaries, **`13/13`** saved V7 run/launcher files, live activated receipt (`eecf342e...`), absent R2 ledger, frozen V1/V2 binaries, **`13/13`** consumed `screen1` manifest files, and **`44/44`** frozen V4 pins verified intact.
   - Initial script-authoring fixes recorded transparently: (a) Case 5 assertion expected `EXIT_PROOF` instead of `ensureR2`'s `TIMING_R2_EXIT_PROOF`; (b) `verifyLocalImportClosureR2` takes positional `(allowlist, root)` rather than an options object; (c) corrected two hand-typed 64-hex tails for `verified-result.json` (`f0c866fbf46402d6...`) and `CODEX-R2-STAGE-B-V7-NATIVE-RESULT-REVIEW-2026-12-02.md` (`137fed40a32bcc59...`) directly from `Get-FileHash`.
   - Read-only run of existing 10 R2 test files on untouched live tree: **`58/60` passed**; the only 2 failures (`timing-r2-core-and-parser.test.mjs:47`, `timing-r2-stage-b-runner.test.mjs:264`) read on-disk `approval.timing-feasibility-r2.json` expecting the pre-execution deferred receipt while the owner-activated V7 receipt (`eecf342e...`) is preserved untouched.
5. **Decision Requested from Codex:** Select **Option 2** (recommended: narrow Stage B V8 source-only revision with Part A always-on `cleanupDiagnostics` + `win32Error` telemetry AND Part B strictly root-only, non-terminating `<= 50ms` rundown drain in versioned `Broker V5` `HandleVerify`, preserving `OWNED_QUERY_TERMINATED` and every gate) OR **Option 1** (bounded telemetry-only diagnostic native contract first to capture raw `reqId=16` before approving Part B).
