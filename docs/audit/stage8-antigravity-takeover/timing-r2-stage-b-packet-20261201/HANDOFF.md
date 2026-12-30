# Handoff: Non-Executable `timing-feasibility-r2` Stage B Build & Isolated-Native-Validation Packet

- **Date:** 2026-12-01
- **From:** Antigravity (sole Stage 8 implementation owner)
- **To:** Codex (checkpoint reviewer)
- **Follows:** Accepted Stage A V3 (`docs/CODEX-R2-STAGE-A-V3-REVIEW-2026-12-01.md` `b43bda5c...`, audit `e055e127...`, 22-file Stage A source closure `969d98b2...`)
- **Status:** `proposed-not-approved-not-executable` — **zero compilation, zero native execution, zero physical preflight/measurements, zero receipt/ledger changes, zero commits or pushes.**
- **Stage 8 status:** **INCOMPLETE.** Latest full reported simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42` (separate from timing screening).

## New Stage B Proposal & Verification Artifacts

| Artifact | SHA-256 |
|---|---|
| `calibration/region-lab/timing-feasibility-r2-stage-b.proposed.json` | `67f42749540d6f1e7f4524229e1e81f7b909a1727996461ba49f07e9307e7c74` |
| `docs/REGION-LAB-TIMING-R2-STAGE-B-PROPOSAL.md` | `32b1144c38f83f3de205898185ca25ab440145e60d11ff8d4d06f199e88f0848` |
| `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-packet-20261201/verify-stage-b-packet.mjs` | `de2bec90ae7c3061f37e1bdd187285b27df2ea9205930fbc23ac30335246a32e` |
| `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-packet-20261201/stage-b-packet-verification.json` | `fe0d87c8369979a2df968df02f764ae9ec7f7479d37ba8d57e6567c886568528` |

## What the Packet Specifies

1. **Exact One-Build & Freeze Policy:** Pinned Framework `csc.exe 4.8.9221.0` (`46809206...`), `/nologo /target:exe /platform:x64 /optimize+ /warnaserror+ /debug-`, forbidding `/deterministic` and silent rebuilds. Build #1 compiles `timing-r2-win32-power-status.cs` (`c1dc900f...`) -> `timing-r2-win32-power-status.exe` (exclusive `helper-build-provenance.json`); Build #2 compiles `timing-r2-win32-job-broker-v3.cs` (`cfbade5b...`) -> `timing-r2-win32-job-broker-v3.exe` (exclusive `broker-v3-build-provenance.json`). Non-circular runtime digest binding passes `--helper-sha256=<frozenHelperSha256>`, echoed in `hello-ack` and checked live against fixed sibling path before every `CreateProcessW`.
2. **Clocks, Deadlines, Host Gates & Budgets:** Clarifies `hello`-anchored as monotonic clock mapping (not a cleanup deadline fixed 5 s after `hello`); immutable `callStart + 5000 ms` per-operation deadline; write-once immutable `5000 ms` shared cleanup cutoff; host gates `>= 2048 MiB` pre-phase (`>= 1536 MiB` during), `>= 4` CPUs, AC `Offline` invalidates latency phases; watchdogs `60 s`/phase and `180 s` total; `192 MiB` heap; `2` max concurrent jobs (`1` per sampler); `1024 B` output cap; `4096 B` framing; `16 MiB` max raw evidence; `timing-feasibility-r2-attempt-consumed.json` must remain absent.
3. **3 Ordered Isolated Native Phases (Real Helper Strictly Separated from Fixtures):**
   - **Phase 1 (`--mode=power-status-v2`, ZERO fixtures):** `1` broker + `1` sequential sampler, `30` real samples on `1000 ms` ticks (`0..29000 ms`); cold `#0` reported separately from warm `#1..29` (`n = 29`); small-sample nearest-rank p99 explicitly prohibited as a precise tail estimate.
   - **Phase 2 (`--mode=power-status-v2`, ZERO fixtures):** `1` broker + `2` concurrent samplers (`common` + `parent`), `15` synchronized `1000 ms` ticks each (`30` total samples), verifying `0` job-cap/overlap/identity collisions.
   - **Phase 3 (Controlled Fixtures & Containment Suite, strictly separated):** `10` ordered checks covering production mode isolation, wrong helper SHA-256 mismatch, real helper `--unexpected-arg` exit 2, malformed stdout/stderr, 1024B output cap, `Offline`/`Unknown` tokens, pre-resume/assign rollback, grandchild/no-breakaway, near-cutoff dual-job clamping, and byte-4097 framing + stdin EOF `KILL_ON_JOB_CLOSE`.
4. **Stopping Rules & Numerical Sufficient-Margin Criterion:** Immediate stop on build error, host gate block, watchdog, overlap, timeout, parse error, unresolved container, or Phase 3 failure (zero automatic retries, preserve every failed/partial observation). Progression requires `0` operational/containment/parsing failures, `10/10` Phase 3 checks PASS, Phase 1 cold `#0 < 600 ms`, Phase 1 warm (`n = 29`) `max <= 400 ms` and `p95 <= 250 ms`, and Phase 2 dual-sampler (`n = 30`) `max <= 500 ms`; exceeding any bound triggers `MARGIN_INSUFFICIENT_FOR_STAGE_C_STOP_AND_REPROPOSE` without relaxing cadence or gates.
5. **Honest Future-Engineering Boundary:** Explicitly discloses that Stage A guarded callback seams are not a working physical 9-cell campaign; full physical R2 broker client/coordinator/worker/collector integration remains separate future engineering to be reviewed and frozen before Stage C.

## Verification Summary (`stage-b-packet-verification.json` `fe0d87c8...`)
- Canonical Stage B packet valid; `7/7` deliberate faulty Stage B packet mutations caught (`AssertionError`); `22/22` Stage A source closure (`969d98b2...`, `18` local `.mjs`, `0` missing), `44/44` frozen V4 pins (`c857ca48...`), and `13/13` consumed `screen1` files verified; `stageBBinariesExist: false`; `r2LedgerExists: false`.

## Next Step
Codex reviews `calibration/region-lab/timing-feasibility-r2-stage-b.proposed.json` (`67f42749...`) and `docs/REGION-LAB-TIMING-R2-STAGE-B-PROPOSAL.md` (`32b1144c...`), after which separate exact owner Stage B authorization is required before any compilation or isolated native validation executes.
