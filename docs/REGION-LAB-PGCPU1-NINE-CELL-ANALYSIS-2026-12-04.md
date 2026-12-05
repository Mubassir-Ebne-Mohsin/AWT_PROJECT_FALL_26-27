# PG-CPU1 nine-cell qualification analysis — 2026-12-04

Implemented and independently accepted SOURCE-ONLY. M4 ACTIVE; Stage8 INCOMPLETE. Historical measured accuracy remains29passed/9failed/4inconclusive. No physical campaign, native executable, real worker, PostgreSQL/SQL, preflight, activation, fitting or compilation occurred. No commit/push.

## Exact comparisons

The byte-pinned method retains nine cells in its fixed order:8/64/256RPS with82009,82037,82073seeds. Each repetition compares64 and256 against8, separately for pooled/c0/c1, queryElapsed/leaseLower/leaseUpper, mean/p95:3*2*3*3*2=108 positions. No averaging across loads, clients, metrics or repetitions. Inclusive tolerances remain mean max(0.5ms,5%*abs(baseline)) and p95 max(1ms,10%*abs(baseline)). Every missing position remains an explicit unavailable row with pass:null.

Dependence follows the pinned method's prior queryElapsed screen: pooled chronological shared-worker reserveBeginMs (requestId breaks exact ties), each client's acquisition sequence, seriallag1 and cross-client indexlags-1/0/+1. Six checks/cell,54total. Serial pair minima399pooled/199perclient derive from400/200span minima; each crosslag requires200pairs. Exactly200spans/client alone cannot supply201-index lag coverage. Constant variance is explicit constant status, not proof of independence. Absolute correlation greater than0.2 flags unsupported.

## Evidence and decisions

The top-level read-only analyzer requires external exact manifest hash, pinned method bytes, exact cell order and root plans, artifact/registration byte hashes and one registered source-manifest identity. It replays saved setup order, backendPIDs, checksums, wire request/reply hashes, local clock identities, sample/resource coverage, native helper evidence and typed cleanup ownership. Setup must finish before exposure; helper/end/cleanup proof timestamps must precede the claimed cleanup completion. Warmup rows stay in raw evidence; statistics use only registered measured roots, including completed SQL work whose client timed out. No cross-domain time subtraction.

Decision precedence: invalid/missing required evidence means inconclusive; all valid with any failed screen means candidate_unsupported; all valid/screens passed means candidate_for_fresh_fitting_only. The last status never grants fitting permission. acceptance/canFit/physicalEvidenceAccepted/productionCalibrated/stage8Complete remain false. A method/hash/missing manifest refusal still produces nine invalid summaries and108unavailable positions. Cells recorded after an invalid predecessor retain their evidence and receive an explicit protocol violation. The analyzer never collects or retries anything.

Computable diagnostics survive operational failure: the fallback requires a complete, internally joined numeric population and never silently drops malformed/missing spans. It does not repair cleanup/resource/clock/SQL evidence. Invalid-cell statistics, comparisons and failed flags remain diagnostic-only with evidenceValid:false; they cannot turn the classification into a pass. Unreliable or unavailable numeric populations remain unavailable.

These are descriptive internal saved-evidence consistency checks. Hashes do not prove authorship or physical observation. External execution authorization, source/runtime/exposure provenance and final evidence acceptance remain separate.

## Files and read-only CLI

- calibration/region-lab/lib/pgcpu1-nine-cell-analysis-v1.mjs: matrix/dependence and campaign orchestration.
- calibration/region-lab/lib/pgcpu1-saved-cell-verifier-v1.mjs: raw SQL/setup/wire/helper/cleanup replay.
- calibration/region-lab/lib/pgcpu1-diagnostic-spans-v1.mjs: complete provisional numeric diagnostics.
- calibration/region-lab/lib/pgcpu1-analysis-files-v1.mjs: canonical environment-path/size guard.
- calibration/region-lab/pgcpu1-nine-cell-analysis-cli-v1.mjs: --analyze-saved only; external manifest path/hash required.
- calibration/region-lab/test/pgcpu1-nine-cell-v1.test.mjs and pgcpu1-nine-fixture-v1.mjs.

The CLI resolves evidence under the manifest directory, checks canonical containment and names, forbids environment-file aliases before stat/content reads, enforces byte caps, and writes JSON to stdout. It has no measure/preflight/activate/fit command. Exit0 means descriptive candidate only; other classifications exit2. There is no physical input dataset from this increment.

Engineering byte bounds are manifest1MiB, artifact128MiB, registration8MiB, aggregate1GiB. A future exact physical package must pin these along with the implementation and data format; this document grants no execution authorization.

## Validation and review

21focused/278combined tests passed;17actual-source mutations detected;7syntax checks pass.115snapshotpins and official64R3pins unchanged. The full labelled fabricated engineering fixture covers68431offeredroots/58691measuredspans,108comparisons and54dependence checks. It is fabricated from an injected-fake collector shape; it is not a physical SQL run or calibration result.

Independent reviewer Kuhn found three analysis P2issues (failure retention, setup timing, cleanup completion) and a CLI environment-alias P2. All four were corrected with exact regressions. Tamper tests recompute matching hashes so semantic checks are actually reached. Kuhn independently ran20analysis tests,8probes and2finalCLI/reader tests, accepting source-only with0remainingP1/P2. No existing tests or frozen sources were edited. Review and fault logs: docs/audit/region-lab-calibration-2026-11-28/pgcpu1-nine-analysis-20261204.

## Next

Complete the historical exposure/collision audit, then scheduler/runtime closure qualification. Freeze/review a replacement exact qualification package before requesting owner authorization. Actual qualification, separately authorized fresh fitting/held-out accuracy acceptance and independent Stage8closure remain pending. All work is uncommitted.
