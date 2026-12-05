# Run2 standalone PowerShell launcher — ready for exact owner approval

2026-12-03 (Asia/Dhaka). Owner resumed preparation with "Proceed" after asking whether Codex can be closed. Standalone preparation and source-only verification complete. **NOT execution-authorized; new active receipt absent.** Consumed prior attempt stays untouched. This is a supplement to the unchanged fresh proposal, not a change to its source closure or numerical gates.

## Exact identities

Packet: calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a-v3-run2.proposed.json; SHA256 307193ef99b388708b6da59b7545986410f3a462ae0b6ae5ff14f99f49e7e6f7.

Source inventory:7032d91ea5a02c4142cac2e66a981aede0fda4776ad6e617cfb95850c8df5234.

- calibration/region-lab/run-authorized-diag-part-a-v3-run2.mjs: 4a21d44f1e6fb36ebc7f8c3ff9d4bd75009320e99408bd2857f2c99d6939d359
- calibration/region-lab/run-authorized-diag-part-a-v3-run2.ps1: 6933d3e69dbac0567858d3e992498437b02c63bf11ff622c2e4933062c553cb8

Expected future activated receipt: calibration/region-lab/approval.timing-feasibility-r2-v7-diag-part-a-run2.json; exact bytes SHA256 f64eda7db422407a6a5609ebf84fd3368fcc654790f1948622898f05741e0623.

Inactive draft: docs/audit/region-lab-calibration-2026-11-28/part-a-v3-run2-launcher-20261203/receipt.inactive.proposed.json,diagnosticExecutionAuthorized false,attemptsAuthorized0. On separate exact owner approval,verify all packet,script,source,binary and8 prior-evidence pins and absent fresh output/marker. Changing only the draft's diagnosticExecutionAuthorized to true and attemptsAuthorized to1 and serializing with two-space indentation plus final LF yields the expected active-receipt SHA; create active path exclusively with wx. Never modify/delete the old receipt or marker. No activation occurs from this document or preparation instruction.

## Validation completed

Node syntax and PowerShell parser pass. Both Node and actual PowerShell -VerifyOnly paths check36 source pins,2 frozen binaries,8 consumed prior evidence pins and full import closure. Actual Node --run entry with no receipt refuses RUN2_OWNER_AUTHORIZATION_REQUIRED before native execution or marker writes. Four isolated in-memory changed-input probes reject source tampering,prior-evidence tampering,existing output andwrong receipt bytes via assertions,without timeouts or on-disk source/receipt writes. Saved audit/scripts:docs/audit/region-lab-calibration-2026-11-28/part-a-v3-run2-launcher-20261203. These author-side launcher checks supplement the10 existing proposal negative checks; they are not independent physical acceptance or a new source-correction approval.

The runner hashes source files BEFORE dynamically importing the existing diagnostic runtime. PowerShell checks the new runner hash. Runtime same,unchanged host limits:2048MiB before start,1536MiB during,>=4 CPUs,AC Online,up to30 anchored one-second Phase1 samples,60s watchdog,5000ms sample/cleanup bounds,1MiB capture. No compiler/rebuild,retry,PartB drain,Phase2/3,StageC,gate change or old-marker reset. The3072MiB headroom recommendation remains advisory. Default run performs resource checks in PowerShell and again in Node; the diagnostic retains its own checks. No apps/services are stopped. A low-RAM/AC block before the marker consumes no physical attempt; once marked,do not rerun even if incomplete. Node wrapper and runtime share one process for the physical diagnostic.

## Exact approval required

The existing run2 packet explicitly requires separate owner execution approval and the previous approval was consumed. Suggested statement:

> Approve activation of the exact run2 receipt and exactly one Phase-1 diagnostic using packet 307193ef99b388708b6da59b7545986410f3a462ae0b6ae5ff14f99f49e7e6f7 and the prepared run2 PowerShell launcher,only when the unchanged host requirements pass. No automatic retry or rebuild.

After that approval has been recorded and the receipt activated,you can close Codex/ChatGPT/Antigravity and unused apps,keep AC connected,and run from any PowerShell folder:

    & 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\calibration\region-lab\run-authorized-diag-part-a-v3-run2.ps1'

Before approval,use only -VerifyOnly or -CheckOnly for read-only checks; default cannot start without the exact live receipt. Do not change execution policy or disable security if PowerShell blocks the script;return its exact message. Save output and reopen Codex AFTER completion. No Codex session or app server is needed during execution. New output:docs/audit/region-lab-calibration-2026-11-28/part-a-v3-run2-physical-20261203; four diagnostic artifacts and added byte-hash manifest. Exit0 can be an inconclusive diagnostic classification,not Stage8 pass.

Current S8-M1 ACTIVE;M2–M4 waiting. Stage8 incomplete;latest full accuracy29passed/9failed/4inconclusive of42 unchanged. Prepared launchers,proposal,evidence anddocs remain uncommitted. No physical/native run or active receipt created by this preparation. Claim released.
