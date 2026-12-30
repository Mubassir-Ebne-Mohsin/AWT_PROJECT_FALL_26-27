# Stage 9 M3a R1–R3 narrow re-review — 2026-12-08

**Verdict: ACCEPTED_SOURCE_OFFLINE. R1, R2 and R3 are closed; no new P1/P2 finding identified within the five-file correction scope.**

**M3a COMPLETE for its declared source/offline development scope.** This accepts the connection-pool implementation and analytical/regression checks, not measured production accuracy or a live end-to-end workflow. Stage 9 remains INCOMPLETE; M3b–M3e remain unstarted/disabled. M4 retains integration and separately authorized controlled acceptance; M5/M7 retain applicable browser/release checks. Stage 8 remains COMPLETE for frozen controlled fixtures, `productionCalibrated: false`.

## Exact baseline and preservation

Read the owner-supplied correction handoff, AGENTS.md, current state/handoff, previous Codex review, refreshed M3a handoff/inventory and the five corrected source/test files. Independently verified **26/26 submitted SHA-256 and byte-length pins**. Against the previous review's pinned sources and additional boundary files, exactly these five files changed:

| File under backend `src/modules/region-lab/` | SHA-256 |
|---|---|
| `region.dto.ts` | `7c979420c66e76711adf8b6da10a3dec9390927eef745aa90268a21020607687` |
| `worker/region-result.ts` | `9a53b569da33ebe153253a021d540f81db04e29565f99ec2f2fa30a1a7fe1e53` |
| `engine/v2/connection-pool.ts` | `2023fdf29a9e34d3d2066cddf9557ff3359e8192764cfab6a5bf20b7556e0b09` |
| `engine/v2/regional-engine-v2.ts` | `de66b015246b3a57863a762b3fab76ed41d75dfd543beb9f4a830f3595d1b920` |
| `engine/v2/connection-pool.spec.ts` | `975d2046e8bf2410ca807b978498fff99cb9338a32e5481dcbae14b2e7a99a30` |

The prior review's **9/9 archived evidence files** match their original artifact hashes. Accepted contracts, submitted web files, frozen V1 engine files and compiled Stage 8 engine pin remain unchanged. The refreshed author inventory/handoff is mutable current status; the preserved Codex review remains historical evidence.

## Findings disposition

| Finding | Independent result |
|---|---|
| R1 P1 — V1-only HTTP DTOs | Closed. Actual `ZodValidationPipe` accepts valid V1 and V2 create/patch/validate bodies. Mixed versions and unsupported extensions reject with 400. Fresh backend Jest also verifies the actual controller's reflected DTO parameter classes, including emitted `ValidateRegionDto`. |
| R2 P2 — invalid/duplicate worker telemetry | Closed. Clean captured V3 results validate. Nine independent corruption cases reject, including all five original corruptions, duplicate IDs replacing a second expected pool, missing distribution keys, impossible end state and extra fields. A 32-case legitimate-output matrix passes across warmup, contention, cold/instant setup, idle eviction, short service and unfinished long-running leases. The new strict payload/unique-ID/conservation/empty-distribution checks do not reject these valid outputs. |
| R3 P2 — uncharged pool observations | Closed. Every acquisition/lease sample charges shared accounting before its array push; root samples also guard before allocation. Finalization sorts in place. The original failed-only low-cap case now throws `BUDGET_EXCEEDED`; a normal single repetition reports 200 observations. Twelve independent one/two-repetition boundary cases enforce caps 1/199/200/250/399/400, including exact-budget success. |

Observation-budget detail: the per-side API has a positive minimum, so the campaign wrapper uses a minimum side cap of one when aggregate remaining capacity is zero, then checks the aggregate immediately after the side. This can transiently allocate one observation beyond the aggregate remaining capacity; it never returns an accepted over-budget campaign. This review does not claim an exact zero-allocation guarantee after aggregate exhaustion. Existing hard execution/memory limits remain unchanged.

## Independently executed evidence

- **Backend Jest: 8/8 suites, 170/170 tests passed**, including DTO reflection, corrected validations, resource lifecycle and zero-pool parity regressions.
- **Backend TypeScript:** `pnpm exec tsc -p tsconfig.build.json --noEmit`, exit 0.
- **Independent actual-source checks:** 26 matching pins; 9 preserved audit artifacts; legal/mixed/unsupported DTO cases; 9 corruption rejections; 12 budget cases; 32 valid-output cases.
- **Four independent read-time source mutations killed by assertions:** disabling unsupported-extension DTO rejection; removing duplicate-ID guards; removing measured call conservation; removing pool observation charging. Each isolated Node evaluation exits 1 with `AssertionError`, no syntax/compile failure. Application and test bytes on disk were never changed by these mutations.
- **Stage 8 `v6-cli.mjs --verify-protocol`:** verified true, 17 frozen sources; source manifest `3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183`. No physical execution authorization activated.

The web suite was not rerun in this narrow re-review: submitted web sources/tests are byte-identical to the preceding independent 634/634 pass. Antigravity's claimed latest web/lint runs remain author evidence; they are not relabeled fresh reviewer runs. No native execution, live Workers, SQL, services, browser, production bundle rebuild, physical calibration, deployment, commit or push occurred. Pure simulations and isolated offline Node assertion processes were used. Solo; no subagents.

## Saved audit and next task

Audit: `docs/audit/region-lab-stage9-m3a-r1-r3-codex-rereview-20261208/`. Reproduce from the repository root:

```powershell
node docs/audit/region-lab-stage9-m3a-r1-r3-codex-rereview-20261208/m3a-rereview.cjs "$env:TEMP\stressforge-m3a-rereview.json"
node docs/audit/region-lab-stage9-m3a-r1-r3-codex-rereview-20261208/m3a-rereview-faults.cjs "$env:TEMP\stressforge-m3a-fault-checks.json"
```

The harness loads actual source and fixture builders without changing them. The fault harness modifies only TS loader-returned text in isolated child processes and checks assertion failures; it never writes implementation/test files. Original review files are dependencies and remain preserved.

Next owner-directed task: **M3b — circuit breakers**, under the accepted versioned contract and unchanged limits. Do not start it automatically. Review artifacts/shared updates remain uncommitted; review claim released.
