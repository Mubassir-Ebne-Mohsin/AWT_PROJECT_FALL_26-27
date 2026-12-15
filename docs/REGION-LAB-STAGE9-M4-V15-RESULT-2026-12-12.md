# V15 physical screen result review

**Seven cells passed; HTTP validation failed; six cells were unexecuted. The authorized attempt is consumed.**

Verified 37 saved artifact hashes, all 249 file pins, receipt lineage and raw replay for all eight executed cases. Each case reports verified cleanup. All six control cases passed, including leak-after-DONE and the declared orphan control. The 30-sample power case passed.

All 2,000 HTTP requests returned status 200 with verified bodies and successful outcomes. The collector recorded 44 sends before their scheduled timestamps. For example, q8 was scheduled at 80 ms and sent at 78.7202 ms. The strict HTTP_ROOT failures correctly reject that workload. The stored performance verdict remains failed.

The source collector uses a timer callback to dispatch without rechecking the absolute scheduled time. An injected clock that invokes timers one millisecond early reproduces q1 sent at 9 ms against a 10 ms schedule. Re-arm callbacks until the actual monotonic time reaches each original absolute schedule. Keep recorded send times truthful, preserve original deadlines, and test both early and late callbacks. Do not clamp timestamps or relax validation.

The diagnostic signed dispatch offset range is -1.3765999999995984 to 699.4454999999998 ms. These diagnostics do not replace the frozen qualification verdict.

The failure evidence remains unchanged in the consumed V15 directory. A corrected collector requires new source pins and fresh authorization before a physical run. M4 remains active and Stage 9 remains incomplete. Review artifacts and shared handoff are uncommitted.
