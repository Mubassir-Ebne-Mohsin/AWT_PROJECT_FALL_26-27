# Descendant review D1–D5: additive source corrections

2026-12-06, Asia/Dhaka. Codex implementation; solo/no subagents. Scope follows `ANTIGRAVITY-HELD-DESCENDANTS-REVIEW-2026-12-06.md`.

**IMPLEMENTED_SOURCE_ONLY; NARROW_INDEPENDENT_REVIEW_PENDING.** D1–D5 corrections are proposed for review, not independently closed. S8-M4 remains ACTIVE; Stage 8 remains INCOMPLETE; historical accuracy remains 29 passed, 9 failed and 4 inconclusive of 42. No package acceptance, compilation, physical authorization or execution occurred.

## Corrections

| Finding | New implementation and verification |
| --- | --- |
| **D1/P1 — stale native closure** | Pipe V9 reads and verifies all three new source inputs before any spawn: host V8, kernel V8 and held capture V2. The pure closure validator requires exact source basenames, all three role/hash bindings, config format `pgcpu1-acquisition-host-config-v8`, and the exact RPC budget. Config now additionally requires `nativeSources` and `rpcBudget`. Stale/missing/mismatched input tests fail before execution. The actual factory's source ordering is checked without invoking native authority. |
| **D2/P1 — stale disposal cutoff / missed-notice starvation** | Capture V2 and kernel V8 require explicit `DisposeUntil(originalCutoff)`; their implicit `IDisposable`/public `Dispose()` entry points are removed. Kernel rollback passes the original launch deadline; normal release, shutdown and host finalization pass the already-established shared cleanup cutoff. Previously bound cutoffs are never widened. The capture posts `PostQueuedCompletionStatus` to wake its pump before bounded joining. Seal allows at most `min(50 ms, remaining original budget)` for joining, then immediately rejects incomplete counts instead of waiting for impossible notices until the entire cleanup cutoff. The 50 ms value is a requested join timeout, not a verified OS scheduling guarantee; late completion still fails original-cutoff checks. Failed seal returns explicit invalid metadata while the RPC channel remains available for subsequent cleanup. Pending pump ownership still prevents unsafe handle closure. Native checks are TEXT/source analysis only. |
| **D3/P1 — asymmetric decoder limits** | DAG V2 accumulates exactly the same unique node-content bytes on decode and enforces 16 MiB. It calculates bottom-up node depth and refuses depth over 40 before returning a value. Flat row shapes are validated before recursive serialization can encounter malicious nested literals. The >16 MiB unique-content and 15,000-deep counterexamples use valid V2 envelopes, so rejection tests exercise the actual limits rather than stale-format refusal. |
| **D4/P2 — getters / orphan nodes** | Encoder checks own data descriptors, dense arrays, plain prototypes and proxies before reading values. Decoder requires exact envelope fields and exact reachability from the root. Parsed source recipes and reconstructed values are immutable; recipe verification refuses unverified object values before serialization. Tests prove getters are not executed and reject orphan data, extra fields and non-object envelopes. |
| **D5/P2 — native/client RPC mismatch** | Both acquisition endpoints use finite total **16,384**, with ordinary admission below **8,192**, leaving request capacity for containment cleanup. Client also stops ordinary admission at 4 MiB of the existing 8 MiB transcript budget. Source config pins the same request limits. Boundary tests cover both ceilings/reservation and the actual in-memory pipe executes over 1,024 RPCs. Native numeric/cleanup predicates are separately TEXT-checked. |

Budget exhaustion is an invalidity condition. Request reservation supports containment operations; it is not a promise of graceful normal-stop helper success after the ordinary budget is exhausted. Other observer/transport budgets remain unchanged. Full workload/trace/budget suitability must still be reviewed and physically qualified.

## Versioned path

New native source namespace/entry: `AcquisitionV8` / `AcquisitionPrivateHostV8`; sources `pgcpu1-acquisition-private-host-v8.cs`, `pgcpu1-acquisition-kernel-v8.cs`, `pgcpu1-held-descendant-capture-v2.cs`.

New ESM chain: native closure V1 / DAG V2 → pipe/provider/lifecycle V9 → bridge V6 → session V7 / parent V6 → result V6 / cell V7 / campaign V8. The accepted held ledger V1, seal V2 and collector V3 remain unchanged; their reviewed bindings, mandatory acquisition seal, preparation rules, held identities, retained-proof labeling and invalid-evidence persistence remain in force. No old binary/config is silently accepted as the new path.

Native config remains prospective. Its existing keys (`format`, `hostFileId`, `nativeImagePath`, `profiles`, `normalStop`) must be accompanied by:

```json
{
  "nativeSources": [
    {"role": "acquisition-host-source", "sha256": "EXACT_V8_HOST_SOURCE_HASH"},
    {"role": "acquisition-kernel-source", "sha256": "EXACT_V8_KERNEL_SOURCE_HASH"},
    {"role": "held-descendant-capture-source", "sha256": "EXACT_V2_CAPTURE_SOURCE_HASH"}
  ],
  "rpcBudget": {"total": 16384, "normal": 8192}
}
```

The placeholders above explain the schema; they are not runnable configuration. No private configuration was changed and no activation receipt was written.

## Verification evidence

- **567/567 combined offline tests across 22 explicit files**, zero failures/cancellations/skips. Includes the preserved 543 plus **24 new** corrected-stack/D1–D5 checks.
- **13/13 new ESM syntax checks** (11 lib modules, test and checker).
- **12/12 fault checks detected:** **8 JS behavioral**, **4 native TEXT-only**. Private copies parse as ESM; detection requires a loaded test-body AssertionError and excludes syntax/import/timeout/cancellation failures. Native variants are not claimed to compile or reproduce OS behavior.
- Positive held preparation/backend and larger paginated DLL/tree replays remain valid under the new stack. Invalid native capture metadata still triggers evidence retention and handle-cleanup attempts; actual campaign negative coverage still stops without retry.
- D3/D4 counterexamples and D1 exact closure tests pass; 1,100 additional in-memory acquisition clock requests and subsequent shutdown pass. All are injected engineering tests, not measurements.
- Preserved **300 prior source pins/entries**: 256 enumerated prior pins, 18 V3 files, 8 accepted R3 files and all 18 reviewed descendant files. No prior implementation or existing test was edited.
- New source tests initially passed; later hardening added malformed nested-row and immutable-recipe coverage and removed remaining implicit native disposal entry points. Earlier intermediate verification logs are preserved. No failed historical evidence or limits were changed.

## Exact handoff

Audit: `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-descendant-corrections-20261206/`.

Exact **16-file** source inventory (11 ESM libs, 3 uncompiled C# sources, test and checker):

`source-inventory.json` SHA-256 **`8143cb3f2ca5efc2752fa5ff24849b85f78913c7f2b238ef883ae157f7338b79`**.

This is an implementation inventory, not a transitive/native build package. No fresh-context independent review is claimed by the implementation owner.

Next: Antigravity narrow independent D1–D5 re-review of this exact inventory, with special scrutiny of explicit native cutoff propagation, wake/join/disposal, invalid-seal cleanup continuation, symmetric codec bounds and native/client/config budget agreement. Correct and re-review remaining P1/P2 findings before inactive qualification-package assembly/acceptance.

Native reliability, C# compilation/ABI, Job containment, real timing/cleanup, instrumentation overhead and real Windows trace sizing remain unqualified. No native compilation/loading/execution, real Workers, PostgreSQL/SQL, ETW, preflight, receipt activation, fitting or measurements occurred; zero physical attempts. No commit or push. Changes are uncommitted.
