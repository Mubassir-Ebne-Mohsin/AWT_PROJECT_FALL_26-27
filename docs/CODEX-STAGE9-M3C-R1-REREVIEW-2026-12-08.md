# Stage 9 M3c R1 narrow re-review — 2026-12-08

**Verdict: ACCEPTED_SOURCE_OFFLINE. R1 is closed; no new P1/P2 finding identified within the two-file correction scope.**

**M3c COMPLETE for its declared source/offline development scope.** Stage 9 remains INCOMPLETE. M3d–M3e remain unstarted/disabled. M4 controlled/compositional acceptance and later browser, reliability, operations and release gates remain required. Stage 8 remains COMPLETE for frozen controlled fixtures; `productionCalibrated: false`. No physical execution or production-accuracy acceptance is implied.

## Exact correction baseline

Read AGENTS.md, current state/handoff, original Codex M3c review, correction handoff, refreshed inventory and corrected source/tests. Independently verified **27/27 submitted SHA-256 and byte-length pins**. Exactly these two files differ from the prior review's pins; the other 25 match:

| Backend file under `src/modules/region-lab/` | Bytes | SHA-256 |
|---|---:|---|
| `worker/region-result.ts` | 33265 | `a88166e34105ebe6247dd4cf7cb08cc8a762244899a9a08a940f410183d10e62` |
| `engine/v2/retry-budget.spec.ts` | 56304 | `2310e736f3fdcece1e6ab0327b46816984a9deb43d30018b0c51340787dae902` |

The token engine, engine integration, schemas, submitted web files, accepted contracts and preserved V1/dist/M3a/M3b resources are unchanged. **44/44 historical Codex M3a/M3b/M3c audit artifacts** retain their original hashes. Original failed evidence remains intact.

## R1 disposition: CLOSED

Enabled-budget validation now binds retry telemetry to its actual global/region/operation population through:

- `firstAttempts === pop.offeredRequests` and `firstAttempts + retriesGranted === pop.attempts`;
- terminal failure partition `retriesSuppressedByPolicy + retriesRequested - retriesGranted === pop.failedRequests`;
- a policy-suppression floor covering non-retryable `DEADLINE` and `CIRCUIT_OPEN` terminal failures;
- conservative request/grant caps derived from idempotency and each operation's configured attempt limit. The regional bound is intentionally conservative because the retained result lacks a region-by-operation population cross-tab.

The original healthy 400-root counterexamples (1,400 policy suppressions and one billion request/deadline suppressions) now reject against the actual worker validator. Independent tight `+1` corruptions also reject. Shifting a terminal failure between categories while preserving the partition cannot bypass the non-idempotent attempt cap or the DEADLINE policy floor. A valid zero-population regional budget validates, while a fabricated policy suppression in that scope rejects.

The fix preserves veto-only local `retriesSuppressedByBudget`: a passing global budget need not record its own budget veto when an overlapping operation budget blocks the retry. The new partition uses the request/grant difference rather than incorrectly requiring every matching budget's individual suppression categories to partition requests.

## Independent checks

| Check | Result |
|---|---|
| Submitted pins | 27/27 exact; exactly two expected changes |
| Historical audit preservation | 44/44 original hashes match |
| Backend Region Lab Jest | 10/10 suites; 188/188 passed |
| Backend no-emit TypeScript | Exit 0 |
| Independent corruption controls | 7/7 rejected: original two, tight two, non-idempotent cap, DEADLINE floor, zero population |
| Independent valid-output matrix | 24/24 passed across warmup 0/2 s, attempt limits 1/3, all three scopes, outage/drain and overlap configurations |
| Independent read-time source faults | 3/3 killed by AssertionError; no syntax/compile failure |
| Prior independent token controls replayed | Atomic veto, jitter precedence, epsilon and warmup/end/drain pass |
| Stage 8 frozen protocol verification | Verified; 17 sources; manifest `3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183` |

The three independent faults bypass terminal partition, non-retryable floor and attempt cap separately. Each isolated offline Node process fails an assertion in the new review harness. Faults change only text returned to the TypeScript loader, never source/test bytes on disk.

No web suite/typecheck or lint was repeated in this narrow backend-only re-review. Submitted web files match the prior independently verified 642/642 suite and web typecheck baseline. Author lint/mutation reports remain author evidence; the checks above were independently executed.

Solo, no subagents. No implementation/test edits, live Workers, SQL, services, browser, native compilation/execution, production bundle rebuild, physical measurements, deployment, commit or push. Pure deterministic simulations and ordinary offline assertion/test processes only.

## Audit and next task

Audit: `docs/audit/region-lab-stage9-m3c-r1-codex-rereview-20261208/`. From the repository root:

```powershell
node docs/audit/region-lab-stage9-m3c-r1-codex-rereview-20261208/m3c-rereview.cjs "$env:TEMP\stressforge-m3c-rereview.json"
node docs/audit/region-lab-stage9-m3c-r1-codex-rereview-20261208/m3c-rereview-faults.cjs "$env:TEMP\stressforge-m3c-faults.json"
```

The harness reuses the preserved original review's fixture setup and actual source; it does not edit either. The current author inventory is archived beside raw results and test logs.

Next owner-directed task: **M3d — modeled autoscaling controllers**. Do not begin it automatically. Review artifacts/shared status updates remain uncommitted; review claim released.
