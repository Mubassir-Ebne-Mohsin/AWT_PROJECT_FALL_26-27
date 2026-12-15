# Standalone memory-use attribution capture

2026-12-13 (Asia/Dhaka). Prepared and injected-tested; no live capture in Codex. M4 ACTIVE; Stage9 INCOMPLETE.

## Purpose

Explain the difference between the earlier idle baseline (at least2276MiB available) and consumed engineering prelaunch sample (721.82MiB available) before any new workload registration. This is a read-only host snapshot series, not another qualification attempt or workload. The consumed diagnostic remains spent and unchanged.

## Capture

An additive copy of the verified V2 host diagnostic defaults to30 seconds at5-second intervals (maximum7 samples). It requests the10 largest working-set processes on every snapshot, rather than only first/last. Records available/committed memory, commit headroom, paging rates, nonpaged pool, CPU and observer memory; reports independent per-process maximum sampled working-set/private values. Largest-process summaries group by observed PID/name, which may be reused; these are observations, not durable identities or ownership proof. Process names/PIDs/memory only: no command lines, account names, executable paths or environment values.

No free-RAM eligibility gate; low values are captured instead of rejected. No workload/helper/native process or services are launched, stopped or reconfigured. No qualification receipt/attempt is created. Unique timestamp/GUID directories preserve previous captures. A default invocation without -Collect is inert.

CIM queries request5-second timeouts; timing is checked between queries rather than enforced by an OS sandbox. Each JSON is capped1MiB, NDJSON total1MiB and each line32768bytes. Missing values remain null/invalid; slow/unavailable queries or timing faults produce partial evidence. Observer memory is recorded because the capture has overhead; no numerical claim of lower overhead without measurement. Working sets share pages, process maxima occur at different times, top10 omit other/kernel memory and must not be summed as unique physical RAM. Single-process ranking cannot establish a leak or the cause of the earlier drop.

## Verification

37/37 injected PowerShell checks and12/12 deliberate fault detections passed. Saved injected output hashes were independently recomputed by Node. First fault campaign found that an ascending-only memory fixture failed to detect last-value replacing maximum; preserved initial-fault-escape.log, changed the new fixture to descending memory, then all faults were detected. No prior tests changed. All3 prior helper/test/checker source pins,357 memory-workload packet pins and4 consumed-attempt artifact hashes remain unchanged.

Evidence: docs/audit/s9-m4-memory-attribution-20261213/verification-final.json, tests-final.log, faults-final.log, independent-output-hashes.json and artifact-inventory.json. New files/shared docs remain uncommitted; no subagents/commit/push/live capture. Claim released.

## Owner action

Close Codex and unused apps, keep the laptop on AC and run once in Windows PowerShell5.1:

    Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
    & '.\docs\audit\s9-m4-memory-attribution-20261213\Run-HostResourceDiagnostic.ps1' -Collect

Send the resulting summary, including largestObservedProcesses and outputDirectory. No workload or consumed-launcher rerun. Codex will review the captured rankings, paging and observer cost before suggesting optional application closures or a separately authorized fresh workload registration. If capture is partial, preserve its directory and return the error rather than repeatedly rerunning. No RAM gate reduction follows automatically.
