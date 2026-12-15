# Stage 9 M4 V14 cleanup deadline correction

V14 separates the grace period for natural exit from the hard deadline for cleanup RPCs. A snapshot admitted during the grace period keeps the original hard deadline. A surviving process after grace triggers Job termination, another snapshot, channel closure, and release. An invalid reply or an unanswered RPC at the hard deadline still fails cleanup.

The focused tests cover the original 23 ms poll delay, scheduling at and beyond the grace boundary, normal scheduling, an invalid snapshot, and an unanswered snapshot. They verify that every admitted cleanup RPC uses the same hard deadline, that a surviving process triggers termination and a verified join, and that saved capture replay accepts the corrected sequence.

All 360 offline tests passed. Assertions detected all 14 deliberate source faults, including reusing the soft deadline, skipping forced cleanup, and extending the hard deadline. All 20 V14 JavaScript syntax checks passed, and the launcher parsed in PowerShell.

The V14 proposal preserves 203 V13 file pins and 15 preparation and review artifact hashes. The cases, rules, budgets, and binary pins match V13. The 14-case proposal has 225 pinned files and 18 runtime modules.

- Packet SHA-256 `f628eeffb5f1e3ffc8a4a8aacfa9cbf37caf224a991a3e1040cf43b9372756b0`
- Activation plan SHA-256 `cbc84a0a5e3359f837674f293d4f9abf2c7a2a2a6c86d94c96dfa1fdb83fc5ce`
- Run ID `s9-m4-workload-v14-20261212-screen1`

The proposal remains inactive and its physical attempt is unused. The evidence comes from offline fixtures. The next checkpoint is V14 execution-readiness review. M4 remains active and Stage 9 remains incomplete. The new versioned files, verification artifacts, and shared handoff are uncommitted.
