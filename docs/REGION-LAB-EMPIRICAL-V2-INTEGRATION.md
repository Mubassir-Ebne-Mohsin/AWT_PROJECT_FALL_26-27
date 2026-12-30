# Region Lab v2 empirical integration

Status: method approved and integration verified locally. Stage8 measured acceptance is still incomplete. Fresh campaign authorization is separate and currently absent.

Approved v2 digest: 9167c08da87b48d4d87a223476c579de7ddafaaafa233fe632ca6117124db221. Original v1 bytes/digest 26cd4e9bc306e2450415ff4c83670c7c040a9219f55d2d806795946c3e96dbb2 and receipt remain unchanged. Proposal documentation initially transcribed an extra letter in the digest; receipt and current guide use the unchanged file's actual64-character digest. No protocol contents were changed to resolve that typo.

## Delivered integration

- engine/empirical-calibration.ts validates a private empirical demand:200..10000 finite sorted values in0..60000ms, positive stage mean, bounded profiles and model. Temporary positive-mean placeholders allow the unchanged graph schema to validate graph/node/property semantics; immediately afterwards exact empirical arrays are restored, frozen and immutable profile conflicts rechecked. Placeholder timings are never simulated or fitted.
- engine/random.ts adds a keyed empirical sampling branch; old constant/exponential/lognormal branches and streams remain unchanged. regional-engine.ts exposes simulateRegionalEmpirical with distinct result version region-lab-calibration-empirical-v2. Hosted/public entry points retain v1 validation and result versions. The legacy type bridge is restricted to the validated private boundary.
- lib/empirical-fit.mjs and model-adapter.mjs select all-stage empirical fitting only for the exact v2 protocol ID. They retain fitting roots/span checks, raw/metrics hashes, sample multiplicities, original-order hash, sorted immutable model samples, no clipping/trimming, and no all-zero unresolved stage. Profile bounds32 stages/50000 samples and whole-model250000 expanded samples/6MiB apply. Stable arithmetic ordering supports deterministic profile reconstruction. V1 fitting remains available and still rejects unsupported distributions.
- cli.mjs supports an explicit v2 prefix; default commands remain v1. Separate approval.v2.json binds the exact v2 method digest and keeps measurements deferred. Frozen input checks capture both protocols; replay enforces source/receipt/profile/input and empirical result-version lineage. It cannot reclassify old v1 attempts as accepted under new code.
- run-approved-v2-campaign.ps1 checks only the v2 digest and uses v2 command routing. It refuses before build/registration while measurement permission or resources are missing. The original v1 launcher remains unchanged.

## Verification

119 tooling checks plus135 original numerical regression assertions pass (254 total across separate runs). New coverage includes all controlled mappings, compiled predictions, full synthetic fitting trace lineage, tiny/zero observations, sample and byte budgets, all-zero refusal, mixed methods, public-schema denial, same-mean immutable profile conflicts, version provenance, seeded replay and bounded zero-time progress. A deliberate test-only empirical-engine floor fails; restored suite passes. Earlier source comparison against the pre-integration compiled v1 fixture passed before rebuilding; current source and rebuilt compiled v1 results also agree. Existing test assertions were preserved.

Targeted engine types:480 source/dependency files,0 errors. Normal backend build and scoped typed lint pass with1GiB Node heap caps. Initial256MiB full-project type,512MiB build and320MiB lint attempts exceeded their heap caps; their logs are retained. Transpile-only numerical test transforms reduce test memory; targeted types and the successful normal production build provide separate type validation. Initial wrong-working-directory runner failures were corrected without changing numerical assertions. No hosted services or calibration campaign started by this integration.

All8 raw fitting artifact hashes from the previous measured attempt still match their original manifests. Those measurements were not refitted with v2. Existing run reports remain inconclusive. The numerical result2MiB guard and event/live-call/wall/heap budgets remain intact. Public DTOs, account exports, API routes and stored native results remain v1-only; private empirical data does not cross those boundaries, so no migration or API operation-count change is required.

## Before the next campaign

Read the report and authorize one fresh v2 attempt explicitly. The agent must then record fresh execution permission in the separate v2 receipt, run preflight, use a new v2 run ID, build/freeze sources and run new fitting exposures before heldout tests. Do not run the old v1 launcher expecting the empirical method. No automatic rerun, old-profile reuse, changed thresholds or memory-gate bypass.

Safe inspection commands from repository root:

```powershell
node calibration/region-lab/cli.mjs v2 status
node calibration/region-lab/cli.mjs v2 preflight
node calibration/region-lab/cli.mjs v2 plan
node calibration/region-lab/cli.mjs v2 check
```

The v2 launcher path, once separately authorized, is calibration/region-lab/run-approved-v2-campaign.ps1. Until then it intentionally refuses. Passing local tests and representable empirical samples do not demonstrate calibration accuracy. All memory gates, timing/sample validity checks, heldout pass rules and seven-family scope limitations remain unchanged. Cross-stage/time correlation, noise attribution and unseen tails remain limitations.

## 2026-11-29 execution authorization checkpoint

Owner has now authorized one fresh v2 registered attempt. approval.v2.json records this separately; no measurement retry is automatic. Authorization is unused while resource preflight refuses (latest available801.61MiB). After closing Codex, use run-approved-v2-campaign.ps1, not the old v1 launcher.119 tooling checks pass after isolating deferral fixtures from live receipts. No new campaign registered as of this checkpoint.
