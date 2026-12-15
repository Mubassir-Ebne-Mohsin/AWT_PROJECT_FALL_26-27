# Stage 9 M4: held-Job native binding requirements

Status: **source contract only; native adapter NOT IMPLEMENTED or QUALIFIED**. This document does not authorize compilation, native loading, preflight, power probes, live HTTP, measurements or receipt activation. The V5 exported physical constructor rejects every call. Stage 8 receipts, binary qualifications and controlled-fixture accuracy are not transferable to this new Node workload.

## Why the submitted V4 path is fenced

Polling Windows process tables cannot establish complete descendant membership: a child may exit between polls, leaving an unseen descendant. Checking creation time and later killing a numeric PID is not an atomic ownership operation. PID reuse can target a different process; snapshots do not impose memory/process ceilings. Auxiliary snapshot and taskkill processes also need ownership and bounded cleanup. The V4 physical constructor, parent CLI/exported runner, direct child host and supervised physical entry are blocked before their native-capable bodies. Their submitted fake tests remain unchanged; green V4 tests are not native safety evidence.

## Required external ownership boundary

The future adapter must own an opaque Windows Job capability and held process handles; there must be no destructive API accepting a caller-provided PID or process-tree search. Before executing child code it must perform this ordered handshake:

1. Publish the cleanup owner before asynchronous acquisition begins. Native operation registration must make partial and late creation reconcilable after cancellation.
2. Create the private Job with a noninheritable handle. Enforce kill-on-last-handle-close, no breakaway, an explicit 256 MiB Job memory ceiling and 32-process ceiling. These are proposed diagnostic limits, not proof that production resources are enforced.
3. Arm immutable setup, execution and absolute cleanup cutoffs in the external control host before creating the workload. A blocked workload event loop must not delay them. Parent IPC loss must seal creation and terminate its Job. The native broker itself and its power/query helpers need bounded lifecycle closure; a Node timer alone is insufficient.
4. Create the child suspended through that host. Hold the process handle and verify creation FILETIME and image/profile binding. Assign the child to the Job and affirm kernel membership through the held handles before resume. All descendants must inherit containment; unsupported Job nesting/breakaway configurations fail closed.
5. Resume only after exact nonce, request, Job, root-identity, policy and deadline acknowledgments match. An acquisition acknowledgment must join before normal shutdown can release resources.

The injected bridge in `held-job-port-v5.mjs` checks this wire contract. An arbitrary injected object is not trustworthy physical evidence. `createPhysicalHeldJobPort()` remains denied until a real adapter, exact binary/build inventory and separately authorized hardware qualification exist.

## Shutdown and proof requirements

DONE is not process exit. The workload must honor STOP and parent loss after DONE. The parent seals launch admission, requests normal shutdown and waits only within its original normal grace. A valid nonempty Job can then require force; the normal failure is retained in cleanup-attempt evidence. Invalid scope/proof/protocol errors remain faults even if force later clears processes.

Emergency termination targets the opaque Job, including unseen descendants, never a taskkill PID tree. If the local clock becomes invalid, best-effort Job termination must still be attempted, while the result remains unverified. Native cutoffs remain the final safety requirement. The injected interface cannot establish that they really execute on Windows.

Final proof must include kernel membership/accounting, zero active processes, held-root exit, zero pending launches and native commands, drained/closed channels and broker resources, and matching nonce/Job/root/monotonic observation time. Resolve/close late native operations before releasing handles. A process-table observation, missing reply, client timeout or synthesized zero cannot substitute for proof. Handle release must be single use. Unresolved ownership, cleanup or terminal persistence prevents capacity release.

## Independent workload/control clocks and evidence

The injected V5 supervisor separates its clock from the workload heartbeat. It rejects unexpected fields, bad scalar types, foreign roots/nonces, duplicate sequences, phase regression, unacquired DONE and unbounded early frames. Early messages arriving before resume acknowledgment are buffered within a fixed limit, then validated against the held root. Physical IPC framing/byte limits and live clock mapping remain adapter work.

Save raw per-request dispatch/completion records, power samples, Job observations and closure artifacts with exact hashes and run identity. Workload DONE must bind the raw digest when present; injected crash fixtures instead require parent-saved raw evidence. The proposed evaluator is explicitly synthetic and never returns physical acceptance. A future physical decoder must have its own exact provenance/clock/catalog binding; changing an injected scope label is insufficient.

## Qualification preparation, not execution approval

The pure V5 draft declares 14 serial cells: six containment fault/control cases, 30 bounded power samples, 2,000 HTTP requests at 100 rps, and six separate overhead runs in A-B-B-A-A-B order. Both variants retain identical Job containment and external deadlines; only observer instrumentation differs. The draft sums case setup, measurement, drain and cleanup ceilings to **408,000 ms (6 min 48 sec)**. This is a proposed maximum cell budget, not a measurement authorization or registered campaign.

HTTP windows are 22 seconds, allowing the declared 20-second request stream. Power has a 40-second window for 30 samples bounded at 1,200 ms each. The existing draft generator limits remain p99 5 ms and max 50 ms; V4's proposed relaxation to 20 ms is not adopted. Power and observer-overhead limits remain marked unapproved. Each overhead pair must pass separately; averaging cannot hide a failing pair. Raw counts, timing, outcomes and hashes are required, not merely a healthy watchdog summary.

Before a physical packet can be ready: implement and offline-test the native adapter and parent-loss/partial-acquisition races; complete exact transitive source/binary/build and private Node-profile configuration; obtain separate build/freeze and physical-qualification authorization; qualify OS limits, descendants, clock mapping, actual power/HTTP behavior and observer effects. Then prepare the sufficient-sample extension acceptance matrix. No automatic retry, fresh fitting or acceptance measurements are authorized here.
