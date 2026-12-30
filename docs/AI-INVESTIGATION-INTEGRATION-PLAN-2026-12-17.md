# AI Investigation isolated integration runner

Date: 2026-12-17. Status: PREPARED, NOT EXECUTED. Actual Windows PowerShell 5.1 preflight passed integrity checks and refused the resource gate with 31 MiB available versus 2048 MiB required. No PostgreSQL cluster, API process, simulation worker or model request was started. The earlier availability sample was approximately 492 MiB. Integration acceptance is not claimed.

The owner authorized isolated SQL/HTTP verification. The prepared runner uses the installed PostgreSQL 17 binaries directly, so Docker is unnecessary. A fresh marker-owned cluster lives under the user's temporary directory, with loopback-only PostgreSQL port 55439, API port 55440, database sf_investigation_i1 and fixture-only users/data. Ports3000/5001 and existing clusters/containers are untouched. Native binaries are reused, not rebuilt. Source inventory pins 368 source/configuration files and 68 installed PostgreSQL binaries/DLLs using streaming SHA-256. These pins do not constitute complete Node dependency or operating-system attestation.

## Twelve required integration cases

1. Apply existing migrations to a fresh schema, undo only AiInvestigations1797500000000, confirm its table disappears, and reapply it.
2. Require valid signed access tokens, reject an untrusted browser origin and extra request properties, and preserve private/no-store responses.
3. Save, freeze and reopen an investigation; reject another fixture owner's get/plan/execute/cancel requests and hide records from their listing.
4. Submit simultaneous create requests and verify one persisted owner/request key; reject conflicting reuse.
5. Deliberately roll back a real PostgresInvestigationStore transaction and verify the saved record is unchanged.
6. Reject a stale baseline before approval consumption.
7. Use actual simulation Workers for all three selected tests, retain all validated summaries and keep RPS sensitivity deltas null; verify receipt replay does not dispatch again.
8. Exercise the real PostgreSQL one-running unique index and verify both tentative updates roll back after the deliberate second-row conflict.
9. Replay an approval while a controlled test is paused, then cancel it and retain all three selected outcomes without extra dispatch.
10. Terminate only the fixture-owned simulation Worker and verify its failed outcome remains alongside later successful calculations.
11. Kill the separate fixture API process after its running row and approval have been observed through HTTP. Restart a fresh instance, wait for the original deadline without changing it, recover incomplete rows and verify replay never dispatches again.
12. Verify the real HTTP throttle refuses excess requests.

## Bounds and limits of this verification

The real AiModule is instantiated through a focused Nest test module. Its production Investigation controller/service/store/source and Designs/Simulation dependencies are used. Existing configureApp middleware, Zod validation, response envelope, exception filter, JWT/role/permission guards and throttler are installed. The existing FakeRedisCacheService supplies authentication-cache state; fixture JWTs and completed baseline runs are seeded in the isolated database. These cases do not qualify Redis persistence/revocation recovery, login flows, a complete AppModule deployment, HTTPS, browser behavior or live-model quality. The investigation-only setting is overridden in the isolated dependency container; persisted application defaults remain off and legacy model features remain off. There is no fake AI output labelled as model generation.

All child processes receive a sanitized environment. Real .env files are not loaded. The Node socket policy admits only the two fixture loopback ports and refuses provider/external fetches. PostgreSQL uses 16 MiB shared buffers and at most eight server connections, with two connections per test DataSource. Production query timeouts, preview deadlines, worker limits and 30-second Investigation deadline remain unchanged. The runner requires 2048 MiB free RAM before startup and during execution; more headroom is advisable because the API/Workers also consume memory. The orchestration deadline is180 seconds, with an outer190-second process deadline and bounded startup/cleanup operations. This is functional engineering verification, not a timing/calibration campaign or a replacement for OS sandbox qualification.

Try/finally cleanup targets only recorded test API children and the exact marker-owned PostgreSQL data directory. PostgreSQL is stopped fast, with a bounded immediate fallback; ownership and reparse checks precede recursive temporary-directory removal. Logs, results and process receipts remain under the audit runs directory. A forced termination of the launcher itself is outside its try/finally guarantee: keep the PowerShell window open until cleanup completes. Unverified cleanup must not be reported as acceptance. No source test automatically retries a failed suite or changes gates; a failure needs evidence review.

## Offline evidence completed

Four script syntax checks, three Node socket/path guard tests, PowerShell syntax parsing, an actual sanitized-child-environment check, deliberate child deadline/output failures and a deliberately broken socket-policy check passed. Task-owned source was restored after the fault. Windows PowerShell5.1 exercised the final preflight path successfully up to its explicit RAM refusal. The generated5MB output-limit fixture was hashed and removed. Existing implementation and historical Stage8/9 evidence were not modified. Runtime correctness of the12 integration cases remains unverified.

## Standalone command

Close Codex and unused applications to free sufficient memory. Docker does not need to be running for this suite. Do not close the launcher while it is working. In Windows PowerShell5.1:

~~~powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
& '.\docs\audit\ai-investigation-integration-20261217\Run-InvestigationIntegration.ps1' -Execute
~~~

Expect several minutes, including a real deadline wait during restart recovery. The final launcher message must confirm both integration and cleanup. Preserve the printed evidence directory for review. If preflight refuses RAM, no SQL/API test has begun. If execution fails, preserve the result and logs and review the failing case before another run. No model request, provider activation, deployment, commit or push is authorized by this runner.
