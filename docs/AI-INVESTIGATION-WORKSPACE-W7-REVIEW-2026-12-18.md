# AI Investigation W7: bootstrap integration and inactive packet review

**Verdict: ACCEPTED_SOURCE_ONLY.** Prepared and reviewed; no physical execution. This was a solo source/offline review, not a separate-agent review or runtime acceptance.

W7 adds a versioned early bootstrap and recorder around the frozen worker ledger. The real installed Next loader, CLI helper, compiled cross-spawn and full-typecheck helper are exercised with fake processes. Configuration queries and the exact mandatory noEmit typecheck (with its exact optional cache file) are admitted; arbitrary launch arguments, shell/detached execution, installers, telemetry and taskkill remain blocked.

The admitted child receives an explicit 768 MiB heap flag and the same recorder preload. Its PID, parent, handshake, memory, exit, close and completion journal remain part of the recursive saved graph. The bootstrap synchronizes ESM builtins after installing hooks. All other process/Worker APIs retain the frozen rejection guards. Live parent environment changes made by pinned Next code can be inherited, but child-only environment changes and drift in the preload or binding path reject. Environment callback failures now permanently reject through the ledger; regression coverage prevents them from escaping silently.

Launch bounds: at most three configuration queries and one full typecheck per recorder process, one MiB aggregate stdout/stderr per child, the original compiler cutoff and mandatory raw evidence. These are conservative admission limits, not measured workload demand. The installed TypeScript bin, package metadata and _tsc.js implementation are bound into the exact 48-source compiler list. Source verification uses 64 KiB streaming SHA-256 buffers, a source-size bound and deadline checks; metadata remains bounded. No RAM, heap, CPU, AC, sampling, wall-time, cleanup, receipt, integrity or no-retry gate was relaxed.

Validation: **143/143 offline tests**, including eight embedded syntax-valid faults; **29/29 outer syntax-valid faults**; **22/22 syntax checks**; **8/8 fake PowerShell checks**. The frozen bridge suite also passes 31 tests (already included in the combined 143, not added twice). Initial bootstrap fixture identity failures, the two invalid mutation/oracle cases, and the corrected final-v4 evidence are retained. W6 sealed hashes verify 25/25 and the passing R5 saved-run verifier still verifies 12 checks.

Exact packet:

- SHA-256: `134493fd6676c409a807db74dfb3029a00357e42637c3845e1e005fc35ba4082`
- Run: `investigation-workspace-w7-20261218-screen1`
- Pins: **64290**; compiler-binding sources: **48**; packet bytes: **71793**.
- Exact PowerShell launcher invoked **without -Execute**: verification passed; no preflight/native loading/Docker/build/browser.
- Build and Rehearsal receipts: **inactive**. Ledgers: **0**. Run directories: **0**.

Unchanged execution limits: available RAM >=2048 MiB, >=4 logical CPUs, AC power, 768 MiB compiler heap, 500 ms observations; preparation 120000 ms, compiler 510000 ms, Build 540000 ms +30000 ms cleanup; Rehearsal 360000 ms +90000 ms cleanup. Full typechecking and separate phase authorization remain mandatory.

Review boundaries: W6 did not save its launch arguments, so this identifies reproducible installed startup paths rather than recovered historical argument bytes. No successful production build, physical memory peak, CSS parity or actual 8 GiB fit is established. Native proof remains compiler-parent-to-owned-Job-root plus verified empty-Job closure; it is not an independent historical per-worker OS trace. R5 remains SQL/HTTP and actual-component browser evidence, not full Next production qualification. AI Investigation remains incomplete and live model calls disabled.

Files left uncommitted: additive `nest-boilerplate/nest-boilerplate/test/investigation-workspace-w7/`, `docs/audit/ai-investigation-workspace-w7-20261218/`, this report and shared tracking docs. Frozen W6, handler-v1, bridge-v1 and R5 evidence were preserved. No commit or push.

## Separate Build-only authorization (not granted or activated here)

> I authorize activating the reviewed W7 Build receipt for packet 134493fd6676c409a807db74dfb3029a00357e42637c3845e1e005fc35ba4082, run investigation-workspace-w7-20261218-screen1, and exactly one isolated Next.js production Build invocation using its prepared standalone launcher, when the unchanged host gates pass. No rehearsal, native rebuild, retry, gate changes or live model calls. I understand that failure after the Build ledger is created consumes the attempt.

After that authorization, activate only the exact Build receipt and supply the standalone Build command. Rehearsal must wait for a successful reviewed Build and a separately bound approval. Do not rerun consumed W6.
