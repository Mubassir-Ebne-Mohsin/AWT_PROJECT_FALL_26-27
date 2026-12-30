# Authorized Part A v3 PowerShell diagnostic

2026-12-03 (Asia/Dhaka). Owner explicitly approved receipt activation and exactly ONE accepted-v3 Phase-1-only diagnostic when host requirements pass. Approval is recorded; do not ask again for this exact unused attempt. Activated receipt: calibration/region-lab/approval.timing-feasibility-r2-v7-diag-part-a.json; SHA256 6e12c4d360117e3af314931504f9cd4f7d13d47bb0c8c20047898eeff4614efe. Packet 0b9815a8bf457a52f51034ef95d0e0323668b49c801501be7e5f3e334c6ca11a; inventory 7032d91ea5a02c4142cac2e66a981aede0fda4776ad6e617cfb95850c8df5234. Full diagnostic is not started by preparing the launcher. Historical V7 attempt stays consumed and untouched.

## Run from a clean PowerShell terminal

Keep AC power connected. Close Codex, Antigravity and unused browser windows yourself if needed to meet the existing 2048 MiB gate. No app/service is terminated by these scripts. From any folder:

    & 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\calibration\region-lab\run-authorized-diag-part-a-v3.ps1'

Optional non-consuming eligibility check: use the same command followed by -CheckOnly. Optional pins-only verification: -VerifyOnly. No execution-policy changes required by this procedure; if PowerShell blocks the file, return the exact message to Codex.

Launcher verifies its Node runner hash, exact activated receipt hash, accepted packet hash, all 36 source pins, both frozen binaries, preserved V7 records, absent R2 ledger and unused diagnostic output/marker. It refuses low RAM/CPU before invoking the diagnostic. PowerShell additionally requires AC Online; the unchanged native diagnostic still performs its own host/power/cleanup checks. Checks introduce no lower thresholds, retries, compiler/build, new grace interval or extra diagnostic sessions.

Default run invokes the reviewed CLI once in the same Node process after eligibility checks; no duplicate parent/child Node runtime is kept for the diagnostic. Limits stay: at most 30 anchored one-second Phase-1 samples; 60 s phase watchdog; 5000 ms sample/cleanup limits; 1 MiB capture; 2048 MiB preflight/1536 MiB during execution; >=4 logical CPUs; strict AC Online. Frozen binaries are reused. No Phase 2/3, full Stage B validation, Stage C measurement, Part B drain, or automatic retry.

If blocked before the diagnostic marker is written, the diagnostic attempt remains unused. Once diagnostic-execution-started.json exists, never rerun automatically or delete/reset it, including when host conditions deteriorate immediately after the wrapper check. Returning exit 0 may mean a diagnostic classification, NOT Stage 8 acceptance. Return output/evidence for diagnosis before any fix.

## Evidence and state

Output directory retained exactly as reviewed: docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-run-20261202. Expected four diagnostic artifacts plus an additive codex-artifact-manifest.json of saved byte hashes. Wrapper errors also require review; no retry. Authorization record and activated-receipt snapshot: docs/audit/region-lab-calibration-2026-11-28/codex-part-a-v3-authorized-launch-20261203. Active source pins and binaries unchanged, no build/native execution by preparation, no commit/push. S8-M1 ACTIVE; M2-M4 waiting; Stage8 incomplete.
