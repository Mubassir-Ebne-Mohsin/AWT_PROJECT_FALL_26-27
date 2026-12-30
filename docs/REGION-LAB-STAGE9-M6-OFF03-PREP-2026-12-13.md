# Stage 9 OFF-03: Linux containment and backend workflow preparation

Date: 2026-12-13 (Asia/Dhaka). Owner transferred Antigravity's OFF-03 work to Codex. Solo implementation and offline verification only; no subagents.

## Verdict and exact scope

SOURCE_PREPARED — inactive INV-03 packet ready for review and separate owner execution authorization. This report does not close M4-G2, M6, A05 or Stage 9. Stage 8 remains COMPLETE; M4-G1 and automated M5 acceptance remain unchanged; MAN-01 remains open.

Packet: docs/audit/s9-m6-backend-containment-prep-20261213/m6-containment-protocol.proposed.json

SHA-256: fe054bfe0eb8b92adf476073f4b41ba670dbc3de437eec3f959aaf82da474da5

461 exact source/configuration pins; four frozen baseline protocols (Stage 8, V20, V23, M5) verified unchanged. Inactive receipt: approval.inactive.json. Active receipt, consumed marker and run directory are absent. Proposed run: s9-m6-backend-containment-run1. Existing prior work remains uncommitted and preserved; no commit/push occurred.

## Implemented changes

- Dedicated Linux release worker container: 256 MiB memory envelope, zero swap, 32 tasks, private cgroup namespace, read-only filesystem, dropped capabilities, no-new-privileges and no Docker socket. The envelope includes the serial dispatcher; it is stricter than a child-only ceiling and is not a claim of separately measured child RSS. V8 address-space limits are not used as physical containment.
- Strict release admission refuses unknown/unlimited limits, missing private namespace, child cgroups, missing isolated-worker marker, malformed membership and pre-existing job processes. Legacy delegated-cgroup helpers remain outside the supported strict release path.
- Executor kills non-baseline cgroup members, including detached process groups, and verifies emptiness within the original job cutoff. Cleanup uncertainty latches quarantine. RegionJobs does not publish/free capacity from an unverified worker; the dedicated worker exits and durable lease recovery fences the run. API dispatch is disabled in deployment while the dedicated worker is enabled.
- Prepared three real-backend V2 workflow cases and seven security/durability cases: all-five feature save/reopen/revision conflicts/duplicate/run/cancel/results/compare/JSON/PDF export, V1 compatibility, immutable revisions, signed JWT/AuthGuard, five-role owner isolation, real Redis token revocation, suspension, hostile origins, input/profile rejection, rate limiting, leasing/fencing, crash/shutdown and actual owned PostgreSQL stop/start recovery.
- Owner isolation intentionally returns 404; guest authentication returns 401 and hostile-origin rejection returns 403. Disposable test credential provisioning is not production login/OAuth qualification.
- Prepared Linux physical proofs: actual memory OOM and PID-limit kernel-counter increments, legitimate V2 execution, deadline responsiveness, detached descendants, abnormal exits, verified cgroup emptiness, and a separate container-init/parent-exit namespace teardown exercise.
- Portable JS bundle avoids mounting Windows node_modules into Linux. Compilation refuses existing/unapproved output directories and never deletes host dist or prior evidence. Offline bundle import and all-five fixture admission succeeded while process/network/environment-file access was blocked.
- Launcher defaults to review only. Active exact-hash receipt verification precedes native host checks; exclusive attempt consumption precedes workloads. Isolated PG/Redis use ports 5562/6396; owner ports 3000/5001 and owner containers are excluded. New containers are tracked by exact IDs and a random label; destructive cleanup re-verifies ownership. Commands, execution and cleanup are bounded; original run budget is 900 seconds plus at most 120 seconds of failure cleanup, never extra measurement time. No automatic retry.
- Phase A/B dispose their owned PG/Redis before Phase C to reduce overlap. The inherited HTTP healthcheck is explicitly disabled for the headless worker; operational worker readiness and production image/rehearsal verification remain M7 work.

## Offline evidence

Evidence directory: docs/audit/s9-m6-backend-containment-prep-20261213/codex-takeover/

| Check | Result |
| --- | --- |
| Focused backend units | 23/23 in 3 suites |
| Backend test TypeScript configuration | tsc --noEmit exit 0 |
| Inactive packet/readiness suite | 20/20, including 15 unsafe protocol mutations rejected |
| Syntax-valid source faults with injected fake kernel/process APIs | 11/11 detected; source files never mutated |
| ESM/CJS syntax | 8/8 |
| PowerShell parser and default review-only launcher | PASS; zero Docker/native/host-query execution |
| Portable runtime bundle | Imports; canonical V2 all-five admission passes with process/network/.env access blocked |
| Four frozen baseline hashes | Unchanged |

Machine-readable summary: codex-takeover/offline-summary.json. Original inherited files and initial failures remain in codex-takeover/. The initial new test incorrectly expected JavaScript Object.freeze from a canonical frozen snapshot; its task-owned assertion was corrected without changing production behavior. An initial source-fault anchor ambiguity was corrected. Repeating the fault command reached its exclusive evidence write and refused to overwrite faults.json (EEXIST); the original passing 11/11 artifact and repeat log are retained. This refusal is not physical execution or a qualification attempt.

## Boundaries and remaining checks

No Docker/PG/Redis service, real child workload, native compilation/loading, physical host preflight, receipt activation or measurement was performed. Offline fakes cannot prove kernel containment. INV-03 must collect real raw evidence before any gate closure. Portable compilation is not a Linux runtime/ABI proof. Full HTTPS production authentication/browser workflows, release images, monitoring, backups/rollback and production rehearsal remain in INV-04/INV-05 as allocated by the fixed execution plan. MAN-01 remains separate. A failed physical invocation must be retained; no automatic retry or gate relaxation is authorized by this preparation.

Next: review the exact inactive packet and prepared evidence. Only then obtain separate owner authorization for INV-03 activation and execution. Three planned standalone invocations remain (INV-03, INV-04, INV-05); that is a plan, not a guarantee that failures require no additional separately approved work.
