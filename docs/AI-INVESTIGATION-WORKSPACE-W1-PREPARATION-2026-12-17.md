# AI Investigation W1 — isolated Next.js build and full-workspace rehearsal preparation

2026-12-17. Status: exact inactive source packet reviewed offline. Production build and physical/browser journeys NOT EXECUTED. AI Investigation remains incomplete; live inference remains disabled.

## Exact identity

- Packet: docs/audit/ai-investigation-workspace-w1-20261217/packet.json
- SHA-256: c4bf4e42436b1214913eb7311ed3e7709f56c0aabcd019f59bcf24b7849bf014
- Run: investigation-workspace-w1-20261217-screen1
- Receipt: approval.json, authorized:false, one attempt, liveModelCallsAuthorized:false.
- Inputs: 64032 pins, 376 frontend source/config/public files; installed dependency files web28431/backend34116. R5 compiled _runtime_i2_v4 reused unchanged, no backend/native compilation.
- No attempt.json or runs directory exists. PowerShell review-only path verifies all pins then returns before preflight, native loading, Docker, build or browser activity. Direct receipt validation rejects OWNER_AUTHORIZATION_REQUIRED.

## Prepared execution

Run-WorkspaceRehearsal.ps1 prepares one invocation with sequential isolated Next.js production build and full-workspace browser rehearsal. It creates a separate source snapshot; never copies .env files or owner caches. Node children discard inherited non-OS environment values; backend fixture configuration is supplied explicitly, with no provider credentials. The launcher rejects inherited Node preload environment settings. The sole snapshot config adaptation declares Turbopack's root so it can resolve the pinned dependency junction outside the snapshot project. Build output hashes are sealed and rechecked before/after runtime; mutable build cache/trace files are excluded from runtime closure, not application server/static output.

The production frontend targets loopback55447; the actual Nest AppModule targets55448. Native fresh PostgreSQL uses55449; real Redis uses55450 in a uniquely labelled64MiB/32PID container, immutable redis:7-alpine digest, --pull=never, no owner volumes. Docker Desktop Linux engine and the exact already-local image are prerequisites; the script never installs or pulls dependencies/images. This is HTTP loopback workflow verification with development backend cookie policy, NOT HTTPS deployment acceptance.

Review settings preserve 2048MiB available RAM, four CPUs,500ms resource evidence, AC admission and ongoing power checks. Build540s, runtime360s, cleanup120s, total1080s; no automatic retry. The Next build has one worker and768MiB V8 ceiling; this does not prove it will fit an8GiB machine. Docker's host memory counts toward the same admission/runtime gates. A clean build may fetch Google Fonts; no model inference, paid service, model download or dependency installation is allowed.

Existing frozen/qualified Win32 owned-tree DLL and power-query binary are reused only after future explicit execution approval; no native build/load occurred here. The entire process tree is accounted for. Redis cleanup verifies exact name/run/scope/image before removal. PostgreSQL data and browser temp removal require the exact ownership marker, declared paths, absence of reparse points and verified-empty host jobs. Source/build evidence stays available. Normal and emergency outcomes remain explicit; failures after exclusive ledger creation consume the attempt.

## Browser journeys prepared, not yet passed

1. Actual registration, saved template design, real simulation, and actual Next Results route/hydration/report identity.
2. Manual Investigation draft, exact plan review and separately checked execution approval; every real outcome retained and saved design unchanged.
3. Full page reload with actual cookie/session restoration; reopen saved investigation without redispatch.
4. New selected run clears private review;390px/light keyboard/overflow checks and explicit draft cancellation.
5. A real second account receives403 when requesting the first owner's private investigation.
6. No inference POST, external browser request or browser exception; database model-request ledger remains empty.

All browser traffic is guarded; no mock AI reply is substituted. The original complete-workspace offline9-test matrix (53combined) remains separate. This W1 browser slice does not claim API-process restart, full accessibility certification, every cached/unsaved browser path, or production deployment qualification; remaining coverage must be assessed honestly after results.

## Offline evidence and review corrections

-16/16 policy/lifecycle tests PASS; includes snapshot exclusion, sanitized environment, exact receipt, Redis ownership/limits, derived config syntax, full streaming hashes, bounded eight-way verification, fake process exit/timeout races and no-model browser policy.
-6/6 PowerShell5.1 AST/fake-helper checks PASS; no native library or service loaded.
-5/5 syntax-valid in-memory safety faults detected: receipt authorization bypass, Redis owner bypass, allowed model dispatch, secret snapshot inclusion and accepting nonzero child exit.
-9 JavaScript files syntax checked. PowerShell launcher parsed/exercised in review-only mode.
-R5 saved-run12-check verification remains PASS and every pinned R5 input/saved run artifact was preserved.

The initial static browser-policy assertion used an incomplete route literal; corrected in task-owned tests and initial failure retained. One repeat fault check hit an existing immutable results filename; final results use a new filename, no attempt ledger was reset. Source review caught serial hashing overhead across64032files; archived the first inactive draft (d273df655b820a1919bfa5e12a3084fbc708cd3238d507e922d3d9eec61b73aa) in superseded-serial-draft and replaced it with bounded eight-way streaming checks of EVERY file. No limits were relaxed, and the archived draft was never activated/executed.

## Separate owner authorization needed

Suggested statement:

“I authorize activating the reviewed W1 receipt for packet c4bf4e42436b1214913eb7311ed3e7709f56c0aabcd019f59bcf24b7849bf014, run investigation-workspace-w1-20261217-screen1, and exactly one standalone invocation that builds the isolated Next.js frontend and runs the six full-workspace browser journeys with the real backend, temporary PostgreSQL and owned Redis container. Existing frozen native containment/power tools may be loaded; no native rebuild, dependency/image pull, automatic retry, gate changes or live model calls. I understand failures after ledger creation consume the attempt.”

Do not provide or execute -Execute while the receipt is inactive. Once separately authorized, activate only this exact receipt and provide the standalone command. Keep laptop on AC and satisfy unchanged host gates with Docker running. No guarantee of a future pass; preserve every failure.

Uncommitted: new test/investigation-workspace-w1 tooling, this audit/report and shared status docs. Application source and old tests unchanged; no commit/push. Claim released.
