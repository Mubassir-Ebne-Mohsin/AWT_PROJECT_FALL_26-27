# Stage 9 M4 V13 execution-readiness review

**Changes required before authorizing the physical screen.**

- Packet SHA-256 `0c1094bff2780fa8e4806511917d23c934fc09ea2b894757d0d7c9e726601fcd`
- Activation plan SHA-256 `e32ef4cdd35295ffbcfaa730910857eee1b4da06dba9fb885ac32b62924cec0d`
- All 203 packet pins, 18 runtime imports, and 12 preparation artifact hashes verified.
- All 51 V13 tests passed on rerun, covering the previous clock, identity, and orphan evidence findings.

## R4. A grace-window poll can skip forced cleanup

In workload-session-v13.mjs, waitEmpty starts a native snapshot whenever any normal stop time remains. That same normal stop cutoff serves as the snapshot RPC deadline. The fallback only accepts JOB_NOT_EMPTY_BY_CUTOFF, so an RPC timeout aborts the cleanup sequence before terminate, despite time remaining under the original absolute cleanup deadline.

The retained test uses the leak-after-done fixture. At baseline, the normal cutoff is 1527 ms and the cleanup cutoff is 5527 ms. The controller terminates the surviving descendant, closes channels, and releases the Job. Moving only the last poll timer from 1503 ms to 1526 ms produces CLEANUP:RPC_TIMEOUT:snapshot. The controller reports forceUsed false and closureVerified false. The fixture alters scheduling, with no change to the wire or native replies. This demonstrates loss of the expected cleanup route around the grace boundary. It does not demonstrate a surviving native process.

Treat the normal stop cutoff as a limit on waiting for natural exit. Keep admitted cleanup RPCs bounded by the original hard cleanup cutoff, prevent late grace-window polls from denying the transition, and preserve native protocol faults as failures. Add a regression that shifts the final poll across the normal boundary and requires terminate, channel closure, and release under the original hard cutoff.

Reproduce with `node docs/audit/region-lab-stage9-m4-workload-v13-review-20261212/reproduce-cleanup-window.mjs` from the repository root. The probe asserts the currently observed behavior.

The V13 receipt is inactive and the physical attempt is unused. The review used source and injected fixtures. M4 remains active and Stage 9 remains incomplete. Review and handoff files are uncommitted.
