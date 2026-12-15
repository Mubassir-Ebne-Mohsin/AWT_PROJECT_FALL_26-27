# V16 absolute dispatch scheduling correction

The collector now checks its monotonic clock whenever a timer wakes. An early callback re-arms against the same absolute target, for request dispatch, request expiry and measurement expiry. Recorded send times remain actual observations.

A late wake-up drains due roots under their original arrival times, capacity bounds and deadlines. This removes the extra timer invocation previously required for every overdue request. It avoids accumulating one scheduling quantum per root. Exhausted capacity and elapsed deadlines still produce unsent outcomes. Long pauses and measured delay remain visible.

The V15 records show early sends and accumulated dispatch lateness, with a maximum of 699.4455 ms. They cannot establish the exact operating-system cause. The coarse-timer regression demonstrates that the former one-request-per-callback algorithm accumulates delay and the corrected due-work loop avoids that accumulation. Physical p99 and maximum lag on this host remain unverified.

## Verification

240/240 offline tests passed across eight preserved boundary files and seven V16 files. The five scheduling regressions cover early dispatch callbacks, coarse late callbacks, a long stall, early request-expiry callbacks, and truthful late send timestamps. Initial failures are retained in initial-scheduling-tests.log.

All 20 deliberate source faults were detected by assertions. The three additional faults remove the early-clock guard, restore single-dispatch handling, and clamp send timestamps. All 23 V16 JavaScript syntax checks and PowerShell launcher parsing passed. All 249 V15 source pins and 40 consumed-result hashes verified. Historical inactive-registration tests were not rerun against a consumed registration.

Timing gates retain their exact proposal bytes and rules SHA. The p99 dispatch lag gate is 5 ms, maximum dispatch lag is 50 ms, and original request expiry remains 1,000 ms after its scheduled arrival. Cases, budgets, capacity policy and binary pins match V15. The recorded failed run keeps its failed verdict.

## Fresh inactive proposal

- Packet SHA-256 `3ea04c33a6a7ac4f3fafd1cbcc8e16cf0881642c1a46b51f7889546454a68f86`
- Activation plan SHA-256 `233c5e907087f25f753385453ad8f4b1f07fa880212191c37221a386a911baa9`
- Run ID `s9-m4-workload-v16-20261212-screen1`
- 14 cells, 274 file pins, 19 runtime modules and nine child imports.

The receipt is inactive and the new physical attempt is unused. The scheduling revision is declared in the proposal. Next checkpoint is exact package review before separate owner authorization for a fresh manual run. The consumed V15 attempt is preserved.

M4 remains active and Stage 9 remains incomplete. Uncommitted work consists of 23 V16 source/test/tool files, this report, the V16 audit and shared status updates. Claim released.
