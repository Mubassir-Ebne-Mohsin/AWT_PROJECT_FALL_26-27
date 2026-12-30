# INV-03 V9 exact inactive packet review — 2026-12-15

Verdict: **ACCEPTED_FOR_SEPARATE_EXECUTION_AUTHORIZATION**. Zero P1/P2 findings within the reviewed UUID correction and V9 registration scope. This is Codex review of its corrected package, not a third-party independent review or physical qualification.

## Exact registration

Packet: docs/audit/s9-m6-inv03-v9-20261215/m6-containment-protocol.proposed.json

SHA-256: aef94b4c263996153f59784b8ae6fd0eddd8ba19da1075758c159fe47b505765

Inactive receipt SHA-256: 7debb443be4742ab135352da7768ff71d53c1d04cca2c1e88068ee913ee08b5d

Frozen DLL: 5c7402ea32472d310f7dc0f9f6448d397ecc40b35d139f1e2015f65d5c895e20

Run ID: s9-m6-backend-containment-run1 exclusively under the new V9 directory. Receipt remains INACTIVE, attemptsAuthorized=0 and ownerAuthorization=null. Active receipt, attempt marker and run directory are absent. Fresh missing-authority check rejected ENOENT before consumption.

## Source and evidence review

The real migration declares worker_instance and lease_token as UUID. The existing E2E file differs from its archived V8 bytes by exactly four replacements of invalid worker/stale-token string literals with randomUUID(). No production implementation or migration changed. The real claim/finish code preserves live-slot exclusion, UUID token comparison and expired-slot reconciliation. The existing E2E assertions still require running state after stale publication and failed state after expiry, without silent retry.

The new seven-case offline regression extracts and executes the actual M6-G2.1 callback with UUID-validating fakes. It detects each of the four original invalid identities and a current-token substitution for the stale token; the positive case exercises distinct claimants and both expiry writes. These are fixture-contract checks: fake state transitions do not prove physical PostgreSQL fencing, concurrency or recovery. New live evidence remains mandatory.

Exact source/config verifier passed 473 source pins, six tool pins and four baseline protocols. All ten copied registration/compiler/launcher/lifecycle files equal V8 after only declared version/namespace substitution. Rules, images, tool pins and baseline objects are unchanged. The frozen DLL and source pins verify; historical native qualification is retained, not rerun. All 134 V8 files and all 44 V9 preparation evidence files were rehashed successfully.

Hash-verified retained offline results from the immediately preceding preparation: 51/51 backend tests across five suites, typecheck PASS, 34/34 readiness/fake-native lifecycle tests and 11/11 containment source faults detected. The new seven-case suite includes four invalid-UUID mutations and the current-token mutation. Suites were not redundantly rerun during review because no source changed and their complete saved evidence verified. Native loading/compilation, Docker, Workers, PostgreSQL, Redis, preflight or physical execution did not occur.

## Unchanged limits and execution semantics

Host gates remain >=2048 MiB available RAM, >=4 CPUs and AC. Per-job limits remain 256 MiB physical memory, zero swap, 32 PIDs and 45000 ms wall deadline. Invocation/cleanup budgets remain 900/120 seconds, with no automatic retry. Ports 5562/6396 stay isolated; 3000/5001 remain protected. Host eligibility checks before marker creation do not consume the attempt; failures after invocation-consumed.json is created consume the separately authorized attempt. The registered bounded JavaScript compilation and Phase A/B/C are included; native rebuilding is excluded.

## Decision and next step

Exact inactive V9 is accepted for a separate owner execution decision. V8 remains failed/consumed: Phase A 3/3 passed, Phase B 6/7 passed, Phase C unexecuted; no historical result is reclassified. This review cannot guarantee the unexecuted Phase C will pass. M4-G2/M6 stay OPEN and Stage 9 INCOMPLETE; Stage 8 remains COMPLETE.

Next: owner approval of authorization.proposed.md in this review audit directory, then activate the exact receipt and provide the standalone user-run command. Do not run V8 again. No source/test/packet edits, rebuild, receipt activation, physical execution, commit or push occurred in this review. Documentation/audit changes are uncommitted; review claim released.
