# LP1 isolated observer — engineering result

2026-12-03 (Asia/Dhaka). **Implemented and tested; independent implementation review PENDING. S8-M1 remains ACTIVE.** Four additive files created under the owner-approved engineering-only scope. No frozen source,test,native binary,receipt or consumed marker changed. No native run,build,model request,commit or push.

## Resulting behavior

The observer copies bounded original inbound/outbound wire bytes and forwards protocol traffic exactly once,without an extra JSON decode before frozen handling. It preserves write receivers,callback arguments,return/backpressure and thrown error identity. It defers extra decoding/correlation until owned cleanup is complete,then validates raw identities and proof ordering before another launch. A safe pre-launch drain also catches late frames received between samples. Capture faults immediately fence future launches without suppressing cleanup verification/termination/shutdown traffic.

The new versioned Phase1 driver retains frozen private helper code verbatim (LF normalized),uses the same sampler/timers and adds an awaited observation boundary. Raw sample timestamps remain unchanged;real observation-end time participates in original fixed-cadence overrun checks. Online baseline andH1/H2/H3/malformed-proof cases produce exactly the same RPCs and base sample/result fields as frozen Phase1 under identical deterministic transport/clocks. This is behavior-equivalence evidence for those fixtures,not real timing equivalence or proof that perturbation is lower.

Missing/malformed/replayed/unbound wire evidence and missing final post-terminate proof invalidate the diagnostic. Power null/Offline stop before another launch;host-rejected-no-query records retain unobserved-power provenance. Captured H1 remains compatible-only;30clean queries stay inconclusive. No proof rule,termination decision,50ms drain,grace interval,retry or numerical threshold changed.

## Files and exact freeze

- calibration/region-lab/lib/timing-r2-low-perturbation-observer.mjs — b2de6af0baad83d8ff24e50eecb9dad6c9b36afd5eb08b2f54d6e9c36da4a415
- calibration/region-lab/lib/timing-r2-low-perturbation-phase1.mjs — f8d26287e21fd29c7dd5962fa053c91eef8761add2e2159ef1548a45bbccc270
- calibration/region-lab/timing-feasibility-r2-low-perturbation-diag.mjs — 7e8e801a3f26585aa816cb2960849f2c11b520f543f23f98ca5b2902fd545d59
- calibration/region-lab/test/timing-r2-low-perturbation-diag.test.mjs — 0a5da40a73547f510ce2440fa34af6dec77fafb135a4dbf3d661d87972f576d4

Engineering manifest:calibration/region-lab/lp1-engineering-source.proposed.json;SHA256 850211877cb43712b9fce2b9f4b582efee1978a7cbaa7c4e75a83f4011da4761. Full40-file inventory:d529a23f6b726a356fdbfd064433d8b475af0446c47fba81336e7cdae2289dbf. All36 historical source pins,2 frozen binaries and17 history files preserved. Local ESM closure:35,zero missing imports. Manifest executable false,nativeExecutionAuthorized false,attemptsAuthorized0,independent review pending. It is not a measurement packet or receipt.

## Verification and retained failures

-4/4 syntax checks.
-14/14 LP01–LP14 test groups,with multiple cases per group;0failures.
-10/10 deliberate source mutations caught by AssertionError/exit1,not timeout:extra hot-path decode,removed launch fence,Unknown-power acceptance,extended cleanup budget,hidden raw Job identity,wrong raw-byte accounting,false pass flag,unbounded metadata,skipped late-frame drain and backdated observation completion.
-Actual CLI source verification accepts40pins;actual --run request refuses LP1_ENGINEERING_ONLY_NO_REGISTERED_PHYSICAL_PACKET with exit2 before native/receipt work.
-Frozen helper-block equality and all before/after source/history hashes checked.

First suite:8pass/6fail because new direct-client fixtures omitted the required synthetic transport factory. After constructor-fixture repair:13pass/1fail because the copied padding fixture inserted whitespace inside identity-token strings;the new fixture was fixed to alter only JSON punctuation outside quoted strings. Additional edge fixtures initially targeted wrong cleanup branches:one removed its Job prematurely and one let the resume deadline expire rather than exercising immediate suspended-resume failure. Their setup was corrected while retaining their assertions. Initial/second test-source snapshots and failure notes are preserved in the audit;no existing frozen tests edited or weakened.

New edge tests exposed a real late-frame launch gap during development;the safe pre-launch drain and regression/mutation now cover it. Further checks require complete raw post-termination evidence,not just final baseline ownership success. These changes are confined to the new observer/tests. The final test andmutation runs match the frozen engineering manifest.

The known historical58/60 full live-tree R2 suite status remains disclosed;the two old live-receipt expectations were not altered or rerun here. Focused14-group LP1 success is not a green full-project suite. Test transports/virtual clocks and disposable in-memory receipts only;no Windows helper process spawned.

## Practical limits and next checkpoint

Physical entry points remain unavailable. The observer is not yet integrated into a reviewed physical matrix and has no approved real-run receipt. Synthetic parsing/equivalence tests do not quantify real observer overhead or identify the historical failure.4MiB serialization overflow produces an explicit invalid result while original raw prefix remains retrievable on the observer;any future artifact writer must persist bounded partial evidence rather than silently dropping it. Future native integration needs its own source freeze/review and authorization;do not reuse old launchers or receipts.

Next:independent narrow implementation review of the four files,40-file manifest,LP01–LP14 fixtures,sensitivity evidence and preservation audit. Review copied driver deltas,late-frame/abort ordering,byte/metadata bounds,raw/baseline proof agreement and shutdown/partial-evidence handling. Resolve any findings before registering a physical experiment. No new milestone or automatic physical attempt is introduced. Original cleanup failure cause remains unresolved.

Contract review:docs/CODEX-LP1-CONTRACT-ENGINEERING-REVIEW-2026-12-03.md. Reproducible verifier,mutation loader/logs,initial snapshots and final audit:docs/audit/region-lab-calibration-2026-11-28/lp1-engineering-20261203/final-engineering-verification.json. Files uncommitted;claim released. M1 ACTIVE,M2–M4 WAITING;latest simulator accuracy29passed/9failed/4inconclusive of42 unchanged;Stage8 incomplete.
