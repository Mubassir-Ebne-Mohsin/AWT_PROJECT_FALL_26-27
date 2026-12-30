# LP1 native integration and bounded observation plan

2026-12-03 (Asia/Dhaka). Status: proposed plan only. S8-M1 remains ACTIVE; M2–M4 remain WAITING.

## Purpose and limits

Prepare a safe native path for the independently accepted LP1 engineering observer. If the original first cleanup verification fails again, retain the exact broker reply before the existing forced cleanup. This supplies evidence for H1-compatible root-only ownership, H2 non-root ownership, H3 query failure, or another state. It does not itself correct the original failure.

The recommended first observation is **one session, at most 30 sequential helper calls**. There is no extra baseline arm. Frozen binaries, workload, RPC/cleanup rules and host gates provide procedural controls; this is not a randomized or matched causal experiment. Historical runs are context only. A clean session remains inconclusive. A controlled A/B observer-effect experiment would require a separate design and approval; this plan does not claim to estimate that effect.

## Frozen starting point

- Accepted engineering manifest: calibration/region-lab/lp1-engineering-source.v3.proposed.json, SHA256 3f69fa9f5b2b81949a7c2079c5d0a83521f398ff93eb9abc3eb0899e2b4be45c.
- Inventory: 45e042c6aa4cf7e15dfe69e9e179e233bb221710b62ce0efad29475388eec926, 40 files. Preserve all 40 byte-for-byte; implement native integration in separate additive files.
- Independent decision: docs/audit/region-lab-calibration-2026-11-28/lp1-review-corrections-v3-20261203/independent-review-decision.json, SHA256 2a1007466a0b85f5566c72a4f94707006a9f3328c2ad3c8537b5b55c9dc59f80. Its acceptance is engineering-only. The frozen manifest's earlier pending-review field is historical; do not rewrite it.
- Helper SHA256 f515a59e89febb1f1b77d66579a52bd26ce1be597cbee2331bed9d59606deb94. Broker V4 SHA256 2ccd7299a94bcba022c9eecbaeddb7ee2c22311cdaa8416195fea6e0339f0207. Reuse without C# edits or rebuilding.
- Current observer constructor, driver and CLI remain synthetic/engineering locked. This document does not enable them.

## Integration sequence

1. Review this plan; source-only implementation needs its own explicit scope approval.
2. Add a native authorization/binding module and versioned observer/driver/CLI, tests and PowerShell launcher. Proposed paths are enumerated in the accompanying JSON. Avoid editing accepted source or merely turning its guard booleans off. Shared logic reuse or any duplicated helper must prove behavioral parity and retained original cutoff semantics.
3. The binding validates an exact future packet/receipt, source closure, binary/provenance pins, run/output identities and unused marker. Native creation must require the validated binding, not a caller's syntheticTransport=false or nativeAuthorized=true. Synthetic dependency injection remains test-only and cannot be selected from the physical CLI/receipt.
4. Collect exact wire bytes once; preserve original write return values/backpressure, RPC order, original normalized promise/error identity and proof references. Defer additional interpretation until owned cleanup completes; safely drain late frames before a next launch. No disk serialization, duplicate parse, new query, polling, grace interval or 50ms drain on the critical cleanup path.
5. Preserve strict proof semantics, positive bound resume PID, root-fallback handling, missing win32Error=null with provenance, raw/normalized agreement, and 190-byte fallback. Capture faults fence launches immediately while original teardown RPCs continue.
6. Add native-integration tests using injected transports only, retain original regression bodies, and prove sensitivity with effective assertion mutations. Independently review implementation before preparing an executable packet.
7. Freeze the actual transitive source closure (including launcher and test/persistence definitions), exact runtime/OS/architecture expectations, binary provenance and artifact bounds. A future packet cannot use placeholders or a copied old closure count. Review it and obtain exact owner authorization separately.

## Proposed observation envelope

| Item | Proposed bound |
|---|---|
| Native broker sessions | 1 maximum, no automatic retry |
| Helper calls | Up to 30, sequential; no Phase 2/3 or fixtures |
| Anchored offsets | 0, 1000, …, 29000 ms; no catch-up or shifted cadence |
| Broker mode | --mode=power-status-v2 |
| Phase watchdog / sample deadline | 60000 ms / 5000 ms, retained |
| Owned cleanup | One immutable earliest cutoff, at most 5000 ms after first teardown trigger; never restarted by nested cleanup |
| Host eligibility | At least 2048 MiB before native start, 1536 MiB during sampling, 4 logical CPUs; AC Online |
| Raw / metadata / serialized observation | 1 MiB / 4096 records / 4 MiB; bounded failure fallback at least 190 bytes |

Thirty slots end at 29 seconds nominally; this is not a promise of a 30-second wall-clock exit. Preserve the phase watchdog including session initialization and inherited nested deadlines. File persistence/offline verification cannot extend owned cleanup; their independent wall-clock/byte bounds must be made exact in the future executable packet. No native execution is permitted while these implementation details remain unreviewed.

Stop at the first non-affirmative initial verification, sample/protocol/transport/power/host/capture failure, cadence overlap or watchdog expiry, after required owned cleanup. Also stop after 30 clean Online samples. Retain partial evidence and do not launch again. Unknown/no-query power is unobserved, not proof of unplugging. Never stop owner applications or relax gates automatically.

## One-shot lifecycle and standalone PowerShell

The JSON reserves distinct prospective names only; it creates no packet, receipt, run directory or marker. All old receipts/markers remain consumed. A future standalone launcher can let the owner close Codex/unused apps and keep AC connected, but it must not close them itself.

Before any native work, perform non-native source/receipt/host checks. Failed non-native readiness consumes zero attempts and exits without a native spawn. If eligible and exactly authorized, atomically create the exclusive wx marker **before the first broker spawn**. Any native spawn consumes the sole attempt, including a failed native preflight. Native hello/power/cleanup checks belong inside this same session; there is no free standalone native preflight or second broker session. A crash after marker creation remains consumed conservatively, even if spawn is uncertain.

Recheck pinned bytes and eligibility at the execution boundary. Refuse an existing output directory, marker, symlink/path escape or another owner of the run. No automatic retry, receipt reactivation, marker removal, rebuild or fallback to an old launcher. Explicit later authorization would require a new version/run namespace.

## Evidence and offline result review

Persist a start record, checked pins/runtime/host observation, partial or complete baseline samples, raw incoming/outgoing chunks with encoding/sequence/clock provenance, identity and normalized proof agreement, observation/fallback status, terminal cleanup proof/debt, session exit and a hash manifest. Preserve bytes received on failure; if a capture cap discarded bytes, record counts/status and classify observation invalid. A 190-byte fallback does not substitute for raw evidence: persist the observer's retained bounded raw capture after cleanup. Disk-write failure must remain a failed/incomplete evidence outcome, never a clean result.

No application-file dumping, environment secrets or network calls. Diagnostic outputs are local control-wire data only. Use exclusive writes and a bounded manifest/persistence design; interrupted artifacts must be detectable by the offline verifier. Store original failure and cleanup failure separately. Never infer zero unresolved ownership from process exit alone.

| Observation | Meaning / next action |
|---|---|
| 30 valid clean samples | INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES; does not close M1 |
| Host rejection or incomplete sampling | INCOMPLETE_HOST_GATE; no numerical acceptance |
| Missing/contradictory proof or overflow | INVALID_OBSERVATION; no mechanism attribution |
| Coherent non-affirmative initial proof | Preserve exact state, classify cautiously, review before proposing a correction |
| Unverified teardown | FAILED_UNRESOLVED_OWNERSHIP; retain cleanup debt, no further launch |

H1-compatible root-only evidence cannot show that the process would spontaneously disappear: immediate existing forced cleanup prevents that counterfactual observation. Frozen wire omits Win32 error codes; do not invent them. Capture overhead is bounded, not proven zero. No latency/throughput acceptance, error-frequency estimate, automatic M1 closure or advancement to M2 follows from this diagnostic.

## Required review gates and remaining details

The accompanying JSON lists source-only positive/negative and mutation cases. Review must settle exact physical packet schema, artifact allowlist and aggregate byte caps, startup/persistence watchdogs, runtime provenance, binding unforgeability, partial-write strategy and raw fallback persistence. These are explicit blockers to registration, not values to improvise during execution. Current implementation is untouched.

Next: review this plan, then authorize and implement the additive source-only integration; independently review it; freeze and review an exact physical packet; only then request physical authorization. The original Phase-1 cause remains unresolved. Latest full model accuracy remains 29 passed, 9 failed, 4 inconclusive of 42.
