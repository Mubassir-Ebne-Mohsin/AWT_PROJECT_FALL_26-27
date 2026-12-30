# Revised Prospective Method Addendum (V3): Windows OS Job-Object Containment & Immutable Absolute Monotonic Cutoff

**Status:** `proposed-not-approved-not-executable` (zero compilation, zero broker execution, zero physical timing run)  
**Revised exact proposal packet:** `calibration/region-lab/timing-feasibility-r1-win32-containment-v3.proposed.json`  
**Supersedes (all preserved byte-for-byte):**
- `calibration/region-lab/timing-feasibility-r1-win32-containment.proposed.json` (`SHA-256: 7126a0ada0e10421a71fb79f0f721dc0aea59d7ce4d76f39c3c86adea0a9b739`)
- `calibration/region-lab/timing-feasibility-r1-win32-containment-v2.proposed.json` (`SHA-256: 8da2c6c92d9ab318eb062d2f5416f61524589474b8ec24963be3e0de2b2b337b`)  
**Parent approved packet:** `calibration/region-lab/timing-feasibility-r1.proposed.json` (`SHA-256: d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a`)

## 1. Narrow Change from V2 (Codex V2 Addendum Review)

Codex's V2 review (`docs/ANTIGRAVITY-CONTAINMENT-ADDENDUM-V2-REVIEW.md`) accepted all V2 compiler/provenance/protocol/mode/limit fixes and identified one remaining protocol ambiguity: `lockRule` still allowed `remainingMsFromCutoffLock` converted at receipt on the first `set-cleanup-cutoff` message, which could extend the parent cutoff if the first lock message was delayed.

V3 removes the relative-at-receipt option completely (`allowRelativeRemainingAtReceipt: false`; `remainingMs`, `remainingMsFromCutoffLock`, and `timeoutMs` are explicitly forbidden in `set-cleanup-cutoff`) and specifies one exact, conservative, hello-anchored absolute monotonic coordinate mapping. All V2 compiler/C# 5/provenance/binary-freeze, broker bounds, closed workload profiles, kernel guarantees, and unchanged parent limits are preserved verbatim.

## 2. Immutable Absolute Monotonic Cutoff Mapping (Zero Wall-Clock / Zero-Delay Assumption)

1. **`hello` Coordinate Handshake (before anchor or any launch):**
   - Parent records `helloSentParentMs = performance.now()`, sends `{ type: "hello", sessionId, reqId }`, reads `hello-ack` containing `{ sessionId, brokerPid, mode, brokerHelloTick: Stopwatch.GetTimestamp(), brokerTickFrequency: Stopwatch.Frequency }`, and records `helloRecvParentMs = performance.now()`.
   - Fail closed unless `0 <= helloRecvParentMs - helloSentParentMs <= 1000`, `brokerHelloTick >= 0`, `brokerTickFrequency > 0`, and `sessionId` matches.
   - Because the broker captured `brokerHelloTick` causally inside `[helloSentParentMs, helloRecvParentMs]`, we have `t_hello_parent <= helloRecvParentMs` without assuming wall-clock equality or zero transport delay.
2. **Conservative Absolute Cutoff Translation (`set-cleanup-cutoff`):**
   - Parent computes `deltaConservativeMs = cleanupDeadlineParentMs - helloRecvParentMs` and transmits `{ sessionId, brokerHelloTick, brokerTickFrequency, helloSentParentMs, helloRecvParentMs, cleanupDeadlineParentMs, cutoffDeltaFromHelloRecvMs }` (never a relative remaining duration).
   - Broker validates `hello` completed, exact `sessionId`, `brokerHelloTick`, `brokerTickFrequency`, valid `hello` RTT (`<= 1000 ms`), and exact `cutoffDeltaFromHelloRecvMs === cleanupDeadlineParentMs - helloRecvParentMs`, failing closed (`HELLO_REQUIRED` / `SESSION_MISMATCH` / `CLOCK_MAPPING_INVALID`) on any discrepancy.
   - Broker computes:
     $$\text{brokerMappedTicks} = \text{brokerHelloTick} + \left\lfloor \frac{\text{deltaConservativeMs} \cdot \text{brokerTickFrequency}}{1000} \right\rfloor$$
     $$\text{brokerCutoffTicks} = \min\!\left(\text{brokerMappedTicks},\; \text{brokerNowTicks} + \left\lfloor \frac{5000 \cdot \text{brokerTickFrequency}}{1000} \right\rfloor\right)$$
   - Because `t_hello_parent <= helloRecvParentMs` and floor rounding only tightens, `brokerCutoffTicks` is mathematically guaranteed **never later** than `cleanupDeadlineParentMs` under any asymmetric `hello` delay or delayed first `set-cleanup-cutoff` delivery.
3. **Expired First Lock, Replay Rejection & Post-Cutoff Refusal:**
   - If `brokerNowTicks >= brokerCutoffTicks` (or `deltaConservativeMs <= 0`) on arrival of the FIRST lock message, broker locks the immutable expired cutoff, refuses to start any `launch`/`terminate`/`verify` action, and returns `{ ok: false, expiredBeforeReceipt: true, reason: "CLEANUP_ALREADY_EXPIRED" }`.
   - `brokerCutoffTicks` is write-once immutable: any duplicate or replayed `set-cleanup-cutoff` message fails closed (`CUTOFF_ALREADY_LOCKED`) and never extends or modifies the locked cutoff.
   - Once `Stopwatch.GetTimestamp() >= brokerCutoffTicks`, broker refuses all new `launch`/`terminate`/`verify` operations and closes remaining handles on shutdown/EOF.

## 3. Approval Scope Requested

Explicit owner approval is requested for **this exact revised V3 addendum (Win32 Job broker engineering + isolated controlled native containment verification tests only)**. Approving this addendum does **not** authorize the 9-cell physical `timing-feasibility-r1` measurement campaign, which remains separately authorized after reviewed native containment verification passes.
