# OFF-04 release preparation — fixed source-only scope

Owner authorized source-only preparation after accepted INV-03 V9. No physical run, image build, native compile/loading, receipt activation, commit or push is included. Existing dirty working-tree work and all historical evidence stay intact.

1. Inventory release gaps and register fixed gates.
2. Add private operational diagnostics for migration state, dispatcher freshness, queue/failures and verified-backup freshness; retain public /health compatibility and avoid credentials or owner identifiers in reports.
3. Add source-only tests/fault checks and root CI for API/web contracts and serial production builds.
4. Prepare a selective source manifest and snapshot-based serial image-build runner for INV-04; immutable local image identities must come from actual execution, never invented digests.
5. Prepare a versioned isolated HTTPS rehearsal for INV-05: real-auth Region Lab V2 and Designs browser flows; least privilege, populated migration/rollback refusal, backup/restore, readiness and restart checks; exact project ownership and cleanup.
6. Write operations, rollback and manual accessibility runbooks; prepare inactive execution bindings. INV-05 final image binding depends on successful INV-04 and must remain explicitly blocked until those identities exist.
7. Verify offline and record exact remaining gaps; review exact packets before requesting separate execution authorization.

Source approval does not close M7, M4-G2 HTTPS or MAN-01. Numerical engines and thresholds are outside this scope. Two planned standalone runs remain, assuming success; no additional physical diagnostic is silently introduced.
