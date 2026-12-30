# Standalone host diagnostic V2 — bounded wait correction

Date:2026-12-13 (Asia/Dhaka). This is a diagnostic-tool correction only. M4ACTIVE; Stage9INCOMPLETE. No qualification or host-eligibility rule changes are authorized by its output.

## Preserved original outcome

Original host-only collection stopped after17 records at about32.58seconds. The combined guard rejected the next sample start after one sleep. It did not save that rejected instant, so an early wake-up is consistent with the code/trace but cannot be uniquely proven from saved data. The original guard was too strict for a sampled host baseline and failed to produce its final summary on this path.

The first memory query failed (MEMORY_QUERY_FAILED) and its counters remain null.16 valid memory records span2246.98046875–2882.41015625MiB; page-output rate was0 in those valid records. Diagnostic-process working set ranged98.296875–104.21875MiB. These are partial sampled observations, not proof of workload headroom, paging absence between samples, a leak or successful qualification. Page input includes file-backed reads and is not solely pagefile swapping.

The first top-process snapshot included vmmemWSL at331.273MiB working set. It was not stopped, and this observation does not establish causation. No process, service, VM or security setting was changed.

All17 NDJSON rows are preserved at their original path/hash. All20 original diagnostic-audit entries and336 frozen V18 qualification pins verify unchanged. Old V18 qualification attempt remains consumed; no receipt was reset or activated.

## V2 changes

- A wait that returns early is re-armed against the original target, using at most8 delay calls per sample. Actual clocks must remain finite and monotonic; no timestamps are clamped or backdated and no spin loop is used.
- Each retained row includes scheduledMs, actualStartMs, waitCalls and earlyWakeups. Summary counters total completed waits only; failed waits retain their runtime error code.
- Recoverable clock/wait/provider/output-budget errors retain incremental samples and attempt a summary plus hashes, labelled PARTIAL_OR_UNAVAILABLE. No error is converted into a successful complete baseline. Filesystem failure or external process termination can still prevent final output.
- Requested CIM query timeouts are5seconds instead of2 to give initial provider startup more room. This is not a wall-time guarantee. Query duration and missing counters remain visible, with no retry to fill missing observations.
- Missing console readings display unavailable, rather than an empty value. Missing data still keep the baseline partial; data collection finishing does not imply every counter was available.
- Existing duration/sample/output bounds, explicit INJECTED_TEST provenance, no minimum-free-RAM check, no process/service changes and zero qualification authority are retained.

## Verification

31 injected Windows PowerShell checks passed. All9 baseline-gated source faults were detected through regression assertions, including a missing readiness check and discarded runtime-error evidence. Both PowerShell files parse and the Node checker passes syntax checks. Generated injected output hashes were independently verified by Node. No live CIM/process collection occurred in Codex.

New regressions cover slightly early waits completing normally, zero-progress waits exhausting a finite budget, slow queries reporting incomplete duration, non-finite clocks retaining partial evidence, and oversize output retaining an invalid partial report. Existing normalization, provenance, no-gate authority, no-overwrite and output-size coverage was retained in additive V2 files; original scripts/tests remain untouched.

Initial V2 verification failures were retained: source-generation replacement expanded a JavaScript replacement token and caused a parse error (fixed via literal replacement callback); the early-wake fixture inadvertently selected an integer Math.Max overload and rounded away its fractional early return (fixed with double clock state and explicit fractional arithmetic). The corrected baseline and fault runs pass. These were injected/source checks, not additional host observations.

## Run the corrected diagnostic

Close Codex, keep the laptop idle and use ordinary Windows PowerShell5.1:

```powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
& '.\docs\audit\region-lab-stage9-m4-host-diagnostic-v2-20261213\Run-HostResourceDiagnostic.ps1' -Collect
```

Normal collection is about60seconds/31 samples. It creates a fresh GUID output folder under the V2 observations directory and prints the final summary/output path. No2GiB eligibility gate applies. This host-only diagnostic can be run as a fresh observation; it does not reuse or consume a qualification attempt. Return the final JSON summary even if status is PARTIAL_OR_UNAVAILABLE; it includes any runtimeErrorCode and valid-sample counts.

Review host observations before proposing a separately authorized workload/process-tree peak diagnostic. A complete idle baseline alone cannot justify lowering the2048MiB qualification gate. V18 timing remains physically unproven.

No application/simulator/test history, gate, receipt, native binary or OS policy was altered. No live collection, workload execution, native compilation, qualification retry, commit or push occurred. Work is uncommitted; claim released.

Audit:docs/audit/region-lab-stage9-m4-host-diagnostic-v2-20261213/.
