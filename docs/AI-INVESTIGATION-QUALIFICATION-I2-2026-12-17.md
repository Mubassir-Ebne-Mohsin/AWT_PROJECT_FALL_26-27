# Investigation I2 isolated qualification preparation — 2026-12-17

Status: PREPARED_PINNED_EXECUTION_BLOCKED_BY_RAM. No new database, registered HTTP or physical browser check ran. The existing passing evidence remains unchanged. This is not I2 completion, provider acceptance or a release decision.

## Correction found during qualification preparation

The global daily request limit was derived from retained owner request rows. Account deletion cascades those rows and could therefore free consumed global allowance. Added the separate, unapplied InvestigationGlobalUsage1797500002000 migration and changed only the model store's global-count expression. An anonymous UTC day/request counter now survives account deletion. It retains no owner ID, prompt or model response. A transactional AFTER INSERT trigger charges each consumed request once; failures/updates/deletes do not refund it. Migration locks request-table writers before backfill/trigger installation to avoid a gap. Counter rollback removes aggregate history, so model access must remain off during rollback; later backfill cannot reconstruct counts for accounts already deleted.

No previous test or evidence file was edited. Three new regressions were added, and the prior37 control tests still pass:40/40 total. Seven baseline-gated syntax-valid in-memory faults are detected, including the original row-based global-count regression. Focused production-settings typecheck passes.

## Standalone package

- Packet: packet.json, SHA256 aeca77f0a51f9acd4e970787208529998024ab4195ebeca9ccab670a5e954954; 1168 source/runtime/dependency/native/executable pins.
- Run: investigation-i2-94c5d8e62f684a8c9784c92f44343512; exactly one attempt; no automatic retry, rebuilding, downloads, thresholds or gate changes.
- Fixed loopback ports: PostgreSQL55443, registered API55444, component fixture55445 and browser control55446. Ports3000/5001 and owner databases/containers are excluded.
- Fresh marker-owned temporary PostgreSQL cluster and fresh Edge/Chromium profile. No owner environment-file or browser-profile loading. Node processes receive an explicit fixture environment; dotenv is blocked in the test runtime.
- Same2048MiB available RAM floor, four logical CPUs and500ms actor memory sampling. Wrapper preflight precedes attempt consumption. A later failure consumes the attempt. Phase timers include actor cleanup; there is no claim of continuous sampling outside those actor phases or an OS-enforced whole-machine resource limit.
- SQL/HTTP actor180s and browser actor150s execute sequentially. Both API hosts use emitted JavaScript; no runtime TypeScript compiler. Earlier preparation snapshots are retained; the packet selects runtime-manifest-v3.json / _runtime_i2_v3.

## Registered cases

SQL/HTTP — eight cases:
1. fresh owned cluster and reversible model-request/global-usage migrations
2. registered routes keep live inference off and enforce JWT/CSRF/no-store/strict DTOs without charging
3. injected test response uses one durable request under concurrent replay and private owner reads
4. exact reviewed-model plan freezes without execution or design mutation
5. invalid/cancelled test replies retain usage and reservations without retry
6. design deletion preserves nonce/usage and account deletion preserves anonymous global allowance
7. database owner/running uniqueness and rollback; expired consumed receipt never redispatches
8. prepare restart/browser fixtures then prove anonymous global cap with fresh-owner admission

Browser — four cases:
1. desktop actual component: disabled model; manual review then separate approval; real worker failure retained
2. restart: reopen exact saved model receipt with inference disabled and explicitly review it without extra model dispatch
3. narrow light layout, keyboard focus, reopen and explicit cancellation
4. no automatic inference, no external page requests, retained backend outcomes and no browser exceptions

The browser package bundles the actual InvestigationReview component, API client, validators and existing styles. It uses the installed pinned Edge executable with a new owned profile. It is an actual-component integration check, not a complete Next.js workspace/navigation/authentication or production-build rehearsal. The browser receives signed temporary test-account tokens only in memory; traces, video and token storage are not enabled. Two fixture-only screenshots are planned.

Injected test replies exercise admission/review/failure mechanics in the isolated host only. They are explicitly labelled injected-offline-fixture, are not a production fallback and cannot establish real-model quality. Production remains hard-disabled and uncredentialed. Browser journeys keep model requests disabled throughout; a reply prepared by the earlier isolated test phase can be explicitly reviewed without another dispatch. No live provider request is authorized.

## Cleanup and saved evidence

The launcher captures exact actor/host receipts and reuses the corrected host ownership helper. PostgreSQL stops only against this task's data directory. Browser cleanup is tied to the recorded owned process/profile. A missing or abnormal browser cleanup proof stays unverified and preserves temporary files; this package does not claim qualified emergency process-tree containment. Recursive removal requires the exact registered temp path, matching marker, no reparse points and no matching live process. No broad process termination or directory deletion is permitted.

Saved-run verification requires all8+4 registered names in order, passing states, successful process exits, cleanup receipts, four raw memory logs above the unchanged floor, compiler-free runtime, PNG headers and finalized byte hashes. Failed/incomplete evidence cannot be accepted. Any full Next.js, real Redis, provider quality, account-export or production-release work remains separate.

## Offline evidence and actual preflight

Seven harness guards passed, including executing the prepared production React bundle in jsdom with disabled inference and GET-only opening. The actual AiModule compiles offline using its real default-off bindings, a database object that refuses initialization, a network fence and a test cache. No server/listener/database/worker/model is started by that probe. The typecheck and40 tests above passed; all prepared JavaScript and PowerShell launcher syntax checks passed.

Windows PowerShell5.1 preflight verified the exact packet, then observed87,75 and55MiB available RAM against2048MiB required (12 CPUs). It exited cleanly as ineligible before creating the attempt marker, run directory or temporary cluster. No attempt is consumed. No application/service was stopped to free memory, and no physical check is claimed passed.

All47 original passing-run artifacts and five historical Stage9 closure artifacts remain byte-identical. Of the previous18 I2 source/test pins, only investigation-model.store.ts intentionally changed for the global quota fix. The new migration, regression and qualification tools are additive. Historical manifests and earlier logs were not rewritten; prior frozen execution packets cannot be reused for this source revision.

## Next action

When the unchanged host requirements can pass, run this exact launcher in a normal standalone Windows PowerShell5.1 window. Keep the machine on AC power and otherwise idle. The launcher makes no attempt if initial eligibility fails. Once it consumes the attempt, preserve all evidence and do not retry.

~~~powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
& '.\docs\audit\ai-investigation-qualification-i2-20261217\Run-Qualification.ps1' -Execute
~~~

Do not run old I1/R3/R4 suites for this checkpoint. After the standalone exits, review its saved result/cleanup/hash proofs; do not infer feature completion from the launcher output. All current work is uncommitted; no push or deployment occurred.
