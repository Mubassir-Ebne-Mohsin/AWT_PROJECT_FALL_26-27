# PG-CPU1 descendant/emergency validation and native-evidence integration — 2026-12-05

Status: SOURCE CHECKPOINT; NATIVE PRODUCER INTEGRATION PARTIAL. M4 ACTIVE;
Stage 8 INCOMPLETE. Owner requested descendant reconciliation and emergency-proof
validation followed by native integration. Work was solo without subagents.
The engineering approval of proposal 127c496bef86709cd47ebe6484340bad46f412dd0558a355bf4c784b6df3f589
remains source-only; no build, receipt activation or physical run was performed.

## Implementation

`calibration/region-lab/lib/pgcpu1-descendants-v1.mjs` resolves bounded process
birth/exit metadata after a sealed trace claim, regardless of delivery order. It
joins the actual pg_ctl identity to the private root journal, permits exactly one
principal postmaster, and limits auxiliary descendants to exact PostgreSQL image
pins and verified ancestors in the same Job. Full PID/birth identities, nonce and
lease uniqueness, conservative QPC uncertainty bounds, cycles/unresolved edges,
PID overlap, missing/duplicate exits, loss and unknown-event counters are checked.
Final accounting joins all declared Jobs, counts every retained birth and refuses
nonzero active processes or limit violations. Job messages alone are insufficient.

`calibration/region-lab/lib/pgcpu1-emergency-proof-v2.mjs` requires the truthful
capability-fence format, original file present and unchanged, same-hash owned copy
and dependency metadata prepared before traffic, normal denial after fixed drain
and the original cleanup lock, and zero normal native stop calls after fencing.
Exactly one six-phase emergency handshake must match the private plan and owned
cluster identity/marker. The postmaster must be alive when emergency control
resumes and exited by its successful exit; stopped/PID-file/listener checks and
empty, violation-free emergency Job accounting must complete before the original
cutoff. Legacy original-unavailable fiction and a changed cleanup lock refuse.

`calibration/region-lab/lib/pgcpu1-acquisition-native-integration-v1.mjs` is a
versioned evidence receiver: one reconciliation only, immutable retained window
bytes, raw byte pins and schema/context checks, exact raw-to-graph and complete
raw-to-proof projections, combined storage/event/image caps, and sticky failure.
It retains bounded raw, graph, proof and window bytes for replay. Module events
remain retained opaque records pending DLL verification. Legacy observer formats
are rejected rather than interpreted as supporting the new acquisition broker.

The previous task-owned root journal now retains actual held-exit QPC and cleanup
lock time, and exports a private journal-to-plan association check. Its normal
cleanup fence remains unchanged. The emergency proof uses a separate checked
handshake within the externally bound, unchanged original cutoff; this offline
validation is not an emergency process launcher or a replacement for native cleanup.
No original test or frozen native/runtime implementation was edited.

## Evidence and verification

- 48 new tests pass; combined with the unchanged original 25, 73 pass.
- 20 syntax-valid deliberate source faults produce assertion failures in healthy
  offline source mirrors; zero missing-import/timeout detections counted.
- Eight source/test/tool syntax checks pass.
- Approved proposal, 46 baseline pins and three references are unchanged.
- Four previous contract files remain unchanged; the journal's intentional metadata
  additions have before/after hashes in `journal-change.json`.
- Initial 42-case green run, expanded tests, initial 19-fault evidence and final
  evidence are retained. No independent reviewer or acceptance claim.

Audit: `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-acquisition-descendants-20261205/`.
Source inventory lists seven additive source/test/tool files and the own journal.
All work, this report and shared status edits remain uncommitted.

## Explicit remaining boundary

These functions validate metadata and byte consistency. Caller-supplied hashes and
DTO assertions do not prove OS origin, event coverage, kernel containment or an
actual emergency shutdown. All successful tokens retain complete:false,
nativePending:true, physicalQualified:false, and confer no execution authority.

The new native launch broker, authoritative process/decoder producers, original-
cutoff failure/safety teardown, QPC-to-parent clock binding and full DLL lifetime
replay are still required. Existing live-cell factories and frozen observer/broker
binaries have not been switched or represented as implementing this new schema.
No C# source or binary was added in this receiver checkpoint. This is native-evidence
receiver integration, not completion of the requested live native backend.

Next: implement and review the versioned native acquisition producer and its real
provider/transport wiring, test refusal and parent-loss cleanup paths, then refresh
complete inventories/exposure and review the exact inactive qualification package.
Separate applicable build/freeze and physical-run authorization remain prerequisites.
No native build/run, real Worker/process, trace, PostgreSQL/SQL, preflight, receipt,
fitting or physical measurement occurred; zero physical attempts consumed.
Measured accuracy is unchanged at 29 passed / 9 failed / 4 inconclusive of 42.
