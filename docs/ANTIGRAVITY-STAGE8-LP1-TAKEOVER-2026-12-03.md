# Antigravity takeover: Stage 8 after LP1 native engineering

2026-12-03 (Asia/Dhaka). The owner requested: “I want antigravity to takeover from here, Mention the tasks and the remaining tasks left for stage 8”.

## Ownership and authority

Antigravity is the implementation owner from this checkpoint. Codex returns to checkpoint review when the owner brings the handoff/results back. This supersedes the earlier Codex implementation-owner assignment prospectively; preserve historical takeover/review records. No concurrent Codex implementation is assigned. This document is a handoff, not a message delivered to Antigravity or proof that it has started. Antigravity must add its own scoped active claim before editing.

The immediate assignment is **source-only preparation and verification of the exact LP1 physical-observation packet**. Do useful authorized engineering without asking for the same permission again. Physical/native execution, receipt activation, material protocol changes, next-milestone starts, compilation, retry, commit and push are not authorized by this transfer. Respect existing exact approval boundaries and AGENTS.md.

## Read first

1. AGENTS.md, current docs/PROJECT-STATE.md, newest docs/HANDOFF-LOG.md and docs/REGION-LAB-STAGE8-MILESTONES.md.
2. docs/REGION-LAB-LP1-NATIVE-INTEGRATION-PLAN-2026-12-03.md and docs/REGION-LAB-LP1-NATIVE-INTEGRATION-RESULT-2026-12-03.md.
3. calibration/region-lab/lp1-native-engineering.v3.proposed.json.
4. docs/audit/region-lab-calibration-2026-11-28/lp1-native-integration-20261203/independent-review-decision.json and final-v3/final-engineering-verification.json.
5. The new native binding, CLI, observer, driver and persistence modules; inspect their actual schemas rather than guessing a packet.

Run git status --short and git log --oneline -8 first. HEAD recorded at handoff is f22701d. The working tree is substantially dirty and LP1 files are uncommitted/untracked. Preserve them and unrelated work. Do not clean, reset, add-all, rewrite baseline evidence, read .env values or use development databases/services.

## Current accepted engineering checkpoint

- Final 49-source manifest: calibration/region-lab/lp1-native-engineering.v3.proposed.json.
- Manifest SHA256: a3342ac33c013ce86487193ff4fdfb5e86b93b557a79d5621ad64d0a7a1be168.
- Inventory SHA256: aec963b1c87d6c02e6c4e8422b208b2de7ade85d63a4db06d25b5eec08ea07b2.
- 41/41 tests (20 original LP1 +21 integration),17/17 new effective assertion mutations,8/8 JS syntax checks,PowerShell parser and actual VerifyEngineering launcher pass.
- 127 local module/worker references verified;none missing. Forty original source pins,17 historical files and2 frozen native binaries/provenance preserved.
- Separate reviewer Lovelace accepted three corrected P2 findings: omitted raw/proof evidence,async child-start error handling,and raw Offline/saved Online disagreement. Independent checks were narrower than the main complete suite;do not claim an independent full41-test rerun.
- Review decision SHA256: 8d08beb32c14aa09d3703cee4342debf4da3a390f22b5d88d9d3b52960fa5a2e.
- Manifest/audit pending-review wording reflects their earlier creation time;the later separate decision supplies acceptance without rewriting frozen bytes.

Current registration file calibration/region-lab/lp1-native-registration.pending.json remains pending with zero attempts. No LP1 physical packet,active owner receipt,run output or start marker exists at this checkpoint. The production CLI refuses --run. Existing earlier native/diagnostic attempts are consumed and must not be reused.

## Immediate task: prepare the exact packet, then stop for review

1. Verify the manifest hash and every current pin. Claim only the new proposed packet,its guide,exclusive source-only audit/verification artifacts,and required shared status files. Preserve all49 frozen source bytes.
2. Prepare calibration/region-lab/lp1-native-observation-1.proposed.json against the binding's actual stressforge-lp1-native-packet-v1 schema. The packet is a non-executable proposal (executable=false,nativeExecutionAuthorized=false,attemptsAuthorized=0);the future owner receipt is separate. Do not create or activate that receipt now.
3. Bind exact49 source pins/inventory,the unchanged binary/source/build-provenance objects,observed Windows x64/Node executable+version/OS runtime identity,the exact fixed bounds and namespace,and explicit no-build/no-retry/no-extra-query/no-Phase2/3 scope. Runtime/pin inspection is source-only;it must not launch a helper or broker. Do not put placeholders in a packet returned as ready.
4. Reserve the existing exact namespace: runId lp1-native-observation-1;receipt calibration/region-lab/approval.lp1-native-observation-1.json;output docs/audit/region-lab-calibration-2026-11-28/lp1-native-observation-1;marker execution-started.json. Do not create output/marker during preparation. Refuse occupied names and report them;do not remove anything.
5. Use a source-only verification path. The binding exports verification with requireReceipt=false;that must remain non-native. The physical CLI does not currently offer --verify-packet. Do not use --run as a packet probe or invent unsupported CLI flags. Any verification helper must be explicitly non-native and retained in the review audit.
6. Record positive verification and targeted negative cases for changed limits,source/binary/provenance/runtime/path/closure identities. Do not weaken existing tests. If a frozen implementation defect blocks packet preparation,return a concrete finding and propose a versioned correction/review;do not edit the accepted49-file freeze silently.
7. Write a concise packet guide with exact SHA256,source inventory,runtime identity,reserved paths,attempt consumption,stop/cleanup/evidence bounds,source-only verification results and a proposed owner authorization statement. Clearly label the statement as a request template,not authorization.
8. Update shared status/report/tracker,release claims and return a checkpoint to Codex/owner. Do not activate registration/receipt or execute native preflight/observation.

## Non-negotiable future physical envelope

One session,up to30 sequential calls,anchored offsets0..29000ms at1000ms intervals. No shifted schedule,catch-up,extra arm,automatic retry or repeated search for recurrence. Phase watchdog60000ms,sample deadline5000ms,one earliest immutable cleanup cutoff up to5000ms after first teardown trigger. RAM>=2048MiB before native start and>=1536MiB during sampling;>=4 logical CPUs;strict AC Online. Unknown/no-query power is unobserved,not proof of unplugging.

Frozen helper SHA f515a59e89febb1f1b77d66579a52bd26ce1be597cbee2331bed9d59606deb94;BrokerV4 SHA 2ccd7299a94bcba022c9eecbaeddb7ee2c22311cdaa8416195fea6e0339f0207. No rebuild or50ms drain.

Any native start consumes the one future attempt,including failed native preflight. The wx marker precedes the first broker spawn. Non-native readiness rejection consumes zero. No separate free native preflight. If authorized later,the owner may close Codex/unused apps and use standalone PowerShell on AC;never close apps or disable services/security automatically.

Capture caps:1MiB raw,4096 metadata records,4MiB inline observation. Post-cleanup evidence worker:10000ms;24MiB phase,2MiB capture,64KiB each summary/start/manifest,32MiB aggregate. A completed/evidence-verified diagnostic is not StageB or simulator acceptance. Missing or invalid evidence remains inconclusive/invalid;unresolved ownership stays visible.

## Fixed remaining milestones — do not reset the task count

| ID | Status | Remaining outcome |
|---|---|---|
| S8-M0 | COMPLETE historical baseline | Preserve accepted engineering/build provenance and failed native evidence. |
| S8-M1 | ACTIVE | Review exact LP1 packet;obtain separate exact owner run authorization;perform at most the authorized bounded observation;review raw evidence;establish a supported physical failure mode;implement/review a justified versioned correction with regression evidence and fresh native-validation packet. |
| S8-M2 | WAITING for M1 and owner approval | Pass full isolated StageB native validation:30 sequential samples,30 dual-sampler samples and10 fixture checks,with all frozen validity/ownership/cleanup gates. Preserve partial/failure evidence. |
| S8-M3 | WAITING for M2 and owner approval | Finish/review R2 physical integration;pass separately authorized9-cell timing-feasibility screen and bounded resource diagnostics;establish reliable measurement before model acceptance. |
| S8-M4 | WAITING for M3 and owner approval | Correct supported modeling gaps;freeze/review fresh fitting and held-out methodology/data separation;obtain exact campaign approval;collect valid fresh measurements;meet every mandatory accuracy/validity gate;obtain independent closure review and update claims/UI/docs from actual evidence. |

There are **four open outcome milestones**,not a new set of eight tasks on each review. Engineering substeps do not close them by themselves. Original physical cause remains unresolved. The prior run2 produced30clean samples;that is non-recurrence,inconclusive for cause. A future clean LP1 run likewise does not close M1. H1-compatible root-only evidence does not prove spontaneous rundown without termination. Further observation requires a separately reviewed proposal;never automatically retry.

Latest complete numerical campaign remains29passed,9failed,4inconclusive of42 held-out comparisons. Historical gaps include worker occupancy/messaging,load-dependent PostgreSQL timing,cache-miss behavior,successful-sample scarcity under overload and saturation uncertainty. Do not assert the new observer resolves these model gaps. All historical112 collection cells were operationally valid;retain that distinction from failed numerical agreement.

## Checkpoint return format

Return: tasks completed;exact modified/new paths;packet/guide/inventory hashes;source-only tests and mutation evidence;preserved baseline/binary/history pins;current registration/receipt/marker/output state;unresolved findings;claims released;and the single next action. Explicitly say nativeExecuted=false and physicalExecutionAuthorized=false. Do not claim Stage8 complete. Codex reviews after the owner supplies the result;no automated communication between apps has been established.
