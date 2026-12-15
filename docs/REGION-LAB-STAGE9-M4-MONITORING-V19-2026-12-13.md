# V19 parent monitoring correction — source verification complete

2026-12-13, Asia/Dhaka. Task COMPLETE for source implementation/offline verification. M4 ACTIVE; Stage9 INCOMPLETE. No physical run, new receipt or execution packet created.

## Problem and resulting behavior

The consumed V18 screen2 passed14cells/3overhead pairs but failed host coverage:resource1331.6825ms>1000ms and power2205.8056ms>2000ms near terminal persistence/replay. Historical stall attribution remains unproven. This correction removes the identified parent blocking mechanism without changing case boundaries or dismissing those failures.

Added calibration/region-lab/monitoring-v19/. The parent now streams JSON in bounded chunks, awaits asynchronous write/fsync/close, and yields through raw replay. Existing100ms resource/1000ms power timers can run while artifact work waits. Post-cell power proof remains AFTER durable terminal persistence, replay AND full case persistence; it is not moved ahead of expensive work. Recorded result start/end and actual observation times are unchanged; no scheduled/backdated/inferred samples are manufactured.

## Implementation

- artifact-store.mjs: incremental JSON tokens,32KiB write chunks,cooperative token checkpoints,partial-write handling,exclusive create,awaited durability and close,incremental byte hashes. Original16MiB/file and256MiB total caps retained. Store failure latches;partial files remain unqualified and cannot be reported durable. Additional helper bounds128files/256JSON depth are fail-closed work limits,not relaxed qualification rules. Original receipt bytes use writeBytes and remain byte-identical.
- replay.mjs: generator-based V18 raw replay with a yield after each8bounded frame/record steps. Decode/arrival loops also yield. All frozen validation predicates are preserved: reversing the12documented generator/checkpoint transformations reconstructs the frozen replay body exactly (normalized predicate SHA256 f3238b286a606beaf802131fdd89e5199f1dc716a28f4e6fe39098301ff4b253).
- campaign.mjs: integrates asynchronous persistence and cooperative replay into the actual versioned physical parent path and a separately scoped injected test path. Pre/post proofs retain ordering and every case is still serial/fail-fast. Parent power requests are explicitly serialized. Intent persistence past the existing setupDeadline cannot begin native acquisition; terminal persistence past the existing cleanupDeadline cannot commit the lifecycle journal successfully. These checks use the existing recorded deadlines,not extended budgets.
- Monitoring journal records actual write/replay phase times,byte hashes,durability and checkpoint counts. The verifier requires the journal's unique manifest membership,complete write set,ordered exact case indices,correct byte lengths/hashes/checkpoint counts and post proof after persistence. Frozen native/raw/host verification still runs before acceptance.
- authority.mjs/cli.mjs: strict new monitoring policy,parent entry,Node path and complete parent import closure are required. Physical entry is checked before attempt consumption. Old approved V18 packets lack this revision metadata and cannot authorize V19. Injected execution cannot return runtimeQualified:true.

V19 is a parent-tooling revision. The child/wire payload and compatible proposal/receipt envelope remain V18; the native shim protocol remains V8. This deliberately reuses frozen child/native authority and does not rename or change the numerical model. A future packet must explicitly pin the new parent revision; this is not a context-only rerun of V18.

## Safety limits and semantics preserved

Imports reuse unchanged2048MiB available-RAM/fourCPU/AC eligibility,1000ms resource and2000ms power coverage maxima,1000ms parent power-helper limit,5ms-p99/50ms-max generator limits,2ms/1ms signed paired-overhead limits,256MiB native Job/32process containment,original per-case setup/run/drain/cleanup cutoffs and450000ms checked campaign budget. All14cases and3pairs are unchanged. No1536MiB diagnostic gate,physical parent heap flag,native binary,OS timer/priority/power setting,extra JS Worker or workload process was introduced.

Native cleanup and lifecycle proof still come from frozen V18/V8 components. Async I/O failure or missed durability deadline never permits a next case or successful qualification. Async filesystem operations are not an OS-enforced I/O timeout/sandbox: an indefinitely stuck OS operation cannot be promised to join on demand, and qualification cannot succeed without its completion. Per-job parent OS containment remains an M6 gate. Large individual string/deep-equality/hash operations,GC or OS scheduling may still cause genuine stalls; unchanged gap validators reject them. No physical latency/RAM improvement or real-time guarantee is claimed.

## Verification and deliberate faults

Final V19 suite:49/49 tests,serial,128MiB offline heap.249unchanged V18/boundary tests also passed in the earlier combined294-check run (45new at that checkpoint). Final four added checks were run in the final49-test suite:298unique checks across batches,not one298-test invocation. The128MiB setting belongs only to offline test/fault coordinators,not physical launch policy. Eight historical inactive-packet assertions remain unedited and were not run against their consumed old registration; new revision admission tests cover scope/closure/owner boundaries.

The complete injected14-cell slow-I/O integration delayed target terminal fsync1500ms,target case fsync1500ms and replay checkpoints. Recorded maximum resource gap100ms and maximum power gap1000ms. All14reference raw cases/pairs/host coverage and the generated journal passed. Case windows were asserted unchanged and post proofs occurred after durable persistence. This is virtual-clock evidence,not a measured hardware run.

Negative tests retain failure for:

- A genuine1500ms in-case blocking stall and a2500ms post-terminal stall crossing required power coverage.
- Lost power observations during asynchronous persistence,with an observed gap still>2000ms.
- RAM dropping to2047MiB while I/O is pending,even after later recovery.
- fsync/close errors,zero/impossible/partial write counts,file/total budgets and non-durable partial output.
- Late intent persistence (no native acquisition) and late terminal durability beyond existing deadlines.
- Changed parent entry/Node/runtime,missing source closure,changed native policy/monitoring thresholds and premature acceptance.
- Missing/duplicate/unbound/tampered journal files,backdating,post-before-persistence and forged checkpoint counts.

All12syntax-valid source faults were detected against passing baselines:unawaited fsync,unjoined close,removed total cap,invented write progress,removed replay yields,ignored checksum/closure,post-before-persistence,ignored byte hash,unbound monitoring manifest,forged yield count and removed persistence cutoff. Fault copies were disposable;frozen source was not edited.

Cooperative replay matched frozen replay on all14retained physical case transcripts and rejected the same6corrupted copies. The original physical host-coverage failure still fails; nothing was retrospectively qualified.12new ESM files pass syntax checks. All346frozen packet pins and67failed-run/review inventory hashes remain unchanged. No existing implementation or test file was modified.

## Initial failures retained

Initial12-test run:10pass/2fail. A Windows fake-filesystem lookup used a forward-slash key instead of path.join,producing an empty JSON read; fixed the fixture. A1500ms terminal stall was incorrectly expected always to fail resource coverage even after a truthful immediate post-case resource sample; replaced it with a genuine in-case resource-stall test and a separate required-window power-stall test. Existing coverage semantics were not changed to satisfy the fixture.

A new backdating journal fixture initially crossed the prior-write ordering check before reaching the intended native case-end check; adjusted the fixture to target that exact predicate and retained the initial output. Adding the existing cleanup cutoff exposed overlapping failures in the3200ms lost-power fixture; changed its synthetic delay to2400ms and explicitly asserted the observed gap remains>2000ms. A separate6000ms terminal case retains cleanup-deadline rejection. Initial outputs are preserved as initial-tests.log,initial-journal-test.log and initial-cutoff-overlap-test.log. A debugging CIM query was unavailable; it produced no qualification observation or OS change.

## Evidence and next checkpoint

Audit directory:docs/audit/s9-m4-monitoring-v19-20261213/. Key files:verification-final.json,source-inventory.json,tests-final.log,combined-baseline-294.log,faults-final.log,replay-parity.json,replay-transform.json and verify-correction.mjs. The only real filesystem unit exercise wrote a tiny temporary JSON file;no HTTP/helper/native workload or preflight ran. No subagents were used.

Next: prepare and review a fresh V19 inactive qualification packet with exact source/binary hashes,new profile/run/nonces/paths,unchanged14-cell matrix/limits,matching V19 parent CLI and verifier. Required new fields are monitoringPolicy (exact exported monitoringPolicyV19),parentCli(path+SHA256),and parentRuntimeClosure(exact transitive closure). Both legacy child closure and new parent closure must verify. Preserve original-byte owner receipt persistence. Register full postprocessing work/retention and review the new methodology/source inventory before requesting separate execution approval. Do not reuse a V18 launcher/receipt or activate anything automatically.

No physical experiment,native compilation/loading,receipt activation,service/app/OS change,commit or push occurred. New source/audit/shared status are uncommitted. Claim released. M4 controlled numerical acceptance/real-stack workflows and M5–M7 remain open.
