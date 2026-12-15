# INV-03 V9 UUID fixture correction — 2026-12-15

Status: SOURCE_ONLY_COMPLETE_PENDING_EXACT_PACKET_REVIEW. V9 is inactive and carries no execution authorization.

## Observed V8 result and root cause

The user-executed V8 run consumed its attempt. All three Phase A cases passed; Phase B passed six of seven cases and failed M6-G2.1 on PostgreSQL invalid UUID input worker-a. Phase C was not reached. Saved teardown reports zero owned containers, verified empty host descendants and free isolated ports. These observations do not close all M4-G2/M6 gates. All 134 V8 preparation/run files are hash-inventoried and verified unchanged; failed evidence is retained without retry or relabelling.

The storage migration declares worker_instance and lease_token as UUID. The E2E test supplied worker-a, worker-b, worker-recovery and forged-stale-token. Replaced exactly those four string arguments with randomUUID(). Production store behavior, migration, comparison and all existing fencing/recovery assertions remain unchanged. The original E2E file is archived byte-for-byte under preserved-tests/.

## Offline regression evidence

New src/modules/region-lab/off03-lease-fixture.spec.ts extracts and executes the actual M6-G2.1 callback using injected store/database fakes. It validates identifiers and independent claimant identities; observes rejection of a stale publisher, both lease-expiration updates and failed-run recovery; verifies the real migration column types; detects four deliberate reintroductions of the original invalid strings and a valid-but-current token substituted for the stale token. No fake is represented as a physical PostgreSQL result. The real store/database fencing behavior still requires a separately authorized execution.

Fresh verification: 51/51 backend tests in five suites, including seven new leasing regressions; TypeScript no-emit check PASS; 34/34 readiness/fake-native lifecycle tests including protocol and lifecycle mutations; 11/11 containment source faults detected. Six JavaScript syntax checks PASS. Default Windows PowerShell 5.1 launcher returns review-only and missing active receipt is rejected. No native API loaded, no physical Worker/database/Docker/preflight execution occurred.

## Exact inactive V9 registration

- Packet: docs/audit/s9-m6-inv03-v9-20261215/m6-containment-protocol.proposed.json
- SHA-256: aef94b4c263996153f59784b8ae6fd0eddd8ba19da1075758c159fe47b505765
- Source pins: 473; tool pins: six; baseline protocols: four.
- Frozen DLL unchanged: 5c7402ea32472d310f7dc0f9f6448d397ecc40b35d139f1e2015f65d5c895e20.
- Run: s9-m6-backend-containment-run1 exclusively in the new V9 directory.
- Receipt INACTIVE, attemptsAuthorized=0; no active receipt, consumption marker or V9 run directory.

V9 is additive: the ten registration/launcher/lifecycle files are copied from V8 with only version/namespace changes. The single changed existing source pin is the approved E2E fixture; one new regression spec is included in the source inventory. Native source/binary are unchanged. Safety rules and image digests are exactly equal to V8: >=2048 MiB available RAM, >=4 CPUs, AC, 256 MiB per-job memory, 32 PIDs, zero swap, 45-second job, 900-second invocation, 120-second cleanup, no automatic retry and unchanged isolated/protected ports. Historical native qualification is reused, not rerun.

Next: review the exact inactive V9 packet before requesting separate execution authorization. Do not execute the V8 attempt again. No rebuild, physical execution, commit or push performed. Changes remain uncommitted; task claim released. Stage 8 COMPLETE; M4-G2/M6 OPEN; Stage 9 INCOMPLETE.
