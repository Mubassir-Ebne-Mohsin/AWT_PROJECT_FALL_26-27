# V20 inactive qualification packet and exact review

2026-12-13, Asia/Dhaka. **ACCEPTED_FOR_SEPARATE_EXECUTION_AUTHORIZATION.** Packet preparation and review COMPLETE. M4 ACTIVE; Stage 9 INCOMPLETE. No receipt activation, embedded host check or physical experiment occurred.

## Exact registration

| Item | Identity |
| --- | --- |
| Packet SHA256 | `50643b7d7995e9fcf9b2d38360a94537dd61c7deb996bd3502b05d9350f651fb` |
| Activation-plan SHA256 | `3d0b80fc7001d69b318fe83105f0d1337ca0ceda7ada8905254ba24676d0c73d` |
| Run | `s9-m4-workload-v20-20261213-screen1` |
| Pins | 401 |
| Parent import closure | 22 modules |
| Child import closure | 14 modules, including entry; 13 dependencies per profile |
| Combined runtime graph | 26 modules; parent/child closures overlap |
| Native shim | `e4eeed9716aaeecbbe8ec5f0e3ddc26d20d512a39095361fdd583feb6a62129f` |

Files: [runtime-qualification.proposed.json](audit/s9-m4-workload-v20-20261213/runtime-qualification.proposed.json), [activation-plan.proposed.json](audit/s9-m4-workload-v20-20261213/activation-plan.proposed.json), [approval.inactive.json](audit/s9-m4-workload-v20-20261213/approval.inactive.json), [exact-review.json](audit/s9-m4-workload-v20-20261213/exact-review.json).

The packet is INACTIVE_REVIEW_ONLY. The receipt is INACTIVE with qualificationRulesApproved:false and ownerAuthorization:null. approval.active.json, manual-invocation.json, run directory and attempt ledger are absent. The proposed one-attempt limit is not execution authorization. The prior V19 attempt remains consumed and cannot be reused.

## Frozen implementation and authority

This registration selects the additive integrity-v20 parent CLI and child entry, complete source closures, exact bounded integrityPolicy and unchanged V19 monitoringPolicy. Parent admission/consumption/case preparation and child root/descendant startup use 64 KiB full-byte SHA256 verification. Native code and wire/proposal/receipt payload compatibility remain V8/V18. No compilation or native rebuild is required by this source revision, and none was performed.

All 14 profile run IDs/nonces and packet/receipt/attempt/case-intent paths are fresh. Profile entry/dependency hashes point to V20; Node, shim, power helper, nativeSources, native build manifest, environment and protocol fields match V19 exactly. The complete numerical/host/native policies and cell matrix were compared, not inferred from a subset of counters. Parent and child source graph membership was traversed again during exact review; both graphs agree with packet metadata and every dependency pin.

The 370 prior pins, 19 V20 source baseline hashes, 21 failed-V19-run/review hashes and 16 source-audit hashes remain exact. The previous failed attempt and historical preactivation-context failure are preserved. No runtime source or existing test was edited during this task. New packaging/tests/launcher/audit/shared docs are uncommitted.

## Unchanged safety requirements

- The same 14 serial cells and three signed overhead pairs; fail-fast execution, no resume, extra repetition or evidence splicing.
- At least 2,048 MiB available RAM, four CPUs and AC power; no lower-memory qualification profile.
- Resource maximum observation gap 1,000 ms and power maximum gap 2,000 ms; power-helper maximum duration 1,000 ms.
- Generator p99 <= 5 ms and max <= 50 ms; signed paired-overhead gates 2 ms / 1 ms.
- Native Job 256 MiB / 32 processes, kill-on-close, no breakaway or inherited Job handle.
- Existing per-cell setup/run/drain/cleanup, heartbeat, durability and late-launch cutoffs. Checked serial cell budget 408,000 ms; campaign budget 450,000 ms.
- Existing 16 MiB per-file and 256 MiB total artifact caps. V20 parsing is separately bounded to 16 MiB; binary verification does not collect file bytes. V19 store limits and cooperative replay remain intact.

The implementation preserves all prior digest, path/reparse, identity, owner/profile/receipt and deadline checks. Its stronger V20 admission prevents selecting an old parent/child entry or silently enabling whole-image Buffers. Source verification is not a measured memory guarantee: actual RSS/whole-Job peak, GC/OS effects and eligibility throughout a future run remain unproven. Synchronous I/O can still block; no deadline extension or OS-enforced parent sandbox is claimed. M6 containment/reliability work remains open.

## Offline verification

**44/44 new packet tests passed**, including **36 mutated-packet rejection checks**: changed RAM/CPU/timing/deadlines/native containment, changed integrity policy, wrong parent/child, dependency omissions, stale authority, workloads, extra attempts, retries/rebuilds and premature acceptance/calibration. Additional tests check fresh profile identity, old consumed registration rejection, inactive/missing receipt rejection, exact parent runtime, retention and the standalone launch path. No fake active physical receipt was written.

**23 ESM syntax checks** passed: 19 frozen V20 modules/tests plus four new package scripts/tests. PowerShell parsed and its default review-only path passed through the pinned Node and V20 CLI. It made no host query, attempt or workload launch. The existing 150 applicable source checks, 10 deliberate source-fault detections and 15 source-equivalence comparisons are pinned prior evidence; they were not rerun or counted again as this task's packet checks.

The complete 14-cell injected slow-I/O retention fixture passed under the V20 spawner/session stack with 1,500 ms terminal and 1,500 ms case fsync delays at the fixture target. It retained 47 files / **54,331,017 bytes**, maximum file **3,733,326 bytes**, journal **10,781 bytes**, virtual duration 251,104 ms. Resource/power maximum virtual gaps were 100/1,000 ms. Registration is 172,619 bytes; the explicitly allowed modeled output envelope is **56,789,204 bytes**, below 256 MiB. These are injected output/coverage observations, not a hard physical RSS bound or full-runtime qualification.

The standalone launcher verifies packet/Node/parent hashes, defaults to review-only, and reaches advisory host checks only with -Execute and an existing separately activated receipt. The Execute path has one exclusive manual-invocation marker, one measure invocation, and saved-run verification after successful collection. It adds no parent heap flag or automatic retry. It has not been executed in physical mode.

## Separate authorization and handoff

No activation is authorized by the current preparation request. If the owner chooses to execute this exact packet, the approval statement is:

> I authorize activation of the reviewed V20 receipt/registration and exactly one 14-cell runtime/load qualification screen for packet `50643b7d7995e9fcf9b2d38360a94537dd61c7deb996bd3502b05d9350f651fb`, run `s9-m4-workload-v20-20261213-screen1`, using activation plan `3d0b80fc7001d69b318fe83105f0d1337ca0ceda7ada8905254ba24676d0c73d`. I approve the unchanged qualification rules. No rebuild, automatic retry, gate changes, resumption, evidence splicing or broader numerical acceptance campaign. I understand the attempt is consumed before embedded host checks, including if those checks fail.

Only after that approval should the matching receipt be activated and verified. Then the owner can close Codex/unused apps, keep AC connected and use the new V20 standalone launcher once. Do not reuse the spent V19 launcher or receipt. A failed embedded host check consumes the attempt; no retry follows. Preserve all resulting evidence for review. Passing this screen would not automatically close M4 numerical/workflow acceptance or Stage 9.

No host sampling, physical run, native compilation/loading, receipt activation, service/app/OS change, commit or push occurred. No subagents used. Task claim released. Audit: docs/audit/s9-m4-workload-v20-20261213/, including retention.json, package-verification.json, tests-final.log, syntax.json, standalone-review-only.log and exact-review.json.
