# Diagnostic2 physical memory capture — evidence review

2026-12-13 (Asia/Dhaka). M4 ACTIVE; Stage9 INCOMPLETE.

## Verdict

COLLECTION_VERIFIED_WITH_RECEIPT_VERIFIER_DEFECT. The separately authorized engineering run completed both probes and cleanup. Independent saved-evidence review verified261 manifest entries (152outer/109inner),364 frozen packet pins,2raw native case replays,41external observations,360local samples and41joined AC-power proofs. The original shipped saved-run verifier returns MEMORY_RUN_LINEAGE and must be corrected separately; it is not reported passing.

## Results

| Metric | Verified observation |
| --- | --- |
| Lowest available physical RAM, local100ms guard | 2371.5MiB |
| Lowest external-observer available RAM | 2372MiB |
| Margin above existing2048MiB qualification gate during these probes | 323.5MiB at lowest local sample |
| Margin above1536MiB engineering stop | 835.5MiB at lowest local sample |
| Parent maximum local RSS | 159.5859375MiB |
| Parent lifetime peak working set reported by observer | 159.91796875MiB |
| Observer maximum sampled working set | 122.1328125MiB |
| Observer lifetime peak working set | 147.859375MiB |
| Healthy root lifetime peak working set | 138.07421875MiB |
| HTTP root lifetime peak working set | 138.21875MiB |
| HTTP shim lifetime peak working set | 30.796875MiB |
| Sampled CPU maximum | 18% |
| Sampled page-input/page-output maxima | 263/s and0/s |
| HTTP workload | 2000requests at100RPS; replay/evaluation failure list empty |
| Dispatch p99 / maximum lag | 0.1397ms /4.6646ms |
| Response p50 | 0.2516ms |
| Cleanup | Both native Job/stream/terminal closures verified |

Parent baseline external minimum2491.375MiB; healthy running2457.6484375MiB; HTTP startup2372MiB; HTTP running2419.9765625MiB; final HTTP recovery2445.72265625MiB. Phase-before/phase-after brackets are saved, and a query can span a phase change. These sampled host readings include background/observer costs, not causal per-workload allocations. Do not sum working-set or lifetime peaks as unique physical memory.

## Receipt-serialization finding

Collector writes parsed receipt data through compact JSON serialization to the run receipt.json, while registration/attempt correctly retain the original activated receipt byte hash. Original pretty receipt SHA256 is8f309724932dd4d032207119389cf20ce90de07af3fdff382abbfebbcf0429e4; compact saved-copy hash is11c964fe77121642610d3741cd00efc7a9a00137b7dadc1f4a7f20f321527ba1. Original verifyMemoryRun hashes the saved compact copy and compares it with the original pretty hash, producing MEMORY_RUN_LINEAGE despite identical parsed receipt objects.

Independent review did not ignore receipt lineage: it verified the exact originally activated receipt against the activation hash inventory, compared parsed saved/original receipt objects, checked original receipt SHA in registration and attempt, validated scope/run/rules/owner approval, checked both manifests and recomputed case/observer/summary evidence. Thus the formatting defect is isolated with reproducible saved bytes, while the official verifier remains failing. No original source or artifact was modified.

The initial read-only CLI printed the lineage failure; its tool session and a separate verbose read session did not finish promptly, so those two review sessions were interrupted. No diagnostic/native workload was started by those commands. The dedicated independent audit completed successfully.

## What this establishes and what it does not

This is the first completed engineering startup/load memory capture for the selected parent/healthy/HTTP probes. It shows these probes ran under the recorded standalone host conditions while remaining above the existing2048MiB gate. It supports reassessing runtime qualification under comparable conditions; it does not justify lowering that gate or prove the larger14-cell qualification campaign, heavier cases or future host state. Whole-Job memory peak remains unknown; unobserved descendants/between-sample changes are not filled with zeros. No fitting/numerical acceptance/Stage9 closure follows.

Attempt2 is consumed. Preserve it and diagnostic1. No physical rerun is needed to correct and regression-test the saved-run receipt verifier against this retained evidence. Immediate next source task: additive/offline verifier correction with original-versus-serialized receipt lineage tests and tamper rejection, then re-verify these same artifacts. Preserve all frozen collector/runtime bytes and prior failures; do not weaken receipt checks or silently declare official --verify-run passing. After verification correction, reassess the broader runtime qualification registration with unchanged gates and explicit separate authorization if a new physical experiment is warranted.

## Evidence and handoff

Audit: docs/audit/s9-m4-memory1-screen2-result-20261213/review-evidence.mjs, independent-review.json, review.log and artifact-inventory.json. Original run: docs/audit/s9-m4-memory1-screen2-20261213/memory1-20261213-diagnostic2.

No new physical execution, receipt activation, runtime source/test change, rebuild, OS/app/service change, commit or push during review. Shared docs and audit remain uncommitted. Claim released.
