# W7 consumed Build result — 2026-12-18

The attempt failed during source-integrity preparation, before Next.js compilation. It must not be rerun.

All 13 sealed file hashes match. The root command exited 2 after preparation PID11440 stopped with PREPARE_MEMORY_FLOOR. Its last observation at about10500ms recorded2013.8515625MiB available, below the unchanged2048MiB floor. Helper sampled peak RSS134.9375MiB; the parent had21 observations, minimum2057.5390625MiB and sampled peak37.625MiB. The helper started with2234.5078125MiB available.

The failure stack identifies the preparation recorder assertHealthy called by the pin-inventory verification checkpoint. The stage remains packet.after-parse while hashing, so this does not establish that parsing caused the pressure. No compiler-start artifact or compiler worker evidence was created. The new typed-launch handler was never reached. The parent/child sampling difference is sufficient to explain why the child detected the floor first; it does not establish a specific external process or memory leak.

Saved native cleanup proof: root3440 exited2, rootExitedtrue, activeProcesses0, verifiedtrue, hostDescendantsVerifiedEmptytrue; temporaryDataRemovedtrue. R5 saved-run verification still passes12checks. No additional physical execution, retry, native loading, source/gate edits, model calls, commit or push occurred in this review.

Next source-only work: inspect allocation/retention in the repeated full inventory verifier and design targeted bounded-attribution/rejection regressions. Establish what can be reduced without dropping a pin, deadline, observer or memory floor before preparing another packet. Do not assume more application closing or an identical retry solves this. Full-host pressure remains partly unattributed.

W7 Build remains consumed; Rehearsal inactive; AI Investigation incomplete/live-off. Supplemental audit build-failure-review.json is outside the sealed run. Review/shared docs remain uncommitted; claim released.
