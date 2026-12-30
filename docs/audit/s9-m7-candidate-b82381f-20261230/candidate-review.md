# Region Lab | Stage 9 release decision for b82381f

**Decision: HOLD the updated candidate. Historical Stage 9 completion stands for the original isolated release only.** This review does not approve a public rollout, renew a quantitative campaign or change the R3 calibration verdict.

## 1. Which source was verified?

The first inventory found 3997 paths under the release policy. 2352 untracked Investigation runtime and test outputs were in the API build tree. They stayed in their original location. The isolated release root contains the tracked candidate and the required controls. Dependencies for test tooling are outside the Docker source inventory. No dotenv files were copied.

- Source HEAD: b82381f74887ecc60695718ff40384135273ac40 (release roots have zero tracked edits).
- Policy: CANDIDATE_SOURCE_V2 with 1645 source files and 14 controls. Candidate inventory was recomputed in the clean source root.
- Source identity: d088364422e39d5b485cadd657d3905cfe0d26be357cd0ca3553cb29bdd87fd0
- Image inputs: 11c0c1d28366551285cde087e7e11e6ee74f92108768e67df9e392735865843b
- Previous isolated images: e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81. Old 1,231-file snapshot rehashed. Saved image IDs, host cleanup, acceptance records, 19 prior checks and 5 closure references reviewed.
- Changed since the UI review: 526 paths (498 API, 28 web). These include Investigation tables, session and account changes, canvas and preview rendering, and styling. Direct Region Lab API module changes: 0.
- Reviewed paths and drift are in reviewed-inputs.json and comparison.json. The latter describes the initial dirty inventory only. The runner must use the separate reviewed root.

## 2. What passed on this candidate?

| Check | Outcome |
| --- | --- |
| API | TypeScript passed. 66 registered offline checks, 21 containment tests, 207 Region Lab engine/results tests, 99 Investigation tests and 9 account tests passed. |
| Deployment | 4 environment and 108 release tests passed. All 6 deliberately broken readiness conditions were detected. |
| Frontend | Next route type generation, TypeScript and isolated single-worker Next build passed. 694 web tests and 53 route checks passed. |
| Chrome | 7/7 functional journeys and 2/2 responsive and state checks passed against the compiled web app with synthetic API routes. All six light/dark viewports and seven state cases passed. Both temporary servers released their loopback ports. |
| Scope limits | No new real authentication, current-image performance qualification, manual screen-reader attestation, CI push, or isolated Docker rehearsal. |

Retained diagnostics: the first minimal web snapshot lacked reference documents and the template fixture (11 failures). The complete web fixture context passed. Direct tsc lacked Next route globals, then the configured typegen -> tsc sequence passed. The first engine pass lacked docs/audit/region-lab-components-2026-11-27/verification.json. The identical fixture in the disposable test tree resolved both failures. The dev-mode Back traversal timed out. All seven workflows and both unmodified Phase B tests passed in production mode. This discrepancy remains visible. No test expectation was changed.

## 3. Current build decision

The registered preparation helper defaults to the previous December 15 run names. New inactive proposals were issued with fresh run IDs and matching receipts before review. The original release scripts and all 14 control pins were preserved. Both review-only verifications passed under Windows PowerShell. Negative checks rejected missing authority and missing image binding. No active receipt or attempt marker was created.

- Review root: C:\Users\mubas\sf9-rc-b82381f-20261230
- Build packet: docs/audit/s9-m7-inv04-v7-20261230/release-packet.proposed.json
- INV-04 V7 run: s9-m7-build-20261230-b82381f-run1
- **INV-04 V7 SHA-256: 245a875fa758f818465b168c3ed9eac01f4690c99619cc3b55bb77f923a9ed15**
- Rehearsal draft: docs/audit/s9-m7-inv05-v13-20261230/release-packet.proposed.json
- INV-05 V13 draft: 771f67fa0263ee6be2462eaf0cb291b33efe680888045744722fafe3f0912b63 (inactive, unbound, unusable until a fresh binding is reviewed).
- Host observation: 2816 MiB free, 12 logical CPUs, AC indication true, Docker CLI present true, Linux pipe present false. This observation is advisory. Recheck at the standalone invocation.

Build scope is one isolated serial API, web, proxy build, capped at 18 minutes. AC online, four logical CPUs, at least 2,048 MiB before launch, 512 MiB mid-run, 120-second cleanup, no automatic retries, native rebuild, deployment, registry push or contact with owner services. The separate owner approval must name this exact candidate and invocation. The original 20261215 attempts were consumed. Never reuse them.

## 4. What remains

1. Start Docker Desktop in Linux mode on AC. Recheck available RAM with Docker ready. The official host checks remain authoritative. Review the exact build hash and authorize only the build. Keep the reviewed root and all tool pins intact.
2. After the owner runs INV-04 once, verify the source snapshot, all three Linux image IDs, nonroot users, cleanup and consumption. Stop on any failed attempt and preserve its evidence.
3. Use registry.bindRehearsal on the verified build to create a new, separately pinned inactive rehearsal with a fresh unused run ID. The blocked preview cannot be activated. Review it and obtain its own owner decision. Run in isolation without rebuilding and reconcile all 19 checks, including authentication, populated migration, restore, recovery, HTTPS, real Region Lab V2 browser use and owned teardown.
4. Review the changed UI performance scope against M5-G1. If renewed measurements are required, register those separately. Recheck the changed auth/session, migration and worker paths against M6. The original containment evidence remains historical. Keep live AI disabled.
5. After real HTTPS verification repeat the six MAN-01 tasks with Narrator or NVDA. Record OS and browser versions, observations and defects. Reconcile the new hashes and all eleven gates into an owner-reviewed release decision. Historical acceptance remains scoped to its original isolated images.

See docs/REGION-LAB-STAGE9-MANUAL-ACCESSIBILITY-2026-12-15.md, docs/REGION-LAB-STAGE9-OFF04-SCOPE-2026-12-15.md, docs/REGION-LAB-STAGE9-CLOSURE-2026-12-15.md and the adjacent historical-review.json. No production deployment or broader model claim is included.
