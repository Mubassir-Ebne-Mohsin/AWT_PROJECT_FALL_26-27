# V21 controlled-extension acceptance (`INV-01`) one-attempt receipt activated

2026-12-13, Asia/Dhaka. Owner explicitly authorized activation of the reviewed V21 controlled-extension acceptance receipt/registration and one 14-cell standalone physical campaign (`INV-01`). **Receipt ACTIVE; one attempt UNUSED; standalone physical campaign pending.** Stage 8 COMPLETE (`productionCalibrated: false`); M4 ACTIVE; Stage 9 INCOMPLETE.

- **Packet:** `abe8ae5b105c23a675498bf8e8dd79bd9dadcb2cc20ff8c56176f3441f52258f`
- **Activation plan:** `d0282c253c8df4f01def6af1fafe36cb17b02aaf6a5196728ebe7c54434761b6`
- **Inactive receipt (preserved byte-for-byte):** `58d66da4e7bea913e365bb8987821698dc6130179c768372b0686134b82d957b`
- **Active receipt (`approval.active.json`):** `7c0a4984589f50dbf830381fd5d5ea6ef90030a78f9bd39ee8cd329399b1df6a`
- **Run ID:** `s9-m4-controlled-acceptance-v21-20261213-run1`
- **Verified offline before handoff:** All `49` pins, `26`-module parent closure, `20`-module child closure (`19` deps `<= 32`, `childEngineIndependent: true`), and frozen Stage 8 protocol (`1baef714...`) verify. Private permit loaded via `loadAcceptancePermitV21` without consumption. `manual-invocation.json`, run directory, and attempt ledger remain absent (`0` attempts consumed, `0` measure invocations). Default review-only PowerShell path re-verified cleanly. Audit: `docs/audit/s9-m4-controlled-acceptance-20261213/activation-verification.json`.

## Owner Standalone Execution Command (`INV-01`, Run Once)

Close Antigravity/Codex, browsers, Docker, and unused apps, keep the laptop connected to AC power and otherwise idle (`>= 2,048 MiB` available RAM). Run **once** in a standalone Windows PowerShell window:

```powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
& '.\docs\audit\s9-m4-controlled-acceptance-20261213\Run-ControlledAcceptance.ps1' -Execute
```

Expected duration: **~5.5–8 minutes** (`14` serial cells: `7` controlled families × `2` fresh-seed repetitions, hard campaign cutoff `480,000 ms`).

## Rules & Failure Handling

- The unchanged `>= 2,048 MiB` RAM / `>= 4` CPU advisory checks run 3× before creating the exclusive `manual-invocation.json` marker.
- Once `--measure` begins, the single authorized attempt is consumed before embedded host checks (including if an embedded check fails).
- No native rebuild, automatic retry, gate relaxation, resumption, evidence splicing, or production-calibration claim is authorized.
- Do not edit repository files during collection. Preserve all output under `docs/audit/s9-m4-controlled-acceptance-20261213/s9-m4-controlled-acceptance-v21-20261213-run1/` on either pass or failure and return for offline saved-evidence review.
- Passing `INV-01` closes `M4-G1` (controlled-extension numerical acceptance) with `productionCalibrated: false`; M4 real-backend workflows (`M4-G2`) and M5–M7 remain open until separately verified.

No host sampling, native execution, physical run, source/threshold/OS change, commit, or push occurred in this activation task. Claim released.
