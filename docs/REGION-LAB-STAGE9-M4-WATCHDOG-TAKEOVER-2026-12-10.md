# Stage 9 M4: watchdog takeover and runtime qualification preparation

2026-12-10. **Source/offline checkpoint verified; native binding and physical qualification remain incomplete.** Solo author verification, no subagents or independent-review acceptance. M4 ACTIVE; M5 PARTIAL; M6-M7 PENDING; Stage 9 INCOMPLETE. Stage 8 controlled completion and productionCalibrated:false are preserved.

## Takeover findings and corrections

Antigravity left 13 additive V4 files and an unfinished claim. Their original bytes and hashes are archived under [antigravity-original](audit/region-lab-stage9-m4-watchdog-takeover-20261210/antigravity-original/). The submitted baseline passed 47 tests, but did not establish physical containment:

- Periodic CIM snapshots cannot prove complete descendant ownership, and creation-time checks followed by taskkill retain a PID-reuse race. No Job memory/process enforcement was demonstrated; helper lifecycle ownership was incomplete.
- Exported physical runner/direct host paths could bypass a private consumed permit. Receipt consumption trusted caller-created objects and did not revalidate sources after load.
- DONE suppressed the submitted endpoint's later stop callback. Table emptiness/late or contradictory observations were insufficient release evidence.
- Measurement evaluation accepted healthy watchdog summaries without checking actual raw samples/digests. Declared 2,000-at-100-rps and 30-power-sample work did not fit the common window; six overhead variants were declared but not actually represented as six cells.

Five submitted implementation files now fence unsupported physical paths or strengthen the legacy review-fixture gate. All three submitted test files remain byte-identical. The full submitted baseline still passes. The preserved V4 fake-process model is diagnostic history, not an accepted native implementation.

Seven new V5 files implement an injected opaque-held-Job contract, independent parent-clock supervisor, stop-after-DONE workload endpoint, fake kernel/control fixture, raw-evidence qualification preparation and two additive test files. Ownership is published before acquisition; policy, external immutable deadlines and suspended-child held membership must be affirmed before resume. Cleanup seals launch admission, joins acquisition, uses an opaque Job for force, validates kernel/root/pending-command/channel proof and releases once. Bad clocks attempt emergency termination but cannot produce verified proof. Foreign/malformed/early IPC, persistence failures and unresolved cleanup deny capacity release. Expected normal nonempty-to-force transitions remain recorded separately from invalid proof faults.

**This is not OS enforcement:** createPhysicalHeldJobPort rejects unconditionally. No native adapter has been implemented or qualified. Live provider/IPC wiring through that adapter remains a blocker. The [native binding requirements](REGION-LAB-STAGE9-M4-WATCHDOG-NATIVE-BINDING-2026-12-10.md) define the outstanding work; Stage 8 broker receipts/qualification cannot be reused as authorization for a new Node launch profile.

## Verification and retained failures

| Check | Result |
| --- | --- |
| Full serial offline suite | 305/305 across 32 files, zero failures/cancellations |
| New V5 regressions | 49/49 across two files |
| ESM syntax | 79/79 |
| Syntax-valid source faults | 21/21 detected solely through assertion failures after passing baseline |
| Previous numerical sources/tests | 59/59 unchanged |
| Model/runtime dependency pins | 315/315 unchanged, including Node executable |
| Original submitted tests | 3/3 unchanged |
| Numerical source comparison | 14/14 cases; 1,297 field checks, zero mismatches |
| Frozen Stage 8 protocol | Read-only verification exit 0, existing 17 pins preserved |

Evidence: [verification](audit/region-lab-stage9-m4-watchdog-takeover-20261210/verification.json), [full suite](audit/region-lab-stage9-m4-watchdog-takeover-20261210/full-offline-suite.log), [source faults](audit/region-lab-stage9-m4-watchdog-takeover-20261210/fault-results.json). Original numerical/low-success-sample limitations are unchanged; offline agreement does not qualify hardware accuracy. All physical/provenance/acceptance flags remain false.

The first new budget assertion incorrectly totaled 403,000 rather than 408,000 ms; the arithmetic assertion was corrected in the new task-owned test. Its failure log is retained. Initial fault results 18/21 and intermediate 20/21 are retained. Added isolated native-snapshot, nonce and raw-byte regressions exposed redundant-guard masking; corrected a fake sender sequence that otherwise masked nonce validation. No submitted/historical tests or accuracy gates were weakened.

## Exact inactive package

Packet: [inactive-review-packet.json](audit/region-lab-stage9-m4-watchdog-takeover-20261210/inactive-review-packet.json)

SHA-256: c94045808d69da1fd98c996ac890115b695107b5b4585a05dcd05e0e90d315d6

84 source/tool/guide pins, 315 runtime pins and 49 evidence/archive pins; Node v24.14.1. attemptsAuthorized:0; receiptStatus:INACTIVE_NOT_ACTIVATABLE; readyForExecutionReview:false. No receipt/registration/ledger was activated or physical campaign run. The read/hash-only verifier returns source consistency, never physical approval. The PowerShell launcher supports verification only.

The proposal has 14 serial cells and a 408,000 ms ceiling: six containment/control cases, power, HTTP, six A-B-B-A-A-B observer cells. Both observer variants retain identical safety containment. HTTP has a 22-second window for its 20-second stream; power has 40 seconds for its bounded 36-second worst case. Existing draft generator limits p99 5 ms/max 50 ms remain; new power/overhead decisions are explicitly unapproved. Raw per-request/power records, digest/run binding and all three separate overhead pairs must pass. Synthetic evaluators cannot establish physical provenance or campaign acceptance.

## Next work and remaining Stage 9 scope

1. Implement the native opaque-Job Node-profile adapter, bounded external control-host and live IPC/provider binding under source scope. Cover late creation, parent loss, surviving descendants, helper ownership, channel drain and release races with fakes. The current physical constructor must stay denied until ready.
2. Prepare exact native build/source/profile inventory and obtain any separately required build/freeze and physical-qualification authorization. No execution approval is requested for this blocked draft.
3. Qualify actual Windows Job limits/cleanup, clocks, power/HTTP measurements and observer overhead using an exact reviewed packet; then prepare and separately authorize the sufficient-sample controlled-extension acceptance campaign. Twelve existing diagnostic cases still lack 1,000 successful samples for latency acceptance.
4. Finish M4 real-backend save/reopen, run/cancel, compare/export journeys, then M5 measured performance/accessibility, M6 security/execution/resource checks and M7 production rehearsal/closure. No milestone advances here.

All takeover source/tests, audit artifacts and shared-doc changes are **uncommitted**. Owner apps/services/data, native binaries, old numerical sources and Stage 8 protocol were untouched. No native compilation/loading, real workload Workers, PostgreSQL, live HTTP, power queries, physical preflight/measurement, fitting, activation, commit or push occurred. Claim released after handoff.
