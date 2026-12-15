# M4 broader runtime/load qualification plan

Date: 2026-12-13 (Asia/Dhaka). Status: PLAN PREPARED; NOT AN EXECUTION PACKET. M4 ACTIVE; Stage9 INCOMPLETE.

## Decision and objective

Prepare one fresh, standalone, serial **14-cell V18 runtime/load screen** with the current2048MiB host gate and every existing workload, timing, overhead, native-containment and cleanup rule unchanged. Do not lower the RAM gate, repeat the idle capture, reuse a consumed receipt, splice earlier passing cells, add repetitions or change OS timer/priority/power settings. This task creates planning/evidence only; no registration, receipt activation, runtime modification or physical invocation is authorized or performed.

The screen qualifies the existing measurement runtime and observer overhead. It does not establish numerical accuracy of connection pools, breakers, retries, autoscaling or DNS, production workflow acceptance, M6 containment release acceptance or completion of Stage9.

## Evidence informing the decision

The retained two-probe engineering diagnostic was corrected-verifier checked offline:364pins,261manifest entries,2native raw replays,41external observations,360local rows and41AC proofs. Lowest local available RAM2371.5MiB; lowest external reading2372MiB; parent peak local RSS159.5859375MiB; page-output maximum0/s. The100RPS/2000-request HTTP B probe had dispatch p99=0.1397ms,max=4.6646ms and no evaluation failures. Native closure/streams/terminal evidence passed. See REGION-LAB-STAGE9-M4-MEMORY-VERIFIER-V2-2026-12-13.md.

This leaves a measured323.5MiB margin above2048 during those probes. It supports proceeding with registration readiness under comparable quiet standalone conditions, not a guarantee that the full suite fits. Whole-Job peak and between-sample peaks remain unknown. The whole-Job256MiB limit is a native commit constraint, not a measured physical-RAM peak or total host/process-tree consumption.

The engineering capture differs from qualification: parent heap96MiB, coalesced resource checks, additional external observer, healthy hold3s and only two cases. Qualification retains its original parent launch arguments, original healthy fixture and no added external observer. Do not silently apply the diagnostic1536MiB stop,96MiB parent heap or192MiB sampled RSS stops to qualification. Their absence is not permission to weaken existing native/resource rules. No measured parent-memory improvement or worst-case suite peak is claimed.

## Fixed execution matrix and order

| Order | Cell | Expected evidence/outcome | Maximum per-cell setup + measurement + drain + cleanup |
| --- | --- | --- | --- |
| 1 | control-healthy | DONE, normal cleanup, forceUsed=false | 21s |
| 2 | control-stall | WORKLOAD_LOOP_STALL, forced contained cleanup | 21s |
| 3 | control-crash-descendant | CHILD_CRASH, descendant exercised, forced cleanup | 21s |
| 4 | control-no-hello | ACQUISITION_CUTOFF, forced cleanup | 21s |
| 5 | control-leak-after-done | DONE plus verified forced cleanup of retained work | 21s |
| 6 | control-orphan-after-intermediate-exit | DONE; leaf observed after intermediate close; forced cleanup | 21s |
| 7 | power-30 | Exactly30power samples, each<=1200ms, all helpers closed and AC online | 51s |
| 8 | http-2000, B | Exactly2000successful verified responses at100RPS, no late/early/missing roots | 33s |
| 9 | overhead-1-A | Same HTTP workload; A observer instrumentation disabled | 33s |
| 10 | overhead-2-B | Same workload with B instrumentation | 33s |
| 11 | overhead-3-B | B | 33s |
| 12 | overhead-4-A | A | 33s |
| 13 | overhead-5-A | A | 33s |
| 14 | overhead-6-B | B | 33s |

All cell definitions are copied byte-equivalently at the JSON-data level from workload-contract-v18.mjs/qualification-preparation-v5.mjs. Intentional fault controls pass only when their declared failure detection, forced cleanup, descendant/ordering proof and raw replay pass; they are not expected to behave like healthy cells.

Total serial cell envelope408000ms (6min48s), within the existing checked450000ms (7min30s) campaign budget. This is a maximum declared envelope, not a promised elapsed duration. Parent checks depend on scheduling; independent native cutoffs protect each armed Job. Do not advertise the entire parent campaign as an OS-enforced wall-time sandbox. Keep existing setup/drain/normal/cleanup cutoffs unchanged; the500ms transport/outer reconciliation setting is distinct from5000ms per-cell cleanup.

## Unchanged mandatory gates

| Area | Existing requirement |
| --- | --- |
| Host | Windowsx64/pinned Nodev24.14.1,>=2048MiB available,>=4logical CPUs, AC online |
| Host resource observation | Existing100ms polling plus launch checks; no missing/invalid/below-threshold observations;<=1000ms resource coverage gaps across bracketed cases |
| Power coverage | Existing1000ms parent polling with explicit per-cell pre/post proof; helper<=1000ms; power gaps/freshness<=2000ms; separate power-30 samples<=1200ms |
| Workload Job | 268435456bytes commit,32processes,kill-on-close,no-breakaway,non-inheritable Job handle; assign/attest before resume |
| Identity/provenance | Exact packet/rules/profiles/run/nonces/source/binary bytes; private authority and native PID/creation-time/raw-wire evidence |
| HTTP | 2000roots,100RPS,22s measurement window,original1s request deadline,verified200/body,outcome success,no early sends/no late responses/no missing roots,closed sockets/requests |
| Generator | Per-HTTP-cell nearest-rank dispatch lag p99<=5ms,max<=50ms |
| Paired overhead | Signed B-minus-A p99-lag delta<=2ms AND response-p50 delta<=1ms, for each of all3fixed pairs |
| Closure | Empty owned Job,root exited,channels/readers/writes/launches/commands and tracked JS resources closed,terminal persisted,raw replay matches; do not invent unavailable root exit codes |
| Data/work bounds | Existing max32pending HTTP,22000records,8192byte frames,1MiB child event budget,4MiB stdout/4096stderr; campaign writer16MiB/file,256MiB total; no extra instrumentation |
| Retry/acceptance | One invocation,one attempt,no rebuild,no automatic retry/partial resume/best-run selection; every required cell and pair passes |

Overhead order is A,B,B,A,A,B. Pair(A,B)=(overhead-1-A,overhead-2-B),(overhead-4-A,overhead-3-B),(overhead-5-A,overhead-6-B). Preserve signed deltas exactly; do not substitute absolute values, average across failed pairs, reorder after observation or count the separate http-2000 B probe as a pair member. Native containment is identical in both variants; only instrumentation differs.

## Sequential preparation and execution checkpoints

### R1 — exact source-only readiness and fresh inactive registration

1. Reverify the reference V18 packet336pins, selected16plan-source pins and retained memory/verification evidence. Preserve all previous failed/spent registrations and successful engineering artifacts.
2. Inspect complete-suite retention/work bounds before proposing execution: original host gate appends resource rows on explicit checks as well as100ms timer; campaign retains per-cell metrics/raw artifacts. The diagnostic's coalesced guard does not establish the full gate's retained-row/memory bound. Use offline fixtures/static bounds to check the full serial path, artifacts and cleanup. If an implementation defect requires change, stop context-only packaging, document a scoped additive correction and reverify it; do not silently alter runtime methodology or thresholds under this plan.
3. Confirm current V18 full-campaign receipt persistence/verifier relationship. Unlike the engineering bug, workload-campaign-v18.mjs uses saveBytes to preserve original receipt bytes. Regression-test exact receipt/intent/terminal/host/raw replay and negative/tamper paths using offline data; the diagnostic-specific V2 CLI must not be substituted as if it verifies14-cell qualification.
4. Prepare a fresh context-only packet tentatively named **s9-m4-workload-v18-20261213-screen2**, directory docs/audit/s9-m4-workload-v18-screen2-20261213. Refresh every run/profile ID, nonce, packet/receipt/attempt/case path and related hash. Keep V18 implementation/native binaries/environment,cell/rule/policy bytes and launcher behavior unchanged. New identity must not duplicate a consumed attempt.
5. Include exact transitive import/source/binary closure, selected driver, unchanged launch arguments/environment, output bounds, all14cases, serial/campaign budgets, inactive receipt and activation plan. Verify PowerShell5.1 parse and review-only behavior, strict context/authority rejections and no active receipt/marker/run. Do not rerun inactive-only tests against an already activated historical packet; add new state-appropriate tests without changing older assertions.

Exit:R1's exact packet and offline evidence are concrete and reviewable. This planning task does not claim R1 completed or create the proposed directory.

### R2 — exact package review and separate owner approval

Review source/closure/native pins, full matrix/gates, original-byte receipt verification, failure cleanup, bounded retention and all unresolved limitations. Publish exact packet/activation-plan/rules hashes and run ID. The historical rules object includes DRAFT_NOT_OWNER_APPROVED; preserve its frozen bytes and require qualificationRulesApproved=true in a newly and explicitly approved receipt, never infer approval from that label or an old receipt.

Only after the owner authorizes that exact packet/plan/run and one-attempt terms may activation occur. Approval of this planning work or a diagnostic receipt is not approval of a future14-cell screen. No compilation or changed OS settings are proposed. If any methodology changes, present them separately before authorization.

### R3 — owner standalone screen, one invocation

Keep AC connected and use the quiet standalone conditions from the successful capture: close Codex/unused applications,leave laptop idle,no frontend/backend/Docker/build/test/browser campaign in parallel. Do not stop owner services automatically or alter security software. Starting headroom comparable to the successful prelaunch roughly2474–2540MiB is useful context, not a new eligibility gate or a guarantee. Do not impose a new3GiB requirement or substitute virtual commit for physical RAM.

The existing launcher verifies pins and takes3advisory host readings first. If advisories fail before the manual marker, no measurement is invoked; preserve the output and stop rather than auto-looping. Creating the exclusive manual marker consumes the standalone invocation; ledger creation consumes the campaign attempt before embedded eligibility/native launch, including embedded failure. Either consumed marker/ledger forbids reusing the registration. Run all cases serially under the existing fail-fast behavior. A case/gate failure stops the remainder and retains missing cells as missing; no picking up where it stopped.

The new exact command is supplied only after R2 approval/activation. Do not execute the old consumed V18 or engineering launchers as a shortcut.

### R4 — evidence review and runtime-load decision

Preserve stdout/stderr, active original receipt bytes, registration/attempt/case intents, per-cell intent/terminal/raw/native transcripts,host resources/power,analysis and all byte hashes. Capture missing/failed output too. Verify all14cases in order, native profile/identity/wire provenance, lifecycle control outcomes, host-window coverage, every HTTP sample/timing/resource constraint and all3paired deltas. Recompute rather than trusting runtimeQualified from the console. Use the matching frozen V18 verifier or a separately reviewed additive verifier if a source-only defect is identified; never edit measured bytes to make verification pass.

Only complete valid evidence with every mandatory gate passing can produce **RUNTIME_LOAD_QUALIFIED**. A failed/incomplete/resource-blocked screen stays failed/incomplete; retain it and diagnose before any separately approved new registration. Successful qualification does not set numerical acceptance or productionCalibrated true and does not close M4/Stage9. No new workload memory total is inferred from sampled free RAM.

## After runtime/load qualification

M4 still needs separately predeclared controlled acceptance for the five extensions and real-backend workflows. Resolve independent physical references/prediction mapping, exact fixtures/samples/lifecycle checks/arrival identities/limits and any disjoint fit/held-out data before collection. Existing candidate families include pool healthy/burst,breaker+shared retries,autoscaling ramp,DNS with/without application fallback and all-five composition; these are not newly frozen/authorized by the runtime screen. Verify save/reopen/revisions,run/cancel,comparison and exports with real isolated authentication/backend persistence. Follow the fixed M5performance/a11y,M6security/reliability/resource and M7production rehearsal/release gates; no additional milestones are invented.

## Planning validation and preservation

Machine plan: docs/audit/s9-m4-runtime-load-plan-20261213/runtime-load-plan.proposed.json (SHA256fe024c003685e3cf537f6f9bd9592f99becaf422c59cfaf3e86113f483d471b3). Verifier:verify-plan.mjs. It checks16source pins,336reference packet pins,158retained evidence hashes,all14cells,408000/450000budgets,all3pair mappings and exact source limits. Twelve altered-plan checks reject lower RAM/looser timing or overhead/changed Job cap/missing cells/reordered pairs/retries/splicing/heap changes/premature execution authorization. These are documentation/source-consistency checks, not runtime tests or physical acceptance. A read command initially used unsupported shell brace syntax; corrected to explicit paths; no files or workloads were affected.

No runtime source,existing tests,thresholds,native binaries,measured artifacts or prior registrations changed. No physical collection/native loading/receipt activation/model fitting/service change/commit/push. Solo,no subagents. New planning files/shared status remain uncommitted. Claim released. Next authorized source task after this plan: R1 readiness and fresh inactive registration preparation.
