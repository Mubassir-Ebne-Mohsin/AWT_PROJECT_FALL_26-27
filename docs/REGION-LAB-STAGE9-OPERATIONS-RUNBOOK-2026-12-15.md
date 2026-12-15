# Region Lab Stage 9 operations runbook — draft 2026-12-15

Scope: isolated release verification. Source-only draft; no operational procedure has been executed in OFF-04. Stage 9 is incomplete. Existing public /v1/health remains connectivity-only and is not proof that migrations, dispatch or backups are ready.

## Ownership and stop rules

Use only the reviewed packet's project prefix stressforge-s9-m7-* and exact resource journal. Never reuse or remove stressforge-dev-* or sf-qa-p1-* resources; never bind 3000 or 5001 on the host. Record ownership intent before create/start and verify Docker project/run labels and IDs before cleanup. Cleanup is a hard gate, not best effort. No global prune, WSL shutdown, service disabling or deletion of another project's volumes.

Builds and rehearsal remain separate standalone invocations on this 8 GiB laptop. Keep AC online and >=2048 MiB available RAM with Docker Desktop Linux engine running. Do not silently lower gates. Each exact packet requires separate owner approval; an eligibility stop before consumption leaves its attempt unused, while any failure after marker creation consumes it. No retries, partial resumes, mixed runs or overwriting evidence.

## Private diagnostics and monitoring

The new explicit region-operations CLI runs in a separate bounded one-shot region-operations container (tools profile), using the API image and application database role. It does not add a Node/TypeORM process inside the 256 MiB compute cgroup. It queries the real migrations table, aggregate queued/running/failed-in-last-hour counts, PostgreSQL and Redis connectivity, and the worker's local heartbeat. It outputs no identities, lease tokens, credentials, raw SQL exceptions or pending migration names. It is not a public HTTP endpoint.

Worker heartbeat is written atomically every five seconds to /tmp/region-lab-worker-health.json. Stopped/quarantined/deferred/disabled dispatch, missing or future timestamps, or evidence older than 15 seconds make readiness false. The observation getter does not change scheduling, claiming, lease fencing or numerical execution. If the CLI cannot contact a dependency, it fails closed with a fixed safe error. External execution deadlines must also bound connection/shutdown and CLI work; Promise timeout alone is not OS isolation.

Backup readiness requires a privately mounted /run/stressforge/verified-backup.json, bounded to 4096 bytes, format SF_VERIFIED_BACKUP_V1, verifiedAt Unix milliseconds, a 64-hex dumpSha256 and restoreVerified:true. It must be no more than 24 hours old and not in the future. It is operator evidence, not an authenticated proof from arbitrary input. Only the rehearsal/backup operator may write it, after an actual successful restore and population comparison. Copy the small heartbeat from the exact owned worker with docker cp to worker-health.json in the private operator evidence directory, then mount that directory read-only with deploy/stage9/operations.override.yml. The CLI reads /run/stressforge/worker-health.json. The copy itself does not start a process inside the worker. Keep the copy below the same 15-second freshness limit; a stale copy is unready, never proof of a live dispatcher. The separate one-shot diagnostics container inherits API connection settings without becoming a web server and has its own 256 MiB/32-PID cap. An absent receipt is unknown/unready; never manufacture a fresh timestamp to make health green.

Monitor heartbeat age, queue counts and failure trend with restricted operator access. A nonzero historical failed count is a signal, not permanent unavailability. Alert on stale dispatcher, pending migration, dependency failure, increasing queued work, repeated WORKER_INTERRUPTED/BUDGET_EXCEEDED and unverified/stale backup. Redact credentials, cookies, authorization headers and request bodies from logs. Keep only synthetic test identifiers in shared release evidence.

## Incident and restart response

1. Inspect connectivity, migrations, dispatcher state and the owned container's real cgroup configuration. Do not treat an HTTP 200 from /health alone as release readiness.
2. On a worker crash, preserve its failure evidence. Keep the global slot fenced while its process tree may exist. Verify zero surviving members before capacity reuse. Let expired leases reconcile; never silently retry an interrupted user's request.
3. During a database outage, expect fail-closed dispatch/backoff. Restore the same owned database, observe readiness recovery, and verify queued request identity is preserved without duplicate publication. Do not reset a database to hide an error.
4. Redis authentication/revocation failures must fail closed. After an owned Redis restart, verify a revoked token remains rejected; new login can succeed only under the normal authentication contract.
5. On overload, stop new job submissions or reduce external admission; do not increase the 256 MiB/32-PID/45-second per-job limits without a separate design/qualification decision.

## Backup, restore and rollback

Use a dedicated migration role for schema operations and sf_app for the API/worker. Prove sf_app is not superuser, cannot create a table/schema or assume sf_migrator, but can perform the intended bounded data operations. Migration credentials never belong in API/web images.

For the isolated rehearsal, create a labelled populated pre-Region-Lab schema using the same image's migration inventory and a separate owned database. Insert a synthetic account/design under the previous schema, migrate forward with sf_migrator and verify the original records survive. Add populated Region Lab experiments, immutable versions, completed runs and request tombstones. Capture counts and stable content digests rather than personal rows.

Create a custom-format pg_dump from a consistent database snapshot, retaining the source bytes and SHA-256. Restore with pg_restore --exit-on-error into a separately named disposable clone. Compare account/design and Region Lab row counts plus canonical row-content digests; empty-database or account-only restore is insufficient. Run the real RegionLabStorage down path against retained data and require its explicit refusal; verify records and schema are unchanged after rollback. On a second explicitly empty/sanitized clone, prove approved rollback/reapply succeeds. Never experiment with destructive rollback against the source database.

Only after restore verification may the operator write the private verified-backup receipt. Preserve dump hash, schema/migration version, source/restore dataset hashes and image identities. Never attach a dump containing production data to public evidence.

For release rollback, pin the old application image IDs first. Check schema compatibility before swapping images. Stop compute admission and drain/fence jobs; avoid restoring a database under live writers. If a migration refuses rollback because data is retained, respect the refusal and use a separately reviewed compatible forward fix or verified restore procedure. Reapply and validate on the disposable clone before any real release decision.

## INV-04 / INV-05 evidence requirements

INV-04: build API, web and proxy serially from the exact credential-free source snapshot. Record local image config IDs and any actual RepoDigests separately; do not invent registry digests. Bind image identity to the exact API/web/proxy build-context manifest, while separately retaining the whole verification-source manifest. Rehearsal-tool changes alone must not be misrepresented as application image changes, and any application/build-context change invalidates the image binding. Preserve source-manifest hash, byte-matching snapshot, Dockerfile/lockfile/tool pins, user/OS/labels, logs, root CI status and cleanup proof. No push/deploy is included. A candidate image manifest is not Stage 9 closure, and the current uncommitted workspace still needs owner-approved selective commit/clean-release reconciliation.

INV-05: bind only the accepted INV-04 immutable image IDs. Run the isolated full stack through localhost HTTPS on the registered ports. Require real login and V2 create/save/reopen/run/results/compatible comparison/JSON+PDF export through Chrome, plus ordinary Designs smoke. Verify trusted/untrusted HTTPS and PostgreSQL CA/hostname checks, least privilege, populated migration/rollback refusal, authenticated restart/revocation behaviour, actual populated backup/restore comparison, private readiness and deliberate failures, zero page errors and full owned-resource teardown. The browser-local CA exception must be recorded separately from strict TLS tests. No mocks or route interception may substitute for real authentication/backend results.

Concrete owned Compose, strict HTTPS/PostgreSQL TLS, migration, restart/revocation, populated backup/restore and readiness adapters are now implemented and tested with injected offline faults. They have not run against live services. INV-05 remains BLOCKED on the accepted INV-04 image manifest and independent host cleanup proof; do not activate or execute its unbound draft. Bind the exact saved build through registry.bindRehearsal only after verify-build validates the consumed build registration, original snapshot, immutable image IDs/labels/users, unchanged application contexts and observed host/resource proof. Then review and separately authorize the resulting fresh INV-05 packet. All adapters must return explicit named physical proofs; missing adapters, failures or cleanup survivors produce FAILED_OR_INCOMPLETE, never pass.

## Final release decision

Reconcile the final source/image identities against INV-01 numerical, INV-02 performance/accessibility, INV-03 backend/containment, INV-04 build and INV-05 HTTPS/recovery evidence. New readiness instrumentation changes only job observation and worker entrypoint; final rehearsal must verify that the actual release worker still enforces its registered limits and executes legitimate jobs. Do not claim the old INV-03 source inventory is byte-identical to this later tree.

MAN-01 and owner sign-off remain required. Keep productionCalibrated:false and label the result isolated verification rather than public production deployment. No public hosting, domain, paid service or live AI activation is authorized by OFF-04.
