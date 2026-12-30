# Region Lab calibration pilot — engineering qualification design R3

2026-12-25. Design identifier: `RL-SV-P1-R3-ENG-1`. Status: **SOURCE-ONLY PREPARATION / NOT AUTHORIZED FOR EXECUTION**. This design defines a small, bounded engineering screen to verify whether this Windows laptop can collect trustworthy physical timing, lifecycle, monitoring, and cleanup observations for the positive-stub pilot before any 20-cell numerical campaign is registered.

**Non-goals:** This screen does **not** run the 20-cell numerical matrix, does **not** claim numerical accuracy, does **not** promote any trusted profile, and keeps `numericalAccepted: false`, `releaseAccepted: false`, and `productionCalibrated: false`.

Supersedes nothing in R1/R2 historical records: R1 (`33/36` zero-stub checkpoint), R2 (`46/46` positive-stub offline checkpoint), all 27 R1/R2 safety/accuracy rules, and all 155 R2-protected files remain untouched. R3 adds 17 R2 files to its protected manifest (**172 protected files total**).

---

## 1. Bounded engineering cases (fixed order)

All four cases run serially in a single authorized attempt, reusing the R2 positive-demand acknowledgement stub (`stubTargetMs = 5`, synthetic target, not a database measurement) and strict single-slot FIFO app/stub semantics:

| Order | Case ID | Family | Target app / stub | Offered rate | Warmup / Measure / Drain | Total window | Why this case is necessary |
|---|---|---|---|---|---|---|---|
| 1 | `eng/C/low` | `C` | 20 ms const / 5 ms stub | 5 rps | 5 s / 30 s / 5 s | 40 s | Establishes baseline clock/timer accuracy, app/stub separation, parent slot hold agreement (`appReleaseMs - serviceStartMs ≈ app + stub`), and low-load observer overhead. |
| 2 | `eng/V/low` | `V` | Bounded lognormal [1, 200] ms / 5 ms stub | 5 rps | 5 s / 30 s / 5 s | 40 s | Verifies variable-duration scheduling, tail-latency preservation, and non-truncation of long valid roots under low contention. |
| 3 | `eng/V/stress` | `V` | Bounded lognormal [1, 200] ms / 5 ms stub | 32 rps (`rho ≈ 0.80`) | 5 s / 30 s / 5 s | 40 s | Exercises sustained high-load FIFO queueing, generator lateness (`p99 <= 5 ms`, `max <= 50 ms`), 1,536 MiB during-run RAM floor, and 500 ms monitoring coverage. |
| 4 | `eng/V/deadline` | `V` | Bounded lognormal [1, 200] ms / 5 ms stub | 60 rps | 2 s / 15 s / 5 s | 22 s | Deliberately triggers `QUEUE_FULL` and `DEADLINE` contention to confirm processing-slot retention, waiting-parent release, single terminal outcome, deadline tie priority, and clean drain closure. |

Total planned observation windows: **142 s** (plus startup/persistence/cleanup overhead, bounded by the 300 s work + 30 s cleanup ceilings below).

**Independent stream identities:** `rl-sv-eng-v3|` SHA-256 domain separation (`seedFor(caseId)`), disjoint from R1/R2 and from future 20-cell numerical campaign streams. No production RNG imports (`@/modules/...` forbidden).

---

## 2. Minimal independent fixture & containment boundary

- **No full-stack dependencies:** Does **not** require the StressForge API, Next.js frontend, browser, Docker, PostgreSQL, or Redis.
- **Process topology:** One parent driver process + **at most one** child fixture worker (`fixture-worker.mjs`) communicating over stdio JSON-lines (one active case at a time).
- **OS-enforced containment vs Node heap limits:**
  - *Node V8 flags* (`--max-old-space-size=256` parent, `--max-old-space-size=192` worker) bound JavaScript heap only; they do **not** cap RSS, native buffers, or child processes.
  - *OS-enforced physical containment* at authorized runtime uses the existing frozen, prebuilt Win32 helpers pinned in `baseline.json`:
    - `calibration/region-lab/native/timing-r2-win32-job-broker-v5.exe` (Win32 Job Object ownership, `KILL_ON_JOB_CLOSE`, active process count, descendant verification).
    - `calibration/region-lab/native/timing-r2-win32-power-status-v2.exe` (AC power check where readable).
  - **No new native binaries are compiled or loaded in this task.**

---

## 3. Monotonic clock domains & parent/child mapping

- Both parent and worker use `process.hrtime.bigint()` (monotonic nanoseconds; never `Date.now()` for durations or deadlines).
- On every case startup handshake, both sides exchange:
  - `parentOriginNs`, `childOriginNs`
  - `handshakeStartParentNs`, `handshakeEndParentNs`, `childHandshakeNs`
  - `rttNs = handshakeEndParentNs - handshakeStartParentNs` (must satisfy `0 <= rttNs <= 50_000_000`, i.e., `<= 50 ms`)
  - `clockOffsetNs = childHandshakeNs - (handshakeStartParentNs + rttNs / 2n)`
- Relative child timestamps (`dispatchMs`, `serviceStartMs`, `serviceEndMs`, `stubStartMs`, `stubEndMs`, `appReleaseMs`, `terminalMs`) are measured strictly from `childOriginNs`.
- Any backward sample (`next < prev`) in either clock domain immediately raises `CLOCK_REGRESSION` and fails the case.

---

## 4. Scheduling, app/stub timing separation & terminal semantics

- **Absolute-deadline scheduling:** Each event schedules against `dueMs` relative to origin, not relative sleep chaining.
- **Early wakeup rechecks:** If monotonic `now < due`, re-arm for `due` instead of dispatching early. Hard cap: `<= 1000` early wakeups per case (`EARLY_WAKEUP_BUDGET`).
- **Lateness accounting:** `latenessMs = dispatchMs - scheduledMs` (must be `>= 0`). Unchanged gates: `p99 <= 5 ms`, `max <= 50 ms`, zero `UNSENT` / `DUPLICATE` / `UNRESOLVED` roots.
- **App/stub separation & slot retention (matching R2):**
  - App service demand = `serviceEndMs - serviceStartMs`.
  - Stub service demand = `stubEndMs - stubStartMs`.
  - Parent app slot hold = `appReleaseMs - serviceStartMs` (normally spans both stages).
  - At a root deadline (`scheduledMs + 2000 ms`):
    - Queued app call is removed without taking a slot.
    - Processing app call retains its app slot until `serviceEndMs`, then releases without starting the stub.
    - Parent waiting on a stub releases its app slot at the deadline; queued stub work is removed; processing stub work retains its own stub slot until `stubEndMs`.
    - Deadline priority (`0`) beats completion (`1`) and arrival (`3`) on exact ties.
    - Each root receives **exactly one** terminal outcome (`SUCCESS`, `DEADLINE`, `QUEUE_FULL`, `UNSENT`, or `UNRESOLVED`).

---

## 5. Lifecycle, monitoring, resource & artifact bounds

All **27 R1/R2 safety/accuracy rule values** are preserved verbatim and asserted hash-equal to R2 (`475226cd4881c90c97ff921abd71318a04dc5f9d9f173744768bd8418784e005`).

Additional R3 engineering bounds (`ENG_BOUNDS`):

| Bound | Value | Meaning |
|---|---|---|
| `minAvailableBeforeMiB` | `2048` | Unchanged prelaunch RAM floor (no lower build/rehearsal floor imported) |
| `minAvailableDuringMiB` | `1536` | Unchanged during-run RAM floor across all phases |
| `minCpus` | `4` | Unchanged logical CPU minimum |
| `acRequired` | `true` | AC power required where readable |
| `monitorIntervalMs` | `500` | Unchanged sampling interval |
| `monitorMaxGapMs` | `1000` | Unchanged max gap between consecutive samples |
| `maxDescendants` | `1` | At most 1 owned child worker during `running`; `0` after cleanup |
| `handshakeTimeoutMs` | `5000` | Max wait for startup clock-mapping handshake |
| `caseWallTimeoutMs` | `90000` | Hard wall ceiling per engineering case |
| `totalWorkTimeoutMs` | `300000` | Hard wall ceiling for the entire 4-case screen |
| `cleanupTimeoutMs` | `30000` | Hard ceiling to stop worker, confirm 0 active processes, remove temp |
| `maxTotalArtifactBytes` | `67108864` (64 MiB) | Combined cap across all retained artifacts |
| `maxRowBytes` / `maxRawBytes` | `2048` / `33554432` | Unchanged per-row / per-cell NDJSON caps |
| `maxMonitorSamples` | `2000` | Unchanged per-cell monitor sample cap |

**Mandatory monitor phases:** Sampling runs continuously from `prelaunch` → `handshake` → `running` → `persisting` → `cleanup` → `complete`, with `gap <= 1000 ms` across the **entire** lifecycle including disk persistence and cleanup. A gap or slow persistence exceeding `monitorMaxGapMs` or `caseWallTimeoutMs` triggers `MONITOR_COVERAGE` / `PERSISTENCE_FAILURE`.

---

## 6. Failure outcomes, attempt consumption & cleanup rules

- **Exact point of attempt consumption:** `attempt.engineering.json` is written atomically (`flag: 'wx'`) **immediately after** packet/source/receipt/prelaunch eligibility checks pass and **immediately before** spawning the first fixture worker.
  - Prelaunch refusal (inactive receipt, changed hash, `< 2048 MiB` RAM, `< 4` CPUs, battery power) leaves the attempt **unused**.
  - Any failure **after** `attempt.engineering.json` is created **consumes** the attempt.
- **No automatic retry:** Never retries a failed case or re-runs the screen.
- **Retained failure codes:** `WORKER_CRASH`, `HANDSHAKE_TIMEOUT`, `CASE_STALL_TIMEOUT`, `MISSING_OBSERVATIONS`, `INCOMPLETE_CLEANUP`, `DESCENDANT_LEAK`, `RESOURCE_GATE`, `MONITOR_COVERAGE`, `GENERATOR_LAG`, `CLOCK_REGRESSION`, `PERSISTENCE_FAILURE`.
- **Evidence retention on failure:** All partial rows, lifecycle events, monitor samples, handshake records, cleanup proofs, and error codes are preserved (never deleted or overwritten).
- **Cleanup proof:** Every run records `rootExited`, `activeProcesses === 0`, `jobEmptyVerified: true`, `tempRemoved: true`, and `cleanupDurationMs <= 30000`. Failure to prove zero active processes records `INCOMPLETE_CLEANUP` or `DESCENDANT_LEAK` and forces `engineeringValid: false`.

---

## 7. Complete 9-link evidence-binding contract (`verifier.mjs`)

Engineering validity, numerical accuracy, and release acceptance are **three strictly separate statuses**:
- `engineeringValid` (bool)
- `numericalAccepted` (bool; always `false` for engineering screen)
- `releaseAccepted` (bool; always `false`)
- `productionCalibrated` (always `false`; any artifact claiming `true` is rejected)

The verifier semantically recomputes and binds:
1. Protocol, source pins, runtime versions, and all 27 unchanged rule values.
2. Case/cell identity, fixed order, and recomputed seeded plan/stream hashes.
3. Raw observations, complete root population, and app/stub/deadline/terminal conservation.
4. Phased monitoring coverage (through `persisting` & `cleanup`), resource floors, handshake clock mapping, lifecycle & cleanup proof.
5. Separate app/stub fitting populations (`phase === 'fit'` only; rejects held-out fitting, response-time-as-service fitting, stub omission/double-counting) and frozen `fitHash`.
6. Fitting-derived offered rates (`rho * 1000 / totalMeanMs`) and observation windows (`heldoutDurationMs(fit)`).
7. Rebuilt scenarios, custom profiles (rejects trusted-profile impersonation), V2 adapted `inputHash`, and prediction provenance via pinned R2 `createBinding()` + `buildScenario()`.
8. Every candidate (`M`, `D`) and all 3 prediction seeds (`[314159, 271828, 161803]`), constant-family parity, conservation, and `>= 1000` p95 sample floor.
9. Derived metrics, verdicts, cleanup proof, and strict anti-relabeling (rejects synthetic captures claiming `physicalExecuted: true` or `physicalProvenanceVerified: true`).
