# Region Lab calibration pilot — positive-stub amendment R2

2026-12-25. Owner authorized source-only positive-demand stub revision and adapter/prediction verification. Physical execution, receipt activation and rollout remain unauthorized. This amendment supersedes only the R1 pilot's zero-stub topology, timing artifact format, offered-load denominator and observation-window calculation. Historical Stage 8/9 numerical/resource gates are unchanged. R1 planning, source, failed tests and audit files remain immutable.

## 1. Why a new pilot revision

The unchanged public V2 adapter forbids constant zero processing demand, so the R1 zero-work database stub cannot be admitted. R2 retains client → app → acknowledgement stub, but gives the stub positive, separately accounted service demand. The stub remains a generic synthetic stage, not evidence of PostgreSQL/SQL/database accuracy.

All new tooling is isolated in `calibration/region-lab/pilots/service-variability-r2/`. Artifact identity becomes `RL-SV-P1-R2-OFFLINE-1`. R1 files are not patched or relabeled. Production engine/schema versions and trusted reference profiles do not change. Stage 8/9 and R5/W13-R8 acceptance claims remain scoped to their original versions and workloads.

## 2. Target timing and measurements

The app retains the R1 target families: constant 20 ms or bounded right-skewed app demand. The acknowledgement stub targets 5 ms, explicitly an experimental target, not a physical measurement or assumed one-millisecond epsilon. Every offered root contains both target durations. Actual physical timing remains unmeasured.

| Raw field | Meaning |
|---|---|
| `serviceStartMs`, `serviceEndMs` | App's exclusive occupied processing stage; excludes downstream stub work |
| `stubStartMs`, `stubEndMs` | Stub's separate occupied processing stage; excludes any wait for its own slot |
| `appReleaseMs` | Parent app slot release, normally after the synchronous stub returns |
| `dispatchMs`, `scheduledMs`, `terminalMs` | Actual dispatch, offered-arrival clock and client terminal outcome |
| `targetMs`, `stubTargetMs` | Declared per-root app/stub target durations; never substituted for actual observations |

The parent app slot normally spans both stages. Thus app service demand is `serviceEndMs - serviceStartMs`, stub service demand is `stubEndMs - stubStartMs`, and total observed hold is `appReleaseMs - serviceStartMs`. Fitting response latency or total hold as app demand would double-count the stub and is rejected by regressions.

Successful fitting roots retain paired app/stub observations and separate sample hashes. App mean/CV and stub mean/CV are fitted separately using the same eligible root population. Both stages must complete; canceled, incomplete or otherwise invalid fitting captures cannot silently drop long samples. The 1,000-success/sample floor remains unchanged.

The initial representation envelope retains app mean [10,40] ms and CV constraints, and adds stub mean [1,20] ms, stub CV [0,2], and combined mean [11,60] ms. Observed mean parent hold must agree with the sum of stage means within max(0.5 ms, 2% of that sum). Otherwise record unmodeled hold overhead and stop fitting; do not subtract it or pretend it is app demand. These new-pilot representation bounds are not relaxed historical safety gates.

Candidate M uses a fitted constant app. Candidate D uses fitted lognormal app demand for the variable family and the identical constant app for the constant family. Both candidates use the same separately fitted stub: constant below observed CV 0.01, otherwise lognormal with fitted mean/CV. The below-0.01 choice is an explicit approximation of negligible variability, not a claim that arbitrary real stub timing is constant. Unsupported/ineligible parameters are rejected rather than clamped. The physical target is truncated; model distributions remain untruncated, as disclosed in R1.

## 3. Offered-load denominator and observation windows

For this serialized synchronous topology, `totalMeanMs = appMeanMs + stubMeanMs`. Held-out offered rate is `rho * 1000 / totalMeanMs`, rho in {0.20,0.50,0.80}. Using only app mean would unintentionally increase total parent-slot utilization after adding the stub. Store the combined and observed-hold means explicitly.

The slower minimum rate could leave R1's fixed 150 s window near or below its success floor. R2 instead fixes the following rule before any held-out results:

`measurementMs = max(150000, ceil(1500 * totalMeanMs / (0.20 * 1000)) * 1000)`

This targets at least 1,500 expected offered roots at the lowest load, with the actual acceptance floor still 1,000 successful observations. Each family's nine held-out cells share that family's fitting-derived duration. The formula uses fitting data only and is never extended after a failed or undersampled held-out result. Maximum admitted combined mean yields 450 s, within current schemas and bounded monitoring capacity. Arrivals remain independent Poisson streams with fresh R2 domain-separated identities; physical and model streams are not asserted to match root-by-root.

Fitting remains 2 cells, each 20 s warmup + 240 s measurement + 5 s drain. Held-out remains 18 cells, each 20 s warmup + derived measurement + 5 s drain. With nominal 20+5 ms means, measurement is 188 s, giving about 73 minutes of windows for all 20 cells. This replaces the R1 approximate 61-minute estimate; actual duration is derived and frozen after fitting. No physical invocation count or execution time is guaranteed now.

## 4. Resource and deadline semantics

App and stub each have one service slot, 100 waiting positions and FIFO admission. The app holds its slot while awaiting the synchronous stub. Normally this serializes both resources. At a root deadline:

- A queued app call is removed without taking a slot.
- An app call still processing retains its app slot until its app stage finishes, then releases without starting the stub.
- A parent waiting on a stub releases its app slot at the deadline. Queued stub work is removed; stub work already processing retains its own slot until completion.
- Another app call may therefore run while the expired root's stub is still occupied. Its stub request may wait. Both queues and both slot histories are independently validated.
- Client outcomes are terminal once. Deadline priority wins an exact same-time completion; a late stub completion never converts a timed-out root into success or frees another root's app slot.

The independent virtual reference implements those rules without importing production transitions or RNG. Its behavior is tested against hand-computed traces and the unchanged public kernel. No real timer, process or observer binding is created under this source-only authorization.

## 5. Compatibility and acceptance boundaries

The 2,048 MiB prelaunch/1,536 MiB during-run RAM proposal, 4-CPU requirement, generator p99 <= 5 ms/max <= 50 ms, 1,000-success p95 floor, engine 45 s/256 MiB/event/result limits and original accuracy/improvement thresholds remain unchanged. R2 rules are checked against the frozen R1 rules for equality. Production policies are untouched.

V2 scenarios use ordinary custom profiles, positive demand, zero-byte local links, baseline mode and empty control arrays. The public adapter and event estimator are called with their actual signatures. No custom clocks, heap readers, fault hooks or expanded budgets enter prediction calls. A single-root test verifies p50=25 ms and p95=null; a 1,000-root nonqueueing test verifies p50=p95=25 ms, showing the stub contributes exactly once while preserving the tail sample gate.

Existing V1 dispatch and applicable V2 controls remain available; source hashes and offline regressions must support that statement. Offline matrix verification checks all 18 cells × 3 seeds × 2 candidates = 108 numerical predictions for admitted schemas, identities, conservation, finite p95, closure and constant-control parity. It does not constitute physical accuracy acceptance or prove a complete deployed workflow.

The synthetic campaign rule evaluator is still not a physical evidence verifier. Engineering resource/clock qualification, full artifact-to-plan/fit/prediction binding, a fresh inactive packet and separate exact execution authorization remain required before physical work. Colab stays disconnected. No AI/provider calls, owner services, native compilation, public endpoints or deployment are introduced.

## 6. Retained history and review

The R1 checkpoint remains 33/36 pass with its 3 zero-stub failures. R2 has its own source manifest, logs and offline report; initial R2 integration failures are retained rather than overwritten. Do not reuse an old receipt or rewrite its attempt count.

Next checkpoint after successful adapter/prediction verification is review of the bounded engineering qualification design and outstanding evidence-binding requirements. This amendment authorizes no physical run by itself.
