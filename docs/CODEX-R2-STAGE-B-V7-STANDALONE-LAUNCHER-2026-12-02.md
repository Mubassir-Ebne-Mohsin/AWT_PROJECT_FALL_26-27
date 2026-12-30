# Standalone authorized Stage B V7 launcher

2026-12-02. Owner asked Codex to proceed with the exact V7 build/freeze + Phases1-3 validation. A second owner-directed host observation at15:05:55UTC (21:05 Asia/Dhaka) found868.70MiB RAM, below2048MiB; AC Online/12 CPUs passed. No run/activation occurred. To allow closing Codex and other heavy apps, prepared a standalone local PowerShell/Node execution wrapper. Antigravity retains engine implementation ownership; no pinned engine/native source changed.

## Run after closing heavy apps

Save work. Keep the laptop plugged in. Open PowerShell, copy the command, close Codex/Antigravity/unused browsers and editors, then execute:

    & 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\calibration\region-lab\run-authorized-stage-b-v7.ps1'

The command works from any folder. Leave project files unchanged while it runs. Wait for completion; do not start another copy or rerun a started build. No execution-policy bypass is required or supplied. If PowerShell or another system control blocks it, retain the error and return it for review instead of disabling the control.

## Guarded scope

Exact packet e0818ca60e7b415c9e7b75f38178bb26c4280d7b5e0216fbed4136627ce2661b and33-file inventory65c1d1f32c837788f102d6c67513a11e2af61c18134cb1640a241e5fc4e47509; compiler hash eca02e6b...; unchanged host/latency/cleanup/count gates. Wrapper verifies source closure, compiler signature/hash, recent AC Online, RAM>=2048MiB and CPU>=4. It never closes owner apps/services or lowers gates. Standalone wrapper files are outside the reviewed33-file engine closure and do not alter it; their exact hashes are recorded in launcher-preparation-verification.json.

On a passed preflight, exclusively records one execution-start marker, archives the unchanged deferred receipt and activates Stage B only (Stage C physical measurement false, measurementExecution deferred, attemptsAuthorized0 for Stage C, R2 consumption ledger remains absent). Runs the exact existing CLI once with192MiB Node old-space and scrubbed child environment. Logs stdout/stderr, native summary, compiler provenance/frozen hashes and exit status. No retries, source edits or rebuilds. Once receipt is activated or target/run outputs exist, launcher refuses another activation/build; failures require evidence review. A prerequisite-only block leaves receipt untouched and execution unstarted.

No .env values are read/printed/copied. No synthetic fallback, compiler replacement, dependencies, native source edits, threshold changes, commit or push. Wrapper exit success requires CLI exit0, summary decision.passed true and absent R2 ledger; it never declares Stage8 complete.

## Verification and saved evidence

Node syntax and PowerShell AST parse passed. Installed PowerShell -VerifyOnly passed exact packet/33-pin inventory/CLI verifier/receipt/compiler checks without activation or compilation. Unsupported arguments rejected without native work. Deferred receipt independently rechecked unchanged9debada6...; no build/native attempt consumed.

Wrapper files:
- calibration/region-lab/run-authorized-stage-b-v7.ps1
- calibration/region-lab/run-authorized-stage-b-v7.mjs

Control evidence/logs: docs/audit/stage8-antigravity-takeover/codex-stage-b-v7-standalone-20261202/ (execution-result.json appears only after an actual CLI run).
Reviewed native output: docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-run-20261202/.

After execution, return the final PowerShell output or request Codex to review the saved files. Stage B native evidence must be reviewed; Stage C remains unauthorized. Current Stage8 remains incomplete; historical29passed/9failed/4inconclusive of42 unchanged. New launcher/evidence/docs uncommitted; execution-preparation claim released. No actual compilation/native run performed during preparation.
