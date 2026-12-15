# V14 physical screen result review

**Failed or incomplete.** Four control cases passed. The fifth case, control-leak-after-done, failed its required forced-termination outcome. The remaining nine cells were unexecuted. The single authorized attempt is consumed.

All 25 saved artifact hashes, 225 packet pins and receipt lineage verified. Raw replay passed for all five executed cases. Every case reports verified closure and an exited, joined shim. Recorded available RAM remained at or above 2431.57 MiB with 12 logical CPUs.

In the fifth case, DONE arrived at parent time 14132.3916 ms. After the normal stop request, the native Job count changed from four processes to zero. The final empty snapshot arrived at 14165.3833 ms and release completed at 14171.1488 ms. The controller recorded forceUsed false with no faults. The evaluator correctly rejected that outcome because this fixture requires forceUsed true.

This is a fixture/outcome mismatch. The capture cannot establish why the descendant exited when the root stopped. The exposed ABI gives Job process counts and root-exited state, rather than descendant exit causes. The earlier injected fixture assumes a descendant survives the root stop, so its passing result did not establish that lifecycle on this host.

Next engineering task is to make the leak-after-DONE fixture retain controlled owned work through the normal stop grace period, and test both the expected surviving-work branch and the observed clean-exit branch. Preserve the forced-cleanup requirement. The orphan fixture also needs its root-exit dependency examined before requesting another physical attempt. Fresh source/package pins and authorization are required for a fresh run.

The failed evidence remains in its original run directory. The active receipt belongs to the consumed run and cannot authorize a retry. M4 remains active, runtime qualification remains open, and Stage 9 remains incomplete. Review artifacts and shared handoff are uncommitted.
