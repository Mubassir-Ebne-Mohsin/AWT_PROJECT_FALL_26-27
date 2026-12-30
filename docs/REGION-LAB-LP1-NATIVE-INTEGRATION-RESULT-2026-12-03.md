# LP1 isolated native integration: engineering result

2026-12-03 (Asia/Dhaka). **Engineering complete and independently reviewed; physical execution remains disabled. S8-M1 ACTIVE.**

## Authorized work and plan review

The owner explicitly requested plan review, isolated implementation and independent verification before physical authorization. A separate reviewer found no source-only plan blocker. Open integration details were resolved below. The historical plan JSON remains unchanged; this result records the subsequent engineering authorization.

## Implementation

Nine additive source/launcher/test files preserve all 40 accepted LP1/baseline files. The private WeakMap binding checks exact packet/receipt/registration identities, full source closure, binaries/provenance, runtime, host eligibility and unused output namespace. A caller boolean cannot create a binding. Production CLI does not accept transport injection. An explicitly named test engine requires a supplied fake transport and is unreachable from the CLI. This is an application-level guard, not an OS security boundary against arbitrary same-process code.

The native observer reuses frozen LP1 observation/proof methods through a validated single-use transport factory. Its inherited syntheticTransport option is a constructor injection mechanism; actual production/test provenance is recorded separately. The compatibility receipt exists only in memory behind the binding for the frozen sampler API; it neither edits a Stage B receipt nor authorizes compilation or wider validation.

The driver retains frozen scheduling, timing, proof and cleanup behavior. Declared differences are native binding/wrapper imports, private stageB sampler selection and conservative teardown after partial startup. Exact Online RPC/sample/phase-field parity is tested. No additional native query, grace interval, poll, retry, 50ms drain or changed acceptance gate was added. SIGINT/SIGTERM propagate into existing owned cancellation.

Before the first native spawn, the single-use factory revalidates disk/approval bytes and host eligibility, then creates an exclusive output directory and wx consumed marker. Any attempted native start is consumed, including failed initialization. Rejected non-native readiness creates no marker. No separate native preflight or second broker session exists. Async child errors fence launches and preserve failure evidence; missing PID/partial start cannot fabricate verified cleanup.

## Persistence and offline verification

Evidence is written only after owned teardown by a worker with a 10000ms deadline and 96MiB worker old-generation limit. Timeout/error/exit terminates the worker and returns incomplete evidence. Native cleanup retains its own earliest immutable 5000ms cutoff; evidence writing cannot extend it. Wall-clock watchdogs depend on the OS scheduling the process and are not hard real-time guarantees.

| File | Maximum |
|---|---|
| phase.json | 24 MiB |
| capture.json | 2 MiB |
| summary.json | 64 KiB |
| execution-started.json | 64 KiB |
| manifest.json | 64 KiB |
| Aggregate | 32 MiB |

The writer uses exclusive writes and a final hash manifest. Interrupted/partial sets fail verification. Raw capture is saved independently of a small inline fallback, including captured/dropped byte accounting, sample bindings and actual normalized proof snapshots.

Offline verification checks allowlisted files/sizes/hashes, start/run/package identity, raw ordering/Base64/byte counts, summary/phase agreement and cleanup debt. Clean or causal claims additionally replay raw frames through the frozen LP1 observer, bind every sample to its ordered scope/PID, validate normalized proofs, require proof/frame/classification agreement and derive AC power from each bound raw completion with the frozen parser. A verified evidence bundle means it is complete and internally consistent; it does not make a failed/inconclusive diagnostic a pass. Unresolved ownership always remains visible.

## Independent findings and corrections

Separate Lovelace review found three P2 issues across review passes: missing raw/proof evidence could accompany a clean report; async child startup errors escaped normal handling; raw Offline power could disagree with saved Online samples. All were corrected and received narrow independent acceptance. NI17–NI21 retain their assertions. Final NI21 fixture also updates completion byte counts so the power-comparison mutation is tested independently of the byte-count guard.

Independent review ran seven synthetic checks, then reviewed the final NI21 delta and independently caught M17. Main ran the complete suites. This is separate-agent review, not an external human audit. Review decision: docs/audit/region-lab-calibration-2026-11-28/lp1-native-integration-20261203/independent-review-decision.json.

## Final evidence

- 41/41 tests: 20 preserved LP1 groups and 21 new integration groups.
- 17/17 new effective assertion mutations caught, no timeout-only successes. Earlier loader failure and redundant-gate mutation trial remain preserved. The previous LP1 mutation evidence remains historical at unchanged source bytes.
- 8/8 JavaScript syntax checks, PowerShell parser and actual VerifyEngineering launcher pass.
- 49-source inventory; 127 local import/worker references checked, none missing.
- All 40 original source pins, 17 historical files, two binaries/provenance and archived nine-file v1/v2 snapshots preserved.
- Copied driver delta checked against the frozen source; actual production --run refuses pending registration.

Final manifest: calibration/region-lab/lp1-native-engineering.v3.proposed.json

SHA256: a3342ac33c013ce86487193ff4fdfb5e86b93b557a79d5621ad64d0a7a1be168

Inventory: aec963b1c87d6c02e6c4e8422b208b2de7ade85d63a4db06d25b5eec08ea07b2

Verification: docs/audit/region-lab-calibration-2026-11-28/lp1-native-integration-20261203/final-v3/final-engineering-verification.json. Its pending-review wording records its creation time; the later separate decision above records acceptance without rewriting the frozen manifest. Reproduction scripts and logs are in the same audit directory.

Initial failures retained: NI07 used the wrong new fixture field; NI15 exposed Unknown-power summary mapping; NI21 reproduced the independent raw-power inconsistency. The first mutation harness used an invalid Windows ESM path; it was corrected to a file URL. An early dependency scan counted JSON artifact URLs as imports; the scanner now distinguishes module/worker dependencies from data. None of these failures was silently discarded or converted to a pass.

## Remaining boundary

Production registration is still pending with zero authorized attempts. No physical packet, active LP1 receipt, run output or marker exists. No native process, C# build, physical diagnostic or model accuracy campaign ran. Existing consumed receipts/markers were untouched. No commit or push; all new integration/evidence/status changes remain uncommitted.

Next prepare and independently review the exact physical packet against this freeze, including runtime/output identities and the resolved bounds; only then request exact owner execution authorization. Do not run old launchers or treat this engineering result as permission. A future clean 30-sample session is inconclusive for the original cause and does not close M1. M2–M4 remain WAITING; latest full accuracy remains 29 passed,9 failed,4 inconclusive of42.
