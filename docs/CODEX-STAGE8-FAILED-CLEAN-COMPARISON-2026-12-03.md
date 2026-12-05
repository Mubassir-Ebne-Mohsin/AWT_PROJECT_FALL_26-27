# Stage 8 failed-versus-clean evidence comparison

2026-12-03 (Asia/Dhaka). **Saved-data/source comparison complete; original mechanism remains unidentifiable from current evidence. No behavior correction justified yet. S8-M1 ACTIVE.** No new native run,build,receipt activation,marker reset or pinned-source change.

## What the saved runs show

| Observation | Original V7 | First diagnostic | Run2 diagnostic |
|---|---|---|---|
| Launched queries |5 |28 |30 |
| Valid launched queries |4 |28 |30 |
| Final outcome |OWNED_QUERY_TERMINATED at index4 |Host memory stop before index28 launch |30 clean,no recurrence |
| Raw first verify reply saved |No |Yes for28 queries |Yes for30 queries |
| Forced cleanup |One inferred from source/RPC accounting |0 observed |0 observed |
| Warm lifecycle median,ms |39.743 (4 records,includes failure) |39.512 (27 records) |39.668 (29 records) |
| Completion-to-cleanup median,ms |1.508 |1.433 |1.400 |
| Minimum RAM for launched queries,MiB |2070.480 |1536.625 |2334.227 |
| Broker shutdown reqId |20 |87 |93 |
| End cleanup ownership |Zero unresolved |Zero unresolved |Zero unresolved |

All58 diagnostic launches have affirmative first proofs with rootExited true,assignedCount0,remainingPids empty. This statement applies to launched queries; the first diagnostic also has one memory-rejected record without a query. It does not make that entire session operationally valid. All58 actual power queries reported Online. Both diagnostic receipts/markers are consumed. The original failing sample also had AC Online and2070.48MiB available,so its saved failure was not the later diagnostic's memory-gate stop.

Exact helpers/broker and underlying source closure are unchanged. Checked36 runtime-source pins,2 binaries and8 pinned prior-evidence files. Three input hashes recomputed before report save. Descriptive nearest-rank medians above are not inferential statistics or performance acceptance;run lengths,host state and observer paths differ.

## Reconstructed failure boundary

The unmodified sampler (timing-r2-host-sampler.mjs,around lines538–573) first calls verifyExited when no prior failure forces termination; a shape-valid non-affirmative proof causes terminateOwnedTree and another verify. Original sample4 completed with only OWNED_QUERY_TERMINATED,successful final cleanup and broker reqId20. Prior synthetic/source review established compatibility with this escalation path and two extra RPCs. That is reconstruction from code and request counts,not recovery of a raw original reply.

The broker monitor waits on the process and bounded pipe-reader joins before emitting job-exited (timing-r2-win32-job-broker-v4.cs,around lines1630–1675). HandleVerify separately calls QueryJobPids and returns a proof (around lines1838–1878). These are separate observations. Source ordering alone cannot establish whether original QueryJobPids saw a remaining root,another PID or a query failure. Original raw reply/error code is unavailable;the frozen wire also omits win32Error. H1,H2,H3 remain candidates,not ranked/confirmed diagnoses.

## Observer effect: supported concern,not a proven cause

The additive observer's onStdoutData parses/clones the wire frame before forwarding it to the original decoder;handleBrokerMessage captures fields before base normalization;sendRpc and scope.verifyExited also collect bookkeeping. It changes work on the critical path even though it adds no intentional wait,poll,retry or grace interval.

In run2,job-exited receipt to initial-verify send ranges0.981–1.950ms,median1.057ms. Query completion to wrapper verify-call median0.932ms;verify RTT median0.353ms. Session-recorded capture counters report5.817ms pre-send and6.375ms receive-side across the session. These counters are instrumented code-region wall times,not complete exclusive causal overhead;pre-send includes the wrapped base send operation and per-scope counters omit some unscoped work. Do not subtract them to manufacture uninstrumented timing.

Original raw event-receive/verify-send timings and observer counters were not captured. Similar overall lifecycle/cleanup medians neither prove zero perturbation nor prove the observer masked a failure. Independent sequential runs with different host state are not randomized paired controls;58 non-recurrent diagnostic queries cannot establish the original event's probability or cause. No synthetic odds or claim of a cured race is justified.

## Recommended next engineering checkpoint

Prepare a SOURCE-ONLY low-perturbation observation contract before coding or another physical attempt. Candidate design: retain exact incoming wire bytes in a bounded buffer with minimal synchronous work,forward to unchanged baseline handling,and parse/correlate/analyze after the active sample's required verification/cleanup has finished. This is a proposed observation design,not an approved implementation. Do not alter the pinned observer in place.

The contract must account explicitly for buffer copies,ordering,premature ownership debt,budget faults,stop conditions,immutable cleanup and original wire provenance. Delayed interpretation must not permit another launch after a required stop condition. Compare against frozen baseline semantics with deterministic adversarial/equivalence tests;prove new tests catch parsing/identity/stop/cleanup regressions. Bound unparsed bytes as well as decoded log size. Preserve every frozen source,binary,receipt and run artifact. If those properties cannot coexist,revise the observation design before execution.

Any later control/observed physical experiment needs a concrete limited matrix,comparison/stop rules,full packet/source pins and separate owner authorization. It must preserve existing power,RAM,cadence,deadline and cleanup gates. A repeat of the same instrumented30-sample session without a new discriminating question is not the recommended next action. No50ms drain or relaxed termination rule is prescribed. Original failure cause can remain inconclusive;do not promise recurrence or close M1 without its approved evidence gates.

Evidence and reproducible analysis script:docs/audit/region-lab-calibration-2026-11-28/failed-clean-comparison-20261203. No additional tests required for this arithmetic/documentation comparison;script assertions confirm expected record counts and58 affirmative observed proofs. Latest full simulator accuracy29passed/9failed/4inconclusive of42 unchanged. M1 remains ACTIVE,M2–M4 WAITING;Stage8 INCOMPLETE. No source fix,native execution,receipt change,commit or push. Review/shared docs uncommitted;claim released.
