# Region Lab `timing-feasibility-r1` V2 Corrective Harness Engineering Guide (Synthetic Only)

**Date:** 2026-11-30  
**Scope:** Separate corrective V2 engineering candidate addressing Codex's 5 blocking review findings and 4 pre-run checklist items (`docs/ANTIGRAVITY-TIMING-R1-HARNESS-REVIEW-CHANGES.md`) for exact packet `calibration/region-lab/timing-feasibility-r1.proposed.json` (`SHA-256: d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a`).  
**Authorization status:** Engineering-only receipt (`attemptsAuthorized: 0`, `attemptConsumed: false`, `measurementExecution: "deferred_pending_separate_authorization"`). No physical probe, live Node worker, real PowerShell process, SQL, commit, or push executed.

## Key Architectural Corrections in V2

1. **Verifiable owned-tree containment or fail-closed (`lib/timing-r1-native-v2.mjs`):**
   - `createOwnedChildScopeV2` requires explicit receipt authorization before every spawn entry.
   - `error` events never mark `rootClosed` or `rootExited`.
   - The real default proof path (without a verifiable containment provider) sets `treeBounded: false` and fails closed (`exited: false, verified: false, descendantsChecked: false, remainingPids: [child.pid]`).
   - `terminateOwnedTree` runs tree termination BEFORE killing the root handle and never skips tree termination when `rootClosed === true`.
   - Physical mode fails closed with `TIMING_R1_NATIVE_CONTAINMENT_UNAVAILABLE` before spawning unless a verifiable containment backend (`treeBounded: true`, `survivesWorkerTermination: true`, `(pid, identityToken)` binding) is provided.
   - `OwnedContainmentRegistry` lets parent cleanup terminate and verify orphaned child scopes even after forced `worker.terminate()`.

2. **Approved worker-owned periodic common monitoring + disclosed anchor handshake (`lib/timing-r1-workers-v2.mjs`, `lib/timing-r1-collector-v2.mjs`):**
   - Pre-anchor sample runs during resource worker `init`.
   - Bounded handshake runs echo `begin`/`begun` and resource `anchor`/`anchored` concurrently inside the unchanged `<= 10 ms` `maxBeginHandshakeMs` budget.
   - Resource worker owns periodic `DeadlineTimers` for ticks `1000..14000 ms` on its own clock and pushes `resource-sample` / `resource-skipped-tick` messages to parent (zero parent monitoring timers or parent `sample` RPCs; legacy `'sample'` rejected with `UNKNOWN_MESSAGE_TYPE`).

3. **Origin/generation-bound capture freshness (`lib/timing-r1-collector-v2.mjs`):**
   - Binds `sampleOrigin` and `generation` to the declared worker/parent identities.
   - Validates delivery age and final capture age using explicit origin-aligned epoch coordinates against the unchanged `<= 2000 ms` rule without naive relative-clock subtraction.
   - Rechecks pre-anchor capture freshness at anchor (after echo readiness and begin/anchor handshake) on both the worker clock and origin-aligned epoch coordinates.

4. **One immutable shared 5000 ms cleanup deadline (`lib/timing-r1-collector-v2.mjs`, `lib/timing-r1-workers-v2.mjs`, `lib/timing-r1-native-v2.mjs`):**
   - Single `cleanupDeadlineParent = cleanupStartParent + 5000` shared across parent sampler close, resource/echo worker close, bounded worker `terminate()`, and parent-owned `OwnedContainmentRegistry` cleanup.
   - No new cleanup action starts after `cleanupDeadlineParent`; forced worker termination or deadline expiration always marks `cleanupComplete: false` (`inconclusive`).

5. **Complete timer-chain lineage validation & exact whole-record/byte accounting (`lib/timing-r1-collector-v2.mjs`):**
   - Preserves all `arms` (with `targetParent`), `callbacks`, `cancels`, `cellEndTrace`, `unmappedTimerRecords`, and `timerLedgerSummary` without mutating or repairing raw records.
   - Validates exact initial/rearm requested delays, monotonic instants, callback ordering, early-wakeup rearms, cancellation records on settled messaging roots, `cell-end` due completion, and exact joins to root/cell final instants.
   - Accounts for every record (roots + arms + callbacks + cancels + cell-end + unmapped + resources + memory + skipped + errors) against the approved `400,000` record limit and `64 MiB` (`67,108,864` byte) raw limit (smaller injected limits exist only for deterministic refusal tests).

6. **Pinned 17-file source allowlist & authoritative post-ledger CLI reporting (`lib/timing-r1-native-v2.mjs`, `lib/timing-r1-campaign-v2.mjs`, `timing-feasibility-v2.mjs`):**
   - `TIMING_SOURCE_ALLOWLIST_V2` explicitly pins all V2 modules/CLI, transitive local dependencies, pinned `pg-stability-native.mjs` reference, core/sampler/v2 test files, and the v2 verification runner.
   - `readAuthoritativeRunState` + `error.authoritativeState` ensure CLI exception paths report exact on-disk `started` and `attemptConsumed` state and preserve partial evidence.

## Verification Summary & Boundaries

- **Audit:** `docs/audit/stage8-antigravity-takeover/timing-r1-harness-v2/timing-r1-harness-v2-checks.json` (`SHA-256: bffb545e063d6c1ef48272bc4241e2e744ba468ab293de8d2960f7f86ecaff19`).
- **Suite:** `72/72` passed (`16` core + `18` sampler + `18` preserved v1 + `20` new v2); `10/10` targeted in-memory `AssertionError` faults caught; `8/8` new V2 ESM files syntax & scoped ESLint clean.
- **Preservation:** `10` frozen diagnostic sources, `22` saved PG artifacts, `19` prior reviewed candidates, `9` v1 harness candidate files, and v1 audit JSON verified byte-identical.
- **Limits:** Synthetic tests do not prove Windows OS process-tree containment or physical host timer readiness. Physical screen authorization is **not** requested yet; awaiting Codex review. **Stage 8 remains incomplete.**
