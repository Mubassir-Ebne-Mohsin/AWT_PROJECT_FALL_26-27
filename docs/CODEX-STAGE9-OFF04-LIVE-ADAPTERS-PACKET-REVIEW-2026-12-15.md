# Stage 9 OFF-04 concrete adapters and exact packet review — 2026-12-15

Verdict: source-only adapter preparation is complete. INV-04 V4 is ACCEPTED_FOR_SEPARATE_EXECUTION_AUTHORIZATION with no unresolved P1/P2 findings in this reviewed scope. INV-05 V4 is a verified, inactive dependency-blocked draft: its concrete adapters are implemented, but its executable image binding cannot be accepted before actual INV-04 build evidence exists. Stage 8 remains COMPLETE; Stage 9 remains INCOMPLETE. productionCalibrated:false.

## Implemented behavior

- A unique owned Compose project, durable pre-create ownership intent and command journal; Docker CLI is pinned to the local Linux engine. Containers, networks and volumes require nonce/run/project/name agreement before cleanup. Unknown inventory, ambiguous ownership, failed cleanup or occupied ports prevents acceptance. No developer containers, services, volumes or ports 3000/5001 are targeted.
- Strict trusted/untrusted HTTPS tests and real PostgreSQL CA/hostname tests. The auxiliary TLS fixture uses the existing pinned PostgreSQL image and the owned proxy certificate, then stops before browser work. Its narrow root bootstrap capabilities apply only to that disposable fixture; production API/worker capabilities and containment limits are preserved.
- An existing account/design on the pre-Region schema, forward migration with the migration role, application-role denial checks, explicit refusal of populated rollback with unchanged data, and rollback/reapply on a separately empty clone. Migration ordering derives from the canonical timestamp inventory and rejects baseline changes.
- Real-auth V2 browser create/save/reopen/two completed runs/comparison/JSON and PDF exports, deterministic queued cancellation, visible canvas and ordinary Designs smoke. The browser-local CA exception is explicit and separate from strict TLS verification. No route interception or backend mocks occur in the future live journey.
- Revoked-token rejection before/after Redis restart; queued request preservation through API restart; worker resumption and idempotent request replay with a real database count of one run.
- A real custom-format dump, bounded streaming SHA-256, restore to an owned populated clone, and matching canonical counts/content digests across account, design, migration and Region Lab tables. A verified-backup receipt is written only after restore agreement.
- Separate bounded operational probes, fresh worker evidence and deliberate stale/unverified backup and stale/quarantined worker checks. Diagnostic processes do not run inside the simulation worker's compute cgroup.
- A separate original-cutoff emergency cleanup path. Successful workload/resource checks leave host cleanup pending. Final acceptance additionally requires independently observed Win32 job exits/accounting, zero survivors, successful exit codes, RAM/CPU/AC gates and external resource teardown.
- Saved-build image binding verifies consumed registration, exact source snapshot, immutable IDs/labels/users, application-context identity and host proof. Missing or fabricated build evidence cannot produce a ready rehearsal packet. Docker/Chrome and Playwright/YAML dependencies are pinned by disk hashes without launching them.

Production compilation emits dist/config/database.config.js and database-tls.js; the probe uses the image's compiled providers and installed TypeORM/pg. No alternate numerical model, new native binary or production feature change was introduced during this continuation.

## Offline evidence

95/95 tests across seven release/adapter/binding suites; 24/24 CommonJS syntax checks; seven new baseline-gated adapter source faults detected, plus all six retained readiness source faults. Both exact launchers passed Windows PowerShell 5.1 review-only mode. Inactive and missing authority were rejected; neither registration contains an active receipt, consumed marker or run directory.

All 1,204 prior source pins outside deploy/stage9 remain unchanged relative to the previous V3 packet, and the image-context hash is unchanged. All 494 saved INV-03 artifact hashes reverified intact. Prior 51 backend tests, 15 operations tests and backend typecheck evidence remain applicable to the unchanged backend source; they were not redundantly rerun in this continuation.

Initial failures are retained: the mutation runner's cross-realm object comparison was corrected with a same-realm loader, and the saved-log integrity check was moved to the artifact streaming hash helper while preserving source-manifest log exclusions. Both corrected checks passed. Earlier development test output remains in the audit directory.

These are offline source/fake-I/O results. They do not prove real TLS, Docker, migrations, browser, image builds, memory eligibility or restore behavior on hardware. No compilation, native loading, Docker/SQL/Redis/Chrome execution, host preflight, receipt activation, physical attempt, commit or push occurred.

## Exact packet decisions

| Packet | SHA-256 | Decision |
|---|---|---|
| INV-04 V4 | eccb82559fd0c54a7c5c49215666f17173285b3e30d9a8cc35c3ec35dcffcd6e | Accepted for separate execution authorization; inactive, zero attempts authorized |
| INV-05 V4 | 08642be81e662316ce91a0ff58d86aa09057357c9a8208d7f0603ff6bd813379 | Source adapters verified; blocked on INV04_IMAGE_MANIFEST; inactive, zero attempts authorized |

Packets: docs/audit/s9-m7-inv04-v4-20261215/release-packet.proposed.json and docs/audit/s9-m7-inv05-v4-20261215/release-packet.proposed.json. Each binds 1,231 source files and 14 control files; INV-05 additionally binds 489 host tool/browser files and 19 mandatory rehearsal checks. Image-context manifest: e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81. Frozen qualified native DLL and power helper are reused unchanged.

## Next checkpoint and remaining closure

1. Obtain separate owner authorization for the exact INV-04 V4 packet and run s9-m7-build-20261215-run1. Activate only its receipt, then supply the standalone command. One serial API/web/proxy build invocation, 18-minute work limit plus 120-second cleanup, no native rebuild, retry, push, deployment or safety-rule changes. Host checks require >=2048 MiB available RAM, >=4 CPUs and AC online; eligibility failure before marker creation leaves the attempt unused, later failure consumes it.
2. Review saved INV-04 source/image/host evidence. Only if accepted, use registry.bindRehearsal to generate a fresh INV-05 packet with the actual image identities, review its exact bytes, and obtain separate rehearsal execution authorization. The current unbound INV-05 V4 must never be activated. The planned rehearsal has a 14-minute work limit plus 120-second cleanup and uses only its six registered isolated host ports.
3. Review the full-stack rehearsal evidence, complete MAN-01 manual accessibility, reconcile source/image/release identities and outstanding closure gates, and record the release decision. Two standalone invocations remain planned, not a guarantee that failed attempts will need no follow-up. Public deployment and live AI are outside this scope.

All work remains uncommitted; pre-existing dirty changes are preserved. The OFF-04 review claim is released. Audit: docs/audit/s9-m7-live-adapters-20261215/packet-review.json and adjacent test, source-fault, syntax, review-only and authority-rejection evidence.
