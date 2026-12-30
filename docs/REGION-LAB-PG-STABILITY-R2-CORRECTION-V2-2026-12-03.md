# PostgreSQL diagnostic R2 correction v2 — 2026-12-03

**All five findings corrected additively. Independent source-only re-review ACCEPTED. Physical execution is NOT authorized.** S8-M3 remains ACTIVE; M4 waits; Stage8 remains INCOMPLETE. The accepted V3 timing screen remains intact.

## Corrections

| Finding | Result |
|---|---|
| Watchdog leaves awaited operations pending | Every asynchronous campaign phase races cancellation/watchdog; the watchdog remains referenced. Native-resource and owned-cluster cleanup share one bounded cutoff. Workers are tracked and terminated explicitly. Owned cluster startup registers before native startup and checks cancellation between commands. |
| Executed raw discarded on errors | Execution is registered before collection; returned raw is saved before lineage/kind validation. Malformed raw remains invalid evidence; missing returned raw is executed/rawUnavailable, never notExecuted. |
| Saved preflight trusted | One guard validates live and saved preflight flags, host limits and detailed physical broker exit/ownership proof. Rehashed contradictory preflight is rejected. |
| Early dispatch after six rearms | Exhaustion faults the cell, cancels outstanding adapter timers and fences future scheduling; callback is never invoked early. |
| Invalid periodic sample ignored | The actual periodic wrapper requires valid, cleanupComplete and AC Online; it aborts and retains original sample/reasons on failure. |

Independent review additionally identified a late PostgreSQL startup race. Cleanup now refuses success whenever a start command was issued but startup was not confirmed. A free-port snapshot is insufficient. This is conservative unresolved cleanup, **not proof that an aborted launcher cannot leave a delayed server**; such an outcome remains inconclusive and requires ownership-based follow-up, not an automatic retry.

## Exact corrected proposal

- Packet: calibration/region-lab/postgres-stability-r2.v2.proposed.json
- SHA256: c2c778f8b03b371a99f3bc4958ed187b0275da8eef8568b6b465a79838a79a2c
- Inventory: **49 entries**, SHA256 8ec7c2e6fe4565230b1f9de826d90fd0ac66b4461adcd058fa072550b3721f40
- Proposed run: pg-stability-r2-20261203-correction2
- Inactive activation plan: docs/audit/region-lab-calibration-2026-11-28/pg-r2-correction-v2-20261203/activation-plan.NOT-ACTIVE.json
- Activation plan SHA256: d9892caf58de74b880facde8b532b2f4ea7aa9fb63bfc284207406b415d293d8
- New receipt destination: calibration/region-lab/approval.postgres-stability-r2-v2.json (ABSENT)
- Pending registration: calibration/region-lab/pg-stability-r2-registration.v2.pending.json
- Unused authoritative R2 ledger: calibration/region-lab/pg-stability-runs/postgres-stability-r2-attempt-consumed.json (ABSENT). No replacement ledger bypasses an earlier consumed attempt.

The rejected R2 packet983cc550...and all39originalpins remain byte-identical. Three frozen native binaries are reused; zero C# changes, recompilation or installs. Workload,18plans, resource/timing/accuracy gates and no-retry policy remain unchanged. Only the bounded proposal-control JSON reader is8MiB because18fullplans exceed its former2MiBcap; raw/result evidence caps remain unchanged.

Candidate1was preserved verbatim under candidate1-* in the audit. Adding the actual periodic-wrapper integration regression changed only its test pin and proposal metadata; final identities above supersede that unapproved candidate. preparation.json was reconciled to final-verification.json after the reviewer spotted its stale candidate1metadata; no source or proposal changed during that reconciliation.

## Verification and attribution

- Main final suite: **19/19** synthetic/fake regression groups pass, including retained original6in a new versioned test file and13newfixgroups.
- Main in-memory assertion mutations: **15/15 caught**, including late-startup and actual periodic-wrapper bypass. No source files were mutated on disk.
- Main offline binding checks: **2positive +11negative**, using a disposable source tree and dummy ledger removed afterward; no native startup.
- Source syntax checks and PowerShell launcher parser check passed. The launcher was not executed.
- Independent reviewer Averroes:17selectedsynthetic/fake tests, then finalFIX-13independently;49pins/currentpacket verified. Mutation totals are main evidence, not independently rerun. Initial startup-race finding corrected; final scoped0P1/0P2.
- Failed initial fixtures/harness attempts and their corrections are retained in failure-and-correction-history.json and prior audit files; they were not counted as successful mutation checks.

Audit: docs/audit/region-lab-calibration-2026-11-28/pg-r2-correction-v2-20261203/. Source modules: pg-stability-r2v2-{binding,runtime,campaign,verifier,guards,native}.mjs; CLI postgres-stability-r2-v2.mjs; launcher run-authorized-pg-stability-r2-v2.ps1; tests pg-stability-r2v2.test.mjs. Frozen prior files and tests were not edited.

## Next step and execution boundary

This packet proposes one bounded18cellPostgreSQLdiagnostic on127.0.0.1:55470 using an owned disposable cluster. Native version-probe/preflight/startup occur only after receipt approval and ledger consumption. Initial non-native RAM/CPU/port rejection consumes zero. Once the ledger is written, a native metadata/preflight/startup failure consumes the attempt. No standalone retry or rebuild is authorized.

Obtain separate explicit owner authorization for this exact packet, inventory, inactive activation plan and run before writing the live receipt/registration or starting any native process. Existing V3 timing-screen approval does not cover this diagnostic. No PostgreSQL launch, helper/broker/pacer execution, physical preflight, receipt activation, real ledger creation, commit or push occurred here.

After an authorized diagnostic, retained evidence needs review before closingM3. M4still requires evidence-backed simulator corrections and fresh approved fitting/held-out accuracy acceptance. Latest full accuracy remains29passed,9failed,4inconclusiveof42. All correction/audit/proposal/shared-status work remains uncommitted.
