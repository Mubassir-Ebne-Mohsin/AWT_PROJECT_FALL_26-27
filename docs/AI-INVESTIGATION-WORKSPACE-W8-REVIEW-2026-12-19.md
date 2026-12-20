# W8 pooled-verifier inactive packet review — 2026-12-18/19

Verdict: **ACCEPTED_SOURCE_ONLY** for the declared isolated harness and inactive packet. Not a physical build, not a memory measurement, not proof of fit on the 8 GiB laptop.

## Identity
Packet SHA-256: 795e64614dd57b6d4d2d3111d58e83e978c80f3878c1028ac8b0ccbc2e82e33f
Run: investigation-workspace-w8-20261218-screen1 · Profile: WEBPACK_SERIAL_TAILWIND_V1
64,344 pins; 72,795-byte metadata packet; 53 explicit compiler source bindings (W7 had 48; the four versioned pool sources are now bound). Supersedes consumed W7 packet 134493fd… (attempt consumed, unchanged).
Both receipts inactive; no ledger; no run directory.

## What changed from W7 (new `test/investigation-workspace-w8/`, copy of W7 with identifiers renamed)
- `build-integrity.cjs`: preparation helper now uses `prepareWithPool` (inventory-memory-v2): pool-bound observer, one unchanged deadline, drain/seal before recorder close; snapshot hashing goes through the same pool (`common.snapshot` gained an injectable `hashFile`).
- `check.cjs`: with a pool, binding pins and the inventory (initial SHA-256, every target SHA-256, schema/line/order/count, final streamed digest) use the v2 verifier; saved-run acceptance uses the v2 validator with the expected target count; launcher-side `--verify/--approval/--preflight/--consume` and `finalize` verification use pooled hashing (no memory gate was added or removed there).
- Freeze/bindings: four v2 sources pinned in the compiler binding closure.
- All limits unchanged: 2048 MiB floor, ≥4 CPUs, AC checks, 500 ms observer, 768 MiB heap, Webpack/typecheck profile, preparation 120000 ms, compiler 510000 ms, native Build 540000 ms, cleanup 30000 ms, evidence bounds, no retry.

## Verification
- 149/149 offline tests in `final/offline-tests.tap` (112 adapted W7 tests, 6 new W8 integration tests, 31 bridge tests; bridge run also saved separately in `bridge-tests.tap`).
- 36/36 syntax-valid faults detected (29 inherited, 7 new: legacy helper restored, snapshot not pooled, binding omits v2, v1 validator, legacy launcher verify, pool unbound, deadline extended). `final/`.
- 31/31 JavaScript syntax checks; 8/8 PowerShell AST/fake checks; actual `Run-NextBuild.ps1` without `-Execute` verified the packet and all 64,344 pins in 41.3 s and returned before preflight/native/build/attempt.
- Real pool + real recorder + actual W8 `check.verify` path against the W8 packet: 64,344 targets, 53 bindings, peak 8 concurrent hashes, 64,399 opens = closes, 110 evidence rows, validated by the v2 validator (constant injected free memory: correctness only).
- Preservation: W7 13 sealed hashes and 48 compiler pins intact, W7 attempt still consumed, R5 original 12 checks pass, zero live calls.

## Initial adaptation failures (recorded)
Copied W7 tests first showed 6/100 failures: runtime test requires repo-root cwd (environmental, not a defect); policy tests needed the W8 launchers; three tests asserted v1 helper behavior (`prepareWithAttribution`, v1 stage list, `C.verify({recorder})`). Only the W8 copies were adapted; W7 files untouched.

## Limits / remaining
- Real fork/preload/Job/Webpack behavior, actual RSS, build peak, CSS parity and 8 GiB fit remain unmeasured. The 512 KiB scratch bound is not an RSS bound; inventory line reading still uses `fs.createReadStream`; a read that never returns needs an external watchdog.
- Free RAM on the owner's laptop remains the real constraint (W7 stopped at 2013.85 MiB; the last owner attempt saw 1458 MiB). The floor is unchanged.
- A successful Build would not complete AI Investigation or authorize rehearsal. Live model calls stay disabled.

## Next step requires separate exact owner authorization
> I authorize activating only the W8 Build receipt for packet 795e64614dd57b6d4d2d3111d58e83e978c80f3878c1028ac8b0ccbc2e82e33f, run investigation-workspace-w8-20261218-screen1, and exactly one Docker-free isolated full Next.js Webpack build using profile WEBPACK_SERIAL_TAILWIND_V1, the reviewed early worker recorder, the versioned pooled-hash verifier/preparation path, streamed integrity inventory and exact source/deadline bindings. Mandatory type checking and all existing safety gates remain enabled. Existing frozen containment and power tools may be loaded. No Docker, PostgreSQL, backend/browser rehearsal, native rebuild, dependency/image pull, automatic retry, gate changes or live model calls. I understand that failures after the Build ledger is created consume that attempt. The rehearsal receipt stays inactive pending exact successful-build review.

Do not rerun consumed W5/W7. Do not execute the inactive W8 launcher. Uncommitted: additive W8 tooling/tests/audit, this report and shared docs; no commit/push. Claim released.

