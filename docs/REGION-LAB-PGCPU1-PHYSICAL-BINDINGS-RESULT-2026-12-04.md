# PG-CPU1 typed launch, transport and ownership bindings — 2026-12-04

Status: **ACCEPTED SOURCE-ONLY**. S8-M4 remains ACTIVE; Stage 8 remains INCOMPLETE. Historical accuracy remains 29 passed, nine failed and four inconclusive out of 42. No physical campaign or fitting was performed.

## Topology resolved

The previous prototype required distinct process PIDs and suspended-process bindings for every persistent role. That cannot truthfully describe Node worker threads or a broker custodian. The additive typed implementation uses:

| Resource | Actual identity and proof shape |
|---|---|
| SQL worker | Node thread ID, parent PID, launch nonce and entry hash; cached identity plus actual parent-observed exit event. Two persistent pg Client instances run here. |
| Resource worker | Another thread ID in the same parent PID; real MessagePorts delegate power work to the parent. It never owns a broker. |
| Broker | One frozen V5 parent-owned custodian, native protocol 6; pinned provenance, matching hello/PID/session and child-process exit with complete native shutdown proof. |
| PostgreSQL | A fresh managed cluster: exclusive directory, exact ownership marker, pinned tools, registered postmaster PID and controlled shutdown/PID-file/listener observations. This is not a Win32 Job Object proof. |
| Power helpers | Existing native V5 suspended two-phase launch and kernel Job Object ownership/empty-descendant proofs. No generic Node/PostgreSQL profile is added. |

The worker adapter caches thread identity before teardown and requires the exit event in addition to the termination result. These APIs are documented in the [Node worker_threads reference](https://nodejs.org/api/worker_threads.html#workerterminate). Installed engineering runtime remains Node v24.14.1; no upgrade was performed.

The concrete candidate and its remaining approval requirements are recorded in `calibration/region-lab/pgcpu1-physical-topology.proposed.json`. It is non-executable, authorizes zero attempts and grants no native execution, compilation or fitting.

## Added implementation

- `lib/pgcpu1-typed-ownership-v1.mjs`: typed persistent ownership and strict raw proof verification; reuses the reviewed helper history without inventing process identities for threads.
- `lib/pgcpu1-typed-coordinator-v2.mjs`: additive coordinator using typed transport/proofs; preserves the accepted v1 prototype and all historical evidence. Retains full typed cleanup and pending launch/teardown state in collector artifacts.
- `lib/pgcpu1-message-transport-v1.mjs`, `lib/pgcpu1-power-port-v1.mjs`: actual MessagePort API bindings, nonce/context/request identity, bounded framing, duplicate rejection and raw pending-RPC retention until actual worker exit.
- `lib/pgcpu1-thread-runtime-v1.mjs`, `lib/pgcpu1-thread-entry-v1.mjs`: worker bootstrap and request handlers with shared local clock origins; SQL uses the pinned direct JavaScript `pg/lib/client` entry; the resource worker forwards original parent deadlines and keeps parent/worker clock domains separate.
- `lib/pgcpu1-launch-bindings-v1.mjs`: concrete Worker/MessageChannel, frozen V5 broker, helper, thread-exit and cluster lifecycle calls. Real Worker defaults remain behind the unchanged physical-start refusal. It verifies broker provenance and entry bytes, requires actual ready/exit identities, drains raw RPCs and attempts all cleanup tiers under the same cutoff.
- `lib/pgcpu1-managed-cluster-v1.mjs`: concrete initdb/pg_ctl/createdb command construction with hidden windows, scrubbed explicit environment, scoped exclusive directories, tool hashes, exact owner and PID checks, immutable cleanup cutoff and listener confirmation. Default command execution is blocked before filesystem mutation or process launch. It deletes no directory, database volume or user data.
- `lib/pgcpu1-typed-qualification-map-v1.mjs`: exact externally pinned artifact/registration joins, complete raw-query coverage and local queryElapsed/leaseLower/leaseUpper metrics. Completed late work remains included; client outcomes are separately counted. Incomplete work and insufficient samples remain explicit. The mapper never grants fitting or acceptance and does not fabricate cross-domain durations or relabel data as the old synthetic allocator format.
- `pgcpu1-discover-dependencies.mjs`: explicit read-only TypeScript-AST discovery and file hashing, without loading candidate modules or executing native tools.

All paths above are relative to `calibration/region-lab/`.

## Verification and corrections

**19/19** focused tests and **197/197** combined M4 tests passed, zero failed/cancelled/skipped. **31/31** deliberate actual-source faults were detected in temporary copies. Physical startup guards were deliberately never mutated; no fault check was allowed to activate a real Worker or native command. **Eleven** syntax checks passed. **27** preserved snapshot pins and the official R3 **64-source** verification remain unchanged, with native execution and measurement disabled.

Tests use real MessageChannels/MessagePorts, fake Worker instances, fake broker calls and fake PostgreSQL commands/filesystems. They do not exercise actual worker threads, PostgreSQL processes, SQL or Win32 helper/broker execution. Callback and process-method shapes are exercised without pretending injected proof fields authenticate the OS.

Independent reviewer **Carver** accepted final core/mapper source scope with zero remaining P1/P2 findings, independently running all 19 focused tests. The reviewer separately reproduced the 80-file static discovery, verified all nine native/runtime hashes and accepted that inventory's limited engineering scope. Mutation checks are main-agent evidence.

Preserved findings and fixes:

1. Initial suite passed 6/8: stop terminated workers before outstanding client-close RPCs completed. RPC drain now precedes termination, bounded by the original cutoff with a 500 ms termination reserve.
2. Review reproduced a hung `worker.terminate()` blocking later cleanup. Helper/thread/PostgreSQL/broker tiers now start independently and have individual wrappers sharing the original cutoff. Unsettled source state remains recorded; a timeout cannot be rescued into success.
3. Review reproduced stopping a changed postmaster PID. Current PID must equal the registered identity before any stop command. Changed owner markers, binary drift and link escapes also refuse execution.
4. Review reproduced an unregistered raw query omitted by the mapper. Complete raw-query coverage now rejects that orphan instead of selecting surviving rows.

The first fault campaign caught 27/30. An oversized-output test originally supplied only invalid output, masking the output-fault latch; it now supplies valid Online followed by an oversized chunk. The original duplicate-check mutation was equivalent because an undefined request lookup still threw; the replacement models silently ignoring a duplicate. Backend drift also masked the raw-span hash check; an ordered timestamp-only mutation now isolates it. All initial results are retained. No accepted prior test was changed or weakened.

## Actual engineering inventory

Read-only discovery finds **80** source/package files and **nine** native/runtime files, **zero unresolved static dependencies**. The bound manifest has **89 files**, **15 roots**, SHA256 `9c84c929b238c2c6ad8655464f56fdf6e5f158417d2477a141b0bd947abf53d7`.

It records TypeScript 5.9.3 parser/tool hashes, the two actual lexical backend `createRequire` contexts and nearest package.json resolution metadata. The initial inventory exposed the unused pg-native facade path and a backend resolution mismatch. The implementation now directly references the installed pure-JavaScript Client entry; no missing optional module was silently excluded. A subsequent discovery pass initially applied CommonJS context to relative ESM imports; distinguishing import from require corrected that mismatch. Both initial inventories remain saved.

This is static literal dependency discovery, not an observation of modules loaded during a physical run. Future conditional ESM package exports need separate resolution handling. Runtime-read protocol/data/receipt/registration inputs, the extractor/parser and actual process launch provenance must be pinned and independently reviewed in the exact physical packet. A saved graph or self-reported hash is not owner authorization.

## Activation boundary and next step

The normal real-Worker entry and real command executor still call the unchanged refusing physical guard. This task did not construct real worker threads, prepare a database, query SQL, launch native processes, compile C#, activate receipts, consume a physical attempt, alter a numerical gate, commit or push.

The typed topology, separate preparation phase (at most 60 seconds in engineering), 500 ms RPC-drain termination reserve and managed-PG proof semantics must be reviewed in the new exact qualification package. Preparation is outside timed exposure and outside the coordinator's five-second launch wrapper; it is not implicitly authorized by source approval. Kernel Job Object guarantees are claimed only for the frozen power helpers. Thread and managed-database guarantees remain their distinct documented proof types.

Next: prepare the exact non-executable qualification package and private execution/registration/attempt binding, including the actual source/native/data inventory, resource preflight, clock/provenance checks, nine registered qualification cells and invalidity/budget rules. Independently review that concrete package before requesting separate owner activation/execution authorization. Historical consumed Stage B/M3/PostgreSQL receipts cannot authorize this method. Real qualification, fresh fitting, model corrections and all-case measured accuracy acceptance remain open in M4.

Audit: `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-physical-bindings-20261204/`. All new source, proposal, audit and shared documentation remain uncommitted.
