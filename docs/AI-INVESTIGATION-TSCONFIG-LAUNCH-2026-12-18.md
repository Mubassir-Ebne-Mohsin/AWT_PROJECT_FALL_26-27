# AI Investigation: bounded TypeScript configuration launch — 2026-12-18

Implemented and tested source-only. No physical execution or new packet.

Installed Next 16.4.6 defaults experimental.useTypeScriptCli to true (config-shared.js:263). webpack-config.js:284 calls loadJsConfig, whose CLI branch invokes getTypeScriptConfigurationCli. That helper starts the installed TypeScript 5.9.3 bin through compiled cross-spawn with --showConfig --project <owned tsconfig> --pretty false. This happens during Webpack configuration generation, before the later full typecheck.

The actual installed loader, CLI helper and cross-spawn were evaluated with fake child_process in VM contexts. They reproduce UNREVIEWED_WORKER_LAUNCH under the original rejection policy, and complete a fake configuration query through the additive handler. W6 itself did not record executable/argv/origin, so this is a reproducible installed startup path, not recovered historical launch bytes.

The handler admits only the prospectively bound executable, TypeScript script, argument sequence, cwd, environment and pipe options. It explicitly adds the unchanged 768 MiB heap cap because spawn does not inherit execArgv. It retains the recorder preload and requires source authority rechecks, original cutoff, worker ledger registration/hello, exit plus close, and bounded aggregate stdout/stderr (1 MiB). At most three queries are admitted. Unknown scripts, installers, telemetry, taskkill, shell/detached launches and extra options remain rejected. Full typechecking is not bypassed.

Verification: 25 regressions plus 8 syntax-valid deliberate faults pass (33/33); both new files pass node --check. Tests cover wrong binary/script/project/cwd/env/options, missing preload, deadline/clock rollback, output overflow, missing closure, abnormal exits and process errors. The outer frozen ledger still rejects missing raw worker memory. Initial VM fixture failures and a redundant deadline-fault oracle are recorded in initial-checks.json; final tests.log retains the corrected results. W6 sealed hashes match (25 files), and the R5 saved-run verifier still passes 12 checks.

Files: additive test/investigation-tsconfig-launch-v1/handler.cjs and handler.test.cjs; audit docs/audit/ai-investigation-tsconfig-launch-v1-20261218/. All remain uncommitted. Frozen W6/bridge-v1 sources and R5 evidence were preserved.

Next: bind this handler into a new versioned early recorder/bootstrap, ensure spawned-child verification uses the same original cutoff and native Job, add binding/rejection coverage, then prepare and review a fresh inactive packet. Do not run W6 again. No receipt activated, build/native load/install/service/model call, commit or push. AI Investigation remains incomplete and live-off.
