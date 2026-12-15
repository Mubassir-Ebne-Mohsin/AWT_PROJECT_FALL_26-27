# V19 peak-demand investigation

2026-12-13, Asia/Dhaka. Investigation COMPLETE from saved evidence and pinned source. M4 ACTIVE; Stage 9 INCOMPLETE. No new physical attempt, host sampling or gate change.

## Finding

**The harness has avoidable large integrity-check allocations on the startup path.** readPinnedV10, re-exported as readPinnedV18, calls fs.readFileSync for the entire pinned file and returns the resulting Buffer after SHA256 verification. The pinned Node executable is **91,426,304 bytes / 87.19 MiB**. Many callers discard the returned bytes. A full-file Buffer is therefore allocated for a verification whose result only needs to be success/failure.

The exact source body was executed against an injected filesystem and hash function. It made one whole-file read and returned the same modeled 91,426,304-byte sentinel. No actual large test Buffer, Node image execution, real Worker, native helper, SQL, server or workload was used. This establishes source allocation behavior, not measured RSS or a causal assignment of the observed RAM drop.

### Repeated paths

| Path | Source behavior |
| --- | --- |
| Parent packet admission | verifyWorkloadPacketV18 hashes every pin; additional closure reads follow. |
| Parent attempt consumption | consumeWorkloadPermitV18 hashes every pin again. |
| Parent per-case preparation | createPhysicalSpawnerV18 verifies Node separately; claimWorkloadCellV18 then verifies the full pin inventory. |
| Root startup | loadChildAuthorityV18 verifies spec.node before invoking runRealWorkloadEntryV18. |
| Descendant startup | The same entry calls loadChildAuthorityV18 before the role=leaf branch, so the leaf also verifies the entire Node executable. |

The 370-pin inventory totals **124,330,726 bytes / 118.57 MiB**. The known explicit Node check plus full pin pass at each parent case setup reads **215,757,030 bytes / 205.76 MiB** cumulatively. This is read/allocation volume across calls, **not** a simultaneous live-memory or whole-Job peak. V8 external-buffer reclamation, GC timing, OS residency and background activity were not captured, so these byte totals must not be added to infer physical demand.

Source references: calibration/region-lab/stage9-qualification/bootstrap-permit-v10.mjs (readPinnedV10), workload-authority-v18.mjs (verify/consume/claim/loadChildAuthority), private-spawner-v18.mjs (createPhysicalSpawnerV18), and real-workload-entry-v18.mjs (authority-before-role dispatch). All these frozen sources remain unchanged.

## Saved timeline

| Parent time | Observation |
| --- | --- |
| 1,158.89 ms | First host sample: 2,366.69 MiB available. |
| 3,521.88 ms | control-stall recorded case start, after parent profile preparation. |
| 4,019.77 ms | Root hello/acquired/capturing messages received. |
| 4,025.83 ms | Root reports descendant PID 2420 started. |
| 4,098.52 ms | Native Job snapshot reports four active processes. Individual process names/RSS were not recorded. |
| 4,173.089 ms | Available RAM 2,042.74609375 MiB; unchanged 2,048 MiB gate fails. This is 147.25 ms after the reported descendant launch. |
| 4,180.06 ms | Cleanup snapshot reports zero active processes. |
| 4,207.03 ms | Cleanup snapshot reports root exited and zero active processes. |
| 4,217.06 ms | Terminal persistence begins, 43.97 ms after the gate observation. |

The observed starting-to-minimum host decline is **323.94 MiB**. The small 69,746-byte stall terminal artifact was not yet being persisted when the gate failed. No recorded parent AC helper interval spans the failing observation; the last completed parent power query ended at 3,549.61 ms. These exclude direct overlap with that cell's terminal-file write and the recorded parent power query, but not retained allocations from earlier work or unrelated background activity.

The root/leaf integrity path is a strong concrete optimization target, not a proven complete explanation of the 323.94 MiB dip. There is no per-process RSS/private/commit trace for this run, and reported descendant identity is not a measured memory identity. The four-active-process snapshot is not permission to invent process names or sum working sets. All safety abort/cleanup evidence from the previous result review remains valid.

## Why the earlier memory diagnostic did not settle this

The completed diagnostic2 exercised a healthy root and the 2,000-request HTTP probe. It reported parent RSS peak 159.59 MiB, healthy root lifetime working-set peak 138.07 MiB and HTTP root 138.22 MiB. Its report explicitly left whole-Job peak unknown. It did not exercise the stalled root plus its newly starting leaf, nor the full 14-cell parent retention path. The earlier measurement is useful evidence for its declared probes; it is not a guarantee for this heavier startup pattern. Its lifetime/sample peaks are not summed into a physical capacity estimate here.

## Recommended correction before another packet

Implement an **additive, versioned bounded-memory pinned-file verifier** at all parent/root/leaf integrity call sites. Keep existing full-byte SHA256 verification, absolute paths, environment-file exclusion, non-reparse ancestry, source closure, exact executable identity, one-use authority and late-launch/resource checks. Do not remove descendants, skip file checks, weaken failure controls, cache away per-launch validation, force GC or lower the RAM gate to make a run pass.

The new binary-verification operation should hash every byte through a fixed reusable buffer (for example 64 KiB) and return validated metadata rather than a whole-image Buffer. Read through an owned file handle; check file type/identity and mutation/replacement around the operation so the optimization does not weaken existing integrity checks. For callers that genuinely parse JSON/ESM, keep separate byte-returning reads with their applicable existing size limits. Design synchronous cooperative/async yielding choices against existing setup/cleanup cutoffs; do not extend deadlines. Source-only regression tests should cover bounded allocation requests on a virtual large file, exact digest equivalence, partial reads, tampered bytes, truncation/extension/replacement, reparse/path rejection, I/O/close failure and authority rejection. Preserve the 87 existing V19 tests and earlier failed evidence.

Only after that source correction, offline tests and exact review should a fresh physical registration be considered. Real memory benefit and full-case qualification remain unproven until a separately authorized run. If exact attribution is still needed, a separately authorized bounded diagnostic must cover parent/root/leaf startup together, record ownership-bound per-process observations and retain unknowns for missed intervals. This investigation neither prepares nor authorizes another attempt.

## Evidence and boundaries

Saved audit: docs/audit/s9-m4-v19-memory-investigation-20261213/analysis.json and analyze.mjs. Recomputed all **370 packet hashes** and **21 failed-run/review hashes** using streaming SHA256 with a 64 KiB read high-water mark. Saved raw files and old source remain unchanged. Only new audit/report files and shared status documents were written. No native compilation/loading, live resource query, physical run, receipt activation, retry, source implementation change, service/app/OS change, commit or push occurred. No subagents used. Uncommitted; claim released.
