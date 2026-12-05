# Region Lab v3 measured-attempt readiness

**Current status — 2026-11-29:** Exact v4 engineering approved and verified with244 tooling checks. Bounded transport, fitting/campaign/analysis/CLI integration and deferred launcher are implemented; measurements remain deferred and no v4 run exists. See [v4 integration evidence](REGION-LAB-V4-INTEGRATION.md). Earlier proposal-only and v3 execution statements below are historical.

**Transport repair update — 2026-11-29:** Idle keep-alive mismatch repaired and207 tooling tests pass. No measured repeat ran. Deadline-aborted socket churn remains a readiness risk; do not use the consumed authorization for another campaign. See [transport repair and candidate source version](REGION-LAB-TRANSPORT-REPAIR.md).

**Attempt consumed — 2026-11-29:** The standalone run stopped at pilot2 with TCP endpoint exhaustion. Do not rerun the launcher from the historical instructions below. See [pilot diagnosis](REGION-LAB-V3-PILOT-DIAGNOSIS.md). Transport repair, verification and a fresh authorization are required first. No fitting or acceptance results were produced.

2026-11-29: the owner authorized one fresh measured attempt by replying Proceed after integration completion and the stated measured-campaign next step. approval.v3.json records this authorization. It is unused: no v3 registration, pilot, fitting, heldout, saturation measurement or owned PostgreSQL was started.

The exact corrected protocol remains a6faddb9cf4fce7962e6952b64d53091d5f26221b000ed3d7d54db8cc8902eb9. No accuracy/resource rules changed. The earlier deferred receipt is retained at docs/audit/region-lab-calibration-2026-11-28/v3-integration-approval-deferred.json. Its hash matches the approval hash in the preceding v3-integration-checks.json snapshot; that snapshot predates the current authorization. Do not treat this intentional receipt transition as a protocol/source change or rewrite earlier evidence.

## Preflight result

The authorized check observed630MiB available RAM,12 logical CPUs and AC connected. It refused because at least2048MiB is required. During collection at least1536MiB is required, and before each cell2048MiB is checked again. There was no build, run registration or service startup from this check. No automatic retry or resource-polling loop is running. A restart or closing Codex may free memory but does not guarantee the per-cell requirements.

## Standalone execution

With the laptop plugged in and otherwise quiet, close Codex and unused applications, then run this once in a normal PowerShell window:

```powershell
& 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\calibration\region-lab\run-approved-v3-campaign.ps1'
```

The launcher checks authorization, exact protocol digest and resources before building. It builds before source freeze and checks again afterward; fresh resources/power are also checked before PostgreSQL and every cell. It selects a fresh run ID, runs8 pilots, fixed60s cooldown,8 fits and96 derived validation cells when each required gate completes. Allow roughly an hour plus startup/build/analysis. Keep the machine idle and do not edit project sources. Do not relaunch or resume after a registration or failed measured cell without reviewing retained evidence and obtaining authorization for another attempt.

For a check without build or campaign:

```powershell
& 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\calibration\region-lab\run-approved-v3-campaign.ps1' -PreflightOnly
```

A preflight-only resource refusal creates no campaign and does not consume the authorization. Once a fresh campaign is registered/started, this authorization is for that attempt only. The receipt count is an audit record, not an automatic retry permission. The launcher never retries automatically.

## Verification after authorization

Tests created during this integration originally pinned the current receipt to deferred. They now explicitly supply a deferred fixture to the real runner, retain an independent zero-memory guard, and assert refusal/no run directory. This prevents a future test run from launching traffic when the owner receipt is authorized. The methodology test accepts either legitimate receipt state; the independent deferral gate test still proves deferral cannot be overridden by RAM. All28 affected tests pass (v3-authorized-fixtures-tests.log). Numerical engine, campaign implementation and approved protocol were not changed; the preceding204 tooling and135 numerical tests remain recorded as the integration snapshot.

Evidence: v3-execution-authorization.json and v3-authorized-preflight.json under docs/audit/region-lab-calibration-2026-11-28/. Stage8 acceptance remains incomplete. No production calibration, deployment, commit or push is claimed.
