# Codex Stage B V5 verifier implementation review

2026-12-02. **CHANGES REQUIRED: one immutable-cutoff validation gap.** Versioned native/client sources and real CLI verifier are implemented; native acceptance is not authorized. Antigravity remains sole implementation owner.

## Exact checkpoint and reviewed work

V5 packet SHA25678ec7084502ff1dabd8ac7fbc7cecb99f1b6f2291e47bdfa674e49dfdcf3cb34; native V4 source636018e8440bd3e2d447da3454361528beb8db8b04d55fda5150926c86865ac8; V4 clientf79bf82d9b58a964af502067a89d0e1b0cee001835dbb681cd4aa1064e2f586a; submitted audited6afd470d11a9d6a29ae9e923d72f129e481833f3921fdfca0134bc4758483c. Inspected versioned native emergency loop, ms/tick conversion, proof-before-fatal ordering, parent-bound acknowledged cutoff, complete raw wire/identity checks, fixture trigger ordering and real CLI verifier default. V3 native/client and historical evidence remain preserved. New C# is source-reviewed only; not compiled here.

Fresh exclusive verification replay passed112 tests (59 R2+53 frozen),25 assertion mutations (18 runtime+7 packet) and20 syntax checks.33-file source closure matches (28 local ESM modules,0 missing);44 prior V4 pins/13 consumed screen1 files and20 preserved artifacts intact. Deferred Stage B/C CLIs deny; R2 binaries/ledger absent. Existing submitted audit was not overwritten.

## [P2] Caller deadlines can widen the already locked validation cutoff

In calibration/region-lab/lib/timing-r2-win32-broker-client-v4.mjs, getVerifiedEmergencyJobProof selects a supplied deadlineAt INSTEAD OF lockedCleanupDeadlineParentMs, and a supplied cleanupDeadlineEpochMs INSTEAD OF lockedCleanupDeadlineEpochMs. Both the receipt-time and verification-time checks then use only these replaceable values. A caller can therefore make a late proof valid under a later supplied window, violating the verifier's own immutable-cutoff contract. On acceptance activeJobIds.delete(jobId) discards ownership.

Independent actual-client-method probe uses an already acknowledged immutable cutoff at6000ms. A valid-schema proof is received at7000ms and verified at7000ms. With default arguments it is rejected and ownership retained. Supplying deadlineAt:12000 and cleanupDeadlineEpochMs:1012000 (timeOrigin1000000) makes the SAME late proof accepted with verified:true and deletes job ownership. This is an API-boundary counterexample; it does not claim that the current Check10 fixture always supplies widened values. The public verifier must enforce its own stored cutoff rather than depend on caller discipline.

## Required narrow correction

Clamp receipt and verification bounds to the EARLIEST of the acknowledged stored monotonic cutoff, its stored epoch mapping, and any finite caller-supplied bounds. Caller arguments may shorten, never extend, the window. Missing/invalid stored cutoff or acknowledgement must fail closed; preserve existing raw schema/identity/proof and ownership checks. Keep the declared5000ms budget and all native source/methodology limits unchanged.

Add regression coverage through the real V4 client and real verifier wrapper for: proof received after the stored cutoff with later caller bounds; proof received before cutoff but verified after it; mixed-clock attempts widening only one field; exact-cutoff rejection; earlier caller bounds; and an in-budget positive control. Use raw-Buffer transport fixtures where practical. Assert all late variants remain negative and retain activeJobIds. Add a targeted mutation replacing min-clamping with caller precedence and catch it through AssertionError. Preserve existing assertions and historical packets/audits; follow AGENTS.md if an existing incorrect assertion needs correction.

Archive the reviewed V5 baseline, make only this narrow source/test correction, rerun fresh relevant synthetic/mutation/preservation checks and return a freshly pinned exclusive proposed packet revision plus guide. Do not rewrite V5 bytes. Codex re-review must precede exact owner build/native authorization. No C# compilation, native execution, physical preflight/measurements, receipt activation, ledger creation/reset, threshold relaxation, commit or push.

Evidence/scripts: docs/audit/region-lab-calibration-2026-11-28/r2-stage-b-v5-codex-review-20261202. The independent probe instantiates the real V4 client with synthetic transport and an acknowledged-state fixture, feeds the actual proof capture/validation methods and launches no process. It establishes validation-boundary behavior, not physical containment or native timing.

Review/shared status notes uncommitted; claim released. No implementation edits by Codex. Stage8 incomplete; historical29passed/9failed/4inconclusive of42 and consumed R1 timing attempt preserved.
