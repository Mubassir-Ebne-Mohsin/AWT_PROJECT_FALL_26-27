# Codex independent Stage 9 M2 contract review — 2026-12-07

**Verdict: CHANGES_REQUIRED — 3 P1 and 2 P2 findings.** The corrected hard limits are intact. This review does not accept the M2 contract/checker as the implementation baseline yet. **S9-M2 PARTIAL; Stage 9 INCOMPLETE. Stage 8 remains COMPLETE for its frozen controlled scope.**

## Scope and method

Solo narrow independent source-only review of `docs/REGION-LAB-STAGE9-M2-CONTRACTS-2026-12-07.md` (SHA-256 `bd54f4393824232844307e81d42355aa1ada79ce286b7c180d5c01431085650e`), its isolated checker/examples and the controlling Stage 9 V2 scope/plan. The prior source inventory contains 59 unchanged source pins; all three V2 planning artifact pins match. Existing uncommitted work was preserved.

Full original checker replay passed its 12 structural checks and 7 valid/7 invalid fixtures. Its sole output-file write was captured **in memory**; Antigravity's original `consistency-review.json` was not rewritten. Additional adversarial inputs were run through the actual isolated `validateDraftExample` code. **Eight invalid configurations were unexpectedly accepted; the documented canonical pool node was rejected.**

The state/arithmetic counterexamples below are explicitly contract-derived walkthroughs, not executions of an implemented extension engine. No application runtime module, Worker, native tool, PostgreSQL/SQL, browser, Docker, preflight, fitting, receipt, physical measurement, production build, commit or push was executed. No original contract/checker/fixture/test or implementation file was edited.

Reproduction: from the repository root, `node docs/audit/region-lab-stage9-m2-codex-review-20261207/review-counterexamples.mjs`. It writes only this review's counterexample evidence and reproducer. See [counterexamples.json](audit/region-lab-stage9-m2-codex-review-20261207/counterexamples.json).

## R1 — P1: Draft validator does not enforce its version and extension contract

Locations: `verify-m2-contracts.mjs:90`, `:131`, `:154`; contract `:121`, `:134`, `:169`, `:483`.

The checker independently unions `schemaVersion` and `engineContract`, never binds either to extension/node eligibility, and omits several explicitly required semantic checks. Reproduced accepted cases:

| Case | Invalid input accepted with `OK` |
|---|---|
| C01 | `schemaVersion: 1` with `engineContract: region-lab-event-v2-draft` |
| C02 | Enabled circuit breaker attached to a V1 scenario |
| C03 | `connection_pool` node inside a V1 scenario |
| C04 | Breaker on an asynchronous edge |
| C05 | Two breakers covering the same edge/operation |
| C06 | Seven cohorts in one region, despite the six-per-region bound |
| C07 | DNS cohort referring to a region absent from `regions` |
| C08 | Five pool nodes, despite the four-pool bound |

Additionally, the canonical pool node at contract lines 169–178 stores properties through `profileId/profileVersion`; the checker instead **requires inline `poolProperties`** at line 90. C09 removes that checker-only field and receives `SCHEMA_ERROR`. Thus the positive pool fixture does not validate the contract's recommended shape.

This is a non-production draft slice, so these are **not deployed API vulnerabilities**. They are implementation-baseline/acceptance gaps: `overallConsistent: true` currently passes with contradictions to version isolation and the declared extension rules. A passing reduced fixture corpus cannot establish that the schema implements those rules.

Required correction: one canonical version-discriminated document/resource shape, explicit V1 rejection of V2 fields/types, complete extension-slice semantic checks or honest separation of shape-only checks from them, and regressions for C01–C09. Validate canonical documented examples, not alternate harness-only payloads. Resolve UD-01 consistently before editor coding.

## R2 — P1: Pool setup branch misses acquisition expiry and leaves a zero-queue call unclassified

Locations: contract `:194`, `:199`–`:210`; `AT-M3a-01` at `:519`.

The acquisition timer is only scheduled in the **capacity-full** branch. The **start-connection-setup** branch enqueues a waiter and schedules setup completion, but omits its acquisition timeout.

Reproduction walkthrough: start with zero ready/in-use/connecting connections, maximum one, waiting capacity one, setup time 100 ms, acquisition timeout 10 ms and root deadline 1,000 ms. The written branch schedules completion at 100 ms and can grant the lease then; it never schedules the required expiry at 10 ms.

With waiting capacity zero, the same branch increments `connecting` and conditionally does not enqueue the caller, but also declares no rejection/terminal outcome. Its call-conservation equation then has no defined category for this request. This is a contract defect, not a physical measurement.

Required correction: decide waiter admission before reserving setup; every admitted waiter receives one effective expiry `min(arrival + acquireTimeout, root deadline)` regardless of setup/capacity path. Define FIFO ownership, stale timer cancellation, zero-wait behavior, setup rollback and exactly-once outcomes. Specify end-of-drain treatment for unfinished setups/DB leases rather than promising all zero counts without an abort/cleanup rule. Add event-order tests for these cases before M3a implementation.

## R3 — P1: Per-timeline caps do not establish the claimed aggregate result size

Locations: contract `:357`, `:396`, `:446`–`:448`.

The document claims 256 entries per extension timeline keep all extension output below 120 KiB across five paired repetitions. There can be 16 breaker and eight autoscaler timelines in **each of ten execution sides**, before DNS and other output. No serialized record shape/byte allocation proves the claim.

The reproducer constructs these timelines using representative required state/scaling fields, each within the 256-entry cap. Serialized JSON is **3,217,447 bytes**, exceeding both the claimed 122,880-byte extension allowance and the **2,097,152-byte aggregate result ceiling**, before normal histograms/results. This is an illustrative permitted-field representation, not a fully validated result-v3 payload (no exact result-v3 schema exists yet); it demonstrates why count caps alone cannot justify the stated byte bound.

Required correction: define exact bounded record schemas plus a **whole-result byte budget** allocated across all policies, executions, repetitions and sides. Include base telemetry and metadata. If reducing retained display timelines, disclose truncation while preserving numerical counters/accuracy evidence; otherwise reject oversized results explicitly. Add a maximum-configuration serialized-byte test. Keep the existing 2 MiB ceiling; do not simply raise it.

## R4 — P2: Admission expansion argument is incomplete and internally inconsistent

Locations: contract `:332`, `:424`–`:443`; existing `component-engine.ts:187`.

The table assumes a 3,720-second maximum horizon, but the current contract permits 120 seconds warmup + 3,600 seconds measurement + 60 seconds drain = **3,780 seconds**. The existing engine explicitly runs to `end + drainMs`. If control/health timers intentionally stop before drain, that must be specified; the contract currently does not establish their stopping rules.

The setup count `<= 4 * 512` bounds simultaneous capacity, not cumulative setups when idle eviction and later reconnects are allowed. The admission formula has no explicit idle-eviction term, and its pool overhead is expressed per root although a request graph may visit multiple pool resources. The autoscaler table's multiplier of three also differs from the formula's `1 + 2 * scaleUpStepMax` with steps allowed up to 50.

These discrepancies do not prove a live worker can escape the hard event cap; no new worker exists. They mean the proposal has not yet demonstrated a conservative pre-admission bound, which is required to avoid routine accepted jobs failing unexpectedly or resource growth being misrepresented.

Required correction: define lifetime/stop times and derive counts from actual transition scheduling, graph visit multiplicity, reconnect/eviction cycles and replica steps. Include paired/repetition factors exactly once. Test small constructed cases against the bound and maximum supported configurations. Preserve original execution/resource ceilings.

## R5 — P2: Overlapping retry budgets leave the actual backoff strategy undefined

Locations: contract `:278`–`:305`.

Global, regional and operation budgets may apply simultaneously, and each contains its own `jitterStrategy`. The decision rules require atomic token checks on all matching budgets, but compute one delay without choosing which matching strategy controls it.

Reproduction walkthrough: matching enabled global budget uses `none`, operation budget uses `full`, base delay is 100 ms and deterministic uniform value is 0.5. Both are legal configurations. The written rules permit competing delays of **100 ms and 50 ms**, changing deadline eligibility, token consumption timing and load. Neither precedence nor conflict rejection is defined.

Required correction: define one unambiguous backoff/jitter owner (for example the operation policy), explicit scope precedence, or reject incompatible overlapping strategies. Specify the float-token threshold consistently (`>= 1` versus `>= 1 - 1e-12` currently both appear). Add an overlap/deadline-boundary regression before implementing retry budgets.

## Open-decision handling

UD-01–UD-07 are openly declared design choices, not seven extra review findings. Resolve ordinary engineering choices within the authorized V2 scope and record one consistent recommendation; do not turn every choice into a new owner-permission loop. Owner clarification is necessary only for a real product/scope/authorization change. The canonical pool representation and comparison modes must agree across document, fixtures and checker; warmup state/counter scoping must be explicit.

## Correct aspects preserved

- Actual saved hard ceilings remain 36 nodes, 120 edges, 90 KiB scenario, 2,000,000 events and 2 MiB result; the earlier inflated summary was a reporting error.
- Twelve existing types versus distinct resource/policy/controller additions are clearly differentiated.
- Frozen V1 handling, default-disabled parity, profile-fork provenance, deterministic substreams, explicit DNS versus application fallback and Stage 8 claim limitations are good design requirements.
- All 59 prior source pins, three planning artifact pins and four original Antigravity review inputs were preserved during this review.

## Next bounded task

Antigravity should correct **R1–R5** in the contract and isolated draft checker/examples, add the listed regression cases, reconcile the open decisions and return for a narrow re-review. Do not start canvas or numerical model implementation yet. No new physical experiment is required to fix these source/design issues. Keep S9-M2 PARTIAL until its contract baseline is accepted and the later canvas deliverables are actually implemented and verified.
