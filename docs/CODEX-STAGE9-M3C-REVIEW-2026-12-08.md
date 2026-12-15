# Stage 9 M3c independent source/offline review — 2026-12-08

**Verdict: CHANGES_REQUIRED — one P2 worker-output integrity finding.** M3c remains IN PROGRESS. M3d–M3e must remain unstarted/disabled; Stage 9 remains INCOMPLETE. Stage 8 and M1/M2/M3a/M3b retain their accepted scopes; `productionCalibrated: false`.

## R1 — P2: retry suppression/request counters are not bounded by the actual population

**Location:** backend `src/modules/region-lab/worker/region-result.ts:762–818`.

The validator checks integer types, the sum of granted/budget/deadline outcomes against `retriesRequested`, token bounds, amplification, and `firstAttempts + retriesGranted === pop.attempts`. It does not constrain request or policy-suppression counts to the roots/attempts that could produce them. The existing arithmetic can therefore be satisfied while describing impossible retry activity.

**Independent actual-source reproduction:** The real engine and V3 capture produce a valid healthy baseline with:

- 400 offered roots, 400 successes, 400 attempts;
- zero failures, zero granted retries and zero retry requests/suppressions;
- a valid enabled global budget with 20 initial/end/minimum tokens.

The unchanged result passes the actual `validateRegionResult`. Both following independent corruptions also pass it, without altering the population, histogram, amplification or token fields:

| Tampered fields | Actual validator outcome |
|---|---|
| `retriesSuppressedByPolicy = 1400` | Accepted, despite only 400 roots/attempts |
| `retriesRequested = 1000000000`, `retriesSuppressedByDeadline = 1000000000` | Accepted, despite only 400 actual attempts |

The second case preserves the existing outcome-sum inequality because granted and budget-suppressed counts are zero. These are not rounding errors or a lack of physical calibration: the counters cannot occur under the frozen population and configured attempt limits. This is a worker-output validation gap, not a claim that users can submit completed result JSON directly through an API.

**Required correction:** Add conservative population/attempt-limit bounds for retry requests and suppression counters, including policy suppressions, for global, region and operation scopes. Derive them from the actual reported matching population and configured per-operation limits. Add regressions for the two corruptions above, zero-population cases and overlapping enabled budgets. Preserve the deliberate rule that only a budget that actually vetoes an atomic retry increments its own `retriesSuppressedByBudget`; do not force every matching budget's outcome categories to partition requests exactly. Also preserve legitimate measured-root accounting through drain, disabled-budget parity and existing aggregate conservation. Return refreshed pins and focused negative/fault evidence for narrow independent re-review.

## Core behavior independently checked

The scoped token-engine checks passed:

- **Atomic multi-budget veto:** an empty operation budget vetoes a retry without deducting the passing global budget's two tokens.
- **Jitter precedence:** an operation-scoped `full` policy overrides a global `none` policy; retry time exactly matches the declared `uniform(seed, "v2:retry-jitter", rootKey, attempt)` formula.
- **R5 epsilon:** ten 0.1 deposits grant one retry at the specified floating-point threshold.
- **UD-05:** a controlled warmup/measurement/drain sequence reports `minTokensObserved = 1.5`, `endTokens = 3`; warmup-only and later drain dips do not overwrite them.
- **24 valid-output scenarios** pass real result validation across warmup 0/2 s, zero/positive trickle, none/equal/full jitter and global/operation scopes. Fresh backend tests additionally cover outages, pool/breaker composition, scope overlap and disabled parity.

These passing controls do not close R1.

## Independent verification and preservation

| Check | Result |
|---|---|
| Submitted source/test/contract/preservation SHA-256 and byte lengths | 27/27 exact |
| Historical Codex M3a/M3b audit files | 34/34 original hashes unchanged |
| Backend Region Lab Jest | 10/10 suites; 187/187 tests passed |
| Web unit suite | 642/642 passed; zero failures/skips/cancellations |
| Backend no-emit and web non-incremental no-emit typechecks | Both exit 0 |
| Independent token/measurement controls | Atomic veto, jitter owner, epsilon and warmup/end/drain controls pass |
| Independent valid-output matrix | 24/24 validate |
| Independent corruption checks | Both impossible counter cases incorrectly accepted |
| Stage 8 frozen protocol verification | Verified; 17 sources; manifest `3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183` |

The 27 exact pins include the accepted contracts (`01863bd8...`, `ebbb50c5...`), frozen V1/dist and accepted M3a/M3b resources. All exact paths/hashes are in the audit JSON. Antigravity's eight source-mutation results were read as author evidence; they were not independently replayed by editing application files. The new actual-source corruptions demonstrate a coverage gap despite the green suites.

Solo; no subagents. No implementation/test edits, live Workers, SQL, services, browser, native compilation/execution, production bundle rebuild, physical measurement, deployment, commit or push occurred. Pure deterministic simulations and ordinary offline test processes only.

## Audit, reproduction and next task

Audit: `docs/audit/region-lab-stage9-m3c-codex-review-20261208/`. Reproduce from the repository root:

```powershell
node docs/audit/region-lab-stage9-m3c-codex-review-20261208/m3c-review.cjs "$env:TEMP\stressforge-m3c-review.json"
```

Exit 0 means the saved counterexamples and controls were reproduced, not acceptance. The harness reads actual source and existing fixture builders, writes only the supplied output file and changes no implementation/test file.

Next: Antigravity correct R1, add focused population-bound regressions/fault checks and refresh pins for narrow re-review. Do not self-close M3c or begin M3d. Review artifacts/shared updates remain uncommitted; review claim released.
