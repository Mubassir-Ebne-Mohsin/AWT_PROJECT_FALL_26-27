# Stage 9 M4 — standalone PowerShell strategy, fresh screen2

Date:2026-12-12 (Asia/Dhaka). Solo preparation; uncommitted.

## Prepared, not activated or executed

Prepared a separate inactive registration and Windows PowerShell-compatible one-shot launcher so the owner can close Codex before the physical screen. The consumed screen1 remains intact: one attempt spent,0/5 cases, RAM380.9921875MiB against2048MiB. No old receipt, output directory, ledger or authorization was reset or reused.

- Fresh run:s9-m4-bootstrap-v10-20261212-screen2
- Fresh packet SHA256:da2c73801216915c40f6530033d610533ac8cca47b7303ac182c8917424a2a33
- Fresh activation-plan SHA256:ba37ee065aa127333b4f1060aedc1ccc41af9fc313d27b6c7ba99fe3c71972b8
-142 pins;11 executable-import modules; all137 prior source/runtime/native pins preserved.
- Only profile run IDs/nonces change. The five cases, numerical/configuration parameters, source/native/runtime bytes,2,048MiB/4CPU/AC requirements, all timing/coverage limits and one-attempt no-retry policy are unchanged.
- Five added pins cover the new launcher/generator and immutable prior packet/attempt/outcome provenance.

## Standalone flow

The fresh exact owner authorization is required before activating screen2. The owner request explicitly authorizes manual execution only: Codex activates the receipt and supplies the command but does not launch the screen itself.

The owner then closes Codex/unused apps, keeps the laptop on AC and runs Run-StandaloneBootstrap.ps1 -Execute in a normal PowerShell window. The wrapper verifies packet/Node pins and checks advisory RAM/CPU three times with two-second gaps before requesting the measured CLI. A low-memory advisory stops without invoking measurement or consuming its ledger. This does not relax the frozen CLI gate: a failed embedded host check after measured invocation consumes the single authorized attempt.

An exclusive standalone invocation marker plus the unchanged measured ledger prevent repeat invocation. The script contains one --measure command, outside loops, and performs no automatic retry or app/service termination. Screen output is preserved and a successful measure is followed by read-only --verify-run. The default (no -Execute) path performs verification/advisory checks only and cannot activate a receipt or launch qualification binaries.

Current free RAM has not been queried during preparation; mocked tests are not host observations. Closing Codex may free RAM, but the actual checks must still pass. No claim is made that the current machine is eligible.

## Verification

- Fresh packet verifies142 byte pins and11-module closure with nativeExecuted:false/receiptActivated:false.
- Deep comparison verifies only fresh context identifiers/nonces differ; every original pin/case/limit is preserved.
- All21 prior consumed-attempt audit artifacts verify unchanged.
- AST parsing confirms exactly one --measure command outside loops; launcher itself not executed.
- Three extracted-advisory checks passed with CIM/CPU/sleep providers mocked:1536MiB blocked before invocation;2048MiB accepted with three checks/two mocked waits; default read-only mode checks once. A deliberately lowered RAM threshold was detected by contrast with the baseline rejection. No real memory query or sleep occurred in these tests.
- Actual Windows PowerShell executable reports5.1.26100.10248. It parses the new launcher with0 syntax errors, supports required Tee-Object -LiteralPath/Get-CimInstance command metadata, and passes the mocked low/minimum-RAM checks. The outer tool shell initially reported7.7.0 despite its shell selector, so compatibility was verified by explicitly invoking the5.1 executable through Node; that verification did not run the launcher or any native qualification helper.
- Existing172-test/11-fault simulation evidence is unchanged, not rerun or counted as new physical evidence. No simulation implementation/test change or native build occurred.

Evidence:docs/audit/region-lab-stage9-m4-v10-powershell-20261212/ contains registration-diff.json, preparation-verification.json, packet-verification.json, launcher-static-checks.json, advisory-mock-checks.json and actual5.1 compatibility logs/JSON.

## Next action

Approve the exact fresh statement in OWNER-AUTHORIZATION-REQUEST.md. Then activate only its fresh receipt, return the command in RUN-AFTER-AUTHORIZATION.md, and let the owner close Codex and run it manually. Do not execute from this chat under that manual-only authorization. No physical attempt is currently authorized, active or consumed for screen2.

M4 ACTIVE; M5 PARTIAL; M6–M7 PENDING; Stage9 INCOMPLETE. Stage8 controlled completion/productionCalibrated:false preserved. Broader runtime/load qualification, numerical evidence and real-backend workflows remain pending.

Uncommitted: new package/audit directory, this report and required shared documentation. No real resource advisory, native qualification execution, receipt activation, measured attempt, rebuild, gate change, service/app stop, subagent, commit or push occurred. Claim released.
