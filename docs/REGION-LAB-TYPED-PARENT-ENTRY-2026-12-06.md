# Region Lab: concrete typed parent entry source checkpoint

2026-12-06, Asia/Dhaka. Solo implementation and follow-up review; no subagents.

## Status

**PARTIAL_SOURCE_ONLY — the concrete entry is implemented and offline-tested; native same-host integration is still missing.** This does not complete the current parent-workload task end to end. M4 remains active and Stage 8 remains incomplete. Last full accuracy result remains 29 passed, 9 failed and 4 inconclusive of 42.

The new file is `calibration/region-lab/lib/pgcpu1-typed-parent-entry-v1.mjs`. Neither an old pinned entry nor a production default was replaced. Importing the module performs no file read, process launch, Worker construction, driver import, SQL, trace, authority consumption or receipt activation.

## Implemented exports

- `bindTypedPgCpu1Acquisition`: requires a genuine native cell permit and stable source. Reads the future pinned `typed-parent-configuration`, acquisition-method and coverage-revision inputs. Constructs the private plan, coverage policy and journal from the **actual started host identity** and its six fixed profiles. Checks command and environment byte hashes, profile uniqueness/shape, owned-root boundaries and catalog association. It refuses rebinding a cell. Configuration input is not yet present in a reviewed executable package.
- `createTypedPgCpu1Workload`: requires the genuine native session, original parent clock and binding belonging to that permit. Diagnoses missing same-host APIs **before PostgreSQL preparation or driver input reads**. Native code cannot select the injected test factories. A source-closure binding must be genuine, rather than JSON relabelled as a verified closure.
- Explicit `ForTestV1` entry points exercise the same orchestration with in-memory host/clock/port doubles. Their private bindings cannot be installed by the native factory. Readiness diagnostics are not execution authority.

## Workload behavior exercised offline

1. An exclusively owned directory/marker and unused fixed database port must be acknowledged before `initdb`.
2. `initdb`, `pgctl-start` and `createdb` use `runtime.beginCreate`, never a second broker or direct process spawn. Each synchronous lease is retained before awaiting creation. The journal records plan arm, atomic suspended containment, held-identity equality, observation binding, exactly one resume commit and matching held/native exit.
3. Ephemeral executable registration and image-start observation precede resume. In a future native adapter these must implement the approved **held executable + prearmed lifetime trace** semantics; they must not demand or assert a complete live DLL baseline while suspended. Current collector registration is not certified for this path.
4. Postmaster adoption requires an actually held descendant identity, matching ancestor/image/file ID, exact data directory, ownership marker and fixed database endpoint. PID/path alone is insufficient.
5. SQL and resource drivers start through the same session's `startWorker`. Their owner, role and distinct Node thread IDs are checked. The original parent clock tuple and one shared five-second launch budget are retained. Driver requests are forwarded through their owned transports.
6. The sampler's power port is attached to the same-host root-acquisition path. Each request has an unrepeatable ID, a 1500 ms maximum budget, a 1024-byte host output cap, exact `Online` output, empty stderr and a matching held-job proof. Exit code 0 alone does not establish AC power. Failures fence later work.
7. Cleanup synchronously fences admission and locks one original cutoff. Worker termination starts before joining unfinished launch/prepare work; PostgreSQL stop starts without waiting for an unresolved create. Late workers are still closed at that cutoff. Scope checks bind the actual host, thread exits, remaining containers and PostgreSQL listener/PID-file state. Faults, unresolved operations and close failures prevent a successful workload-cleanup result.
8. Workload cleanup leaves observer/control finalization to the existing session. Its held-workload consistency proof is **not** a sealed lifetime trace, broker-exit proof or physical cleanup acceptance. Those joins must happen after actual session finalization.

## Concrete integration gaps (not implemented or disguised)

| Gap | Current evidence | Required next source work |
| --- | --- | --- |
| Same-host API installation | Session V2 exposes `beginCreate`/worker/runtime methods but no `typedWorkloadDescriptor`, acquisition arm/bind/sample or workload control facade. | Add a versioned private session facade associated with the exact plan/policy/journal/clock and actual host. No public object-brand conversion. |
| Directory and PostgreSQL adoption | Acquisition host V4 has fixed-root create/identity/resume/poll and Job operations; no held postmaster/backend adoption or directory ownership controller. | Implement bounded exclusive ownership/filesystem and held descendant reconciliation using the existing control host. Keep user databases/services untouched. |
| Power bytes and per-helper proof | Kernel V4 calls `CreateProcessW` with handle inheritance false. Host has no captured-output operation. The pinned helper returns 0 for Online, Offline **and Unknown**, and 3 if writing output fails. | Design and review bounded same-host output capture and per-helper held/native Job joins. Do not infer Online from exit status, fall back to PowerShell, start another broker, or silently enable arbitrary inheritance. |
| Runtime preparation and emergency closure | Held-executable preparation and the planned emergency capability fence still need their real native/collector implementation. Host `create` currently accepts only four of the six profiles. | Version those adapters with truthful preparation and emergency evidence; preserve old source/method bytes. Do not pretend this entry supplies a missing native implementation. |
| Coordinator ownership | Existing observed coordinator V2 and typed ownership V1 require a legacy protocol-6/broker-V5 custodian and legacy shutdown DTOs. | Add typed acquisition-host ownership/coordinator support. The new launch deliberately requires `ownershipProtocol: typed-acquisition-v1`; current coordinator does not pass it and will be refused. No false V5 labels. |
| Final configuration and closure | No reviewed configuration/build/catalog/exposure refresh installs this file. The historic review packet still inventories 114 older inputs. | After source integration, review exact configuration, source closure, exposure, build inputs and inactive package before separate native build/physical authorization. |

These gaps were found by reading the actual V4 host/kernel, V5 pipe/provider, session V2, runtime collector and coordinator contracts. No host capability, output byte or physical proof was invented to make the offline path look executable.

## Verification and retained failures

- **481/481 scoped offline checks passed**, including **55 new parent-entry checks**. They cover private plan binding, profile/command/environment changes, single-host identity, preparation/lease ordering, driver routing, real power-service logic over in-memory ports, malformed/foreign/oversized power responses, cleanup races, deadlines, late workers and legacy-protocol denial.
- **20/20 syntax-valid source faults detected through assertion failures**, not import errors, timeout or cancellation. The fault tool executes only Node unit tests against temporary source variants.
- **160/160 prior source pins remain exact**. Four new JavaScript files pass syntax checking. No existing tests, frozen protocol/source files or binary bytes changed.
- The historic inactive review packet `1b6d228723a7839c5f34afde883a9176ef02b7c7a73ba409e7614388b45921fe` still verifies as `BLOCKED_REVIEW_ONLY`; its blockers are historical, not a refreshed inventory or authorization.
- Initial run: 45/46 new checks passed. The remaining failure was a task-owned assertion expecting the launch-once error while calling the earlier createLaunch preparation guard. The test now reuses the returned launch object and verifies immutable driver configuration.
- Initial source-fault run: 16/20 detected. An environment test broke its terminator before testing the hash; a held-identity check had a downstream journal guard; a baseline-order assertion incorrectly allowed index -1; an output-size mutation was redundant with exact Online matching. Tests now isolate environment hash validation, verify journal is not poisoned and assert baseline presence; the budget fault changes the host acquisition cap itself. Initial evidence remains saved. No survivor was relabelled as detected.

Evidence: `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-typed-parent-20261206/` (`combined-tests.txt`, initial/pass logs, initial/final source-fault results, source inventory, prior pins and summary).

## Remaining Stage 8 sequence

1. **Current task, partial:** finish the same-host native primitives, preparation semantics and typed coordinator connection described above; then re-review the concrete entry against them.
2. Exact configuration/source/build package review and exposure refresh.
3. Separately authorized native build/freeze and real qualification execution.
4. Nine-cell measured qualification, including all 108 stability comparisons.
5. Fresh fitting/observation residuals and separately approved held-out accuracy campaign.
6. Final acceptance review and evidence closure.

No native compilation/loading/execution, real Worker, PostgreSQL/SQL, ETW, host preflight, receipt activation, fitting, measurement, commit or push occurred. Zero physical attempts were consumed. All changes remain uncommitted alongside the pre-existing work.
