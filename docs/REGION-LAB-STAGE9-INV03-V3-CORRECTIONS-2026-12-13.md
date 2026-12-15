# INV-03 R1–R5 corrections and inactive V3 packet

Date: 2026-12-13 (Asia/Dhaka). Scope: approved source corrections and offline regressions, solo, no subagents. Owner explicitly approved correcting the comparison test while preserving backend behavior. No physical execution.

## Disposition

CORRECTED_SOURCE_ONLY_PENDING_EXACT_PACKET_REVIEW. This is not physical qualification or execution approval. Stage 8 stays COMPLETE; M4-G2/M6 stay OPEN; Stage 9 stays INCOMPLETE. Three planned standalone invocations remain INV-03/04/05, plus MAN-01. No receipt is active; no run or consumed marker exists.

Fresh packet: docs/audit/s9-m6-inv03-v3-20261213/m6-containment-protocol.proposed.json

Packet SHA-256: d207c4bbc65f5597c8de995d4c8a6db02769dfb18be4489b1cdf9d75d0c1e7e6

Inactive receipt SHA-256: 66c63496588ca42e6c61b3848ab92ec5a471d6ccb8687cd86d1488dfda61b6f7

465 source/configuration pins, four unchanged baseline protocols. Proposed run remains s9-m6-backend-containment-run1, now bound to the separate V3 audit directory and V3 protocol/receipt paths. This is a fresh inactive registration; the earlier packet fe054bfe... remains byte-for-byte preserved and must not be activated. Its current-tree verification is expected to reject the owner-approved E2E change; the original E2E bytes are archived as prior-e2e-spec.ts.txt and match their prior pin. 460/461 old source pins remain unchanged. No backend comparison implementation changed.

## Corrected findings

| Finding | Correction | Offline proof |
| --- | --- | --- |
| R1 | Empty argv serialized explicitly as double quotes; other Windows quote/backslash rules retained. | Native Node argv round-trip under PS5 includes empty string, spaces, embedded quotes, trailing slashes and escaped quotes; injected old behavior fails. |
| R2 | Actual finally enters fixed 120-second cleanup exactly once; original 900-second workload deadline remains unchanged. No new Docker client starts after the active cutoff. | Expired workload budget with slow fake cleanup succeeds; repeated cleanup entry cannot extend its deadline; expired cleanup refuses spawning; injected omitted entry fails. |
| R3 | Exclusive evidence writes use explicit UTF8Encoding(false) and FileMode.CreateNew. | Both db-stopped/db-restarted payloads written by the actual helper on Windows PowerShell 5.1 parse with Node; overwrite refused; injected BOM writer fails. |
| R4 | Different DNS policies require comparable=false, extensions reason, allowed policyExperimentDelta and null numerical deltas; identical policy/seed has a positive comparable=true check. | Four new Jest tests call actual backend comparison/foundation with admitted fixture snapshots and execute extracted E2E assertions; reintroducing the old assertion fails. |
| R5 | Creation intent (name/nonce) is written before Docker RPC. Ambiguous replies reconcile exact intended name, nonce label and immutable ID. Unknown absence/unavailable inventory/mismatched label/changed ID remain unresolved, never verified zero. Saved-run verifier also requires ownershipReconciled=true and zero unresolved intents. | Lost reply with committed fake container reconciles/removes exact ID; ambiguous absence, inventory failure, foreign label and immutable-ID replacement reject without unsafe deletion. Injected missing intent fails. |

The PS5 argv test additionally exposed loss of fast-process ExitCode observations; Start-OwnedProcess now retains the process handle immediately. This was corrected before freezing V3. All process probes are bounded serializers, not simulation/Worker/native qualification workloads. Docker/process lifecycle tests use injected fakes.

## Verification

- 27/27 focused backend tests in four suites, including four exact comparison regressions; backend test typecheck PASS.
- 37/37 PowerShell behavioral checks on Windows PowerShell 5.1.26100.10248; baseline and four injected launcher faults: 5/5 Node runner tests PASS.
- R4 obsolete assertion fault detected in Jest; 11/11 existing containment source faults detected using injected fake kernels. No repository source mutation during fault checks.
- 20/20 inactive readiness checks, including 15 unsafe protocol mutations rejected.
- Six JS syntax checks; PowerShell syntax exercised by the regression suite; actual PS5 default review-only launcher PASS.
- 465 current pins/four baselines verify. Receipt INACTIVE with null owner authorization; active receipt, invocation marker and physical run absent.

Machine-readable evidence: corrections-summary.json, preservation-checks.json, faults.json, units-initial.log, typecheck-initial.log, readiness-final.log and regression-output/. Initial PS5 test failures and corrected harness observations remain preserved; no evidence was deleted or overwritten.

## Unchanged boundaries and next step

RAM >=2048 MiB, >=4 CPUs, AC Online, memory <=256 MiB, zero swap, <=32 tasks, 45000 ms job limit, 900-second invocation budget and no automatic retry remain unchanged. The explicit 120-second failure-cleanup budget grants no extra workload time. Linux serial container envelope includes the dispatcher; physical kernel proof remains pending. Owner containers, ports 3000/5001 and private environment files remain untouched. Test-only isolated services remain planned at 5562/6396. Actual HTTPS authentication/browser release rehearsal remains INV-05; full release/operations readiness is not implied.

Next: narrow review of the exact V3 packet and these corrections. Request separate activation/execution authorization only after acceptance. No physical command is issued by this handoff. All changes remain uncommitted; no push.
