# Region Lab v4 run readiness — 2026-11-29

**Attempt consumed — 2026-11-29:** The v4 campaign completed all112 cells with valid collections but overall FAIL (29 pass/9 fail/4 inconclusive individual heldout comparisons). Do not rerun the historical launcher instructions below. See [measured result](REGION-LAB-V4-RESULT.md). Stage8 accuracy acceptance remains incomplete; diagnosis and fresh authorization are required before another attempt.

The owner authorized one fresh v4 measured attempt by replying lets proceed after the explicit remaining Stage8 task list. approval.v4.json now says measurementExecution=explicitly_authorized. Authorization is unused: no v4 run registration, build, PostgreSQL, pilot/fitting/validation traffic has started.

Exact approved protocol SHA256:7b2a97f7cac4e3ec62cd6eb24cee2a4037825e99d0b4218c7235d333659f3694. Numeric rules/resources remain unchanged. Earlier v3 authorization was consumed and is unrelated to this new v4 permission.

## Current preflight

Available RAM521MiB (launcher518MiB), required2048MiB. AC connected and12 CPUs. Standalone -PreflightOnly exited2 on memory alone. No automatic retry or favorable-resource polling is running. Do not lower the memory requirement. Every cell also checks2048MiB before execution and1536MiB during collection; sufficient startup RAM does not guarantee a completed campaign.

## Run once from standalone PowerShell

Close Codex and unused apps as needed, keep the laptop plugged in and otherwise idle, then run:

```powershell
& 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\calibration\region-lab\run-approved-v4-campaign.ps1'
```

Use the v4 launcher only. It checks exact digest, execution receipt and resources before build; checks again after build and before PostgreSQL/every cell. It chooses a fresh run ID, then pilots8, fixed60s cooldown, fresh fits8 and derived validation96 if each required gate completes. Allow roughly an hour plus build/startup/analysis. Do not edit project source files during execution.

For a check without building or traffic:

```powershell
& 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\calibration\region-lab\run-approved-v4-campaign.ps1' -PreflightOnly
```

A preflight refusal creates no registered attempt and does not consume authorization. Once registered/started, this authorization covers that single attempt. Do not restart, resume or rerun after an invalid/failed result without reviewing retained evidence and obtaining authorization for another attempt. The launcher itself does not retry automatically. Keep its output and reported evidence directory.

## Receipt and verification history

The prior deferred receipt is preserved at docs/audit/region-lab-calibration-2026-11-28/v4-engineering-approval-deferred.json. Its hash matches v4-integration-checks.json's approval snapshot. That old snapshot correctly predates this new authorization; it is not retroactively rewritten.

The campaign test originally assumed the owner receipt was always deferred. It now supplies a deferred fixture to the real runner and an independent zero-memory guard; all11 affected tests pass. This preserves refusal/no-side-effect coverage while preventing tests from launching an authorized campaign. Production collector, campaign implementation, numerical sources and approved protocol were not changed. Prior244 engineering tests remain recorded as the preceding integration snapshot; there is no measured acceptance claim.

Evidence: v4-execution-authorization.json, v4-authorized-preflight.json, v4-authorized-launcher-preflight.log and v4-authorized-fixture-tests.log under docs/audit/region-lab-calibration-2026-11-28/. Stage8 remains incomplete until measured evidence and every required gate are reviewed. No commit/push or deployment performed.
