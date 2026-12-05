# Stage 8 checkpoint 1: Codex review

2026-12-01. **ACCEPTED for the narrow synthetic R1 integration correction. No blocking finding within the reviewed change.** Antigravity remains sole implementation owner; Codex performed no implementation edits. This is an independent review of Antigravity's R1 patch, not an independent review of every earlier Codex-authored V4 line.

## Reviewed scope and evidence

Inspected the complete R1 handoff, current integration module, new regressions, audit runner/loader, frozen adapter rollback flow and coordinator registration/unregistration. Compared pre-edit snapshots with the described registration-phase binding and worker pre-launch collision rejection. Replayed the submitted runner into an exclusive Codex output, retaining all Antigravity outputs.

- Fresh seven-suite replay: **107/107 pass**, no skips or failures; **9/9 assertion faults caught**. Includes both duplicate-scope paths, worker TOCTOU, pre-registration rollback, legitimate own rollback and negative exit proof.
- Three changed/new ESM syntax/scoped-lint checks pass.
- Submitted final audit SHA256 f04751aff0dee2919e81b8b768da0290143952e5e221e9e862ed1344eb536468 verified; fresh source inventory exactly matches all **39** submitted pins and candidate hashes.
- Runner independently recomputed **64** frozen/prior preservation hashes, six original archives and additional preserved reviews/baselines. Receipt remains deferred, attemptsAuthorized=0, attemptConsumed=false.
- Six additional Codex-authored adversarial synthetic probes: independently replace containerId, pid or identityToken after successful registration on each parent/worker path; verified rollback of original job cannot delete replacement ownership. Every case retains one unresolved registration and rejects cleanupComplete. These are map-replacement fault probes, not evidence such replacement occurs physically.

## Why R1 is resolved within this scope

The rollback hook records binding only after successful registration, then requires the existing entry, rollback record and launch binding to agree on job/PID, with matching registered identity token and verified exit proof. A rejected duplicate launch never acquires registeredBinding; its rollback cannot erase the older live job. Worker prechecking avoids known collisions before broker launch; the binding guard covers the remaining in-flight race. Legitimate verified own-job rollback still clears its entry; negative proof remains unresolved.

## Limits and next checkpoint

Proxy NaN-deadline filtering and coordinator.closePorts no-op remain disclosed P3 observations, unchanged and not claimed fixed. The TOCTOU fixture's nested sequence reuses PID/token values; distinct job IDs still exercise the original defect, and the six extra probes separately exercise PID/token identity guards. This does not invalidate the narrow acceptance.

No native broker/workload, physical host preflight, timing screen, SQL, credential access, binary rebuild or campaign was performed. No measurement receipt, threshold, old test or implementation was edited. Historical initial fixture failure remains retained. All work remains uncommitted; no push.

**Next: Antigravity may prepare checkpoint 2's NEW exact timing-screen package with final source/binary/plan pins and method details for Codex review. Do not execute measurements on this acceptance. Separate exact owner measurement authorization is still required. Stage 8 remains incomplete; last full reported numerical result remains 29 passed, 9 failed, 4 inconclusive.**

Evidence: docs/audit/region-lab-calibration-2026-11-28/checkpoint1-codex-review-20261201/review.json, replay.json and independent-probes.{mjs,json}.
