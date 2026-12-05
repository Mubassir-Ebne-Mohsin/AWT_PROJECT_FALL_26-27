# Low-perturbation observation contract LP1

2026-12-03 (Asia/Dhaka). **Proposed source-only contract; no implementation or native execution approved by this file.** S8-M1 remains active. Contract:calibration/region-lab/low-perturbation-observation.lp1.proposed.json;SHA256 **c1b51ef518629f3cd12beadc73e2022703139c35b847b00a1df15aa5de38e079**.

## Purpose and scope

Original V7 failed once with OWNED_QUERY_TERMINATED;58 subsequently launched diagnostic queries were clean. Same frozen native binaries;original raw verify reply absent. Duplicate observer interpretation before baseline handling could perturb timing,but existing evidence does not prove it. LP1 specifies an observation design to investigate that concern without changing proof acceptance or introducing a speculative grace period. It does not declare a fix,guarantee recurrence or register another physical session.

## Design

**Capture bytes → forward once → finish unchanged sample/cleanup → interpret captured data → stop or permit the next original tick.**

Inbound callback copies exact bounded chunks and scalar sequence/timestamps,then immediately forwards the original chunk to frozen decoding once. No extra JSON decode,cloning,correlation or hypothesis classification before base handling. Frozen baseline decoding still happens as before. Outbound capture intercepts actual stdin.write arguments after broker start/before hello,not a second reconstructed JSON encoding. Preserve outgoing bytes,method receiver,callback,return/backpressure and exceptions. Every copy has overhead;"low perturbation" is a design aim,not zero-overhead certification.

The frozen runner has no explicit after-sample observation hook. Do not pretend a0ms timer proves full cleanup completion:promise/timer interleavings must be controlled. The proposed additive versioned driver uses unchanged sampler/scheduler/client primitives and exposes a real awaited boundary after sampler.sample returns and its raw sample record is retained. Original pinned runner remains untouched. On invalid/host-rejected samples the hook still retains provenance and returns a stopping/non-accepting result. New driver equivalence must be demonstrated before any physical proposal.

Interpretation occurs only after the active sample's required owned cleanup. It must finish or fail before any subsequent launch. Strict AC Online is taken from the baseline sampler's parsed value after cleanup:false/null stops. No early duplicate job-exited power parse is required. Existing baseline failure/forced-cleanup behavior remains authoritative. If initial verification caused forced termination,LP1 records it;it never changes the termination decision to collect a nicer trace.

## Bounds and failure handling

- Keep cumulative inbound+outbound raw capture at1MiB;include unparsed chunks and retain original captured bytes. No per-sample budget reset,eviction or silent truncation.
- At most4096 metadata records and4MiB serialized observation output are proposed additional observation-safety bounds,not simulator accuracy thresholds. Their implementation/copy accounting must be reviewed;output cap does not erase the original raw cap.
- Capture callbacks do only bounded copies,scalar bookkeeping/timestamps and fault latching. No disk I/O,new sleep,poll,grace,extra query or retry. Exact copy/backpressure/exception tests are mandatory.
- Budget/capture faults latch an immediate no-new-launch fence. Continue forwarding existing protocol traffic and preserve verification,termination,shutdown and ownership closure. Never cancel cleanup merely because logging failed.
- Deferred parse/identity faults and invalid power must stop before another launch. This boundary is mandatory;parsing only at the end of30 samples is not acceptable.
- Preserve chunk-level timestamp provenance,especially multiple frames in one chunk. Neither chunk arrival nor process-exit notification is an exact kernel JobObject-state time. Missing Win32 error remains null with frozen-wire provenance.
- Keep original anchor/cadence,sample/phase/immutable-cleanup deadlines and resource gates. Charge post-sample interpretation to actual elapsed phase time;record observation-complete time separately. Do not backdate sample times,hide overrun,slide the anchor or subtract guessed overhead.
- If these constraints cannot be met using the planned hook,stop at a design blocker. Do not silently weaken a gate or use an unreviewed alternate scheduler.

## Frozen numerical/runtime invariants

The embedded numericalContract is copied value-for-value from the accepted run2 proposal,including up to30 anchored1s samples,60s phase watchdog,5000ms sample/cleanup bounds,2048MiB preflight/1536MiB during,>=4logical CPUs and strictACOnline. Only the historical exact command inside that baseline snapshot points to old run2;it is NOT an LP1 invocation. Existing frozen helper/broker reused,no C#build,no extra native query,no50ms drain,no proof/termination change. Advisory3GiB headroom is not an acceptance threshold.

All36 current pins and2 native binaries are preserved,plus prior consumed diagnostic/history files pinned in the JSON. Four new additive source paths are proposed:observer,Phase1 driver,CLI andtests. Expected final freeze is baseline36 plus4new files;actual import closure and final hashes must be computed AFTER implementation. No nullable/unfrozen contract field can be mistaken for an executable packet. No source file is created by this contract.

## Required verification before implementation acceptance

- **LP01:** Frozen-client and LP1 exact RPC order/payload identity equivalence under identical deterministic fake transport, including original H1/H2/H3 and malformed-proof branches.
- **LP02:** No extra JSON decode/clone/correlation before original handling or before sample cleanup completes; exactly-once original chunk forwarding and original method return/error identity preserved.
- **LP03:** Exact inbound/outbound raw-byte capture with split UTF8, CRLF/LF, fragmented/coalesced frames and immutable copied buffers; never reconstructed JSON or guessed frame timestamps.
- **LP04:** Cumulative raw-byte cap and metadata-record cap: hello,launch,inflight verification,termination and shutdown overflow; immediate no-new-launch latch with bounded existing owned cleanup and partial evidence.
- **LP05:** Strict AC Online: Online control,Offline,Unknown from first,Online-to-Unknown and host-rejected-no-query; distinguish unobserved power from observed power loss without accepting it.
- **LP06:** Post-sample interpretation awaited before another tick/launch; old anchors/deadlines retained; delayed interpretation cannot backdate time,hide overrun,extend watchdog or skip sample record.
- **LP07:** Malformed/replayed/missing/unbound identity/reqId/jobId/raw reply and raw-vs-normalized proof mismatch: fail closed,never false H1/H2/H3 or clean classification.
- **LP08:** Original forced cleanup unaffected: first verify,terminate,post-terminate verify; real failure semantics remain, no wait/poll/retry/new grace.
- **LP09:** Shared cleanup cutoff immutable; timeout,abort,EOF,late message,suspended/running job all cleanly join with zero unresolved ownership or honest invalid result.
- **LP10:** Capture-parse faults before/after cleanup,including no-scope host reject and last-sample/shutdown faults; no missing evidence relabeled successful.
- **LP11:** 58 historical clean queries remain non-causal evidence; H1 root-only stays compatible-only,missing win32Error null/provenance,30 clean samples stays inconclusive.
- **LP12:** New full closure and independent receipt/output paths; consumed prior receipts/markers immutable; absent approval denies before marker/native spawn.
- **LP13:** Bounded serialization and observation memory; frame/metadata/byte overflow preserves earliest fault and never silently truncates/evicts failure evidence.
- **LP14:** Test sensitivity: mutations for extra pre-cleanup decoding,skipped launch fence,power-null coercion,extended cutoff,raw identity tamper,byte miscount and false success are assertion failures,not timeouts.

Use isolated fake transport/virtual clocks/disposable receipts. New LP1 tests must fail under the named regressions,not merely time out. No existing tests are changed or weakened. Existing58/60 live-tree receipt-state test limitation remains historical;new focused coverage cannot be described as a green full suite. Observer work metrics are measured code-region wall times,not complete exclusive causal perturbation. A later physical timing comparison needs its own controls and must not be inferred from synthetic equality.

## Outcomes and next sequence

Preserve raw and derived proof separately. H1 root-only is compatible-only,not proof of spontaneous rundown;H2/H3 require the actual discriminating raw reply. Host-rejected-no-query records must explicitly identify unobserved power/identity without implying AC loss or leaked ownership. This is diagnostic provenance,not authorization to accept a host failure. Invalid evidence stays invalid;30clean queries stays inconclusive for the original cause.

Next is contract review and explicitly scoped source-only implementation,then LP01–LP14/sensitivity/preservation checks and an independent review of Codex implementation. Only afterward,if justified,define the exact bounded physical matrix/stop rules,new full source packet and separate owner authorization. No matrix or new run count is registered now;no baseline/observed arm is preapproved and no physical repeat is authorized.

S8-M1 remains ACTIVE,M2–M4 WAITING;Stage8 incomplete. Latest full simulator accuracy29passed/9failed/4inconclusive of42 unchanged. Contract/preservation evidence:docs/audit/region-lab-calibration-2026-11-28/lp1-observation-contract-20261203. No code implementation,measurement,build,receipt activation,marker reset,commit or push. Files uncommitted;claim released.
