# Codex Part A v3 run2 saved-result review

2026-12-03 (Asia/Dhaka). **Operationally valid diagnostic:30/30 clean samples; INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES for the original cause. Attempt CONSUMED; S8-M1 stays ACTIVE.** This review read the standalone PowerShell evidence only; it did not start another native run or modify sources,binaries,receipts,markers or thresholds.

## Observations and verification

| Item | Result |
|---|---|
| Local run interval | 2026-12-03 00:57:31 to00:58:00 (Asia/Dhaka) |
| Packet | 307193ef99b388708b6da59b7545986410f3a462ae0b6ae5ff14f99f49e7e6f7 |
| Receipt | f64eda7db422407a6a5609ebf84fd3368fcc654790f1948622898f05741e0623 |
| Saved artifact hashes | All4 match wrapper manifest |
| Current frozen files |36 runtime source pins,2 binaries and8 prior consumed evidence pins match |
| Preflight RAM |2598.3046875MiB;12 logical CPUs |
| Minimum sampled available RAM |2334.2265625MiB |
| Last sampled available RAM |2475.89453125MiB |
| Samples/launches |30 valid records,30 real query launches |
| Power |All30 AC Online;no violations |
| Initial verify |All30 affirmative;0 forced escalations |
| Abort/runtime error |None |
| Capture budget exceeded |false |
| Cleanup |Complete,not timed out,zero unresolved containers |
| Broker shutdown |Exit0,inBudgetVerified true,allVerifiedEmpty true,no protocol fault |

The RAM gate that stopped the first diagnostic did not block this session. This is evidence of sufficient resources for this particular run,not a guarantee for future sessions or proof of which app caused prior memory pressure.

## Interpretation and next work

The original V7 OWNED_QUERY_TERMINATED failure did not recur. The unchanged approved classifier correctly returns INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES. These clean queries do not reveal the original failing initial-verify snapshot; they cannot establish H1/H2/H3,prove spontaneous drain,prove the failure vanished or justify a speculative50ms drain/correction. No numerical accuracy or performance-acceptance gate is passed by diagnostic timing. No phases2/3,full StageB,StageC or simulator acceptance campaign ran.

Keep the clean run as positive diagnostic evidence and preserve earlier invalid/failed runs. The run2 marker exists and its exact one-shot authorization is consumed. Do not rerun the launcher,reset/replace receipt or delete the marker. No further physical observation is authorized by this result review.

Next source-only S8-M1 work: compare saved original-failure RPC/cleanup accounting with both diagnostic sessions and their observation overhead,identify what uncertainty remains and propose a narrowly justified controlled observation/reproduction if needed. Any new physical scope requires its own reviewed exact packet/owner authorization. No source correction is justified merely by this non-recurrence. M1 closes only after its existing diagnosis/correction gates are met; no milestone is silently waived or renumbered.

Raw evidence:docs/audit/region-lab-calibration-2026-11-28/part-a-v3-run2-physical-20261203. Independent artifact/pin-verification summary:docs/audit/region-lab-calibration-2026-11-28/codex-run2-result-review-20261203/verified-result.json. M2–M4 remain WAITING. Full reported simulator accuracy29passed/9failed/4inconclusive of42 unchanged;Stage8 INCOMPLETE. Review/shared docs uncommitted;claim released;no commit/push.
