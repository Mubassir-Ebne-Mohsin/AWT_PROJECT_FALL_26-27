# PG-CPU1 resource bridges and physical clock contract — 2026-12-04

The source-only candidate worker, sampler and containment bridges are implemented and independently accepted for injected-fake validation. M4 remains ACTIVE; Stage 8 remains INCOMPLETE. Historical accuracy remains 29 passed, nine failed and four inconclusive out of 42.

## What changed

- `calibration/region-lab/lib/pgcpu1-wire-bridge-v1.mjs`: bounded request/response envelopes bind run, generation, scope, role, binary identity, request and sequence; retain raw pending/fault evidence and enforce the shared parent cutoff.
- `calibration/region-lab/lib/pgcpu1-resource-bridges-v1.mjs`: fixed-query persistent-client setup, backend/root/job trace validation; sampler helper identity, AC/resource and capture checks; exact registered containment membership and once-joined stop/verify. An additive lifecycle subclass arms the shared cutoff even during automatic startup-failure cleanup. The accepted lifecycle source is unchanged.
- `calibration/region-lab/lib/pgcpu1-physical-clock-contract-v1.mjs`: BigInt local-origin subtraction, same-domain duration validation and causal interval/monitoring coverage checks without cross-process offset estimation.
- [Clock contract](REGION-LAB-PGCPU1-PHYSICAL-CLOCK-CONTRACT-2026-12-04.md) documents domains, units, causal uncertainty, unchanged limits, ownership and prerequisites.
- `calibration/region-lab/test/pgcpu1-bridges-v1.test.mjs`: 24 focused synthetic regressions, including composition with the accepted bounded lifecycle.

## Verification

24 focused tests and 134 combined M4 tests passed; zero failures, cancellations or skips. All 37 deliberate source faults were caught in temporary copies; a timeout/cancellation does not count as detection. Four syntax checks passed. Eleven snapshot pins and the official R3 packet's 64-source offline verification remain unchanged; measurementAuthorized and nativeExecuted are false.

Independent reviewer Erdos reproduced two P2 findings and accepted the narrow corrections with zero remaining P1/P2 findings. The reviewer independently ran 23 focused tests; the final additional direct causal negative test, 134-test combined suite and 37 mutations are main-agent evidence.

The initial findings are retained: sampler identity was validated after pending ownership cleared, and setup/oracle replies did not bind payload backend identity. Full remote payload/identity validation now occurs inside wire capture before ownership clears; actual parent receive causality is validated afterward. Wrong helper identities cannot be hidden by clean containment, and malformed startup evidence requires UNCERTAIN cleanup. New regressions cover each setup operation and wrong sampler request/helper/capture identity.

Initial failures and mutation misses are retained in the audit directory. One fixture incorrectly used separate clocks for the same parent domain; another expected the previous error boundary. Source-fault coverage exposed a missing direct causal check; it was added. A mutation anchor was tightened to target monitoring rather than the earlier local-counter check. No accepted prior test was changed or weakened.

## Scope and next work

These are candidate wire codecs and ownership guards exercised with trusted injected fakes. They do not launch SQL workers, a PostgreSQL cluster, sampler helpers or native brokers, and do not authenticate caller-supplied binary hashes, ownership completeness or physical clocks. No real driver, scheduler, complete exposure collector or native-protocol shim is claimed. Raw RPC promises rely on the accepted lifecycle's injected wrapper deadlines; synchronous blocking cannot be interrupted by this JavaScript layer.

Next: source-reviewed native emitters/shims, complete admission/exposure/ownership and runtime/source/binary binding, then integrated qualification collection/analysis and an exact non-executable packet for independent review. Physical execution requires separate exact authorization. Stochastic/coverage/saturation decisions and fresh all-case accuracy acceptance remain within M4.

No real SQL, cluster, process/native execution, receipt/registration activation, physical experiment, fitting, production activation, commit or push occurred. Work remains uncommitted.

Audit: `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-bridges-20261204/`.
