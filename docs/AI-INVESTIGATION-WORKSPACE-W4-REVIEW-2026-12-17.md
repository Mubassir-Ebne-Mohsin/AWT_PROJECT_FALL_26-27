# W4 streamed-inventory integration and inactive-packet review

Verdict: ACCEPTED_SOURCE_ONLY for the declared W4 engineering and inactive packet. No physical build or qualification success is claimed. Both receipts remain inactive; neither ledger nor a run directory exists.

## Exact identity

Packet: 9744fce3cbd434afe32a7e18c337bf53564f4238b3bc7c2c5609b15c776f4c61
Run: investigation-workspace-w4-20261217-screen1
Pin inventory: 64,124 source/evidence pins; SHA-256 40e1296304adc9561f2fc71f866708a298c9170a33df64d3d0da5c5e4617ea0f.

## Change and review

The W3 preparation helper parsed a 15,431,200-byte packet, including 64,081 pins, before verifying files. W4's packet is 61,029 bytes. Its 13,711,921-byte pin-inventory.ndjson remains a complete, sorted, hash-bound inventory. Validation hashes the entire inventory, checks every declared source hash in batches of at most eight 64 KiB streams, enforces exact count and ordering with bounded 4096-byte records, rejects incomplete final records, and hashes the parsed inventory again while reading to detect changes. No source hash checks have been removed. The metadata packet is bounded to 1 MiB; this adds a file-size limit, not a relaxation of a physical safety gate.

The actual versioned preparation helper now starts the reviewed attribution recorder, validates phase authority, records before/after metadata read and parse, verifies the streamed inventory, and passes only webSources to snapshot copying. It never retains the full pin array. The recorder includes helper PID/parent PID, stage, elapsed time, available memory, RSS, heap, external memory and ArrayBuffers; interval remains 500 ms, available-RAM floor remains 2048 MiB, evidence bounds remain 1200 rows/1 MiB. Observer failure or a low sample writes the stop sentinel consumed by the existing native-host supervisor. Snapshot copying still verifies source and destination hashes and preserves its allowlist.

The parent passes a prospective absolute helper deadline; its existing 120,000 ms command cutoff remains in force. The compiler starts only after successful preparation exit. Compiler V8 heap 768 MiB, Next/Turbopack/typecheck configuration, compiler cutoff 510,000 ms, Build native phase 540,000 ms, Build cleanup 30,000 ms, Rehearsal phase 360,000 ms and cleanup 90,000 ms remain unchanged. CPU >=4 and AC admission/ongoing checks remain. No retry was added.

Saved-build verification requires actual build-prepare start/exit records, links helper PID to its parent-memory file, and validates preparation memory sequence, identities, numeric fields, ordered parse/verification/copy stages and terminal completion. It binds the summary's sample count and byte count to the saved memory evidence. Missing, incomplete, mislabelled or resource-invalid preparation evidence rejects the build. Sealing includes preparation memory and process evidence through the existing run-sealing mechanism.

## Offline evidence

- 45/45 W4 policy/inventory/integration tests plus 21/21 unchanged attribution tests: 66/66 passed.
- 17/17 syntax-valid deliberate source faults detected under a passing baseline, including inventory digest, target hash, row count, long lines, missing helper evidence and lost snapshot projection.
- 13/13 CJS syntax checks passed.
- 8/8 real PowerShell 5.1 AST/fake lifecycle checks passed; nativeLoaded:false and servicesStarted:false.
- Actual Run-NextBuild.ps1 without -Execute verified all 64,124 pins and the exact packet, then returned before preflight, native loading, Docker or consumption. Read-only verification took 28,545 ms in this session; this is not a physical helper/build performance guarantee.
- Freeze verified inherited W3 pins and all 10 sealed failed-run evidence files. R5 saved-run verification again passed 12 checks with zero live calls. No previous source or tests were edited.

The first new fault summary remains preserved. A second post-review output initially hit the intended exclusive-file protection (EEXIST); no qualification attempt was involved. The final post-review fault result uses fault-results-final-v2.json and passes all 17 checks. Final source closure includes this result. No prior passing campaign evidence was overwritten.

## Limits and next step

The large full-manifest allocation is removed from W4 preparation by source and bounded-stream tests. Actual W4 helper, compiler and process-tree peaks are unmeasured; successful completion on the 8 GiB laptop is not established. A Build pass would qualify only the isolated build. Rehearsal still requires its own later exact build-bound approval, and live model functionality/quality remains unqualified and disabled.

No receipt activation, host preflight, native compilation/loading, actual Next build, Docker, PostgreSQL, backend/browser rehearsal, model call, commit or push occurred here. Application code and owner services/data remain untouched.

## Separate Build-only authorization

AGENTS.md requires: "No live model request, new gate attempt, provider/key work or wider feature activation without explicit user authorization." The current Proceed authorized engineering and an inactive packet; the following would separately authorize a new Build attempt:

> I authorize activating only the W4 Build receipt for packet 9744fce3cbd434afe32a7e18c337bf53564f4238b3bc7c2c5609b15c776f4c61, run investigation-workspace-w4-20261217-screen1, and exactly one Docker-free isolated Next.js build using the reviewed streamed pin inventory and preparation/compiler memory recorders. Existing frozen containment and power tools may be loaded. No Docker, PostgreSQL, backend/browser rehearsal, native rebuild, dependency/image pull, automatic retry, gate changes or live model calls. I understand that failures after the Build ledger is created consume that attempt. The rehearsal receipt stays inactive pending exact successful-build review.

Do not run W3 again. Do not execute W4 until its exact Build receipt is separately activated. Rehearsal receipt remains inactive with null successful-build bindings. AI Investigation remains incomplete.
