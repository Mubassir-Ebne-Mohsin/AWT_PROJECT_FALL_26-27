# Stage 8 RAM stability diagnosis and next-environment plan

2026-12-03 (Asia/Dhaka). S8-M1 ACTIVE. Read-only resource inspection completed after the consumed Part A v3 diagnostic. No application/service was closed, no native helper/broker or campaign was run, and no protocol, receipt or execution marker changed.

## Evidence

Host: 7916 MiB usable physical RAM (about 7.7 GiB), 12 logical CPUs. Initial host-wide snapshot showed 489 MiB available. Three additional observations about five seconds apart showed:

| Observation | Available RAM, MiB | Committed memory, MiB | Nonpaged pool, MiB | Paged pool, MiB |
|---|---:|---:|---:|---:|
| 1 | 579 | 10205 | 980 | 657 |
| 2 | 337 | 10252 | 979 | 654 |
| 3 | 289 | 10317 | 982 | 665 |

Representative final process groups by summed working set:

| Group | Processes | Summed working set, MiB |
|---|---:|---:|
| svchost | 84 | 1276 |
| ChatGPT | 11 | 1249 |
| MsMpEng | 1 | 369 |
| node | 5 | 358 |
| Memory Compression | 1 | 344 |
| codex | 2 | 246 |
| msedgewebview2 | 6 | 181 |
| MathWorksServiceHost | 1 | 179 |
| RuntimeBroker | 7 | 164 |
| conhost | 21 | 156 |
| sqlceip | 3 | 147 |
| AdskAccessUIHost | 4 | 137 |

Process working sets can share physical pages; these sums are useful ranking signals, not additive physical-RAM accounting or guaranteed reclaimable amounts. Committed memory is a different measure from resident/available physical RAM. Pagefile capacity does not satisfy a physical available-memory requirement. Nonpaged pool near 980 MiB is a significant observation but three short samples cannot establish a driver/kernel leak. Do not disable Defender (MsMpEng), Windows services (svchost), memory compression, drivers, paging or security controls to pass a gate.

The sandbox initially exposed only sandbox processes and refused CIM access. Those partial observations/zero defaults were discarded; the saved snapshots come from successful host-wide read-only CIM/Get-Process queries. Snapshots contain process names and memory totals, not command lines or environment/credential values. This small inspection itself uses PowerShell/CIM resources; it describes the active interactive desktop, not the previous standalone run and not an idle-host certification.

## Diagnosis and limits

This interactive session has sustained physical-memory pressure and is not eligible for a new diagnostic now. ChatGPT and Codex processes, existing Node processes, Windows services and background utilities contribute to current occupancy. Do not infer that all Node processes are StressForge servers: some may belong to tools/connectors. Stop only applications/terminals you recognize and choose to close.

The historical diagnostic started with 2250.90 MiB and stopped at 1459.20 MiB after 28 valid query launches. That run did not capture per-process memory, so this later inspection cannot identify which process caused that approximately 792 MiB decline. No leak, unrelated background offender or simulator memory defect is proven. All actual queries reported AC Online; the final memory-rejected record did not launch a power query.

## Recommended sequence — no new campaign yet

1. Save work and restart Windows yourself. Do not reopen Codex, Antigravity, ChatGPT, browsers, editors, MATLAB/Autodesk utilities or development servers until readiness is checked. No StressForge app server/database is required for this Phase-1 power-helper diagnostic. Do not delete databases/containers or disable their services; simply avoid starting extra workloads.
2. Keep AC connected and open only one clean PowerShell terminal. Let login/startup activity settle. Observe available RAM for 60 seconds before considering a new diagnostic. Avoid edits, installations, builds or concurrent agents during the eventual bounded run. Do not run this observation concurrently with the diagnostic.
3. Planning recommendation: aim for at least 3072 MiB available throughout the readiness observation, giving roughly 1 GiB extra headroom over the existing 2048 MiB preflight requirement. This is an advisory readiness margin, NOT a changed registered acceptance threshold or a guarantee. Native requirements remain exactly >=2048 MiB preflight, >=1536 MiB during execution, >=4 CPUs and AC Online. If memory keeps falling, no attempt should be spent just because one instant crosses 2048 MiB.
4. If the clean 8 GiB host cannot provide stable headroom, use an existing Windows x64 machine with more RAM (16 GiB or more is a practical candidate, not an eligibility guarantee). A native Windows host avoids VM overhead. Linux/ARM DGX Spark is not a drop-in execution host for the frozen Win32 helper/broker. Host migration requires reviewing runtime/OS prerequisites, matching frozen binary/source hashes and recording the new host; do not rebuild or download anything under this plan. No paid infrastructure is authorized.
5. Once a candidate environment is identified, Codex prepares the next exclusive diagnostic packet/receipt/run path as a NEW bounded attempt with unchanged numerical gates and preserved failed history. Review that exact packet and obtain its separate owner physical-execution authorization. The current v3 receipt/launcher was consumed and MUST NOT be reused, overwritten or reset. No new active receipt or executable attempt is created by this document.

### Optional read-only readiness command

Run only after the restart, before any fresh diagnostic. This prints twelve observations over 60 seconds. It launches no helper/broker and writes no receipt/marker. Save or copy the output for Codex; the planning minimum is not itself a registered campaign pass rule.

~~~powershell
$ramObservations = @()
1..12 | ForEach-Object {
    $ramOs = Get-CimInstance Win32_OperatingSystem -ErrorAction Stop
    $ramObservation = [pscustomobject]@{
        Time = (Get-Date).ToString('HH:mm:ss')
        AvailableMiB = [math]::Round($ramOs.FreePhysicalMemory / 1024)
    }
    $ramObservations += $ramObservation
    $ramObservation
    Start-Sleep -Seconds 5
}
"Lowest observed available RAM: $((($ramObservations | Measure-Object AvailableMiB -Minimum).Minimum)) MiB"
~~~

## Fixed milestone state

M0 historical baseline complete; M1 remains active because original physical failure cause is unresolved. M2–M4 waiting. The next action is environment readiness evidence and a fresh reviewed bounded observation proposal, not a speculative simulator fix. Stage 8 incomplete; full reported accuracy remains 29 passed, 9 failed, 4 inconclusive of 42.

Evidence: docs/audit/region-lab-calibration-2026-11-28/codex-memory-inspection-20261203/memory-snapshots.json; SHA256 0a2c30d486c7557d6d365e460854dfc32887c4a551ef19de4c434d03b893d88c. No source tests needed for this documentation/resource inventory. Documentation uncommitted; claim released. No process termination, service configuration, code change, new native attempt, receipt activation, marker reset, commit or push.
