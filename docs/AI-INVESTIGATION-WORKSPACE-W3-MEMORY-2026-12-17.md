# AI Investigation W3 — reduce build manifest overlap and capture compiler memory

2026-12-17. Source correction/preparation complete and reviewed offline. Neither build nor rehearsal has executed. Both receipts remain inactive. W2 is consumed and must not be retried; R5 stays passed.

## Evidence and attribution

W2 controller memory increased from45.89MiB RSS to a peak156.79MiB; its final RSS was155.37MiB. Available host memory crossed the unchanged2048MiB floor at1965.31MiB around13.52s after start. The compiler log had reached optimized compilation with no compiler error recorded. Existing evidence does not attribute all host memory loss to Next.js: compiler-process memory and PowerShell working set were not separately captured. Do not infer measured savings from this correction.

Source inspection found avoidable simultaneous retention: PowerShell parsed the full15,424,359-byte/64049-pin manifest into objects held during compilation; the long-lived Node controller also read/retained its pin array around the compiler invocation.

## Correction

- PowerShell now parses only a2114-byte control.json. Its hash is pinned and its exact contents must equal the registered packet's control projection. All source/dependency pins are still verified in short-lived Node CLI processes before execution. No integrity checks are dropped.
- Preparation/snapshot/integrity work runs in a short-lived helper process. The controller awaits that process's actual exit before launching the unchanged Next.js compiler. Post-build input/output verification runs in another short-lived helper only after compiler-root exit. Large manifest arrays are not parsed or retained by the long-lived build controller or phase-authority helper.
- The compiler still uses the same Next/Turbopack pipeline, one configured build worker and768MiB V8 ceiling. Type checking and output validation remain enabled. No unsupported native-memory limit or bundler replacement is introduced.
- A reviewed child-only preload captures bounded per-Node-process compiler memory at500ms intervals (RSS, heap, external/array buffers, parent PID, available RAM). Its files must include the actual compiler-root PID and pass the unchanged2048MiB floor. Workers that preserve the preload also emit observations; native threads contribute to their process RSS. This is not a claim of complete unique physical-memory accounting for every OS descendant, and working sets must not be summed as unique RAM. No heap dumps/keys/model data are captured.

The lean control file and verification subprocess lifetime changes reduce known retained metadata structurally. Actual host/compiler peak demand remains unmeasured; this does not establish that the complete build fits this8GiB laptop.

## Exact inactive package

Packet: docs/audit/ai-investigation-workspace-w3-20261217/packet.json

SHA-256: e11e6fa7844ed2521f614d632ff48b71a40166356e0fae814220d92c2701156d

Run: investigation-workspace-w3-20261217-screen1

64081 pins; failed W2 ledger/sealed files included in preserved lineage. Both approval.build.json and approval.rehearsal.json are inactive. No attempt files or runs directory exists. The PowerShell review-only entry point verifies all pins/control equality and returns before resource preflight, native loading, Docker, build, database or browser activity.

The split remains: Docker-free Build first; separate Rehearsal later bound to exact verified build/evidence hashes. All2048MiB/four CPU/AC/500ms/deadline/one-attempt/no-retry/source/cleanup gates remain. Build540s and rehearsal360s work limits,30s+90s cleanup and original active-time ceiling remain. The existing Job boundary and power binary are reused only after future execution approval. No native compilation, provider keys, dependency/image pull, paid service or live inference.

## Verification

35/35 offline tests,8/8 PowerShell5.1 AST/fake lifecycle checks and11/11 syntax-valid in-memory safety faults detected. Eleven new JavaScript files syntax checked. Tests prove short-lived stage ordering, no large pin-array projection/parse in the long-lived controllers, failed preparation prevents compilation, the preserved W2 code reproduces the retained-manifest counterexample, control-file bulk is rejected, the installed Node parser accepts reviewed preload paths with spaces using a harmless temporary fixture, and compiler sampling/gates fail closed. The prior split/owner/no-model/cleanup/integrity checks remain. R5 saved-run12-check verification PASS and failed W2 evidence unchanged. No existing application source or earlier tests were edited; no build/native loading/browser/DB execution, commit or push.

## Next owner decision

W2 cannot be rerun. AGENTS.md requires separate authorization for a fresh registered attempt; the changed W3 packet is not covered by the old receipt. Suggested Build-only statement:

“I authorize activating only the W3 Build receipt for packet e11e6fa7844ed2521f614d632ff48b71a40166356e0fae814220d92c2701156d, run investigation-workspace-w3-20261217-screen1, and exactly one Docker-free isolated Next.js build with the reviewed verification subprocesses and compiler memory recorder. Existing frozen containment/power tools may be loaded. No Docker, PostgreSQL, backend/browser rehearsal, native rebuild, dependency/image pull, automatic retry, gate changes or live model calls. I understand failures after the Build ledger is created consume that attempt. The rehearsal receipt stays inactive pending exact successful-build review.”

No further local attempt should be treated as guaranteed. Any future failure must retain its compiler/controller memory evidence and be reviewed before proposing another run. AI Investigation remains incomplete/live-model-off. New W3 tooling/audit/report/shared docs remain uncommitted. Claim released.
