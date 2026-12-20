# W5 isolated compiler profile and inactive-packet review

Verdict: ACCEPTED_SOURCE_ONLY. The isolated profile, offline rejection checks and inactive packet are reviewed. Actual memory savings and build success remain unmeasured.

## Exact packet

SHA-256: b4466fd71e8466f30927dbdc688b89c372b220a5dc4379a131bc1e959b963628
Run: investigation-workspace-w5-20261218-screen1
Profile: TURBOPACK_COLD_NO_PERSISTENT_CACHE_V1
Pins: 64,171; metadata: 61,238 bytes. The complete pin inventory is separately hash-bound and streamed.
Both receipts remain inactive. No phase ledger or run directory exists.

## Implemented behavior

New additive tools under test/investigation-workspace-w5 derive only the future isolated snapshot's next.config.ts. They preserve the complete original source text and append the reviewed configuration before its unique default export: one Next worker, persistent Turbopack build cache disabled, ignoreBuildErrors explicitly false, and the existing explicit repository root needed for the pinned dependency junction. The derivation refuses an already configured typechecking bypass, incompatible Webpack hooks or cache-dependent Turbopack GC. It preserves the current CSS rules, development-cache setting, headers and other configuration. Local web/next.config.ts and all frozen W4 files are unchanged.

The profile descriptor is bound into packet metadata, lean control metadata, snapshot evidence and the derived-build manifest. Snapshot metadata records the original source-config hash and derived-config hash. Before compilation, after compilation during finalization, and in saved-build validation, the code compares original config bytes to its source pin and checks that the snapshot contains exactly the expected derived configuration and profile. Missing or altered identity/config evidence rejects.

Type checking stays enabled in the actual derived configuration. Compiler exit must be successful. Both orchestration and saved-build verification additionally require the pinned Next version's Finished TypeScript in ... success marker and reject its skipping-validation marker. Installed Next16.4.6 type-check/spinner source was inspected and tested for the stdout marker. The CLI still runs the full build, with no experimental compile-only, subset-route or skip-typecheck mode. No actual project typecheck or compiler was run during this source-only work.

## Unchanged safety boundaries

Available RAM >=2048MiB, CPUs >=4 and AC requirements remain unchanged. V8 compiler heap768MiB, one-worker setting,500ms memory observers, preparation attribution,1200-row/1MiB observer bounds, full source/destination hash checks, bounded streamed pin inventory and no-retry policy remain. Original preparation command120000ms, compiler command510000ms, Build native phase540000ms, Build cleanup30000ms, rehearsal360000ms and cleanup90000ms remain. Existing native containment/power binaries are reused unchanged, never rebuilt or loaded here. Owner ports/services/data remain untouched; no packages or images were installed or pulled.

## Verification

- 53/53 W5 policy, inventory and profile tests passed; unchanged attribution21/21 passed:74/74 total.
- 23/23 syntax-valid in-memory deliberate faults detected under the passing baseline. Six new faults cover cache re-enablement, ignored types, wrong profile identity, changed snapshot config bytes, changed snapshot profile and omitted compiler typecheck-evidence enforcement.
- 15/15 CJS syntax checks passed;8/8 PowerShell5.1 AST/fake lifecycle checks passed, nativeLoaded:false/servicesStarted:false.
- Actual Run-NextBuild.ps1 without -Execute verified the exact packet and all64,171 pins, then returned before host preflight/native loading/Docker/build/consumption. Review-only elapsed29367ms; this is not a physical-build duration guarantee.
- Freeze independently verified the inherited W4 source inventory and all18 sealed failed-run files before adding new pins. R5 saved qualification reverified12checks/zero live calls. Previous tests and frozen artifacts were not edited.

Config evaluation/schema validation and syntax checks do not substitute for a completed semantic project typecheck or production build. The cache change is a source-supported candidate for cold builds, not proof that this8GiB laptop can complete it. In particular, native and total process-tree memory demand remain unmeasured under W5.

## Execution remains separate

No activation, host preflight, native loading/compilation, actual Next build, Docker, PostgreSQL, backend/browser rehearsal, model call, commit or push occurred. AI Investigation remains incomplete; live model calls remain disabled. W4 is consumed and must not be rerun. Passing R5 evidence remains intact.

AGENTS.md requires: "No live model request, new gate attempt, provider/key work or wider feature activation without explicit user authorization." The current task authorized implementation, offline tests and an inactive packet. A future Build-only attempt would require the following separate authorization:

> I authorize activating only the W5 Build receipt for packet b4466fd71e8466f30927dbdc688b89c372b220a5dc4379a131bc1e959b963628, run investigation-workspace-w5-20261218-screen1, and exactly one Docker-free isolated Next.js build using compiler profile TURBOPACK_COLD_NO_PERSISTENT_CACHE_V1, the reviewed streamed integrity inventory and preparation/compiler memory recorders. Persistent Turbopack build caching is disabled only in the isolated snapshot; type checking remains mandatory. Existing frozen containment and power tools may be loaded. No Docker, PostgreSQL, backend/browser rehearsal, native rebuild, dependency/image pull, automatic retry, gate changes or live model calls. I understand failures after the Build ledger is created consume that attempt. The rehearsal receipt stays inactive pending exact successful-build review.

A successful isolated Build would still require review before its separate exact build-bound rehearsal receipt can be activated. Do not execute the inactive W5 launcher yet.
