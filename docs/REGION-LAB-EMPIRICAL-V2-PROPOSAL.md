> Subsequent checkpoint: owner approved method integration. Implementation and verification are recorded in REGION-LAB-EMPIRICAL-V2-INTEGRATION.md; fresh measurement authorization remains separate. Proposal bytes below describe the original review scope.

# Region Lab empirical timing proposal v2

Status: concrete proposal and isolated prototype only. Not approved, not integrated, no new campaign. The owner authorized development of this proposal after diagnosis, not retroactive acceptance of failed v1 attempts.

## Exact protocol for review

File: calibration/region-lab/protocol.v2.proposed.json
SHA256: 9167c08da87b48d4d87a223476c579de7ddafaaafa233fe632ca6117124db221
Original v1 protocol and its approval receipt remain unchanged. Original v1 SHA256:26cd4e9bc306e2450415ff4c83670c7c040a9219f55d2d806795946c3e96dbb2. No receipt authorizes v2 yet.

## Rule change

Replace constant/lognormal moment fitting for every mapped stage with equal-weight empirical resampling of all eligible fitting-only processing observations. This is a methodological change, not a fix that makes v1 pass. Tiny and zero observations, multiplicities and long tails remain intact. No flooring, outlier removal, CV clipping, selective fallback, downsampling or held-out refitting. All-zero unresolved stages remain inconclusive. Bounds:200..10000 samples/stage, <=60000ms/sample,32 stages/profile,50000 samples/profile and250000 expanded samples/model input. Excess data invalidates the attempt rather than being silently truncated. Original-order hash and immutable sorted copy preserve lineage and a reproducible sampling order.

All original traffic cells, fitting/held-out separation, repetitions, success limits, phase/saturation criteria, warmup, deadlines and2048/1536MiB memory gates remain unchanged. Uniform marginal resampling permits observed CV above3 and sub-microsecond demand; the former CV/lognormal mean rejection is intentionally superseded, not bypassed. This requires exact approval of this new method.

## Prototype evidence

New lib/empirical-proposal.mjs is isolated: neither fitCell nor the campaign runner nor the production numerical engine imports it. New tests cover lossless tiny/tail/zero observations, sample bounds, invalid/oversized/sparse data, immutability, original-order hash, deterministic sampling, stream validation and replay.101 total correctness/smoke checks pass sequentially with192MiB Node heap; a test-only empirical-floor fault fails and restored suite passes. These tests do not establish calibration accuracy. No old campaign was refitted with the prototype.

## Integration after method approval

1. Extend the private engine's distribution contract and deterministic keyed sampler with a strictly bounded empirical type; keep all existing distribution validation and seeded outputs unchanged. Enforce whole-input budgets, profile limits and stored-result/worker byte limits. Verify zero-time event progress under existing event caps, mutation detection, deterministic replay and unchanged legacy golden outputs.
2. Update engine version/provenance and every schema/codec/worker/private DTO/account/export boundary affected by empirical samples. Prevent accidental expansion of the foundation/public protocol. Determine whether internal-only empirical profiles or public experiment inputs are intended before touching API contracts. No unexplained contract broadening.
3. Implement a distinct v2 fitting path with strict registered-source/root/span lineage and model-domain validation. Keep the v1 method available for truthful historical replay. Existing v1 reports remain inconclusive; source changes cannot rehabilitate them.
4. Register exact v2 approval separately; require explicit fresh-run authorization. Never replace the v1 JSON/receipt, reuse a run ID, mix profiles across versions or automatically retry. Rebuild/verify compiled engine and freeze all v2 sources and profile inputs before a new campaign.
5. Run held-out comparisons only after every required v2 fit is valid and frozen. Preserve all failures, invalid cells and uncertainty. Passing synthetic checks or representability checks cannot close Stage8.

## Limits and open review points

Empirical draws preserve marginal observations, not temporal or cross-stage correlation. They cannot distinguish real intrinsic demand from timer quantization, JIT/GC or scheduler interference, nor predict unseen tails. Sampling zeros needs bounded event progress and can understate sub-resolution work. A source of zero samples does not prove zero physical service cost. These limitations must appear in the report and inform review of measured comparisons. The proposed sample/storage bounds need implementation and byte-budget verification before campaign approval. No production profile promotion or all-component/geographical accuracy claim. The laptop RAM constraint remains.

The frozen v1 protocol explicitly states: "changed rules require new owner approval." Approving this v2 digest would authorize the described method for integration; it would not itself mark Stage8 complete or authorize a measurement retry. A concrete integration result should be reviewed before fresh measurement authorization.
