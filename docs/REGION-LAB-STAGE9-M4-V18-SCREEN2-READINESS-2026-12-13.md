# Full-suite retention readiness and fresh inactive V18 screen2

2026-12-13, Asia/Dhaka. R1 source-only readiness COMPLETE for the declared matrix; packet READY FOR EXACT REVIEW. M4 ACTIVE; Stage9 INCOMPLETE. No execution authority is granted by this report.

## Outcome

Audited the full14-cell V18 source path and ran every case serially through the unchanged injected reference-wire session, raw replay, evaluator and host coverage logic. Prepared a fresh context-only inactive registration after the checks passed. No runtime/native/test implementation was changed, no live host counters were sampled, and no actual workload/helper/Worker/HTTP listener/receipt activation/build was invoked.

## Retained-resource analysis

The campaign keeps resource and power histories,14small evaluation rows,14case windows and the current case result. It persists each case result rather than retaining every completed raw result in its rows array. Current raw transport/session records and serializer/structuredClone copies still create transient parent-memory cost; this audit does not assign a numeric parent-heap/RSS or whole-Job peak guarantee.

Call-site review found no host-resource check in the precision wakeup/IPC polling loop. Resource checks occur at100ms timer ticks,4times per parent power operation and7non-power launch/finalize points per case, plus one final resource read. Parent power operations comprise1000ms timer polls and28explicit pre/post calls. Under declared timer cadence, a successful campaign ending before450000ms therefore schedules at most4500resource ticks,450power polls,478total power rows and6511resource rows. This is a conditional source/cadence estimate, not a new hard row cap, an OS timing guarantee, or a guarantee about arbitrary failed/blocked parent execution after the deadline. The qualification host-coverage rules and checked deadline remain mandatory; delayed/invalid coverage cannot be accepted. No new sampling/coalescing policy was substituted.

Conservative JSON row-size checks (160bytes/resource,512bytes/power plus separators/header) put that scheduled successful host record at1297581bytes, below the16MiB per-artifact writer cap. Original bounds remain16MiB/file and256MiB total output. JSON.stringify/structuredClone happen before writer rejection, so byte caps do not constitute OS-enforced parent memory containment. M6's release containment gate remains open.

### Complete injected suite observations

| Item | Injected result |
| --- | --- |
| Cases, native reference raw replays and expected control outcomes | 14/14 pass |
| A/B paired evaluation and host coverage | Pass in injected reference model only |
| Virtual elapsed time | 155575ms; not measured hardware runtime |
| Host resource/power rows | 2386 /183 |
| Serialized host JSON | 170174bytes |
| Case/host/analysis JSON writes | 54187381bytes total |
| Largest simulated JSON file | 3733323bytes |
| Fresh full registration JSON | 150653bytes |
| Modeled output plus registration,case-intent and analysis/manifest allowances | 56623602bytes |
| Outstanding modeled timers after closure | 0 |

The file/total figures fit existing caps with margin for this fixture trace. They are not a worst-case bound for arbitrary native output/adversarial data, a physical memory benchmark or controlled numerical acceptance. Native/stdout/event/record caps and explicit writer failures remain unchanged. Power helper calls are modeled, not physically launched. The14injected cases cannot replace the separately authorized physical suite.

## Receipt persistence and saved-run readiness

Confirmed full workload-campaign-v18.mjs uses saveBytes('receipt.json',Buffer.from(s.receiptBytes,'base64')), preserving the authority bytes exactly. It therefore does not inherit the engineering diagnostic's compact-copy formatting defect. No change to the frozen full-runtime verifier is needed for that defect, and the diagnostic-specific V2 verifier is not substituted for14-cell acceptance. Full campaign verifier/raw/intent/terminal/host analysis code is unchanged; its complete physical saved-run result is still pending.

## Fresh exact inactive registration

- Directory: docs/audit/s9-m4-workload-v18-screen2-20261213/
- Packet: runtime-qualification.proposed.json
- Packet SHA256: f0f7da535accb54c174ab2b99ba578ebdbe783cde5f68646e9e447796d095912
- Activation plan SHA256: 0e9f36d3ee959a2bcd3ba004eab9d9f2e4ced69e64376123254e4ec8edb7c9a4
- Run: s9-m4-workload-v18-20261213-screen2
- Rules SHA256: 62f74fe282d6b135d5c004c6213149f058b51a83b0c4195ad2a627337b05659f
-346pins/20runtime imports; all336prior pins unchanged;173prior review/evidence inventory entries checked, including158retained measured/review files.
-14new profile run IDs/nonces/paths; all non-context packet/profile fields identical to the reference. Exact launcher bytes unchanged.
- Active receipt, manual marker and run directory absent.0invocations/0attempts consumed. Owner authorization and qualificationRulesApproved remain unset/false in approval.inactive.json.

No parent96MiB heap flag,1536MiB diagnostic gate,extra observer,altered environment,new native binary or changed process topology was introduced. Reference2048MiB/fourCPU/AC,256MiB native Job/32process,5ms-p99/50ms-max generator,2ms/1ms signed paired-overhead gates,14cells/threepairs,408000ms serial envelope/450000ms checked campaign budget and all cleanup/input/output limits remain unchanged.

## Offline checks and preservation

-256/256 retention plus frozen V18/boundary tests passed:7new retention checks and249prior tests.
-14/14 new inactive-registration tests passed;270total checks across the two runs.
-10additional proposal-drift rejections in preparation; missing active receipt rejected.
-4/4 syntax-valid in-memory source faults detected: removing RAM,CPU,deadline and resource-retention guards. Frozen files were not edited.
-6new ESM files parsed,unchanged launcher passed Windows PowerShell5.1 review-only mode with no advisory/CIM or measure invocation.
-336original packet pins and158prior measured/review artifact hashes independently checked after preparation; no measured files changed.

The eight old workload-package-v18.test.mjs tests were not run against the consumed historical packet because that file asserts the old receipt/run/marker are absent. No old test/assertion was changed, deleted or weakened. Fourteen fresh-registration tests cover the new inactive state, exact closure,nonce/path binding,drift rejection and missing authority. Prior fault evidence remains historical; new four-fault results are reported separately. Initial reads referenced a nonexistent wire-session filename/glob; corrected to exact discovered paths with no mutations or execution effects.

Evidence: docs/audit/s9-m4-retention-review-20261213/retention-result.json,tests-final.log,faults-final.log,readiness-final.json and scripts; fresh package's package-verification.json,registration.test.mjs,tests-final.log,standalone-review-only.log and artifact-inventory.json.

## Exact review and separate authorization next

Review the source inventory, conditional retention estimate,model-versus-physical limits,unchanged launcher/parent arguments,fresh profiles and exact hashes above. This report is solo source/readiness verification, not an independent-review claim. No physical performance or full-suite parent memory guarantee is asserted. If exact review accepts the package, obtain separate owner approval before activation or -Execute.

Proposed authorization, not yet granted:

> I authorize activating the V18 runtime/load screen2 receipt for packet f0f7da535accb54c174ab2b99ba578ebdbe783cde5f68646e9e447796d095912, activation plan 0e9f36d3ee959a2bcd3ba004eab9d9f2e4ced69e64376123254e4ec8edb7c9a4, run s9-m4-workload-v18-20261213-screen2. Exactly one standalone14-cell invocation with all unchanged qualification rules,2048MiB host gate and native limits; no retry,rebuild,partial resume or splicing. I understand the manual invocation marker/attempt ledger prevents reuse, including failure after embedded eligibility checks, and this screen does not grant numerical acceptance or complete Stage9.

After approval, activate only the exact reviewed receipt and provide the new standalone launcher command. Owner keeps AC connected,closes Codex/unused apps,leaves laptop idle and runs once. Existing advisory failures before marker creation stop without invoking measurement; failure after the exclusive marker/ledger consumes the respective invocation/attempt. Preserve all outcomes and do not auto-retry. Old consumed qualification/engineering launchers remain untouched.

After successful physical runtime/load verification,M4 controlled extension accuracy acceptance and real-stack workflows remain; M5–M7 remain under the fixed ledger. No commit/push performed. New source-only audit/package/shared docs remain uncommitted. Claim released.
