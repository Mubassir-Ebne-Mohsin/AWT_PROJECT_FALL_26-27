# Codex Part A v3 physical-result review

2026-12-03 (Asia/Dhaka). **Attempt CONSUMED; result INVALID_OR_INCOMPLETE_DIAGNOSTIC. S8-M1 remains ACTIVE.** User's standalone PowerShell run started 00:25:14 and finished 00:25:42 local time. This review only reads saved output; it did not execute another diagnostic or change runtime sources, binaries, receipts, markers, thresholds or prior evidence.

## Verified observed result

Four saved artifact hashes match codex-artifact-manifest.json. Active receipt hash matches 6e12c4d360117e3af314931504f9cd4f7d13d47bb0c8c20047898eeff4614efe. Accepted packet 0b9815a8... and inventory 7032d91e... are reported in the artifacts; all 36 live source pins and both frozen binaries rechecked unchanged.

| Observation | Result |
|---|---|
| Preflight available RAM | 2250.8984375 MiB, 12 CPUs |
| Valid real-query samples | 28 (indices 0–27) |
| Completed records | 29, including pre-launch host-rejected record 28 |
| Launch RPCs | 28; no query launched for record 28 |
| Last valid record RAM | 1536.625 MiB at index 27 |
| Host-stop RAM | 1459.19921875 MiB at index 28, below unchanged 1536 MiB in-run gate |
| Saved abort reason | HOST_OR_POWER_GATE_FAILED:memory,power |
| Cleanup | Complete; no timeout, zero unresolved containers |
| Broker shutdown | Exit 0; inBudgetVerified and allVerifiedEmpty true |
| Forced escalations | 0 |
| Capture budget exceeded | false |
| Runtime exception | null |

RAM fell by about 792 MiB between preflight and the stopped record. The saved evidence does not identify which host process consumed or reclaimed memory; no attribution to a particular application is justified.

## Meaning of the power and missing-identity flags

This is not proof the laptop was unplugged. All 28 launched queries reported AC Online; observer powerViolations is empty. In timing-r2-host-sampler.mjs, lines 715–720, memory/CPU failures are recorded before the helper launch; the launch branch runs only when no such failure exists. Record 28 has queryLaunchRequestedAt null, acPower null and no owned scope. Thus this record contains no fresh power measurement. The final resource check (around lines 908–917) also reports power for this unmeasured state; preserve that raw reason without claiming observed AC loss.

The conservative classifier reports MISSING_SAMPLE_IDENTITY:sample28 and UNOBSERVED_CLEANUP_SEQUENCE:sample28 because no query/cleanup handle exists for that pre-launch host-rejected record. Those fields are absent because the host gate prevented launch; they do not establish lost ownership or a leaked child. Session cleanup and broker shutdown prove zero unresolved ownership. No implementation/classification change is made by this review.

## What this does and does not establish

The original OWNED_QUERY_TERMINATED failure did not recur in the 28 launched samples; all initial verify records observed were affirmative and no forced terminate occurred. A host-stopped partial run cannot establish the original physical cause, prove spontaneous drain or close M1. No Part B drain, rebuild, phases 2/3 or simulator accuracy acceptance ran. Latest full reported accuracy remains 29 passed, 9 failed, 4 inconclusive of 42; Stage 8 incomplete.

The one-shot execution marker exists, so the authorization is consumed regardless of invalid/incomplete outcome. Never rerun this launcher/receipt, delete the marker or overwrite saved artifacts. Next work is source-only planning for a resource-stable diagnostic environment or further bounded observation. Any new physical attempt requires a separately scoped, reviewed and owner-authorized run; no automatic retry is authorized. Resource eligibility must hold during the session as well as at launch, with unchanged thresholds.

Evidence: docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-run-20261202; independent verification summary docs/audit/region-lab-calibration-2026-11-28/codex-part-a-v3-physical-review-20261203/verified-result.json. Shared milestone/status updated; review docs uncommitted, claim released. M1 ACTIVE; M2–M4 WAITING.
