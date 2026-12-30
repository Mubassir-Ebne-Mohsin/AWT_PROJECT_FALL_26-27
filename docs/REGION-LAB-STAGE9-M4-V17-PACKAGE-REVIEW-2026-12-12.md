# Stage 9 M4 — exact V17 package review

Date: 2026-12-12 (Asia/Dhaka). Verdict: ACCEPTED_FOR_SEPARATE_OWNER_AUTHORIZATION. This is a solo source/package self-review, not independent review or physical qualification. M4 ACTIVE; Stage 9 INCOMPLETE.

## Exact reviewed registration

- Packet SHA-256: 6a6c7066531dc647dda6453c804587b9437185a19ff5f3caef90c93981125637
- Activation plan SHA-256: 38ae5d04ac1fdd7fbdf70f87c2178b2251f7dc1bd1462d6369092a727069c6f0
- Run: s9-m4-workload-v17-20261212-screen1
- Rules SHA-256: 62f74fe282d6b135d5c004c6213149f058b51a83b0c4195ad2a627337b05659f
- Package directory: docs/audit/region-lab-stage9-m4-workload-v17-20261212/.

## Review findings and evidence

No blocking discrepancy was found within the exact-package scope. All 304 pins and 20 runtime imports verify; all 276 prior pins and 40 consumed V16 screen2 review-inventory entries remain unchanged. All 26 V17 source-inventory hashes and 13 prior V17 proposal-audit hashes verify. Normalizing version identifiers leaves only the intended entry integration and proposal-authoring differences in the 23 files copied from V16. The three additional files are the precision driver, its regressions and its fault tool.

Compared exact case arrays, rules, limits, Job policy, maximum serial budget, native shim, Node executable and power helper with the reviewed V16 screen2 registration: unchanged. Polling limits in packet metadata match the pinned source. Separate source verification remains 254/254 offline checks, 26 syntax checks and 29 deliberate faults detected; those tests were not needlessly rerun during this package-only review. This review added eight packet-rejection checks: p99 threshold, maximum threshold, host RAM, request coverage, native binary, child dependency omission, attempt count and automatic retry. All eight were rejected.

The active-receipt loader binds the packet bytes, rules, run ID and exact receipt path. Exclusive run-directory/attempt creation precedes host checks; each case intent is exclusive and ordered. The launcher requires -Execute and a separately activated receipt, rejects an existing run, uses an exclusive manual marker and has one measurement invocation outside a loop/function. Parse-only Windows PowerShell AST review found zero syntax errors and one non-looped measure command. A nonzero measurement exit stops before saved-run verification; no retries or builds exist in the launcher. The verification-only default exits before resource advisory or measurement.

Actual available RAM, CPUs and AC were not tested here. No preflight or native/helper execution occurred. The physical invocation must satisfy the unchanged embedded gates throughout; advisory starting RAM is not an exemption. Native V8 root-exit-code/descendant-identity limitations remain as documented.

## Remaining uncertainty

The driver yields using setImmediate within a 20 ms lookahead and falls back to guarded timers after finite polling budgets. It retains actual late timestamps and original deadlines. This may occupy one logical CPU and perturb observed work. Synthetic precision and A/B tests do not prove physical precision or CPU cost. All 14 cells, generator p99 <= 5 ms / max <= 50 ms, and existing observer-difference gates must still pass. A successful runtime screen would not establish numerical acceptance or close M4.

## Owner authorization required

V17 is a fresh packet with changed runtime source. Earlier V16 approvals and consumed attempts do not authorize it. The reviewed inactive plan and active-receipt loader require a separately approved exact registration. Nothing has been activated: active receipt, manual marker, attempt and run directory are all absent.

Exact authorization statement:

> I authorize activating the reviewed V17 receipt and exactly one owner-run PowerShell 14-cell workload screen for packet 6a6c7066531dc647dda6453c804587b9437185a19ff5f3caef90c93981125637, run s9-m4-workload-v17-20261212-screen1, using activation plan 38ae5d04ac1fdd7fbdf70f87c2178b2251f7dc1bd1462d6369092a727069c6f0. Codex may activate the receipt but must not execute the screen. I acknowledge the polling CPU tradeoff and understand that a failed embedded host check consumes the attempt. No rebuild, retry, gate changes or other campaign.

After that authorization, Codex should activate only this receipt, verify its exact bytes and provide the pinned launcher command, then stop. Owner can close Codex/unused apps, keep AC connected and run the screen once in PowerShell. Do not perform physical work in this review turn.

No implementation/test/packet/receipt changes, native compilation, physical execution, app/service operations, commit or push occurred. Review and handoff files are uncommitted; review claim released. Audit: docs/audit/region-lab-stage9-m4-v17-package-review-20261212/.

After runtime/load qualification: finish controlled numerical qualification and real-backend workflows (M4), performance/accessibility (M5), security/execution reliability (M6), then production rehearsal and closure (M7).
