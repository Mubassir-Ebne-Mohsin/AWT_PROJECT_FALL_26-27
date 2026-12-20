# Investigation I2 driver R2 — failed-run review and correction

Date: 2026-12-17. Status: corrected offline; fresh packet INACTIVE. No new physical run, rebuild, model request, owner-service change, commit or push occurred.

## What failed

The consumed run investigation-i2-94c5d8e62f684a8c9784c92f44343512 stopped in its first SQL case with PostgreSQL28000: no PostgreSQL user name specified in startup packet. The new temporary server was ready. The harness incorrectly passed TypeORM options to pg.Client: TypeORM uses username, whereas the direct PostgreSQL client uses user. Its timeout values were also nested under extra instead of the direct driver's top level.

This is a harness defect introduced in qualification preparation, not a failed numerical model or a RAM-gate failure. The parent memory observations stayed above the unchanged2048MiB floor, with a minimum2556.89MiB. No migrations, registered API host or browser journeys ran. Zero checks passed; eleven planned checks were not reached. ERR_ASSERTION printed afterward came from saved-run verification correctly refusing the failed phase; it was not the original failure.

The one authorized attempt was consumed. Fast PostgreSQL stop exited0; the server log records shutdown. All cleanup receipt flags are true and the exact marked temporary directory is absent. Verified all21 sealed payload files and all22 run files, including the seal itself, without rewriting them. All47 original earlier passing-run artifacts also remain unchanged.

## Additive correction

New tooling lives in test/investigation-qualification-i2-r2. A separate pgClientOptions helper supplies explicit user and direct-driver connection/query/idle timeouts. TypeORM options remain unchanged. Connection establishment is now inside try/finally so client.end also runs after startup failure. The helper rejects owner databases, unrelated hosts, ports and users.

The previous packet/source/runtime/run remain untouched. The fresh packet reuses the exact compiled application runtime and existing browser bundle; it does not rebuild application or native code. The12-case matrix, resource gates, deadlines, fixture-only replies and model-off restrictions remain unchanged.

## Offline evidence

Eight driver/approval tests PASS: direct/TypeORM field separation, real pg configuration parsing, timeout preservation, owner-target refusal, deterministic reproduction of the old missing-user bug without connecting, verified-before-create ordering, close-on-connect-failure counterexample, and exact new-attempt authorization binding. Seven unchanged harness guards PASS, including prepared component rendering in jsdom. Existing tests were not edited. An initial new-test reproduction retained a username environment default; the test-only child now explicitly clears those defaults before loading pg. Initial preparation notes are retained.

JavaScript and PowerShell syntax pass. Full new packet verification passes. No SQL/HTTP/browser rerun is claimed. The correction is verified offline only; further runtime defects remain possible until the new registered run finishes.

## Fresh inactive packet

- Packet SHA256: 892eb01f56d236ef8f0ab317a3d2cc1cc54f8ce320265341f6d52fe117ae031b
- Run: investigation-i2-e24609268e9b494db97e8bcad1560ded
- Pins: 1163
- Receipt: approval.json, authorized:false, attemptsAuthorized:1
- New attempt: unused. Live-model authorization: false.
- Launcher: docs/audit/ai-investigation-driver-r2-20261217/Run-Qualification.ps1

The fresh launcher refuses execution until its separate receipt is authorized for this exact packet/run. The old consumed receipt cannot cover another run. No attempt marker or run directory exists for R2.

## Exact statement for a new attempt

I authorize activating the reviewed I2 driver R2 receipt and exactly one8-case SQL/HTTP plus4-case actual-component browser qualification for packet 892eb01f56d236ef8f0ab317a3d2cc1cc54f8ce320265341f6d52fe117ae031b, run investigation-i2-e24609268e9b494db97e8bcad1560ded. No rebuild, automatic retry, gate changes or live model calls. I understand that the attempt is consumed after initial eligibility checks and before startup, including if later checks fail.

After that explicit authorization, activate only the new receipt and provide the new standalone command. Do not rerun or reset the consumed old run. The component browser harness remains distinct from a complete Next.js production rehearsal; I2 and real-model quality remain incomplete/default-off.
