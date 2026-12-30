# Stage B Build, Freeze & Isolated Native Validation Proposal: `timing-feasibility-r2`

- **Date:** 2026-12-01
- **Author:** Antigravity (sole Stage 8 implementation owner)
- **Proposal packet (non-executable):** `calibration/region-lab/timing-feasibility-r2-stage-b.proposed.json`
- **Status:** `proposed-not-approved-not-executable` (`stageBCompilationAndNativeAuthorized: false`, `stageCPhysicalCampaignAuthorized: false`, `attemptsAuthorized: 0`, `automaticRetry: false`).
- **Accepted Stage A provenance:** `stage-a-v3-verification.json` (`e055e127...`), 22-file Stage A source-only closure (`969d98b2...`), Codex review `docs/CODEX-R2-STAGE-A-V3-REVIEW-2026-12-01.md` (`b43bda5c...`).
- **Scope boundary:** **Zero compilation, zero native execution, zero physical preflight/measurements, and zero Stage C authorization occur here.** Stage 8 remains **INCOMPLETE** (latest full reported simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42`).

---

## 1. Purpose & Honest Scope Boundaries

This packet specifies the exact **Stage B** build/freeze procedure and isolated controlled native validation experiments for `timing-feasibility-r2` (`5fd608ea...`).

- **No promised latency (`noPromisedLatencyGuarantee: true`):** Actual complete host-sampler lifecycle duration for the .NET Framework x64 helper (`timing-r2-win32-power-status.exe` under `timing-r2-win32-job-broker-v3.exe`) is unmeasured until Stage B executes.
- **Honest Stage C boundary:** Stage A's guarded callback seams (`timing-r2-harness.mjs`) are **not** a working physical 9-cell campaign. Even if Stage B passes, full physical R2 broker client, parent containment coordinator, resource/echo workers, collector, and cleanup integration remain separate future engineering that must be implemented, reviewed, and frozen before any Stage C package or 9-cell measurement authorization is requested.
- **Preservation:** Frozen prior binaries (`timing-r1-win32-job-broker-v2.exe` `3981d195...`, `timing-r1-win32-job-broker.exe` `04bee4e0...`), consumed `timing-r1-20261201-screen1` (`076ab7ea...` / `09f2c813...`), and all frozen R1/V3/V4 sources/tests remain untouched. `timing-feasibility-r2-attempt-consumed.json` MUST remain absent throughout Stage B.

---

## 2. Exact One-Build & Freeze Specification

- **Pinned Compiler:** `C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe` (`4.8.9221.0` for C# 5, SHA-256 `46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00`).
- **Required Flags:** `/nologo /target:exe /platform:x64 /optimize+ /warnaserror+ /debug-`.
- **Forbidden Flag:** `/deterministic` (unsupported on Framework `csc.exe 4.8.9221.0`). Zero NuGet/npm installs; zero sidecar files.
- **Ordered Single-Build Targets (each binary must NOT exist before build; exit code `0` and empty stdout/stderr required; freeze immediately, zero post-build source edits or silent rebuilds):**
  1. **Build #1 (Helper):** `calibration/region-lab/native/timing-r2-win32-power-status.cs` (`c1dc900f...`) -> `calibration/region-lab/native/timing-r2-win32-power-status.exe`; exclusive provenance -> `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-20261201/helper-build-provenance.json`.
  2. **Build #2 (Broker V3):** `calibration/region-lab/native/timing-r2-win32-job-broker-v3.cs` (`cfbade5b...`) -> `calibration/region-lab/native/timing-r2-win32-job-broker-v3.exe`; exclusive provenance -> `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-20261201/broker-v3-build-provenance.json`.
- **Non-circular helper-digest binding:** Build #1 freezes the helper SHA-256 first; Build #2 compiles broker V3 with zero placeholder hashes or source edits. At runtime, the caller passes `--helper-sha256=<frozenHelperSha256>`; broker V3 echoes `pinnedHelperSha256` in `hello-ack`, resolves fixed sibling `timing-r2-win32-power-status.exe` strictly relative to `Assembly.GetExecutingAssembly().Location`, and checks live SHA-256 via `SHA256.Create()` before every `CreateProcessW`.

---

## 3. Clocks, Deadlines, Host Gates & Budgets

- **`hello`-anchored clock mapping clarification:** `hello` establishes the monotonic coordinate mapping (`Stopwatch.GetTimestamp()` / `Stopwatch.Frequency` vs parent `performance.now()`, RTT `<= 1000 ms`). It is **not** a cleanup deadline fixed 5 s after `hello`.
- **Per-operation deadline:** One immutable `sampleHostDeadline = callStart + 5000 ms` covering launch + child execution + completion without resetting on resume.
- **Shared cleanup cutoff:** Write-once immutable cutoff locked when cleanup begins (`set-cleanup-cutoff`, capped at `<= 5000 ms`), propagated across all `terminateOwnedTree`, `verifyExited`, and broker `shutdown` operations.
- **Host gates & Stage B budgets:** `>= 2048 MiB` free RAM before each phase (`>= 1536 MiB` during), `>= 4` logical CPUs, AC `Offline` invalidates latency phases (`Unknown` marks `powerUnverified: true`). Maximum Stage B wall-clock watchdog: `180,000 ms`; per-phase watchdog: `60,000 ms`; Node heap `192 MiB`; max concurrent in-flight broker jobs: `2` (`1` per sampler); `1024 B` child output cap; `4096 B` control framing; `16 MiB` max Stage B raw evidence.

---

## 4. Ordered Isolated Native Validation Plan (Real Helper Strictly Separated from Fixtures)

All failed and partial observations (including `inFlightSnapshot` on any overlap) are preserved verbatim in exclusive output files under `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-20261201/`. Small-sample nearest-rank p99 (`n = 29` or `n = 30`, which collapses to `max`) is **never** presented as a precise tail estimate.

1. **Phase 1 — Real Helper Sequential Cadence (`--mode=power-status-v2`, ZERO fixtures):**
   - `1` fresh broker V3 + `1` sequential sampler, **`30` total real queries** on fixed **`1000 ms` ticks** (`0, 1000, ..., 29000 ms`).
   - **Cold definition:** Sample `#0` (first invocation inside the fresh session), reported separately and never silently pooled into warm statistics.
   - **Warm definition:** Samples `#1..29` (`n = 29`).
   - Reports all raw samples, sub-phase breakdowns (`readMem`, `launchRequest -> brokerResumeAck`, `brokerResumeAck -> childCompletion`, `cleanup/verify`), cold `#0`, warm & combined `min`, `p50` (nearest-rank), `p90`, `p95`, `max`, and exceedance counts (`> 250 / 400 / 500 / 800 ms`).
2. **Phase 2 — Real Helper Dual-Sampler Concurrent Coverage (`--mode=power-status-v2`, ZERO fixtures):**
   - `1` fresh broker V3 + `2` concurrent samplers (`common` + `parent`), each firing **`15` synchronized real queries** on `1000 ms` ticks (`0..14000 ms` = `30` total samples), modeling full cell dual-sampler contention (`MaxConcurrentJobs = 2`, `1` in-flight per sampler).
   - Verifies `0` `BROKER_INFLIGHT_JOB_CAP`, `0` `SAMPLER_OVERLAP`, `0` cross-sampler identity collisions, and `0` unresolved containers.
3. **Phase 3 — Controlled Self-Test Fixture & Containment Suite (STRICTLY separated from Phases 1–2):**
   - `10` ordered isolated checks verifying: (1) production mode isolation, (2) wrong `--helper-sha256` fails closed with `HELPER_BINARY_SHA256_MISMATCH`, (3) real helper `--unexpected-arg` exits `2` (`ERROR:UNEXPECTED_ARGS`), (4) malformed stdout/stderr/non-zero exit rejection, (5) `1024 B` child output cap (`outputBudgetExceeded`), (6) `Offline`/`Unknown` token parsing & R1 unknown-power rules, (7) delayed/rejected `onPreResume` & `simulateAssignFailure` rollback, (8) grandchild termination & no-breakaway, (9) near-cutoff dual-job shared-budget clamping & late-proof rejection, and (10) immediate byte-4097 framing rejection & stdin EOF `KILL_ON_JOB_CLOSE`.

---

## 5. Stopping Rules & Agreed Numerical Sufficient-Margin Criterion

- **Immediate stop (no automatic retry):** Stop immediately on any compiler error/warning, host RAM/CPU/AC gate block (`HOST_GATE_BLOCKED`), watchdog hit, overlap, timeout, parse error, unresolved container, or Phase 3 failure (`FAILED / NO-GO`).
- **Numerical sufficient-margin criterion (required AFTER 0 operational/containment/parsing errors and `10/10` Phase 3 checks pass):**
  - **Phase 1 Cold sample `#0`:** complete lifecycle `< 600 ms` (`> 400 ms` headroom inside `1000 ms`).
  - **Phase 1 Warm (`n = 29`):** `max <= 400 ms` and nearest-rank `p95 <= 250 ms` (`>= 600 ms` worst-case headroom on `1000 ms` cadence).
  - **Phase 2 Dual-sampler (`n = 30` across `common` + `parent`):** `max <= 500 ms` (`>= 500 ms` headroom under synchronized dual-sampler contention).
- **Explicit NO-GO rule:** If ANY sample exceeds these bounds (e.g., if .NET Framework CLR process startup overhead remains too high on this host), Stage B classifies **`MARGIN_INSUFFICIENT_FOR_STAGE_C_STOP_AND_REPROPOSE`** — **STOP** before Stage C and submit a separate engineering proposal (e.g., native non-CLR Win32 helper or reviewed in-broker query) rather than relaxing cadence or gates.
