# Held PostgreSQL descendants and bounded evidence storage

2026-12-06, Asia/Dhaka. Codex implementation, owner-authorized source-only, solo/no subagents.

**IMPLEMENTED_SOURCE_ONLY; INDEPENDENT_REVIEW_PENDING.** This is not package acceptance, native build validation or live PostgreSQL qualification. S8-M4 remains ACTIVE; Stage 8 remains INCOMPLETE; historical accuracy remains 29 passed, 9 failed, 4 inconclusive of 42. Changes are uncommitted; no push.

## Result and source path

The additive path joins held preparation descendants and postmaster auxiliary/client backends into the automatic graph and mandatory seal. It no longer inherently rejects a properly captured non-root PostgreSQL process. Missing or contradictory held identities still fail closed. Existing accepted R3 files and all frozen protocols/tests remain unchanged.

New chain: native AcquisitionV7 (kernel V7, host V7, held capture V1) → pipe/provider/lifecycle V8 → bridge V5 → required seal V2 → runtime collector V3 → session V6 / parent entry V5 → result V5 / cell V6 / campaign V7.

The native source associates a completion port with each empty descendant-capable child Job (`initdb`, `pgctl-start`) before creation and starts its capture thread. Other profiles must finish with exactly one process. At most these two Job families need capture threads, rather than one thread for every power sample. Each acquired epoch retains a process handle and executable file lease; checks include actual PID, creation time, parent PID, membership in that exact Job, image path/FileId/hash, acquisition while alive, and final signaled handle/exit code. At seal, the retained root plus descendants must exactly match actual Job `TotalProcesses`. A missed notice, failed/late acquisition, mismatched count or unresolved pump cannot pass. Cleanup keeps Job ownership when capture is pending, and all joins use the original cutoff.

**Notifications are discovery hints, not completeness proofs.** Windows does not guarantee ordinary Job-message delivery and warns that notified PIDs can be inactive/recycled. Independent TDH epoch/lifetime/parent joins and final accounting therefore remain mandatory. [Microsoft API contract](https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-jobobject_associate_completion_port). Brief processes can still fail physical capture; this is an invalidity condition, not permission to synthesize identities or claim guaranteed discovery.

The new private ledger reads bounded pages before handle release, validates context/plan/policy/root/container, counts, progress, held flags, acquisition times and original cutoff. It rejects duplicate epochs/nonces/leases. Graph assembly matches exact start/end epochs and known parent lifetimes, including parent birth when supplied. It retains the separate adopted-postmaster identity only after proving it aliases the same held epoch/image/Job; no PID-only replacement is permitted. Existing V2 preparation command/image/build rules, descendant reconciliation, active-cap accounting, admission and full-trace sealing remain authoritative.

The runtime collector joins the same private ledger and graph. Preparation processes use explicitly pinned `native-control` executable/module roles; PostgreSQL backends use `postgres-descendant` with PostgreSQL module pins. Their observations are explicitly labeled **retained-native-held-proof**, using the real held-open and final check timestamps; they are not represented as live checkpoints performed before exposure. Full lifetime modules still require the prearmed sealed trace and exact module pins.

## Lossless sidecar layout

The new DAG codec interns identical evidence nodes, preserves object-entry order and Buffer JSON bytes, then stores a verified gzip envelope. Runtime and acquisition recipes reconstruct the exact original JSON bytes and verify original length/SHA-256. The private combined verifier still requires complete cleanup, context, exposure window, original cutoff and both source hashes.

Failed acquisition evidence no longer duplicates `observer.raw()` separately when already retained inside `bridge.raw()`. Within bounded source budgets, failed evidence is saved and remains invalid; the actual campaign stops without retry. Over-budget captures cannot pass; this work does not authorize unbounded retention or discard traces to fit.

Engineering bounds: stored sidecar **16 MiB**, unique DAG-node content **16 MiB**, inflated DAG wire **32 MiB**, reconstructed logical expansion **64 MiB**, node count **131,072**, encode visits **262,144**, bounded depth and strict forward-reference/hash checks. These are explicit new codec bounds for package review, not an accuracy-threshold change. Original source evidence limits, measurement deadlines, policy bytes and acceptance thresholds remain unchanged.

## Verification and preserved failures

- **543/543 combined offline tests across 21 explicit files**, no failures/cancellations/skips. Includes the accepted 530 and **13 new** tests.
- Positive actual coordinator/cell replay with an `initdb → postgres --boot` child and `postmaster → backend`, both sealed and runtime-verified. A larger replay includes **11 held descendants**, **nine DLLs per root** and multi-page acquisition. No SQL, Windows process or real Worker ran.
- Sidecar samples: approximately **1.64 MiB** for the smaller descendant tree and **2.63 MiB** for the larger tree, under 16 MiB. These synthetic measurements demonstrate this layout on declared fixtures; they do not predict arbitrary real Windows DLL traces. Earlier R3 one-DLL positive evidence was about 8.56 MiB.
- Missing identities, opened-after-exit/membership failures, late checks, contradictory parents, unapproved preparation commands, changed limits, wrong context and incomplete cleanup are refused. Actual V7 campaign negative coverage verifies the specific result failure, readable failed sidecar, stop and retry refusal. This is not a successful nine-cell physical campaign.
- **8/8 JavaScript behavioral faults detected** in parsed private copies. **2/2 native TEXT-only faults detected** separately. No C# compilation, syntax/ABI or OS-behavior claim is made.
- **15/15 new ESM syntax checks**. All **256 prior enumerated pins**, **18 reviewed V3 files** and **8 accepted R3 files** remain exact.
- Initial logs are preserved: the first positive replay failed because the new lifecycle passed its internal lease slots instead of projecting request fields into the ledger; corrected in the new lifecycle. The next positive correctly rejected the fixture's missing preparation-executable role pin; the new fixture now declares it explicitly. A wide-fixture syntax typo is retained/corrected. The first expansion-bomb test exposed excess encoder work; memoization and a visit bound now refuse it promptly. No prior tests or acceptance limits were weakened.

## Review boundary and next task

Exact **18-file implementation inventory** (13 lib ESM, 3 uncompiled C# sources, 1 test, 1 tool):

`docs/audit/region-lab-calibration-2026-11-28/pgcpu1-descendants-live-20261206/source-inventory.json`

SHA-256: `82d67c9c419d63b78d42492e25f28e615d002f55a917c412e1307c10a80bf9cb`.

Audit directory contains explicit test paths, final combined TAP, initial failures, mutation logs, summary and preservation checks. This inventory is **not a transitive build manifest**.

Next: Antigravity narrow independent source review of this exact inventory, especially Win32 acquisition races, retained-handle/image identity, original-cutoff cleanup, ledger/TDH/Job joins, retained runtime observations, codec expansion/integrity and failed-evidence persistence. Correct and re-review findings before package acceptance.

Then assemble the complete inactive qualification package with the new three-source native build, exact entry closure, Windows executable/command/DLL role pins, TDH schemas/path aliases and refreshed exposure audit. **Actual native capture reliability, ABI, OS containment, instrumentation overhead and real trace sizing remain unqualified** until separately authorized compilation/freeze and physical qualification. Do not reactivate an old packet or use the old acquisition binary with the new RPC operation.

No native compilation/loading/execution, real Workers, PostgreSQL/SQL, ETW, preflight, receipt activation, fitting or measurements occurred. **Zero physical attempts consumed.** No qualification package was accepted.
