# Region Lab Stage 8 — fixed milestone tracker

Updated: 2026-12-03 (Asia/Dhaka). Owner: Antigravity implements following the latest user-directed takeover;Codex provides checkpoint review on return. Independent review remains required;the user authorizes physical/native execution and material protocol changes.

**Stage 8: INCOMPLETE. S8-M2 COMPLETE; awaiting owner approval to start S8-M3.** This file organizes existing approved work; it does not authorize execution, change protocol bytes, relax gates or supersede exact review instructions. Protocols and receipts remain authoritative.

## Fixed overview

| ID | Milestone | Status | Required outcome |
|---|---|---|---|
| S8-M0 | Establish a frozen engineering and native-build baseline | COMPLETE — historical baseline | Accepted source checkpoint, reproducible build provenance and preserved native evidence exist. |
| S8-M1 | Diagnose and resolve the Phase-1 forced-cleanup failure | COMPLETE — LP1 reproduced `H2_NON_ROOT_PROCESS_OBSERVED`; Stage B V8 correction & packet independently accepted; owner authorized M2 | A physically observed failure mode supports a reviewed correction, with targeted regression evidence and a fresh source-reviewed native-validation packet. |
| S8-M2 | Pass isolated Stage B native validation | COMPLETE — Stage B V8 native validation PASSED (`STAGE_B_NATIVE_VALIDATION_PASSED_SUFFICIENT_MARGIN`, attempt CONSUMED) & independently accepted (`2fd638b8...`) | Complete sequential/dual-sampler validation and all 10 fixture checks pass the frozen gates with verified cleanup. |
| S8-M3 | Establish reliable physical measurement and resource diagnosis | WAITING FOR OWNER APPROVAL TO START | Reviewed R2 physical integration, valid nine-cell timing screen and bounded resource diagnostic evidence are accepted. |
| S8-M4 | Pass fresh simulator accuracy acceptance and close Stage 8 | WAITING FOR M3 | Evidence-backed model corrections and a fresh frozen fitting/held-out campaign meet every mandatory validity and accuracy gate; independent closure review is accepted. |

One historical baseline (M0), diagnosis/correction (M1), and isolated native validation (M2) are complete; two outcome milestones (M3-M4) remain open. **This is not a completion percentage:** their effort is unequal and unknown. Existing partial engineering under later milestones is retained; WAITING does not mean all earlier work is absent.

## S8-M0 — frozen baseline established

Status: COMPLETE, scoped to the historical baseline below; not a claim of native validation or calibration success.

- [x] Source/synthetic V7 compiler refresh accepted; recorded checkpoint: 113 tests and 28 mutation checks passed before receipt activation.
- [x] Installed Framework64 compiler identity verified; approved flags retained.
- [x] Helper and Broker V4 compiled once successfully, with empty compiler output and frozen provenance.
- [x] Failed V7 native run and cleanup evidence preserved without rerun/overwrite.

Evidence:
- [V7 source acceptance](CODEX-R2-STAGE-B-V7-REVIEW-2026-12-02.md)
- [V7 native result review](CODEX-R2-STAGE-B-V7-NATIVE-RESULT-REVIEW-2026-12-02.md)

Frozen helper: `f515a59e89febb1f1b77d66579a52bd26ce1be597cbee2331bed9d59606deb94`.
Frozen Broker V4: `2ccd7299a94bcba022c9eecbaeddb7ee2c22311cdaa8416195fea6e0339f0207`.

Current native result: FAILED_NO_GO. Phase 1 produced 5/30 records (4 valid); sampleIndex 4 failed `OWNED_QUERY_TERMINATED`. Phases 2 and 3 were not executed. Cleanup reported zero unresolved containers. The V7 build/native authorization is used; it cannot be reused.

## S8-M1 — diagnose and resolve the forced-cleanup failure

Status: COMPLETE (2026-12-03). Dependency: M0 baseline exists. Per M2 rules, if M2 native validation invalidates an M1 assumption, M1 may be explicitly reopened with evidence while preserving this accepted record.

### Progress within this milestone

- [x] Reconstruct the initial verify -> forced terminate -> post-terminate verify path from source and saved RPC accounting.
- [x] Reproduce five diagnostic/counterfactual cases synthetically; preserve uncertainty about the physical cause.
- [x] Review and accept Part A telemetry-only contract for additive source implementation.
- [x] Implement additive JS observer, dedicated diagnostic CLI and new synthetic/mutation coverage; preserve all 33 V7 pinned source bytes and frozen binaries.
- [x] Review finalized diagnostic packet, complete source closure, raw-capture provenance and behavior-equivalence evidence (v2 required changes; v3 accepted 2026-12-03).
- [x] Obtain exact per-attempt owner diagnostic authorization,run bounded Phase-1 diagnostics andreview saved evidence (first host-stopped;run2 30valid/non-recurrence inconclusive;both attempts consumed).
- [x] Implement LP1 isolated observation engineering and resolve independent-review findings;finalv3 accepted for engineering only at that earlier checkpoint.
- [x] Implement and independently review isolated native integration;49-source freeze,41tests/17mutations verified. Physical registration/execution remains pending.
- [x] Prepare and source-verify exact non-executable LP1 physical packet (`lp1-native-observation-1.proposed.json`, SHA `2f82d2b6...`, 49-source inventory `aec963b1...`, 30/30 negative cases & 41/41 existing LP1 tests pass, `nativeExecuted=false`).
- [x] Independent read-only packet review ACCEPTED (`19ad4958...`, 0 P1, 0 P2, 3 non-blocking P3 helper notes; owner-authorized isolated read-only subagent `7662e92a...` while Codex out of quota; not a Codex review; registration still pending, receipt/output/marker absent).
- [x] Explicit owner run authorization recorded (`owner-authorization-20261203.json`), registration updated (`00a71a00...`, `independently-reviewed`), and single-use owner receipt activated (`approval.lp1-native-observation-1.json`, `ee3d7123...`); non-native `verify({ requireReceipt: true })` & PowerShell `-VerifyEngineering` pass (`739a03d5...`, `nativeExecuted=false`, attempt UNUSED).
- [x] Execute bounded LP1 physical observation (`lp1-native-observation-1`, attempt CONSUMED) and verify raw wire evidence offline (`verified: true`, 5 files, `153,288` bytes): **reproduced `SAMPLE_INVALID:OWNED_QUERY_TERMINATED` on sample 20 (`sampleIndex: 19`, `job-20`, `rootPid: 12756`, `rootExited: true`) with `H2_NON_ROOT_PROCESS_OBSERVED` (`assignedCount: 1`, `remainingPids: [16588]`, `reason: "OWNED_TREE_REMAINS"`), refuting H1 root-only rundown & H3 for this event; cleanup verified (`unresolvedContainers: 0`, broker exit `0`); report `c873b79f...`.**
- [x] Design and implement strictly additive source-only Stage B V8 correction (`power-status-v2.cs` `/target:winexe` + direct `GetStdHandle`/`WriteFile`, `job-broker-v5.cs` `DETACHED_PROCESS` on helper launches + read-only bounded `QueryFullProcessImageNameW` & `win32Error` telemetry, `broker-client-v5.mjs`, `stage-b-v8-runner.mjs`, `stage-b-v8.mjs`, `run-authorized-stage-b-v8.ps1`, `timing-r2-stage-b-v8.test.mjs`) and freshly pinned non-executable V8 packet (`timing-feasibility-r2-stage-b-v8.proposed.json`, SHA `035a4fae...`, 40-file closure `5c815552...`, audit `stage-b-v8-verification-v2.json` `1c181e7b...`: 8/8 synthetic tests, 12/12 mutations caught, 4/4 ESM + PS parse + `-VerifyPacket` pass; 49 frozen sources & 4 prior binaries & 5/5 LP1 evidence files preserved; zero compilation/native run).
- [x] Independent read-only review of Stage B V8 (`1f3e04e7...`, owner-authorized isolated read-only subagent while Codex out of quota; not a Codex review) **ACCEPTED** on narrow re-review (`independent-v8-review-decision.json` `ed89fcad...`) after fixing 1 P1 (non-synthetic Check 2 `pinnedDiskHelperBinarySha256` split), 3 P2 (scoped verify telemetry, `finally` diagnostics persistence, clean V8 packet metadata), and 4 P3 findings; both V8 C# sources passed with 0 defects; 8/8 tests independently re-run.

**Current next action:** Completed; handoff advanced to **`S8-M2`** under explicit owner authorization (`owner-authorization-20261203.json` `719ab6bc...`, activated receipt `d5a52ab0...`).

Completion gate: captured physical failure-mode evidence sufficient to justify a specific correction, uncertainty explicitly recorded, targeted regression evidence accepted, and corrected native-validation sources/packet accepted for a separately authorized M2 run. Merely finishing telemetry, passing synthetic examples or completing 30 non-recurrent samples does not close M1.

If telemetry is missing, invalid or the failure does not recur, M1 stays open. Propose any further bounded observation before execution; do not automatically retry. Additional investigation remains a subtask of M1.

Evidence:
- [Diagnosis review and telemetry-first decision](CODEX-R2-STAGE-B-V7-DIAGNOSIS-REVIEW-2026-12-02.md)
- [Part A contract acceptance and binding implementation requirements](CODEX-R2-V7-DIAG-PART-A-CONTRACT-REVIEW-2026-12-02.md)
- [Part A additive implementation and finalized v2 diagnostic packet](REGION-LAB-TIMING-R2-STAGE-B-V7-DIAG-PART-A-V2-PROPOSAL.md)
- [Part A v2 review (changes required on stop gates)](CODEX-R2-V7-DIAG-PART-A-V2-REVIEW-2026-12-02.md)
- [Part A v3 stop-gate correction and freshly pinned v3 diagnostic packet](REGION-LAB-TIMING-R2-STAGE-B-V7-DIAG-PART-A-V3-PROPOSAL.md)
- [LP1 native observation-1 non-executable packet guide](REGION-LAB-LP1-NATIVE-OBSERVATION-1-PACKET-2026-12-03.md)
- [LP1 native observation-1 physical evidence review (`H2_NON_ROOT_PROCESS_OBSERVED`)](REGION-LAB-LP1-NATIVE-OBSERVATION-1-RESULT-2026-12-03.md)
- [Stage B V8 source-only correction proposal & non-executable packet](REGION-LAB-TIMING-R2-STAGE-B-V8-PROPOSAL.md)

## S8-M2 — pass isolated Stage B native validation

Status: COMPLETE (2026-12-03) — Stage B V8 native build & Phases 1–3 validation **PASSED** (`STAGE_B_NATIVE_VALIDATION_PASSED_SUFFICIENT_MARGIN`, single authorized attempt **CONSUMED**; do not rerun) and **ACCEPTED** by owner-authorized isolated read-only subagent review (`8f9ff18e...`, `notCodexReview: true`, decision `2fd638b8...`, `0` P1, `0` P2, `3` non-blocking P3 notes on secondary audit/report metadata only). Earlier builds and source reviews are credited in M0.

- [x] Exact corrected source/binary provenance and packet reviewed (`ed89fcad...`, owner-authorized isolated read-only subagent review while Codex out of quota; not a Codex review); separate explicit owner authorization recorded (`owner-authorization-20261203.json` `719ab6bc...`, receipt `d5a52ab0...`, non-native activation audit `5ef97d5e...`).
- [x] Execute only the reviewed build/reuse policy. Never overwrite or silently rebuild frozen V7 outputs. (One-build-and-freeze succeeded: Helper V2 `78a85817...` x64 `IMAGE_SUBSYSTEM_WINDOWS_GUI` `/target:winexe`, Broker V5 `4f472660...` x64 `IMAGE_SUBSYSTEM_WINDOWS_CUI` `/target:exe`, `exitCode: 0`, empty stdout/stderr, 4/4 prior frozen binaries preserved.)
- [x] Phase 1: all 30 sequential real-helper samples valid (`30/30` valid, AC `Online` 30/30, persisted RAM `3173.12–3237.31 MiB`, sample 0 = `91.8752 ms <= 600 ms`, warm p95 = `32.3753 ms <= 250 ms`, warm max = `32.4275 ms <= 400 ms`, `0` overlaps, `0` unresolved, broker exit `0`).
- [x] Phase 2: all 30 dual-sampler samples valid on the declared fixed schedule (`30/30` valid, `15 common` + `15 parent`, `15/15` concurrent tick pairs, AC `Online` 30/30, persisted RAM `3218.75–3230.87 MiB`, max = `51.5215 ms <= 500 ms`, `0` overlaps, `0` identity collisions, `0` unresolved, broker exit `0`).
- [x] Phase 3: all 10 fixture checks pass, with observed counts (`13/13` child launches, `6/6` pre-launch rejected RPCs) and affirmative owned-tree cleanup proof (`0` unresolved across all 10 checks; `broker-v5-verify-diagnostics.json` count = `0`).
- [x] All frozen margin, host, power, cadence, watchdog and cleanup gates pass, with no unresolved ownership/debt; owner-authorized isolated read-only subagent review (`8f9ff18e...`, not Codex) **ACCEPTED** complete native evidence (`independent-m2-evidence-decision.json` `2fd638b8...`, `0` P1, `0` P2, `3` P3 secondary audit/report observations).

**Current next action:** `S8-M2` COMPLETE. Awaiting explicit owner approval to start **`S8-M3`** (starting with source-only R2 physical integration review/planning referencing frozen Helper V2 `78a85817...` & Broker V5 `4f472660...`; zero Stage C execution or R2 consumption ledger creation yet). Do not rerun consumed V8 attempt.

Completion gate: full native-validation decision passes the reviewed packet, not just successful compilation or a subset of samples. Current benchmark margins remain first sample <=600 ms, warm max <=400 ms, warm p95 <=250 ms and dual-sampler max <=500 ms unless a separately reviewed and explicitly approved protocol supersedes them. Failed/inconclusive evidence is retained.

A native defect found here remains an M2 blocker. If it invalidates an earlier M1 assumption, explicitly reopen that milestone with evidence; do not erase its earlier accepted record or invent a replacement milestone.

## S8-M3 — reliable physical measurement and resource diagnosis

Status: WAITING FOR M2. Existing harness/ownership engineering is retained; it is not accepted as complete physical integration.

- [ ] Finish and independently review the R2 coordinator/worker/collector integration, clocks, schedule, resource sampling, transport and bounded cleanup.
- [ ] Freeze the complete physical runtime/source/binary packet and obtain separate owner authorization.
- [ ] Execute and accept the nine-cell timing-feasibility screen under its frozen send-lateness, resource, cleanup and evidence rules.
- [ ] Finalize/revalidate the bounded 18-cell diagnostic packet against the accepted runtime; obtain its separate exact authorization.
- [ ] Collect and review resource/service evidence sufficient to resolve measurement-method questions needed for fresh modeling, including PostgreSQL acquisition-versus-service spans and representability across declared loads.

Completion gate: valid retained timing and diagnostic evidence supports the measurement method. A timing screen alone does not establish model accuracy; a diagnostic collection alone does not justify fitting an unsupported constant. Missing/invalid/inconclusive cells remain unresolved.

Evidence/rules:
- [Timing-feasibility scope](REGION-LAB-TIMING-FEASIBILITY-SCOPE.md)
- [Correction and PostgreSQL investigation requirements](REGION-LAB-NEXT-CORRECTION-SCOPE.md)

## S8-M4 — fresh accuracy acceptance and Stage 8 closure

Status: WAITING FOR M3. Historical failed validation remains authoritative evidence, not fresh acceptance data.

- [ ] Resolve applicable model/measurement gaps with evidence: complete worker occupancy; PostgreSQL service variation; cache/routing outcome semantics; successful-only latency sample coverage; saturation-bracket resolution.
- [ ] Verify corrections with analytical/synthetic/regression and deliberate-fault checks; preserve all failed cases and limitations.
- [ ] Freeze the new exact model/mapping/protocol versions, fresh fitting identities, untouched held-out identities, repetitions, thresholds, invalidity rules and campaign budget before collection.
- [ ] Obtain separate owner acceptance-campaign authorization; collect all required fitting and held-out evidence without automatic retries, post-hoc extra repetitions or best-run selection.
- [ ] Every mandatory validity/accuracy gate passes under the frozen all-case rules; failures and inconclusive cases cannot be averaged away or relabeled successful.
- [ ] Codex verifies raw lineage, hashes, prediction/evidence mapping, data separation and final analysis; acceptance report and documentation are reconciled and closure recorded.

Completion gate: independently accepted fresh measured accuracy evidence satisfies the approved Stage 8 scope. Synthetic success, native timing feasibility, a demo or an unreviewed PASS file cannot close Stage 8.

Evidence/rules:
- [Calibration scope, validity gates and controlled-fixture limitations](REGION-LAB-CALIBRATION.md)
- [Historical measured FAIL](REGION-LAB-V4-RESULT.md)
- [Fresh correction/data-separation requirements](REGION-LAB-NEXT-CORRECTION-SCOPE.md)

A Stage 8 pass validates only the measured controlled fixtures/workloads and declared scope. It does not validate every production component/cloud region or complete Stage 9 hosting, release, security, UI expansion or model-training work. Those do not become extra Stage 8 milestones by implication.

## Open issues mapped to fixed milestones

| Issue | Owner milestone | Current evidence / next resolution |
|---|---|---|
| Raw initial failed verification reply missing | M1 | **RESOLVED (M1 COMPLETE):** LP1 run `lp1-native-observation-1` (attempt CONSUMED, offline verified `ed54f416...`) reproduced `OWNED_QUERY_TERMINATED` on sample 20 (`job-20`, `rootPid: 12756`, `rootExited: true`) with **`H2_NON_ROOT_PROCESS_OBSERVED`** (`remainingPids: [16588]`, refuting H1/H3 for this event; leading mechanism: hidden `conhost.exe` from `/target:exe` + `CREATE_NO_WINDOW`). Stage B V8 correction & packet (`035a4fae...`) independently accepted (`ed89fcad...`); handed off to `S8-M2`. |
| Existing pre-activation live-receipt tests assume receipts are absent | M1/M2 verification | Live V7 receipt (`58/60`), live LP1 activation (`NI01`), and live Stage B V8 activation (`V8-7` line 919, `7/7` other V8 tests pass) intentionally supersede pre-activation absence guards while keeping pinned test files unmodified. Do not hide these expected guard failures. |
| Full native validation unproven | M2 | **RESOLVED (M2 COMPLETE):** Stage B V8 (`STAGE_B_NATIVE_VALIDATION_PASSED_SUFFICIENT_MARGIN`, attempt CONSUMED) independently audited & **ACCEPTED** by owner-authorized isolated read-only subagent review (`8f9ff18e...`, not Codex, decision `2fd638b8...`, `0` P1, `0` P2, `3` P3 secondary audit/report notes). Awaiting owner approval to start `S8-M3`. |
| Physical timing/resource representability unproven | M3 | Complete reviewed integration and separately authorized timing/diagnostic evidence. |
| Latest full model accuracy not accepted | M4 | Historical 42 held-out comparisons: 29 pass, 9 fail, 4 inconclusive; all 112 collection cells operationally valid. Fresh acceptance required. |

## Reporting and change rules

1. Milestone IDs M0-M4 and names remain fixed. Report only status, evidence and the current blocker; do not regenerate a numbered remaining-task list each turn.
2. Findings, compiler changes, packet revisions, retries proposed for review and correction cycles are nested under the relevant milestone. They are not new top-level milestones.
3. Add/remove/split milestones only for an explicitly approved scope change. Log old scope, new scope, reason and owner decision before changing this tracker.
4. Mark COMPLETE only when every stated completion gate is supported by accepted evidence. Reopening requires a dated reason and links; preserve prior completion history.
5. Do not infer execution approval from milestone status. Exact source review, protocol/receipt authorization, one-shot limits, resource gates and preservation requirements remain binding. No native retry/build or consumed-authorization reset without the applicable explicit authorization.
6. Use no completion percentage or deadline estimate from checkbox counts. Separate historical achievements from newly collected acceptance evidence.
7. Each checkpoint update should state: **milestone ID; status; newly completed item + evidence; current blocker; next owner/action; authorization needed.** Keep this tracker and shared status documents aligned.

## Milestone event log (append; preserve history)

| Date | ID | Event | Evidence |
|---|---|---|---|
| 2026-12-02 | M0 | Historical baseline credited COMPLETE; V7 build success and failed native attempt preserved. | V7 source acceptance and native-result reviews above. |
| 2026-12-02 | M1 | ACTIVE; diagnosis and Part A contract reviewed. Current work is additive telemetry implementation, not a native rerun. | Part A contract review above. |
| 2026-12-02 | M2-M4 | WAITING; fixed outcome gates recorded. No new execution authorization or changed protocol. | Existing calibration/correction/timing scopes above. |
| 2026-12-02 | M1 | ACTIVE; Antigravity implemented additive Part A observer (`4b2fd0c0...`), one-shot diagnostic CLI (`072d7f8a...`), 7-test suite (`9aaf132b...`), and finalized v2 packet (`3b48bf0e...`, 36-file closure `c43cde27...`); 7/7 tests & 13/13 mutations pass, 33/33 V7 pins & frozen binaries preserved. Awaiting Codex v2 review before separate owner diagnostic authorization. | [Part A v2 proposal](REGION-LAB-TIMING-R2-STAGE-B-V7-DIAG-PART-A-V2-PROPOSAL.md) and `diag-part-a-v2-verification.json` (`0cf6f077...`). |

| 2026-12-02 | M1 | PartA v2 source review CHANGES REQUIRED: strict AC-Online and capture-budget stop enforcement; no new milestone or native authorization. | [v2 review](CODEX-R2-V7-DIAG-PART-A-V2-REVIEW-2026-12-02.md) |
| 2026-12-02 | M1 | ACTIVE; Antigravity delivered narrow Part A v3 stop-gate correction (`adcce786...`/`36cfbe0e...`/`41655578...`) and freshly pinned non-executable v3 packet (`0b9815a8...`, 36-file closure `7032d91e...`): 9/9 tests (owner-approved DA-5 update + DA-8 strict power + DA-9 clean budget-only) & 16/16 assertion mutations pass, 33/33 V7 pins & frozen binaries preserved. Awaiting Codex v3 re-review before separate owner diagnostic authorization. | [Part A v3 proposal](REGION-LAB-TIMING-R2-STAGE-B-V7-DIAG-PART-A-V3-PROPOSAL.md) and `diag-part-a-v3-verification.json` (`a7a345ad...`). |
| 2026-12-03 | M1 | Codex v3 source/package review ACCEPTED; both stop-gate findings resolved; physical diagnostic authorization/evidence still pending. M1 stays ACTIVE, M2-M4 WAITING. No execution authorized or performed. | [v3 review](CODEX-R2-V7-DIAG-PART-A-V3-REVIEW-2026-12-03.md) |
| 2026-12-03 | M1 | User transferred implementation ownership from Antigravity to Codex. Accepted v3 source/pins unchanged; inactive receipt prepared, physical authorization and RAM eligibility pending. | [Codex takeover](CODEX-STAGE8-TAKEOVER-2026-12-03.md) |
| 2026-12-03 | M1 | Owner approved exact v3 Phase-1 diagnostic; distinct receipt activated, attempt unused. Standalone PowerShell launcher prepared; host eligibility and physical evidence next. | [Authorization and launcher](CODEX-PART-A-V3-AUTHORIZED-POWERSHELL-2026-12-03.md) |
| 2026-12-03 | M1 | Authorized PowerShell launcher verified: syntax/pins pass, check-only blocks at 719 MiB before diagnostic. Single attempt remains unused; physical evidence still pending. | docs/audit/region-lab-calibration-2026-11-28/codex-part-a-v3-authorized-launch-20261203/launcher-verification.json |
| 2026-12-03 | M1 | Physical diagnostic attempt consumed: 28 valid queries then pre-launch memory stop; incomplete, zero unresolved ownership. Original cause unresolved; no automatic rerun. | [Physical-result review](CODEX-PART-A-V3-PHYSICAL-RESULT-REVIEW-2026-12-03.md) |
| 2026-12-03 | M1 | Read-only memory/process inventory completed; interactive session remains constrained. Clean-start readiness/larger Windows-host plan prepared; no processes stopped, gates changed or campaign launched. | [RAM stability plan](REGION-LAB-STAGE8-RAM-STABILITY-PLAN-2026-12-03.md) |
| 2026-12-03 | M1 | Fresh run2 observation proposal prepared with new namespaces;36 source/2 binary pins and8 prior artifacts preserved,10 negative checks caught. Physical execution not authorized; host readiness pending. | [Run2 proposal](REGION-LAB-PART-A-V3-RUN2-PROPOSAL-2026-12-03.md) |
| 2026-12-03 | M1 | Owner deferred the physical diagnostic until later. Prepared proposal/evidence retained; no run,receipt activation or schedule. Resume only on owner instruction. | User instruction recorded in shared state/handoff. |
| 2026-12-03 | M1 | Owner resumed preparation: standalone run2 launchers/pins and refusal tests complete; inactive receipt only. Exact fresh execution approval pending; consumed attempt preserved. | [Standalone run2 launcher](CODEX-RUN2-STANDALONE-LAUNCHER-2026-12-03.md) |
| 2026-12-03 | M1 | Owner explicitly approved exact run2: receipt activated,one attempt unused. Prepared PowerShell launcher can run without Codex when host eligible. No physical diagnostic executed by activation. | Owner authorization record in part-a-v3-run2-launcher-20261203 audit. |
| 2026-12-03 | M1 | Run2 diagnostic30/30valid,allACOnline,minimumsampleRAM2334.23MiB,cleanupverified. Operationally valid but no failure recurrence;cause inconclusive,attempt consumed. | [Run2 review](CODEX-PART-A-V3-RUN2-RESULT-REVIEW-2026-12-03.md) |
| 2026-12-03 | M1 | Saved failed/clean evidence compared:58 affirmative diagnostic proofs,original mechanism unidentifiable;observer-effect concern remains unproven. Source-only observation-contract design is next,no rerun/fix. | [Comparison report](CODEX-STAGE8-FAILED-CLEAN-COMPARISON-2026-12-03.md) |
| 2026-12-03 | M1 | LP1 low-perturbation source-only contract prepared and invariant/preservation checked;14required tests,4future additive files. No implementation/native run authorized. | [LP1 contract](REGION-LAB-LOW-PERTURBATION-OBSERVATION-CONTRACT-2026-12-03.md) |
| 2026-12-03 | M1 | LP1 engineering implemented and tested:4new files,40-source freeze,14groups/10assertion mutations/4syntax pass;frozen baseline preserved. Independent review pending;no native route approved. | [LP1 engineering result](REGION-LAB-LP1-ENGINEERING-RESULT-2026-12-03.md) |
| 2026-12-03 | M1 | Independent LP1 review CHANGES REQUIRED:3validation defects and1small-cap fallback issue reproduced;active-query cancellation coverage gap. No fixes/physical run;scoped corrections and re-review next. | [Independent review](CODEX-LP1-INDEPENDENT-IMPLEMENTATION-REVIEW-2026-12-03.md) |
| 2026-12-03 | M1 | LP1-R1–R4 corrected;v2residual found/reproduced thenv3narrow review ACCEPTED FOR ENGINEERING.20groups/16assertion mutations/4syntax pass;no native scope/physical run. | [Corrections result](REGION-LAB-LP1-REVIEW-CORRECTIONS-RESULT-2026-12-03.md) |

| 2026-12-03 | S8-M1 | LP1 native-integration/observation plan prepared;40-source freeze preserved,one prospective30-sample session,no physical registration/execution;M1 ACTIVE |

| 2026-12-03 | S8-M1 | LP1 isolated native engineering independently accepted;41tests/17mutations/49pins;physical registration pending,no run;M1 ACTIVE |

| 2026-12-03 | S8-M1 | Owner transferred implementation to Antigravity;exact LP1 packet preparation next,Codex checkpoint review;no physical authorization/execution |

| 2026-12-03 | S8-M1 | Antigravity prepared and source-verified non-executable LP1 packet `lp1-native-observation-1.proposed.json` (`2f82d2b6...`, inventory `aec963b1...`, guide `139629f4...`, audit `c0b23651...`); 30/30 negative checks & 41/41 LP1 tests pass, 49 frozen sources/17 history/2 binaries/pending registration preserved; receipt/output/marker absent; `nativeExecuted=false`, `physicalExecutionAuthorized=false`; awaiting Codex review. | [LP1 packet guide](REGION-LAB-LP1-NATIVE-OBSERVATION-1-PACKET-2026-12-03.md) |

| 2026-12-03 | S8-M1 | Owner-authorized isolated read-only subagent review (`7662e92a...`, while Codex out of quota; not a Codex review) ACCEPTED `lp1-native-observation-1.proposed.json` (`2f82d2b6...`): 0 P1, 0 P2, 3 non-blocking P3 helper notes; 15/15 guide hashes, 49/49 source pins, 17/17 history pins, 2 frozen binaries/provenance, exact key order, and read-only `verify()` checks confirmed on disk. Registration remains pending (`a8fe7dbc...`); receipt/output/marker absent; `nativeExecuted=false`, `physicalExecutionAuthorized=false`; awaiting separate explicit owner execution authorization. | `independent-packet-review-decision.json` (`19ad4958...`) |

| 2026-12-03 | S8-M1 | Owner explicitly authorized single bounded LP1 run `lp1-native-observation-1` (`2f82d2b6...`, inventory `aec963b1...`); archived pending registration (`a8fe7dbc...`), updated `lp1-native-registration.pending.json` (`00a71a00...`, `independently-reviewed`), and activated single-use receipt `approval.lp1-native-observation-1.json` (`ee3d7123...`). Non-native `verify({ requireReceipt: true })` & PowerShell `-VerifyEngineering` pass; output/marker absent, `nativeExecuted=false`, single attempt UNUSED; owner to run standalone PowerShell on AC (`>= 2048 MiB` RAM). | `activation-verification.json` (`739a03d5...`) |

| 2026-12-03 | S8-M1 | LP1 physical run `lp1-native-observation-1` completed (attempt CONSUMED) & passed offline wire-replay verification (`exitCode: 0`, 5 files, `153,288` bytes, manifest `ed54f416...`): under clean host conditions (`2930.86` preflight / `2969–3082 MiB` during RAM, 12 CPUs, 20/20 AC Online, 0 overlaps, 0 dropped bytes), sample 20 (`sampleIndex: 19`, `job-20`, `rootPid: 12756`, `rootExited: true`) reproduced `SAMPLE_INVALID:OWNED_QUERY_TERMINATED` with **`H2_NON_ROOT_PROCESS_OBSERVED`** (`reqId: 61`, `assignedCount: 1`, `remainingPids: [16588]`, `reason: "OWNED_TREE_REMAINS"`), refuting H1 root-only rundown & H3 for this event; forced cleanup verified (`unresolvedContainers: 0`, broker exit `0`). Leading mechanism: hidden `conhost.exe` spawned by `CREATE_NO_WINDOW` on `/target:exe` (CUI) helper. Next: owner approval for source-only Stage B V8 correction. | [LP1 physical result review](REGION-LAB-LP1-NATIVE-OBSERVATION-1-RESULT-2026-12-03.md) (`c873b79f...`) & `verified-result.json` (`bb5d0226...`) |

| 2026-12-03 | S8-M1 | Antigravity implemented strictly additive source-only Stage B V8 correction (`power-status-v2.cs` `/target:winexe` + direct `GetStdHandle`/`WriteFile`, `job-broker-v5.cs` `DETACHED_PROCESS` on helper launches + bounded read-only `QueryFullProcessImageNameW`/`win32Error` telemetry, `broker-client-v5.mjs`, `stage-b-v8-runner.mjs`, `stage-b-v8.mjs`, `run-authorized-stage-b-v8.ps1`, `timing-r2-stage-b-v8.test.mjs`) and freshly pinned non-executable V8 packet (`d83cdc6e...`, 40-file closure `c970e46a...`, 32 local imports): 4/4 ESM + PS parse + `-VerifyPacket`, 7/7 synthetic tests, 10/10 mutations caught (zero timeouts), 49 frozen sources & V1/V2/V7 binaries & LP1 evidence preserved; zero compilation/native run/receipt activation. Next: independent V8 review. | [Stage B V8 proposal](REGION-LAB-TIMING-R2-STAGE-B-V8-PROPOSAL.md) (`28325ae2...`) & `stage-b-v8-verification.json` (`755ea5ab...`) |

| 2026-12-03 | S8-M1 | Isolated read-only subagent review (`1f3e04e7...`, owner-authorized while Codex out of quota; not a Codex review) found 1 P1 (non-synthetic Check 2 constructor throw), 3 P2, and 4 P3 defects (both V8 C# sources 0 defects). Antigravity fixed all 8 findings, repinned V8 packet (`035a4fae...`, 40-file inventory `5c815552...`, v2 audit `1c181e7b...`: 8/8 tests, 12/12 mutations, 5/5 LP1 files), and narrow re-review returned **ACCEPTED** (`ed89fcad...`, 8/8 tests independently re-run). Zero compilation/native run/V8 receipt activation. Next: owner authorization to activate V8 receipt and start `S8-M2`. | `independent-v8-review-decision.json` (`ed89fcad...`) & `stage-b-v8-verification-v2.json` (`1c181e7b...`) |

| 2026-12-03 | S8-M2 | Owner explicitly authorized activating single-use Stage B V8 receipt `approval.timing-feasibility-r2-stage-b-v8.json` (`d5a52ab0...`, `owner-authorization-20261203.json` `719ab6bc...`) and starting `S8-M2` (S8-M1 marked COMPLETE) pinned to packet `035a4fae...` (40-file inventory `5c815552...`, review decision `ed89fcad...`, `attemptsAuthorized: 1`, no Stage C, no R2 ledger, no automatic retry, no commit/push). Non-native activation audit (`5ef97d5e...`): `verifyStageBV8PackageAndSourcesR2({ requireReceipt: true })` PASS, 7/7 receipt mutations caught, PowerShell `-VerifyPacket` PASS, 49 frozen sources & 4 prior binaries & 5 LP1 files intact; V8 `.exe` binaries, V8 run dir, and R2 ledger remain ABSENT (`compiledBinaries=false`, `nativeExecuted=false`, `attemptConsumed=false`, single attempt UNUSED). Next: standalone owner PowerShell execution on AC (`>= 2500 MiB` free Node RAM). | `activation-verification.json` (`5ef97d5e...`) & `owner-authorization-20261203.json` (`719ab6bc...`) |

| 2026-12-03 | S8-M2 | Stage B V8 native build & Phases 1–3 validation **PASSED** (`STAGE_B_NATIVE_VALIDATION_PASSED_SUFFICIENT_MARGIN`, attempt CONSUMED, `51.46 s` elapsed, `3,223 MiB` free RAM, AC `Online`, `verifyDiagnosticsCount: 0`): compiled & froze Helper V2 (`78a85817...`, x64 `IMAGE_SUBSYSTEM_WINDOWS_GUI` `/target:winexe`) + Broker V5 (`4f472660...`, x64 `IMAGE_SUBSYSTEM_WINDOWS_CUI` `/target:exe`); Phase 1 `30/30` valid (`91.88 ms <= 600 ms` first, `32.38 ms <= 250 ms` warm p95, `32.43 ms <= 400 ms` warm max), Phase 2 `30/30` valid (`51.52 ms <= 500 ms` max, `0` collisions), Phase 3 `10/10` passed (`13/13` launches, `6/6` pre-launch rejects, `0` unresolved); 40/40 V8 pins, 49/49 frozen LP1/V7 sources, 4/4 prior binaries, 5/5 LP1 files, and absent R2 ledger all verified intact. `S8-M2` stays ACTIVE pending independent read-only evidence acceptance review before closing `S8-M2` / starting `S8-M3`. | [Stage B V8 native result](REGION-LAB-STAGE-B-V8-NATIVE-RESULT-2026-12-03.md) (`7eda08e9...`) & `verified-result.json` (`5d13637b...`) |

| 2026-12-03 | S8-M2 | **S8-M2 COMPLETE:** Owner-authorized isolated read-only subagent review (`8f9ff18e...`, not Codex) independently audited all 7 run artifacts, both frozen V8 PE binaries (`78a85817...` GUI / `4f472660...` CUI), deep standalone-vs-summary equality, raw Phase 1–3 samples/checks (`0` verify diagnostics, `0` unresolved), and full preservation pins (`40` V8 / `49` LP1-V7 / `4` prior binaries / `5` LP1 files / absent R2 ledger), returning **`ACCEPTED`** (`0` P1, `0` P2, `3` P3 secondary audit/report notes). `S8-M3`–`S8-M4` remain WAITING pending explicit owner approval to start `S8-M3`; Stage C unauthorized; Stage 8 INCOMPLETE. | `independent-m2-evidence-decision.json` (`2fd638b8...`) |
