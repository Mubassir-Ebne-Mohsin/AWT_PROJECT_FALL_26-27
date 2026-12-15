# V18 full-duration scheduler correction — source-only verification

Date: 2026-12-12 (Asia/Dhaka). Source verified; inactive packet ready for owner review. Solo implementation/self-verification, no independent-review claim. M4ACTIVE; Stage9INCOMPLETE.

## Correction

V17 screen2 exhausted its shared10-million-poll reservoir and recorded563 timer fallbacks. V18 gives each wake-up an independent25,000-poll allowance and50,000-callback budget, retaining the existing20ms lookahead, guarded coarse-timer fallback, actual timestamps, absolute deadlines, cancellation/generation guards and yielding setImmediate behavior. No blocking spin, OS priority/timer/power changes or native build was added.

A new lifetime cap permits at most4,096 registrations, counting cancelled registrations too. The frozen collector requires at most4,001:2,000 dispatch wakes,2,000 request deadlines and one measurement stop. Therefore past requests cannot spend future requests’ polling allowance. The maximum lifetime immediate polls is derived as4,096 x25,000 =102,400,000. Conservative callback bound is4,096 x50,001 =204,804,096, including a possible over-budget callback that throws and closes. Clock stalls, per-wake saturation, active capacity, invalid arguments and registration exhaustion remain explicit bounded failures/fallbacks.

This changes the driver work-budget methodology: the old aggregate10-million limit is not retained. All acceptance thresholds, workload, Job memory/process limits and native binaries remain unchanged. A fresh explicit physical authorization is required; no old receipt can authorize V18.

Diagnostics retain the first/last fallback only, with registration ID, reason, actual relative observation time, original relative deadline and local/lifetime poll counts. This supplies the missing transition provenance without unbounded event logs or changing per-request A/B observer hooks. Only at most64 active registration closures, counters and two diagnostic snapshots are retained;4,096 lifetime registrations are not held in memory.

## Verification and deliberate-fault evidence

- 257/257 offline tests across16 files:85 V18 checks plus172 preserved boundary checks;26/26 V18 ESM syntax checks.
- The complete injected22-second driver test registered4,001 wakes, dispatched2,000 roots and observed2,000 injected successful responses. It executed20,483,760 immediate polls (over twice the failed V17 aggregate allowance), zero fallbacks, peak3 active registrations, maximum virtual lag0.0009765625ms and zero pending handles. These are synthetic timing facts, not physical benchmark results.
- A second full2,000-root collector integration checks original scheduled times/deadlines, successful terminal outcomes and zero timer/resource leaks. Short tests cover per-wake fallback, frozen/early/late clocks, cancellations, duplicate callbacks, lifetime registration caps and exact fallback timestamps.
- 11/11 new syntax-valid scheduler faults detected via assertion failures behind a passing17-test baseline. These include reintroducing the exact10-million shared ceiling, cross-wake budget theft, unlimited registrations, wrong fallback timestamps and broken cancellation/guards.20/20 prior binding/lifecycle faults also detected, total31/31.
- Combined tests ran serially with Node --max-old-space-size=96. Precision-fault test children also use96MiB; the inherited binding checker’s coordinator was capped96MiB. This is a JavaScript heap setting for offline verification, not an OS RSS guarantee or a new physical execution policy.
- All307 prior source pins preserved;336 packet pins/20 runtime-closure imports verify. All41 entries of the V17 screen2 result-review inventory remain unchanged. No prior source or test files were edited;26 additive V18 ESM files and new audit/launcher files were created.
- Parse-only PowerShell review: zero errors, exactly one non-looped measure command; launcher body/advisories were not executed. The V18 CLI verified the inactive packet without native/helper/Worker/HTTP execution.

## Laptop resources and limitations

No measured reduction in physical RAM or CPU is claimed. The latest V17 completed HTTP above its RAM gate; budget exhaustion was the observed scheduling problem. Repeated short physical attempts would not correct that problem. Source verification now covers the entire declared duration before another attempt is proposed.

Yielding precision polling can occupy one logical CPU across the full dispatch period. V18 deliberately avoids a global reservoir that runs out midway, so its permitted work is larger. The real five-millisecond p99 and observer-overhead requirements still need fresh physical verification. Faster callback rates can still exhaust an individual wake allowance; fallback is visible and the unchanged gates will reject bad timing. No claim covers all machines or arbitrary rates.

Inspection found no basis to alter frozen collector/containment process topology or native resource limits within this scoped correction. Memory retention in the new driver is bounded; physical host gate remains2,048MiB, Job256MiB/32 processes and other rules remain unchanged. Offline tests were kept serial and heap-capped to limit local pressure. No user application/service/port/data, environment file or OS policy was touched.

## Exact inactive proposal

Packet SHA256: 52f8a8eb2773e3f50da7a01aee35385f8facfec6494b3312927aa1732bb7e24d
Activation plan SHA256: a8fabe83160a8cb45c3337704c10eb724c6388764449e5e2beb2864b21ba1807
Run: s9-m4-workload-v18-20261212-screen1
Rules SHA256:62f74fe282d6b135d5c004c6213149f058b51a83b0c4195ad2a627337b05659f.

Package directory: docs/audit/region-lab-stage9-m4-workload-v18-20261212/. The same14 cells,5ms p99/50ms maximum, overhead delta gates, host/AC/cleanup rules and408,000ms serial budget are preserved. Active receipt/run/marker absent; attempts consumed0 and measure invocations0. No physical run, preflight, native build, receipt activation, retry, commit or push occurred. Prior failed evidence remains failed; acceptance and productionCalibrated remain false.

## Next step

Owner review of the exact packet and changed work bounds, then separate authorization for one manual PowerShell V18 runtime/load screen when ready. Proposed authorization text is saved in the audit directory. No physical run is needed to finish this source task. After runtime/load passes, M4 controlled numerical qualification and real-backend workflows remain; M5–M7 follow. Stage9 remains incomplete.

Work is uncommitted; claim released.
