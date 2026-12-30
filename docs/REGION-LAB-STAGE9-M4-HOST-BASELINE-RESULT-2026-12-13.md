# Host baseline V2 — completed capture review

Date:2026-12-13 (Asia/Dhaka). Verdict: HOST_BASELINE_VERIFIED_NOT_WORKLOAD_QUALIFICATION. Owner completed the standalone capture; Codex reviewed saved files only. No new collection or qualification attempt occurred in this review.

## Evidence verification

Verified both manifest-listed output hashes; all31 samples have valid memory/CPU/observer values and empty error lists. Recomputed every summary extremum from the NDJSON, checked finite/nonnegative counters and commit consistency, sample indices, target times, monotonic non-overlapping query windows and actual starts at/after targets. Capture ends at60613.5607ms, with no runtime error or early wake-ups. Windows PowerShell5.1.26100.10248. The22 prior V2 source-audit entries and336 frozen V18 qualification pins are unchanged.

## Observations

- Available physical memory:2276.265625–2390.98046875MiB. Lowest margin above current2048MiB host gate:228.265625MiB.
- Maximum sampled CPU13%; page-output rate0 at all sample points. Page input peaked2498pages/s; the capture does not identify which reads were pagefile versus file-backed. These are idle sampled observations, not stress/latency qualification.
- Diagnostic PowerShell sampled working set peaked106.99609375MiB; private bytes80.5859375MiB. This does not measure the entire CIM/WMI provider overhead and cannot simply be subtracted to predict future headroom.
- Minimum commit headroom23718.11328125MiB is virtual-memory capacity, not spare physical RAM.
- Nonpaged kernel pool ranged1291.640625–1298.53125MiB (about1.26GiB). It declined from1298.53125 to1291.68359375MiB within this minute. The footprint is material on an8GB laptop and worth tracking; this capture does NOT demonstrate a growing leak, identify a pool tag/driver or justify disabling a component.

The old partial V1 sample had a lower nonpaged-pool reading, but boot identity and activity history were not recorded. Do not infer a same-boot leak or driver cause from comparing those two captures. Process working sets include shared pages; top-ten values are not additive unique RAM consumption.

## Interpretation and next task

The idle baseline now works reliably enough to supply a complete observation interval. It does not establish harness startup/worker/shim memory demand or guarantee228MiB is enough startup margin. No new qualification eligibility threshold can be selected from this capture alone, and no repeated unchanged qualification run should be proposed as the immediate action.

Next source task: design and implement an inactive, bounded ENGINEERING-ONLY workload-memory diagnostic with explicit owner-run authority, ownership/process identity verification, process/Job/commit/available-memory and paging observations, deadlines, resource stop rules and verified cleanup. Preserve benchmark workload/timing/accuracy protections and keep the data separate from acceptance campaigns. Determine what the existing frozen native ABI can prove without assuming unsupported process-tree or unique-physical-memory fields. Review the exact diagnostic packet before a separately authorized physical execution. Use measured startup/peak demand plus a documented margin to propose any later low-memory eligibility revision.

Track nonpaged-pool behavior as a separate signal while measuring owned workload pressure. Do not change drivers, registry, services, antivirus, pagefile policy, running apps/VMs or frozen2048MiB gates in this source task. User has no second device; design remains for the current laptop. No additional host-only baseline run is needed for this completed-capture review.

M4ACTIVE; Stage9INCOMPLETE. V18 physical runtime/load precision, controlled numerical qualification and real-backend workflow evidence remain open; M5–M7 follow. Stage8 controlled completion unchanged. Acceptance/productionCalibrated remain false; all old attempts remain consumed. No source/test/receipt/gate/native/OS modification, live collection, workload execution, commit or push occurred. Review is uncommitted; claim released.

Audit:docs/audit/region-lab-stage9-m4-host-baseline-review-20261213/.

References: [Microsoft memory performance counters](https://learn.microsoft.com/en-us/windows/win32/memory/memory-performance-information), [Microsoft nonpaged kernel memory](https://learn.microsoft.com/en-us/troubleshoot/windows-server/performance/memory-consumption-between-identical-windows-server-environments), [Microsoft leak investigation guidance](https://learn.microsoft.com/en-us/windows-hardware/drivers/debugger/determining-whether-a-leak-exists).
