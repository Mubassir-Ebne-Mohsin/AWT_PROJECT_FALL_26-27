# OFF-04 release preparation — 2026-12-15

Status: **PARTIAL — release foundation prepared; INV-05 concrete live bindings outstanding.** No physical build/rehearsal, native compilation/loading, receipt activation, Git commit/push or GitHub Actions run occurred. Existing dirty work is preserved. Stage 9 is incomplete.

## Completed source preparation

- Root .github/workflows/stage9-release.yml: read-only repository permissions, commit-pinned checkout/setup actions, frozen API/web package installs, offline backend/release/web/routing checks, readiness source faults and serial API/web/proxy image builds. No publish/deploy step. This is prepared CI, not evidence of a successful hosted CI run.
- Private operational readiness: bounded PostgreSQL/Redis probes, pending migrations, aggregate queue/failure counts, dispatcher heartbeat freshness/state, and verified-backup freshness. Public /v1/health remains unchanged; no new public endpoint or route-count assertion edits.
- RegionJobs gains a read-only operationalState() getter. The dedicated worker emits an atomic five-second heartbeat and removes it on shutdown. No engine/profile/scenario policy/result computation or thresholds changed. The two modified existing production source pins are region-jobs.service.ts and script/region-worker.ts; new operations module/CLI/test files are additive. Prior INV-03 qualification remains historical evidence for its exact source tree; final rehearsal must check the instrumented release worker.
- Full diagnostics execute in a separate bounded one-shot container, not inside the 256 MiB compute cgroup. The read-only operator mount receives a copied heartbeat and verified backup receipt. Missing/stale/future/unverified evidence stays unready. The CLI uses the application role and emits no user identifiers or credentials.
- Selective source manifest/snapshot: credentials and local dependencies/build outputs excluded, links rejected, source additions/changes invalidate the exact identity, and existing snapshots are never overwritten. Images bind exact API/web/proxy build-context bytes; the whole verification-source identity is retained separately. Later verification-only changes cannot silently relabel application bytes or force unnecessary rebuilds; application changes invalidate image binding.
- Serial image runner with immutable local image IDs, rootless-user/OS/run-label checks, pre-existing-tag refusal, bounded process/log handling and reviewed frozen Win32 Job boundary. Native rebuild is excluded. Parent resource observations and cleanup proof are retained. No clean Git commit or production acceptance is claimed by a candidate image manifest.
- Rehearsal source: real-auth browser V2 create/upgrade/save/reopen/run/compare/export journey without route interception; complete named-proof gate contract; serial failure/cleanup coordinator. A missing adapter or survivor fails closed. These are offline preparations, not successful browser journeys.
- Operations/recovery/backup/rollback runbook and MAN-01 manual screen-reader/keyboard/theme/state checklist prepared. Neither live operations nor MAN-01 executed.

## Verification

Existing backend tests: 51 passed; new private operations tests: 15 passed; backend no-emit typecheck passed. These results were collected across the recorded focused runs. Initial type inference failure is retained in operations-initial.log; the timeout parameter was annotated and the failed suite/typecheck passed afterward.

Final release-tool suite: 32/32 passed, including fake-native Windows PowerShell 5.1 lifecycle coverage, timeout handling, source/snapshot/manifest faults, existing-image protection and mandatory rehearsal/cleanup proofs. Six readiness source faults detected using in-memory transpilation; production source is not mutated by fault injection. JavaScript syntax and workflow/private-overlay YAML checked with installed tools. An initial PS5 generation/quoting defect is retained in release-tests-final.log and its correction is proven by release-lifecycle-corrected.log and later passing suites. No tests were weakened.

The final INV-04 V3 default PS5 path verified source/control pins and returned review-only before any host query/native load/Docker action. Missing active authority was rejected. V1/V2 are superseded inactive development drafts, never executed; no attempt was consumed. Prior INV-03 saved manifest entries (494) were rehashed unchanged during preparation. Historical artifacts and numerical pins remain intact.

## Exact inactive drafts — review required

INV-04 candidate: docs/audit/s9-m7-inv04-v3-20261215/release-packet.proposed.json

SHA-256: 31cee44d29aa3aeacc9a1ced1f1da3e40e67694a90578c3d2a6d5bd58d072a67

INV-05 blocked draft: docs/audit/s9-m7-inv05-v3-20261215/release-packet.proposed.json

SHA-256: 8b886ca1bc6d442504add538edcb1166b052590ba3d719421d348208365a0e41

Each draft pins 1218 source files and 14 control artifacts, retains >=2048 MiB RAM/>=4 CPUs/AC and no automatic retry, and has no active receipt/attempt/run. INV-04's proposed build budget is 18 minutes plus bounded 120-second cleanup; the INV-05 draft proposes 14 minutes. These are unexecuted registration proposals requiring exact review and separate owner authorization, not amendments to earlier completed campaigns. Existing per-job 256 MiB/32-PID/45-second limits remain unchanged.

## Remaining OFF-04 work

1. Implement and offline-verify the concrete INV-05 adapters: owned isolated Compose startup/teardown and strict TLS checks; populated prior-schema migration/least privilege/rollback refusal; actual browser plus Designs smoke; authenticated Redis/API/worker restart checks; populated dump/restore/canonical-data comparison; private diagnostics and deliberate-fault integration. Current coordinator and browser source alone do not satisfy these gates. The launcher explicitly rejects INV-05 execution.
2. Review the exact INV-04 candidate and source snapshot before any build authorization. Successful INV-04 must produce actual immutable image identities, source bindings and verified host cleanup; no invented digests or automatic activation.
3. Complete INV-05 executable binding against accepted INV-04 images, with a fresh exact packet review and separate owner execution authorization. Verification-tool changes can be pinned separately while application image inputs must remain byte-identical.
4. Obtain owner-approved clean/selective release commit reconciliation; no source was staged or committed in this task. Root CI remains unexecuted until a later authorized push/workflow run.

The immediate next source task is the concrete INV-05 live adapters and their offline fault/lifecycle coverage. This is continuation inside OFF-04, not a new milestone or permission requirement. No execution authorization is being requested by this handoff. The two planned standalone invocations remain INV-04 and INV-05, assuming success; MAN-01 and final evidence reconciliation/release decision remain separate outstanding tasks. Stage 8 COMPLETE; M4-G2 HTTPS portion/M7/MAN-01 remain open; Stage 9 INCOMPLETE and productionCalibrated:false.

All new source/tests/CI/runbooks/audit and the two modified runtime-observation files are uncommitted. Claim released for the next continuation.

## CI action identity references

The prepared workflow pins the official [checkout commit](https://github.com/actions/checkout/commit/11bd71901bbe5b1630ceea73d27597364c9af683) and [setup-node commit](https://github.com/actions/setup-node/commit/49933ea5288caeca8642d1e84afbd3f7d6820020); no claim is made that source preparation constitutes security/release acceptance.
