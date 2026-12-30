# Region Lab `timing-feasibility-r1` V3 Engineering Guide (Synthetic Only)

**Date:** 2026-11-30  
**Scope:** Separate V3 engineering candidate addressing Codex's V2 review (`docs/ANTIGRAVITY-TIMING-R1-V2-NEXT-ENGINEERING.md`) while preserving V1, V2, and all frozen sources/evidence byte-for-byte.  
**Approved parent packet:** `calibration/region-lab/timing-feasibility-r1.proposed.json` (`SHA-256: d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a`).  
**Prospective Win32 Job addendum (not approved / not executable):** `calibration/region-lab/timing-feasibility-r1-win32-containment.proposed.json` (`SHA-256: 7126a0ada0e10421a71fb79f0f721dc0aea59d7ce4d76f39c3c86adea0a9b739`).

## Key V3 Architectural Upgrades

1. **Immutable Cross-Worker Cleanup Deadline Propagation (`lib/timing-r1-workers-v3.mjs`, `lib/timing-r1-collector-v3.mjs`, `lib/timing-r1-native-v3.mjs`):**
   - Parent establishes ONE immutable cutoff `cleanupDeadlineParent = cleanupStartParent + 5000` and absolute epoch coordinate `cleanupDeadlineEpochMs = parentTimeOrigin + cleanupDeadlineParent` using the declared `timeOrigin + now()` coordinate contract.
   - `close` RPC transmits `{ cleanupDeadlineEpochMs, senderTimeOrigin, senderDeadlineParent }` (never a relative `remainingMs` duration that resets at receipt).
   - `resolveWorkerCleanupDeadline` translates the cutoff once onto the worker's monotonic clock (`Math.min(cleanupDeadlineEpochMs - workerTimeOrigin, workerNow + 5000)`) and rejects already-expired messages BEFORE calling `sampler.close()` or launching any kill/verify action (`expiredBeforeReceipt: true`).
   - Both `ParentContainmentCoordinatorV3` and `GuardedHostSamplerV3` consult the exact same `cleanupDeadlineEpochMs`.

2. **Atomic Pre-Execution Containment Contract & Real `MessageChannel` Wiring (`lib/timing-r1-native-v3.mjs`, `lib/timing-r1-workers-v3.mjs`, `lib/timing-r1-resource-worker-v3.mjs`, `lib/timing-r1-campaign-v3.mjs`, `timing-feasibility-v3.mjs`):**
   - Replaces post-spawn token assignment with atomic `launchContained(..., { onPreResume, onRollback })` requiring `preExecutionBound: true`, `survivesWorkerTermination: true`, and atomic rollback/quarantine on bind/assign/registration failure.
   - Wires real `ParentContainmentCoordinatorV3` across physical preflight, cell parent sampler, campaign, CLI, and `timing-r1-resource-worker-v3.mjs` via a transferred `MessageChannel` (`containmentPort`) and `WorkerContainmentBridgeV3` (zero `containment:null`).
   - `defaultWin32ContainmentBackendV3()` honestly fails closed (`TIMING_R1_NATIVE_CONTAINMENT_UNAVAILABLE`) because stock Node.js v24 has no built-in Win32 Job Object / `CREATE_SUSPENDED` API, no C/C++ compiler exists on this host, and adding a parent-owned `csc.exe`-compiled Win32 Job broker process requires owner approval of the prospective addendum (`docs/REGION-LAB-TIMING-R1-WIN32-CONTAINMENT-PROPOSAL.md`).

3. **Verification Summary:**
   - Immutable exclusive audit: `docs/audit/stage8-antigravity-takeover/timing-r1-harness-v3/timing-r1-harness-v3-checks.json` (`SHA-256: c97f482326be5f0694ca1643b699430e62962115af7be5140e2fa66987e528ab`).
   - Suite: `96/96` passed (`16` core + `18` sampler + `18` V1 + `20` V2 + `24` new V3); `12/12` targeted in-memory `AssertionError` faults caught (including deliberate reset-at-receipt deadline fault); `8/8` new V3 ESM files syntax & scoped ESLint clean.
   - Preservation: `10` frozen sources, `22` saved PG artifacts, `19` prior candidates, `9` V1 files + V1 audit, `9` V2 files + V2 audit, and deferred receipt verified byte-identical.
   - Physical screen is **not** run or requested yet. **Stage 8 remains incomplete.**
