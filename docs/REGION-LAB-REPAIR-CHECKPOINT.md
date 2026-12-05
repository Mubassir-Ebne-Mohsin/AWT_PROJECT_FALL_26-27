# Region Lab transport and retained-work repair checkpoint

Status: engineering repair verified locally; Stage8 acceptance remains FAIL/incomplete. No registered protocol change or new measurement attempt.

## Delivered

### Bounded transport diagnostics

collector.mjs now preserves per-root socket-assigned, connected, reused-socket and write-finished flags; first terminal event source; sanitized error code and syscall when available. Requests failing synchronously during creation retain their scheduled roots and cause. No request retries are introduced. Outcome, timestamp, byte, cap, lateness and invalidity rules remain intact: a missing/pre-write request cannot become a successful model observation.

Error codes are restricted to an uppercase token of at most48 characters; syscall is a simple token of at most32 characters. Neither messages nor addresses/URLs/credentials are copied. Error-code counters allow at most32 distinct named keys plus one OTHER bucket. Late error events never overwrite a root's first terminal outcome/cause, and aggregate dictionaries are copied at return so later cleanup callbacks cannot mutate a saved snapshot. Late-error counters describe callbacks observed before the final snapshot, not a complete OS network trace.

Seven new transport checks cover closed loopback ports, reset connections, successful responses, deadlines, malicious/unbounded error labels, synchronous EMFILE creation failures and post-return immutability. Controlled reset/refusal tests use disposable local sockets; cap/redaction cases use mocked request emitters. They do not reproduce the former long-campaign87092 omissions. Their original error cause remains unknown because that data was not recorded.

### Private retained-work preview

New simulateRegionalRetainedEmpirical in regional-engine.ts uses version region-lab-calibration-retained-v3-preview. It reuses strict private empirical/graph validation and supports one foreground attempt only. It is not called by the campaign adapter, approved v2 entry point, hosted worker, public DTO, account export or ordinary experiment routes. The CLI still accepts only existing v1/v2 protocols; no v3 measurement method is registered.

Client outcome and work lifetime are separate. A root deadline notifies its client once, while existing processing/waiting/downstream work retains its slots and finite queue occupancy. Root work completes independently after that notification. Detached queue jobs retain their existing delivery/deadline semantics and reset their notification guard per delivery. Public v1 and approved v2 continue to cancel expired queued calls exactly as before.

The preview adds calibrationWork diagnostics only to its own result: retained timeouts/completions, post-deadline service starts and pending contexts/calls at the drain boundary. Work left at the boundary remains visible as resource debt. Event, pending-event, live-call, wall/heap/result-byte budgets remain enforced; no infinite-drain extension. Outage aborts can terminate retained work without generating another client outcome.

Eight new lifecycle checks cover a hand-derived four-root FIFO case, unchanged v2 cancellation, unfinished drain debt, budgets/unsupported retries, underload success, admission rejection, outage abort and exact compiled/source parity. Four clients with30ms service and10ms deadlines each time out once, but the retained preview still completes all four admitted downstream calls. No profile was fitted from a prior heldout trace.

## Verification and limits

-134 tooling checks pass, sequential Node heap256MiB;135 unchanged numerical regression assertions pass across four suites (269 total across separate runs).
-Targeted TypeScript check covers480 files with0 errors. Scoped typed lint passes with0 warnings. Normal Nest production build passes with1GiB compiler heap cap.
-Test-only transport-code removal fails; selecting the old v2 cancellation path instead of retention also fails. Restored full suite passes. Initial new drain-boundary test violated the existing minimum-drain schema; fixture corrected to10ms while retaining unfinished-work assertions. Initial root-cwd lint invocation failed to locate backend config; correct backend-cwd run passes. No existing test assertions were removed or weakened.
-All104 raw and96 prediction file hashes from stage8-v2-20261129-001847 verify. Its verdict remains fail/acceptance=false. Both original protocol digests are unchanged. Code has now intentionally changed from its frozen source snapshot; historical acceptance replay must use that original snapshot, never reinterpret old data under the repaired engine.

## Still unresolved before another campaign

1. HTTP/IPC latency boundaries: synchronous dispatch processing is not complete client-observed transport cost. Any new fitting-only transport model needs direct boundaries and no queue/service double counting; no heldout-derived magic offset.
2. Proxy timing: configured20ms timers were variable and often longer in physical traces. Review measured proxy-delay representation and noise/correlation limits before changing the model or registered method.
3. Traffic coupling: same seed currently generates different model/physical Poisson realizations. Decide on the same pre-generated exogenous arrival plan before a future registered comparison; do not replay only favorable seeds.
4. Transport root cause: future diagnostics must name the actual pre-write failure; do not assume outstanding-cap exhaustion or change Windows network limits without evidence.
5. Pool saturation planning: registered nominal ladder may not bracket the service actually measured by PG sleep. Any ladder change needs advance approval, never post-run insertion.

Next is a concrete latency/traffic/saturation methodology proposal incorporating the separately versioned retained-work behavior. Only after review, integration verification and explicit authorization may a fresh source/fit freeze and measured campaign run. No automatic retry, acceptance-limit relaxation, deployment, commit or push occurred in this repair.
