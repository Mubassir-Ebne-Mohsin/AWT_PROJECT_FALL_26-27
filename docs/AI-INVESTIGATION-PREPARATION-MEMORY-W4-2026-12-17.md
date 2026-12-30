# Preparation-helper memory investigation and attribution

The consumed W3 run remains frozen. The failure occurred during preparation at 2027.44140625 MiB available, below the unchanged 2048 MiB floor, at 3033.612 ms. Its seven controller samples do not measure helper RSS. No compiler-start evidence exists.

## Source and allocation findings

The frozen helper calls check.verify(), which reads/parses a 15,431,200-byte packet containing 64,081 pins. It retains the resulting packet while performing eight concurrent streaming SHA-256 checks, then keeps the entire packet alive during copying of 376 web source files. Hash buffers are already bounded to 64 KiB per stream. The packet read and parse are synchronous; interval-only observation cannot locate allocations inside that operation.

A separate read-only Node process with a 192 MiB V8 heap cap inspected this exact packet, verified its SHA-256, and captured checkpoints: RSS 49,168,384 bytes before reading, 65,486,848 after reading, and 97,214,464 after parsing. The sampled RSS increase was approximately 45.82 MiB. Heap used rose from 5,165,640 to 37,826,560 bytes. Removing the text reference did not immediately reduce RSS; no forced-GC claim is made. These are allocations in the inspection process, not measured W3 helper or total-tree peaks. They establish material overhead, not the complete cause of the W3 RAM drop. W3's first sample had only 46.71 MiB above its safety floor.

## Added source-only component

New task-owned files under test/investigation-preparation-memory-w4 provide:

- A preparation-specific memory recorder with helper PID, parent PID, elapsed time, stage, RSS, heap, external/ArrayBuffer bytes and available RAM. It records before/after packet read/parse, verification and snapshot boundaries as well as 500 ms samples.
- The unchanged 2048 MiB floor, 1200-row / 1 MiB evidence bounds, exclusive evidence-file creation and a resource-stop sentinel on violations or observer failures. Invalid values, backward clocks and partial writes reject; missing or misbound evidence cannot imply success.
- A preparation orchestration primitive that records before authority verification, requires authority before verification/copying, preserves the caller's original absolute deadline, prevents copying after an expired verification, and cannot report completion after an expired snapshot. The enclosing owned-process deadline/containment and AC checks are still required; this primitive is not an OS sandbox.
- An offline-only allocation probe. It has no build or qualification entry point.

This is an injectable source component, not an integrated or executable W4 campaign. Frozen W3 sources, receipts and evidence were not edited. No next-run receipt, ledger, native loading, source snapshot, compiler, Docker, PostgreSQL, browser or live-model call was created or started.

## Verification

21/21 new offline regressions passed; six CJS syntax checks passed. The baseline-gated mutation check detects 11/11 syntax-valid in-memory faults. Initially only 10/11 were caught: removing the terminal completion check survived because intermediate-stage coverage was insufficient. A new test now rejects valid-looking records after helper.complete. Existing tests were not edited. Initial failure and final results are recorded in offline-verification.json and faults.log.

Passing R5 saved evidence re-verifies: 12 checks, zero live model calls. The full frozen W3 pin verification result is recorded separately in preservation-verification.json when complete. No full application suites or physical campaign were rerun.

## Next work before any fresh attempt

Integrate the recorder into an additive versioned preparation helper and driver, bind its helper PID to the actual command-start record, and require the helper evidence in saved-run verification/sealing. Move full-inventory lifetime out of snapshot copying; review a compact snapshot-input projection and, if needed, a streaming inventory design that preserves every source hash check. Allocation measurements and parse checkpoints justify this work but do not prove the full build fits the laptop. Review the exact new source closure, deadlines and inactive packet before requesting any new execution authorization.

AI Investigation remains incomplete. R5 remains passing; live model calls remain disabled. No safety threshold changes, new qualification attempt, commit or push.
