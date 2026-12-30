# Region Lab calibration tooling

**V4 execution authorization — 2026-11-29:** One fresh attempt authorized but unused; memory gate refuses (521MiB available vs2048MiB). No traffic started. [Standalone v4 command/readiness](../../docs/REGION-LAB-V4-RUN-READINESS.md). Older v3 instructions/consumed authorization do not apply.

**V4 engineering verified — 2026-11-29:**244 tooling checks pass. Exact method approved; approval.v4.json still defers measurements. Use explicit `v4 status`, `v4 preflight`, `v4 plan`, `v4 check`; none starts traffic. The new v4 launcher refuses until a separately authorized fresh attempt meets resource gates. [Integration/evidence](../../docs/REGION-LAB-V4-INTEGRATION.md). Older consumed v3 launch instructions are historical, not new permission.

**Transport repair — 2026-11-29:** Fixture idle keep-alive1000->5000ms;207 correctness tests pass. No campaign rerun; prior authorization consumed. Timeout-related churn still needs readiness review. See [transport revision r1](../../docs/REGION-LAB-TRANSPORT-REPAIR.md); its candidate packet is not execution approval.

**Execution update — 2026-11-29:** One fresh v3 attempt authorized, not started. RAM preflight refuses (630MiB available vs2048MiB required). See [standalone run readiness](../../docs/REGION-LAB-V3-RUN-READINESS.md). Earlier deferred descriptions below are historical integration evidence; no approval applies to an automatic repeat.

Current status (2026-11-29): v3 integration verified; measurement execution **deferred**.204 tooling checks and135 unchanged numerical tests pass; build/types/lint passed. Stage8 acceptance remains incomplete; prior v2 measured verdict remains FAIL. See [v3 integration](../../docs/REGION-LAB-V3-INTEGRATION.md).

Current preparation commands are `node calibration/region-lab/cli.mjs v3 status`, `v3 preflight`, `v3 plan` and `v3 check` from the repository root. They start no traffic. V3 uses the approved corrected packet and separate approval.v3.json; old receipts do not authorize it. The new run-approved-v3-campaign.ps1 currently refuses before build/traffic. Only a separately authorized fresh attempt may run pilot8, fixed60s cooldown, fit8 and derived validation96. No old-data refit or automatic retry.

The original v1/v2 command reference below is historical. Use the matching protocol/receipt/launcher explicitly; do not treat a consumed older execution authorization as permission for v3.

## Safe preparation commands

Run from the StressForge repository root using the installed Node runtime:

```powershell
node calibration/region-lab/cli.mjs status
node calibration/region-lab/cli.mjs preflight
node calibration/region-lab/cli.mjs plan
node calibration/region-lab/cli.mjs check
$files = Get-ChildItem calibration/region-lab/test -Filter '*.test.mjs' | ForEach-Object FullName
node --test --test-concurrency=1 @files
```

Status/preflight/plan/check do not start a campaign. Check produces a source-manifest preview, not an acceptance registration. The tests include short disposable loopback fixtures and synthetic assertions; they do not measure the approved workloads. There are no new packages to install.

## Before measurements resume

The owner explicitly resumed measurements on 2026-11-28. The receipt preserves the earlier deferral and records the renewed authorization. Do not change the approved protocol or bypass resource checks. Before registration, ensure at least 2 GiB available RAM and four logical CPUs, readable AC power online, and a quiet host. During execution at least 1.5 GiB must remain available. Ordinary application use can invalidate timing evidence.

Build the existing backend normally before source freeze so its compiled regional engine matches source. This tooling imports the compiled engine directly, without bootstrapping the application or reading environment configuration. Windows PostgreSQL 17 binaries must already exist under C:/Program Files/PostgreSQL/17/bin. A fresh task-only cluster uses loopback port 55469; it never borrows the development database. Full PostgreSQL startup/cleanup still needs real runtime verification. Failed cleanup is retained as a failure requiring investigation, never an instruction to stop another server.

After explicit resumption, the agent may run `node calibration/region-lab/cli.mjs campaign <fresh-lowercase-run-id>`. Allow roughly 50 minutes plus startup, drain and analysis for all 104 sequential cells. Insufficient resources cause refusal before directory creation, services or source freeze. No automatic retry/resume or best-of selection is supported. Keep every failed/invalid attempt.

Analyze a saved campaign with `node calibration/region-lab/cli.mjs analyze <registered-run-id>`. Exit codes: 0 pass, 1 valid failure, 2 inconclusive/error. Analysis reconstructs summaries from saved raw and numerical artifacts; cached summaries do not decide acceptance. Available valid failures dominate aggregate status even when later evidence is missing. Hashes support consistency, not independent authentication of locally forged files.

## Files and evidence

- protocol.proposed.json: immutable owner-approved 104-cell rules, SHA256 26cd4e9bc306e2450415ff4c83670c7c040a9219f55d2d806795946c3e96dbb2.
- approval.json: exact protocol approval, previous deferral and renewed execution authorization.
- lib/collector.mjs: scheduled open-loop arrivals, bounded roots and monitoring.
- lib/fixture*.mjs: isolated CPU/cache/queue/quota/proxy fixtures and process lifecycle.
- lib/owned-postgres.mjs: fresh owned PostgreSQL test cluster only.
- lib/model-adapter.mjs: fitting-only processing demand and actual numerical engine mapping.
- lib/analysis.mjs: frozen per-case/phase/saturation rules and failure precedence.
- cli.mjs: registration, source/fit freeze, artifact capture and replay.
- runs/ and .runtime/: ignored local campaign artifacts and owned test cluster data; no campaign created during preparation.

Seven controlled families do not validate all twelve components or real cloud regions. Delays are an application proxy, not measured geographical RTT. Physical SHA selection and model seeded selection share distributions, not identical streams. Controller contexts represent bounded asynchronous HTTP occupancy; local bookkeeping demands remain fitted. Unsupported demand variability, incomplete paths, inadequate samples, timing/memory failures or missing evidence remain inconclusive; do not clamp values, retune from held-out data or relax limits. Existing profiles remain uncalibrated. Full hosting and Stage 9 acceptance are separate.

## Verification with limited local memory

The owner cannot free more RAM. Local correctness verification therefore runs sequentially with `node --max-old-space-size=192 --test --test-concurrency=1` and the explicit test-file list above. All93 checks pass. The192MiB setting limits each Node V8 heap, not aggregate OS memory or all child processes; it is not a reduced-memory acceptance protocol. No heavy build or measured campaign ran in this pass. Receipt-independent deferred fixtures retain owner-deferral coverage; separate authorized-memory checks confirm refusal before registration and service startup. Two deliberate test-only faults fail, then restored checks pass.

## Run without the Codex desktop app

Open a separate PowerShell window, close Codex and other unused applications manually, then run:

```powershell
& "C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\calibration\region-lab\run-approved-campaign.ps1"
```

Use -PreflightOnly to check without building or measuring. The launcher does not alter execution policy; if blocked, keep that policy and inspect the script with your administrator. It never closes apps. It refuses below the unchanged memory threshold, builds the backend before freezing, rechecks resources, runs one fresh campaign, and analyzes saved registration when present. Keep the terminal open and the machine plugged in and idle. No automatic retry. Reopen Codex afterwards and provide the displayed run ID for result review. Running the script cannot guarantee enough RAM will become available. Full campaign execution remains pending.

## Approved method v2 integration

See docs/REGION-LAB-EMPIRICAL-V2-INTEGRATION.md. Prefix commands with v2 for the separate method/receipt. Existing unprefixed commands and launcher remain v1. New run-approved-v2-campaign.ps1 uses v2 explicitly and refuses until fresh campaign authorization is recorded; approval of method integration is not a measurement retry.119 harness and135 numerical regressions pass. Public/hosted APIs still reject empirical distributions.

## 2026-11-29 execution authorization checkpoint

Owner has now authorized one fresh v2 registered attempt. approval.v2.json records this separately; no measurement retry is automatic. Authorization is unused while resource preflight refuses (latest available801.61MiB). After closing Codex, use run-approved-v2-campaign.ps1, not the old v1 launcher.119 tooling checks pass after isolating deferral fixtures from live receipts. No new campaign registered as of this checkpoint.
