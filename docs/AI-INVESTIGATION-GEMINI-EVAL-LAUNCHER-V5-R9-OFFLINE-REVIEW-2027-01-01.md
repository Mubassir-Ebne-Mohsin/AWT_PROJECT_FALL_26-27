# AI Investigation Gemini V5 Launcher R9 — Offline Review Candidate (2027-01-01)

- **Status:** **HOLD — OFFLINE REVIEW ONLY** (`r9ReviewApproved: false`, `boundRunId: null`, `boundInitHead: null`, `r9ManifestSha256Approved: null`, `qualityQualified: false`, `0` live Gemini calls, `0` `.env` reads).
- **Artifact directory:** `docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r9/`
- **Frozen R9 identities:**
  - `manifest.json` SHA-256: `26fb5368e1beeb45b9b7d5862dde96e1fa5acb5c205ecae67d1f1c4911c256e3` (`7` pinned code/test files)
  - `authorization.v5-r9.json` SHA-256: `5abec9e497857d866bf28122e92c3f1c28a2b385d572f4663249a2fb2ea05c4d`
- **Preserved byte-for-byte untouched:**
  - V5 packet (`eval-gemini-35-flash-lite-20270101-v5`): `408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6` (`corpusSha256`: `5b970ad43fd06309f95622c4f4465632c703ced96a269097d75ca99646e7a140`)
  - V5 Launcher R1: `74fba75d86b60516d27251f8d332f03d7c9821fc830099b30c8772c41a84b3e5`
  - V5 Launcher R2: `1c7d29df493e4348cf4e777e5c70a3e426c9e5794faef01233143726f781d4e1`
  - V5 Launcher R3: `9a0f3e36c1bf4bdba49c00874d42d4fb8f59b05d67ac68a2bd3e2216adfff0b8`
  - V5 Launcher R4: `1e037fb2c43c6f96b20b07f6e88659c4237dd63374e31eebc72b2b2d64a7196b`
  - V5 Launcher R5: `f597ffe817ce212c9baa7a412bc66242d06c2aec1ce879aee9543210b8c61deb`
  - V5 Launcher R6: `fb5a5cd236a347a31d0d269a557d42e3f0306a00676102c5866dd352aa791d3f` (`r6ReviewApproved: false`)
  - V5 Launcher R7: `0dbb71e3af9d5986271683a5d653c5bf4c54b35afdb5ba27b2c34ea656c3d5fb` (`r7ReviewApproved: false`)
  - V5 Launcher R8: `9c2afbcb5485dfc284b23a7485af1949d73a3a98ef9de0765cb5f662ab2c29ff` (`r8ReviewApproved: false`)

## R8 Independent-Review Findings Closed in R9

1. **High — Prior consumption and terminal halt lost on rollback (`external-checkpoint.cjs`, `shared-capacity-redis.cjs`, `live-adapter.cjs`):**
   - `initRunState()` now starts in `phase: 'INIT_UNBOUND'` (`seq: 0`).
   - `bindRedisRun()` (`--bind-redis-run`) strictly requires `state.phase === 'INIT_UNBOUND' && state.checkpointSeq === 0 && state.events === 0` (`REDIS_BIND_REQUIRES_INITIAL_RUN_STATE`), invokes one-time `BIND_RUN_ANCHOR_LUA` (rejects re-binding with `REDIS_RUN_ANCHOR_ALREADY_BOUND`), and appends `seq: 1` transitioning `INIT_UNBOUND -> READY`.
   - Added one-way `MARK_DISPATCHED_LUA` (`quotaProvider.markDispatched`, setting persistent `stressforge:{ai-chat}:v5-r9:consumed:<runId>:<caseId> = dispatchHead` NX, no TTL) executed **before** `verifyModelAvailability()`, so an HTTP 503 probe failure plus restoring all three local files is permanently blocked from replay (`CASE_ALREADY_CONSUMED_IN_SHARED_STORE`).
   - `RESERVE_SHARED_LUA` requires the matching pre-probe `consumed:<runId>:<caseId>` receipt and sets a second persistent one-way `acquired:<runId>:<caseId>` key (NX, no TTL).
2. **High — Custody verification accepted rolled-back consumed log (`external-checkpoint.cjs`):**
   - `replay()` records every dispatched case and sequence index; `assertConsumedHistoryAgreement()` cross-checks every dispatched case and its exact `dispatchHead` (`cpState.entries[seq].chainSha256`) across SQLite, checkpoint, and consumed log (`CONSUMED_LOG_ROLLBACK_OR_MISMATCH`).
   - `computeCustodyHead(checkpointChainHead, consumedLogHead)` binds **both** heads into `nextIndependentHead` on every receipt and verification check.
3. **High — Halted run or lost lease could still generate (`external-checkpoint.cjs`, `shared-capacity-redis.cjs`, `live-adapter.cjs`):**
   - Added an exclusive OS-level `wx` local dispatch lock (`<ledgerPath>.dispatch.lock`) held across the entire dispatch invocation; `reconcileInterruptedDispatch` and `recoverPartialWriteToHalted` fail closed while active (`ACTIVE_DISPATCH_IN_PROGRESS_CANNOT_RECONCILE` / `ACTIVE_DISPATCH_IN_PROGRESS_CANNOT_RECOVER`).
   - In `createScopedFetch`, after `_onBeforeFetchBoundary` and immediately before `fetchImpl`, the last async step calls `quotaProvider.verifyActive(lease, { minRemainingMs: q.transportDeadlineMs })` (`VERIFY_SHARED_LUA` checks anchor, consumed receipt, acquired key, lock ownership, exclusive `running:*`, and `pttl > transportDeadlineMs`), followed synchronously (zero `await`s) by `verifyDispatchLock()`, `inspectRunState()` (`DISPATCHING` & seal match), abort signal, UTC day, remaining UTC-day window, and lifecycle deadline.
   - `dispatched` is set only right before `fetchImpl` sends the network request.
4. **High — Failure recording could leave an unreconcilable dispatch (`external-checkpoint.cjs`, `live-adapter.cjs`, `run-live-eval-r9.cjs`):**
   - Added monotonic `safeHaltTime(clock, minTimeMs)` so a regressed or throwing clock during cleanup/exit still persists terminal `HALTED` (`clockFault: true`) instead of aborting with `CLOCK_REGRESSION` and leaving `DISPATCHING`.
   - `appendRunEvent()` writes a durable atomic fsynced recovery journal (`<checkpointPath>.recovery-journal.json`) before SQLite `COMMIT` preserving `lastTrustedCustodyHead` and `pendingEntry`; on post-commit checkpoint write failure, it throws `CHECKPOINT_WRITE_FAILED_RECOVERY_REQUIRED`, and the halt-only `--recover-halted` (`recoverPartialWriteToHalted` / `RECOVERY_HALT`) completes the verified missing checkpoint entry and forces permanent `HALTED`.
5. **Medium — Mutation scorer accepted crashed runner (`mutation-check.cjs`):**
   - Emits `{ type: 'suite:complete', total, passed, failed, skipped, todo, cancelled }` on runner stream `'end'`.
   - `scoreMutation()` requires exact `exitCode === 1 && signal == null`, a matching `suite:complete` summary, exact unique `EXPECTED_TEST_NAMES` set equality, and zero abnormal/infra stderr lines (`hasAbnormalStderr()`, allowing only Node's benign SQLite `ExperimentalWarning`).
   - Covers `16` tests and `23` targeted mutations (`M1`–`M23`).
6. **CLI duplicate-flag gap (`run-live-eval-r9.cjs`):**
   - `parseFlags()` uses `Object.create(null)` and rejects any repeated flag with `DUPLICATE_CLI_FLAG` before validation.

## Offline Verification Evidence (Zero Live Calls)

- `node --max-old-space-size=512 docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r9/run-live-eval-r9.cjs --verify-only 408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6` — **PASS** (`verified: true`, `filesPinned: 7`, `dispatches: 0`, `r9ReviewApproved: false`).
- `node --max-old-space-size=512 --test docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r9/r9.test.cjs` — **16/16 PASS** (`10.24s`, `globalThis.fetch`, `net.connect`, and `tls.connect` blocked).
- `mutation-check.cjs` — **baseline `16/16 PASS` (`exitCode: 0`) + `23/23` assertion-verified mutations caught** (`assertionFailureVerified: true`, `matchedExpectedTest: true`, `suiteSummaryVerified: true`, `exactUniqueTestSet: true`, `manifestDriftFree: true`, `infraErrorFree: true`, `exitCode: 1`, `0` skipped/todo/cancelled across all 23 mutations).
