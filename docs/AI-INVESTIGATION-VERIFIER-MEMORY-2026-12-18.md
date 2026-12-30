# Verifier allocation and retention investigation — 2026-12-18

**Offline investigation and targeted component regressions complete.** No physical execution, new packet or activation.

## Observed evidence

W7 packet metadata is 71,793 bytes; its separate streamed inventory is 13,742,361 bytes for 64,290 pins. The packet is not retaining a 64,290-entry inline pin array. Saved helper samples show JavaScript heapUsed peaking at 15.8819 MiB, while ArrayBuffers fluctuate up to 65.8377 MiB and sampled RSS reaches 134.9375 MiB. After JSON parsing, RSS was only 36.59375 MiB and heapUsed 5.56748 MiB; growth continues during pin hashing. The preserved packet.after-parse stage label does not identify the current file/hash operation.

The installed Node v24.14.1 ReadStream._read source allocates Buffer.allocUnsafeSlow(n) on each read, copies short reads into another buffer, and allocates again to discover EOF. W7 common.hash opens a new 64 KiB read stream per pinned file, with up to eight hashes active. The frozen inventory verifier itself retains only its bounded stream/parser state, current batch and previous path, not all pin records.

An offline reproduction evaluates that actual installed read function and the actual frozen hash function against injected IO. It demonstrates per-read/per-file buffer allocation without touching real dependency files. Saved samples and source prove an allocation source and are consistent with churn; no heap snapshot, complete retainer graph, leak proof or full-host causal attribution is claimed. OS/file-cache effects and other processes remain unmeasured. Cumulative allocation counts are not peak RSS.

## Source-only candidate

The additive pooled-hash.cjs component allocates eight 64 KiB scratch buffers once: 524,288 bytes (512 KiB). It reuses those identities across files and chunks, preserves the original maximum eight active hashes, hashes exact short-read lengths, and closes owned handles on success and failure. It does not buffer whole files, retain per-file history, cache digests or skip files. Progress snapshots contain scalar counters and explicit open/read/close phases. Their persistence is not integrated into the frozen recorder.

Mandatory observer/deadline checks occur before initialization/allocation, before/after IO and before successful completion; failure is permanent for the instance. Original deadline remains fixed. File truncation/change, invalid counts, special files, close failures and secret paths reject. An external OS watchdog would still be required for an IO operation that never returns; checkpoint checks are not an OS-enforced sandbox. This component is not wired into W7 or any active launcher.

The actual frozen inventory verifier is exercised with the candidate injected as hashFile. Its initial inventory SHA-256, every target SHA-256, line/schema/order/count rules, streamed-final digest and observer checks remain in place. No integrity, RAM, CPU, AC, sampling, heap, runtime, cleanup, receipt or no-retry gate was removed or lowered. W7 and its consumed receipt remain unchanged.

## Validation

- 31/31 targeted offline tests: empty/large/partial reads; fixed buffer identity; eight-way concurrency; all-file coverage; changed digest/count/inventory; original deadline and clock rollback; memory/observer failures; short EOF; IO/close errors and bounded scalar attribution.
- 13/13 syntax-valid deliberate faults detected, including allocation churn, stale suffix hashing, weakened deadline/observer checks, missing size/change/close/secret/concurrency checks and omitted inventory integrity checks.
- 5/5 new JavaScript sources parse.
- 13/13 W7 sealed hashes and 48/48 frozen W7 compiler-source pins match.
- R5 saved-run verifier passes its original 12 checks; live model calls remain zero.

Initial 26/27 fixture result is retained: a changed-inventory test renamed a target and failed in fake IO before reaching the intended final-digest check. The corrected test changes JSON whitespace only and specifically requires INVENTORY_CHANGED_DURING_READ. Initial and final fault/baseline evidence is retained; no old test or frozen implementation was edited.

## Boundaries and next step

No real RSS saving, execution time, compilation peak, CSS parity or 8 GiB laptop fit has been measured. The candidate addresses hash-buffer churn only; inventory strings, promises, hashing internals, filesystem/cache and full-host demand remain outside its scratch bound. No new standalone run should be attempted from this result.

Next source-only work: integrate the pool into a versioned preparation/verifier path, wire its health/deadline/progress semantics and handle draining into the existing bounded recorder, add adapter tests, then review before preparing a fresh inactive packet. Keep the existing 2048 MiB floor and all other gates. W7 remains consumed, Rehearsal inactive and AI Investigation incomplete/live-off.

Uncommitted: new test/investigation-inventory-memory-v1/ (five source/test tools), audit docs/audit/ai-investigation-inventory-memory-v1-20261218/, this report and shared tracking docs. No build, native loading, services, receipt changes, physical workload, model calls, commit or push. Claim released.
