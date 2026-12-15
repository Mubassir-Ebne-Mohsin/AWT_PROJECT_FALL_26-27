# Stage 9 M4 V12 execution-readiness review

**Changes required before authorizing the physical run.** The review reproduced a saved-evidence error in the orphan control using an injected fixture.

- Packet SHA-256 `a96e7e99837f37c905713fb6e33055ae606070a98ea697879b6a30123c7c163e`
- Activation plan SHA-256 `5a38d2765c7cda8704ea8c80ca3d3605df8d23560aa946d1ef24ebc68d89a6bb`
- Verified 182 packet pins, 18 runtime imports and 13 correction-audit hashes. The three V12 test files passed 46/46 checks, including both original V11 findings and the advancing-clock regression.
- PowerShell parsed successfully. The launcher defaults to packet verification, requires an active receipt before measurement, creates an exclusive invocation marker, and runs saved-evidence verification after a successful measure invocation.

## R3. Orphan timing evidence can disagree with captured events

In workload-evaluation-v12.mjs, replay checks each snapshot body against the native reply but omits the snapshot observation timestamp. The orphan evaluator then uses that timestamp and the standalone orphanAt field to decide whether at least two processes remained after intermediate exit. Neither timestamp is anchored to its corresponding raw observation in this check.

The offline fixture replaces the intermediate-close message with an ordinary heartbeat at the same sequence position. The controller correctly leaves orphanAt null and the evaluator rejects the resulting case. Changing only orphanAt to the case start then makes both replay and evaluation pass despite the absence of a captured close event. The review also confirmed that altering snapshot observation times leaves replay successful while changing the evaluator result.

Bind the orphan marker to the unique captured intermediate-close message and derive snapshot observation times from matching raw native reply arrivals. Evaluate the orphan condition from those observations and require rejection of a missing close event, a changed close timestamp, and a snapshot moved across the close boundary. Preserve the existing V12 packet and evidence when refreshing the proposal.

Reproduce with `node docs/audit/region-lab-stage9-m4-workload-v12-review-20261212/reproduce-orphan-evidence.mjs` from the repository root. The probe asserts the current faulty behavior.

The physical attempt remains unused. M4 remains active and Stage 9 remains incomplete. The review report, audit and shared updates are uncommitted. Implementation and tests are unchanged.
