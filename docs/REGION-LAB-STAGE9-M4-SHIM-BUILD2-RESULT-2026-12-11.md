# Stage 9 M4 — approved build 2 succeeded

2026-12-11. **The corrected shim compiled successfully, and read-only PE inspection passed. The generated program was not executed or loaded.** M4 ACTIVE; Stage 9 INCOMPLETE.

## Authorized action and result

The owner's “proceed” directly followed the request for one build-only attempt of packet aa9dc14fe140e5477e9b8faa2a323581875fed78b5ccfa22473fda468aa68ac9. Exact packet/compiler/support/reference/source-proof/input hashes were verified before and after one compiler invocation. A new exclusive build-2 authorization and consumed-attempt record were saved before launch. No retry occurred.

Compiler exit: **0**. Compiler stdout/stderr contain no diagnostics. Both C#5 inputs type-checked under the pinned x64, checked-overflow and explicit-reference settings. This resolves the earlier build's reported CS0266 at compilation level; it does not establish runtime correctness.

Output: docs/audit/region-lab-stage9-m4-wire-takeover-20261211/build-2/WindowsWireShimV8.exe

Size: **43,008 bytes**

SHA-256: **e4eeed9716aaeecbbe8ec5f0e3ddc26d20d512a39095361fdd583feb6a62129f**

Read-only byte inspection confirmed AMD64, PE32+, Windows console executable, CLR directory and BSJB metadata, IL-only flag, no 32-bit-required flag and a managed MethodDef entry-point token. No CLR/assembly reflection loader, target process, bootstrap or native Windows Job call from the generated target was used. The byte parser also rejected three deliberately invalid byte arrays. Those parser controls are not native ABI or operating-system tests.

## Evidence

- [Exact build proposal](audit/region-lab-stage9-m4-wire-takeover-20261211/build2-proposal/build-only.proposed.json)
- [Authorization](audit/region-lab-stage9-m4-wire-takeover-20261211/build-2/authorization.json)
- [Consumed attempt and exact arguments](audit/region-lab-stage9-m4-wire-takeover-20261211/build-2/attempt.json)
- [Compiler stdout](audit/region-lab-stage9-m4-wire-takeover-20261211/build-2/compiler.stdout.log) and [stderr](audit/region-lab-stage9-m4-wire-takeover-20261211/build-2/compiler.stderr.log)
- [Result/PE inspection](audit/region-lab-stage9-m4-wire-takeover-20261211/build-2/result.json)
- [Binary identification manifest](audit/region-lab-stage9-m4-wire-takeover-20261211/build-2/binary-manifest.json)

The build-1 failure, original packet, original source and logs remain intact. Build 2 consumed one attempt under its distinct approval; there were two compiler invocations across two separate approved packets, with no automatic retry. All input pins and previous source inventory remained unchanged during build 2. The output manifest identifies exact bytes only; it is not a physical execution receipt or authorization.

## Next M4 work

Complete the private physical spawner/receipt and held-process identity binding, update the qualified-profile proposal to this exact binary and candidate source hashes, and prepare the exact native ABI/bootstrap/clock/lifecycle qualification package for review. Target loading/execution and physical tests require separate authorization; none is requested for an incomplete execution package. The physical factories remain disabled.

Actual Win32 layouts, Job behavior, parent-loss/descendant cleanup, clock uncertainty/drift, transport lifecycle and resource behavior are not established by compilation. Controlled sufficient-sample accuracy collection and real-backend save/reopen, run/cancel, compare/export journeys still remain M4 work. M5 performance/accessibility and M6-M7 security/reliability/rehearsal/closure remain pending or partial as previously recorded. Stage 8 controlled completion and productionCalibrated:false are unchanged.

No unrelated tests were repeated for a compiler-only action; the prior 123 focused checks remain their original source/offline evidence. No subagents, generated-target execution/loading, physical preflight, live services, measurements/fitting, calibration receipt activation, source/test edits, commit or push occurred. All new build-2 artifacts/report/shared-doc updates are uncommitted. Claim released.
