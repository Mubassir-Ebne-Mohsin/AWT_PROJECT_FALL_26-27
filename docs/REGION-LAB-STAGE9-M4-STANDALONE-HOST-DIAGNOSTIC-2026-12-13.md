# Standalone host-resource diagnostic — diagnostic only

Date:2026-12-13 (Asia/Dhaka). Owner requested the standalone PowerShell approach after repeated RAM-gate interruptions on an8GB laptop. This new tool collects a small HOST BASELINE ONLY. It has no minimum-free-RAM eligibility check and creates no qualification receipt/attempt. No live host collection was performed by Codex; the owner runs it after closing Codex.

## Command

```powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
& '.\docs\audit\region-lab-stage9-m4-host-diagnostic-20261213\Run-HostResourceDiagnostic.ps1' -Collect
```

Run in ordinary Windows PowerShell5.1; no administrative/service/policy changes are requested. Close Codex to observe the laptop without its memory overhead. Keep the laptop plugged in and otherwise idle. There is no need to achieve2GiB free first. The normal collection is about60 seconds, every2 seconds (31 intended samples). CIM queries request2-second timeouts, but this is not an OS-enforced wall-time sandbox. Interrupted or incomplete observations are not a valid full baseline.

Each collection creates a new timestamp/GUID folder under docs/audit/region-lab-stage9-m4-host-diagnostic-20261213/observations/. Final console JSON includes its outputDirectory. Return the final summary JSON. Files: samples.ndjson (incremental raw normalized samples), summary.json and artifacts.json (SHA256 hashes). No existing output can be overwritten. The default without -Collect only explains usage and performs no collection.

## What it observes

- Available physical RAM; committed bytes, commit limit and headroom; sampled memory page input/output rates; optional cache/nonpaged-pool sizes.
- Total sampled CPU percentage; diagnostic PowerShell working set and private memory; each query window duration.
- At the first/last intended sample, the ten largest process working sets, with name/PID/working set/private bytes. No environment values, command lines, modules, usernames, hostnames, keys or app contents are collected.

Working sets include shared pages and must not be summed as unique physical usage. Paging counters are not a direct measure of pagefile thrashing. Counter snapshots are not atomic; CIM/WMI provider activity has observer effects beyond the PowerShell process and is not fully attributed. Reported diagnostic-memory maxima are sampled observations, not exact process-tree peaks. This baseline cannot identify a leak or establish qualification workload peak by itself.

Missing, negative, non-finite or inconsistent required counters remain null/invalid. Missing samples or query errors produce PARTIAL_OR_UNAVAILABLE, never a successful complete baseline. Valid observations below2GiB are still recorded. Test providers are forbidden in REAL_HOST mode; injected fixtures remain explicitly INJECTED_TEST.

## Bounds and verification

Parameters permit10–120 seconds and1–10-second intervals that divide the duration. Maximum121 rows; each row<=32KiB; incremental sample stream<=1MiB; each JSON output<=1MiB. Only the fixed-size sample array and at most two top-ten process lists are retained. No background worker, helper executable, native compilation, workload listener, database, service change, OS tuning or security disablement is used.

25 injected Windows PowerShell checks pass;8/8 deliberate source faults trigger regression assertions, behind a passing baseline. Faults cover missing-as-zero counters, truncated-success claims, injected data falsely labelled real, CPU validation, gate-authority flags, evidence overwrite, early clocks and output limits. Node independently verified4 generated test artifact hashes. Both PowerShell scripts parse and the Node checker passes syntax validation. No real CIM/process scan ran in tests; those commands were replaced with throwing test functions. All real-data observations are still pending.

Initial failures are retained: PSScriptRoot was unavailable during default parameter binding under Windows PowerShell5.1 (moved path resolution after binding), and Get-FileHash was unavailable in the Node-launched test environment (replaced module dependency with .NET stream SHA256; independently checked by Node). No execution policy, module path or global setting was changed.

## V18 consumed screen remains preserved

Verified336 frozen pins,5 saved manifest-listed run hashes and exact packet/receipt/attempt/registration/manual-marker lineage. Embedded available RAM started2015.6875MiB and reached2015.625MiB, below2048; RESOURCE_GATE with0 cases and0 power queries. Attempt1/1 consumed. The old screen and receipt cannot be rerun. V18 physical precision remains unproven. This diagnostic consumes zero ADDITIONAL qualification attempts and does not reset the old attempt.

## Revised qualification proposal — not yet executable

Phase A is this host baseline. After reviewing real captures, design a separately registered bounded engineering diagnostic for parent/shim/worker/process-tree peak, commit pressure and paging under a representative workload. Its authority, workload, budgets and stop rules must be reviewed before execution. A host-only idle baseline is insufficient to pick a lower RAM floor.

Only then propose an evidence-backed low-memory eligibility rule and safety margin. Do not silently lower2048MiB, bypass the old receipt, average invalid cases away or declare production accuracy from these metrics. Workload/RPS, generator p99/max gates, accuracy/overhead thresholds, process/Job limits and cleanup protections remain unchanged unless an explicitly reviewed new methodology establishes otherwise. No new host rule has been approved or implemented in qualification code.

Current source does not reduce qualification memory use; it supplies evidence to determine whether a revised profile is defensible. CPU contention remains a separate concern for5ms dispatch precision. Continue authorized source/workflow work while this evidence is gathered, without closing pending milestones.

M4ACTIVE, Stage9INCOMPLETE; Stage8 controlled completion preserved. All qualification acceptance/productionCalibrated flags remain false. No receipt activation, fresh qualification/native/preflight/measurement execution, service/app action, commit or push occurred during this source task. The diagnostic status never authorizes a gate change.

Work is uncommitted. Shared status updated; claim released. Audit:docs/audit/region-lab-stage9-m4-host-diagnostic-20261213/.

References: [Microsoft Get-CimInstance (PowerShell5.1)](https://learn.microsoft.com/en-us/powershell/module/cimcmdlets/get-ciminstance?view=powershell-5.1), [Microsoft memory performance information](https://learn.microsoft.com/en-us/windows/win32/memory/memory-performance-information), [Microsoft process working set](https://learn.microsoft.com/en-us/windows/win32/procthread/process-working-set).
