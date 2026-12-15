# V16 screen2 completed HTTP timing failure

**Seven cells passed. The completed HTTP case failed its p99 dispatch-lag gate. Six overhead cells were unexecuted and the single attempt is consumed.**

Verified 37 raw artifact hashes, 276 packet pins, receipt lineage and raw replay for all eight executed cases. Recomputed cell evaluations match their saved records. Every case reports verified cleanup and a joined shim exit.

All 2,000 HTTP requests returned verified successful responses. No request was dispatched early. The measured p99 dispatch lag is 15.5796 ms against the required 5 ms. Maximum lag is 16.0353 ms, within its 50 ms bound. Response p50 is 0.5871 ms. The recorded minimum available RAM is 2363.42578125 MiB, above the 2048 MiB gate.

The result isolates the remaining registered failure to dispatch p99. Absolute-time guarding and draining due work ran through a complete HTTP cell, but this host still failed the precision requirement. The clustered lag is compatible with coarse wake-ups; the trace does not independently establish the OS or runtime cause.

The next engineering task is to design and qualify a more precise bounded wake-up driver under the existing absolute schedule, measured timestamps, host gates and p99/maximum limits. Include cancellation, CPU/resource overhead and timer-resolution behavior in the tests and proposal. This requires source and qualification work before any fresh physical registration. Preserve the current failed verdict rather than changing its threshold or timestamp interpretation.

M4 remains active and Stage 9 remains incomplete. The evidence remains in its original consumed run directory. The review artifacts and shared handoff are uncommitted.
