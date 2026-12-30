# Stage 9 M4 — approved build 1 result

2026-12-11. **The single authorized compilation failed. No executable was produced, loaded or executed.** The attempt is consumed; no retry occurred. M4 ACTIVE, Stage 9 INCOMPLETE.

Approved packet: b5edab19c9f388ca7ddbf5a3fc088d79ea12839f71d27b8a6f9fa8a7863852b0. The user's “proceed” directly followed the exact one-build/no-target-execution request. The compiler, support files, seven references, both inputs, original source proof and complete source inventory matched their pins before/after the invocation. The original proposal, sources and physical receipts remain unchanged.

The pinned compiler exited 1 with one reported error:

> WindowsWireShimV8.cs(66,349): CS0266 — cannot implicitly convert IDictionary<string,object> to Dictionary<string,object>.

The wrapper's Snapshot method declared a concrete Dictionary return type but returned the kernel's IDictionary result. Output was absent, so there is no target SHA or PE/ABI/runtime verification. The three intentionally invalid PE byte arrays were rejected by the byte parser; those controls do not substitute for inspecting a real output. Compiler duration is operational build metadata, not simulation/calibration evidence.

Evidence: [authorization](audit/region-lab-stage9-m4-wire-takeover-20261211/build-1/authorization.json), [consumed attempt](audit/region-lab-stage9-m4-wire-takeover-20261211/build-1/attempt.json), [compiler stdout](audit/region-lab-stage9-m4-wire-takeover-20261211/build-1/compiler.stdout.log), [compiler stderr](audit/region-lab-stage9-m4-wire-takeover-20261211/build-1/compiler.stderr.log), [result](audit/region-lab-stage9-m4-wire-takeover-20261211/build-1/result.json), and archived build-runner.cjs.

## Source-only correction prepared; not rebuilt

Added calibration/region-lab/stage9-qualification/native/WindowsWireShimV8Build2.cs, leaving the failed source untouched. Exactly two replacements:

1. Copy the kernel result into a concrete Dictionary before updating/returning the snapshot, resolving the reported conversion mismatch without changing the wrapper contract.
2. Emit length-prefix bytes through explicitly masked 0..255 values. The original low-byte cast could exceed byte range at accepted lengths 256/512 under the pinned /checked+ setting. This is a static source finding; it was not observed by executing the shim. [Microsoft documents checked integral conversions](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/statements/checked-and-unchecked). The new expression preserves the existing big-endian format instead of weakening the overflow-checking compiler setting.

The arithmetic model matched Node's UInt32BE encoding for lengths 0..16,384, with every emitted value within byte range: 16,385 vectors. This is a JavaScript arithmetic check, not C# compilation/execution. All original 96 source pins remain unchanged. No existing tests were edited or rerun unnecessarily; the candidate is inactive and only C# source bytes changed in an additional file.

Candidate SHA-256: c2b946551bd8f6b1e9e1141a6951862c736180d61a9daed2a97074e8414e39b7

Exact correction/diff evidence: [correction.json](audit/region-lab-stage9-m4-wire-takeover-20261211/build2-proposal/correction.json).

## Next approval boundary

The fresh [build-only proposal](audit/region-lab-stage9-m4-wire-takeover-20261211/build2-proposal/build-only.proposed.json) retains the pinned compiler/references/settings and proposes the versioned candidate with an absent dedicated build-2 output. It is not authorized. SHA-256:

aa9dc14fe140e5477e9b8faa2a323581875fed78b5ccfa22473fda468aa68ac9

Suggested authorization:

> Approve exactly one build-only attempt for packet aa9dc14fe140e5477e9b8faa2a323581875fed78b5ccfa22473fda468aa68ac9. Compile the pinned inputs and inspect/hash the output bytes only. No target execution/loading, automatic retry, preflight, receipt activation or measurements.

Fresh authorization is required because the previous approval covered one exact compilation attempt with no automatic retry and no source/input drift; that attempt is now consumed and the candidate bytes changed. No automatic rebuild was performed.

The existing source/offline tests remain evidence only for their declared scope; a compiler failure is not an accuracy failure and neither proves nor disproves the unexecuted native runtime behavior. After a successful separately authorized build, ABI/private physical bootstrap/runtime/clock qualification, controlled accuracy and real-backend workflows still remain. Stage 8 controlled completion/productionCalibrated:false are unchanged.

Changes are uncommitted: build-1 authorization/attempt/logs/result/runner, additive corrected C# candidate, inactive build2 proposal/correction evidence, this report and shared status. No subagents, shim execution/loading, physical preflight, live services, measurements/fitting, calibration receipt activation, commit/push or owner-service changes. Claim released.
