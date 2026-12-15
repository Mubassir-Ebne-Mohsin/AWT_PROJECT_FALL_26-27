# Stage 9 M3b R1–R2 narrow re-review — 2026-12-08

**Verdict: ACCEPTED_SOURCE_OFFLINE. Both P2 findings are closed; no new P1/P2 defect identified in the four-file correction scope.**

**M3b COMPLETE for its declared source/offline development scope.** Stage 9 remains INCOMPLETE. M3c–M3e remain unstarted/disabled. Later M4 integration/controlled acceptance and M5–M7 browser, reliability and release gates are unchanged. Stage 8 remains COMPLETE for frozen controlled fixtures; `productionCalibrated: false`. No new physical-run authority or production-accuracy claim is created.

## Baseline and preservation

Read AGENTS.md, the current state/handoff, original Codex M3b review, correction handoff, refreshed inventory and four corrected files. Independently verified all **25/25 submitted source/test/contract/preservation pins**. Exactly four of the prior review's 25 pinned files changed:

| Backend file under `src/modules/region-lab/` | SHA-256 |
|---|---|
| `engine/v2/circuit-breaker.ts` | `b24aaf60cca0d00416e3c88d6119c2fd695bc2623a2a27e73583e0e3d07cc5a4` |
| `engine/v2/regional-engine-v2.ts` | `a8a558c58c1618b9ad16c32e5db6617b01b8937d890324b02e4b8ff9b611b500` |
| `worker/region-result.ts` | `cb36bec74c9c427167a52ee981aa29ebb9ffe181de4c19947af21e89ac8c28a4` |
| `engine/v2/circuit-breaker.spec.ts` | `125e72cfe2de55d95cab79e28bb76a531cab55d8eb1daed7af2dfc23e3b66407` |

All other submitted files, including web files, accepted contracts, frozen V1/dist and M3a pool resource, are unchanged. **25/25 historical Codex M3a/M3b audit files** retain their original artifact hashes. Previous failed evidence is preserved.

## Findings disposition

### R1 — cancelled half-open probe: CLOSED

The engine tracks pre-forward cancellation callbacks on the parent call, removes each callback when forward execution begins, and settles cancellation once when the parent finishes earlier. `detach()` returns only the unused current-epoch reservation; stale or duplicate detach cannot release another reservation. It records neither a fabricated success nor failure and does not launch downstream work after cancellation. Actual in-flight work retains its terminal-completion path.

Executed probes with uncounted non-null errors no longer count as successful probes. When remaining cycle capacity cannot reach the required success count, the resource reopens with its bounded timer rather than remaining stranded in HALF_OPEN.

**Exact original independent counterexample replay:** the prior cross-region fanout fixture now has **eight successful requests arriving after 2 s with the breaker enabled, matching eight with it disabled**. The resource closes/re-enters service rather than retaining the old 105-rejection recovery defect. This replay uses the original Codex fixture builders and scenario construction, not just Antigravity's new fixture.

An additional independent lifecycle sequence verifies: a stale-epoch detach cannot free a current reservation; duplicate detach frees only one reservation; excess concurrent/current-cycle probes still reject; executed uncounted errors permit bounded reopening. The reservation-recycling rule applies only before downstream forward begins, not to an already-executed probe.

### R2 — timeline/counter disagreement: CLOSED

The validator now cross-checks per-state recorded codes against their corresponding counters, enforces exact equality when untruncated, checks capped-prefix/budget-omitted bounds, and rejects illegal adjacent transitions. Without warmup, the first transition is OPEN; with warmup, it permits a carried state without inventing an initial transition.

The original independently tampered V3 result (CLOSED/CLOSED codes contradicting OPEN/HALF_OPEN counters) now rejects; its unmodified captured result validates. Fresh backend regressions also cover legally adjacent wrong-counter timelines, warmup OPEN/HALF_OPEN carry-over, capped prefixes and budget-omitted controls. An independent **16-scenario paired-output matrix (32 execution sides)** passes the stricter validator across warmup 0/2 s, open duration 500/1000 ms, minimum samples 1/3 and one/three-probe cycles during an outage and recovery.

## Independent verification

| Check | Result |
|---|---|
| Submitted pins | 25/25 match; exactly four expected changes |
| Historical review audit files | 25/25 hashes preserved |
| Backend Region Lab Jest | 9/9 suites; 179/179 tests passed |
| Backend `tsc -p tsconfig.build.json --noEmit` | Exit 0 |
| Original recovery fixture | 8 enabled / 8 disabled successes after 2 s |
| Original invalid timeline | Rejected; clean control accepted |
| Stale/duplicate cancellation and uncounted probe lifecycle | Pass |
| Independent paired output/validation matrix | 16 scenarios / 32 sides pass |
| Independent in-memory fault checks | 4/4 killed by AssertionError; no syntax/compile failure |
| Stage 8 protocol verification | Verified; 17 frozen sources, manifest `3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183` |

The four fresh fault checks disable cancellation release, stale-detach fencing, uncounted-error reopening and timeline safeguards respectively. They alter only UTF-8 source text returned to the TS loader in isolated offline Node processes; no implementation/test bytes on disk change.

No web suite/typecheck/lint was repeated in this narrow backend-only re-review. Submitted web files remain byte-identical to the preceding independent 638/638 test and web typecheck pass. Author lint/five mutation claims remain author evidence; the four mutations above and backend checks are independently executed evidence.

Solo, no subagents. No implementation/test edits, live Workers, SQL, services, browser, native execution/compilation, production bundle, physical calibration, deployment, commit or push. Pure deterministic simulations and ordinary offline assertion/test processes only.

## Audit and next step

Audit: `docs/audit/region-lab-stage9-m3b-r1-r2-codex-rereview-20261208/`. From the repository root:

```powershell
node docs/audit/region-lab-stage9-m3b-r1-r2-codex-rereview-20261208/m3b-rereview.cjs "$env:TEMP\stressforge-m3b-rereview.json"
node docs/audit/region-lab-stage9-m3b-r1-r2-codex-rereview-20261208/m3b-rereview-faults.cjs "$env:TEMP\stressforge-m3b-faults.json"
```

The harness reads the preserved original review's fixture setup and loads current actual source. The fault harness changes only loader-returned strings in child processes and checks assertion failures. The current author inventory is archived alongside the results.

Next owner-directed task: **M3c — shared retry budgets**. Do not start it automatically. Review artifacts/shared-status updates remain uncommitted; review claim released.
