# V15 controlled fixture lifecycle and fresh inactive proposal

The two deliberate leak-control roots now retain owned work after a normal stop request. The root stays alive through the normal grace period so its remaining work exercises forced Job cleanup. Fatal stop codes and the local safety deadline still exit. Healthy, HTTP and power workloads still honor normal stop.

The lifecycle decision is shared by the actual child entry and its injected reference. The reference tracks whether retention actually occurred. If retention is disabled, it exposes the resulting normal exit rather than fabricating a remaining process. The new tests retain the immutable V14 failure and model its clean-stop outcome, which remains rejected by the required forced-cleanup rule.

The related orphan control has the same root stop policy. Its qualification still requires the intermediate-close observation and a later native snapshot containing surviving descendant work. A test where the orphan vanishes before that observation continues to fail. Actual orphan survival on this Windows host remains unverified. The captured ABI exposes aggregate Job counts and root identity; descendant-reported identity and the injected fixture do not establish every native descendant exit cause.

## Verification

235/235 offline tests passed across eight preserved boundary files and six current V15 files. The historical package tests that require an inactive V14 receipt were not rerun against the consumed V14 registration. All 225 prior source pins and 28 result-evidence hashes verified. All 22 V15 JavaScript syntax checks and PowerShell launcher parsing passed. Assertions detected all 17 deliberately injected source faults.

The initial lifecycle run could not load the helper before implementation. The initial mutation run exposed an over-assumption in the reference process state, recorded in initial-fault-check.log. The reference was corrected to track the actual selected retention branch, and the final mutation suite passed.

## Fresh proposal

- Packet SHA-256 `c348a1c714581147720a4acdf929663fd47f231a26c78e864aae9506fddcf178`
- Activation plan SHA-256 `490e3653c627bc79d186a3db9baafe80e5f89ac696fc374b6aa918f8f5436c75`
- Run ID `s9-m4-workload-v15-20261212-screen1`
- 14 cells, 249 byte pins, 19 runtime modules, nine child imports.
- Active receipt, invocation marker and run directory are absent.

The proposal records the revised control lifecycle. Required outcomes, time/resource limits, A/B order and binary pins match V14. Fresh physical execution requires review and separate authorization. The consumed V14 run remains unchanged. The source change has development evidence and awaits verification on the physical host.

M4 remains active and Stage 9 remains incomplete. The 22 new V15 source/test/tool files, this report, the audit directory and shared handoff are uncommitted. Claim released.
