# Codex corrected R2 Stage A V3 review

2026-12-01. **ACCEPTED within Stage A source and zero-native synthetic scope. No remaining blocker found in the reviewed correction.** Antigravity remains sole implementation owner. This acceptance permits moving to preparation/review of a Stage B packet; it does not authorize compilation or native execution.

## Accepted exact checkpoint

Submitted audit e055e127284d4af53785aec01525f03c0d62e9d07122bb62c7c92030bf1bf31c verified.22-file source-only inventory969d98b2aeb93eeadd057de80b34063d8bade42e8ccb45baeeaf41e538dc4a02 matches current disk and fresh replay. Sampler849478b8fc5a812ba301cab3820045f535452ad0ccfe96bf1b1a721753d9422e inspected, including mandatory identity validation, saved scope binding and cleanup ownership removal.

## Prior findings resolved within this scope

R1 identity omissions: inspectHandle now requires matching role/generation and valid nonempty containerId/identityToken. Fresh independent checks separately omit each field; every sample fails OWNED_QUERY_IDENTITY_MISMATCH, forced rollback executes, and close remains non-clean. Correctly bound positive handle remains valid and closes cleanly. Stored scopeBindings are compared against live handle fields and supplied proof identity before deleting live ownership; scope mismatch records a persistent fault. Quarantine removal is separate from live-scope removal.

R2 source inventory: all3 previously missing modules included. Independently traversed current relative imports starting from listed .mjs files:18 local modules,0 missing,22 total pins. Submitted recursive static/dynamic closure checks and dynamic-import omission fault also pass. This is current local source closure, not a general JavaScript parser/security proof or complete future native-runtime provenance.

Previous strong exit-proof and bounded launch/shared-cutoff corrections remain present; submitted regression and fault checks continue passing. No measurement/protocol threshold change.

## Fresh evidence

-24/24 R2 synthetic tests and53/53 compatible frozen tests pass (**77 total**).
-18/18 submitted assertion-based runtime faults caught.
-10 ESM syntax checks pass.
-Fresh replay verifies44 frozen V4 pins,13 consumed screen1 files and11 preserved historical hashes.
-Five additional independent identity probes: one positive, four isolated missing-field cases; all expected outcomes pass. Independent current import traversal matches18-module closure.
-Stage B binaries/R2 consumption ledger remain absent; deferred R2 CLI preflight/measure refuse physical authorization.

Evidence saved separately in docs/audit/region-lab-calibration-2026-11-28/r2-stage-a-v3-codex-review-20261201/verification-replay.json and independent-evidence.json with replay/probe scripts. Original audits/baselines not overwritten. No R2 compilation, native execution, physical preflight/screen, SQL, receipt/ledger/implementation edit, commit or push by Codex.

## Next task: Antigravity prepares the exact Stage B packet

Prepare a reviewable build/freeze and isolated-native-validation packet; do not execute it. Pin both C# source hashes, compiler and exact commands/flags, exclusive outputs/build provenance, fixed helper-path/digest binding and one-build policy. Define exact native test counts/order and fixtures, sequential AND dual-sampler coverage, cold/warm definitions, per-operation and shared cleanup deadlines/clock mapping, all failure/stop rules and a numerical sufficient-margin criterion. Preserve every failed/partial observation and avoid presenting a small-sample p99 as a precise tail estimate. Separate real helper measurements from controlled output/error fixtures. Specify host resource gates and maximum campaign/resource budgets.

Return packet to Codex for review and then obtain separate exact owner Stage B authorization before any compilation/native process. Stage C screen remains separately gated. Physical R2 broker client/coordinator/worker/collector integration is still future engineering; accepted Stage A guarded callback seams are not a working physical9-cell campaign and must not be presented as such. Review and freeze any additional sources before Stage C.

Review/shared notes remain uncommitted; claim released. Stage8 incomplete; R1 attempt remains consumed; historical simulator29pass/9fail/4inconclusive unchanged.
