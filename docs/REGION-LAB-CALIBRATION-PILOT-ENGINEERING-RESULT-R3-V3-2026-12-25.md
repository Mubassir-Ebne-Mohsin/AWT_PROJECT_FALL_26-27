# Region Lab Calibration Pilot R3-v3 `screen3` Result (2026-12-25)

## Verdict

- **Status:** **FAIL (`CASE_FAILED:eng/C/low` — PS5.1 UTF-8 BOM in `input.json`)**
- **Run ID:** `screen3-20261225T081614Z`
- **Attempt consumed:** **Yes (`attemptConsumed: true`)**, `automaticRetry: false`. **Do NOT retry `screen3` (`572126d6...`).**
- **Status flags:** `engineeringValid: false`, `numericalAccepted: false`, `releaseAccepted: false`, `productionCalibrated: false`.
- **V6 containment & cleanup:** **PASS** (`limitsFlags: "0x2308"`, `activeAfter: 0`, `pidsAfter: 0`, `tempRemoved: true`, `tempDirectoryRemoved: true`, `tempDirAbsent: true`).

## Exact Error & Root Cause

From `docs/audit/region-lab-service-variability-r3-eng-v3/runs/screen3-20261225T081614Z/eng_C_low/stderr.txt` (`stdout.ndjson` empty):

```text
SyntaxError: Unexpected token '\uFEFF', "\uFEFF{"plan":{"... is not valid JSON
    at JSON.parse (<anonymous>)
    at file:///.../calibration/region-lab/pilots/service-variability-r3-eng-v3/v3-worker-entry.mjs:143:24
```

- **Root cause:** Windows PowerShell 5.1 `[System.IO.File]::WriteAllText($planJsonPath, $inputPayload, [System.Text.Encoding]::UTF8)` emits a **UTF-8 BOM (`0xEF 0xBB 0xBF` / `\uFEFF`)** at the start of `input.json`, causing Node.js `JSON.parse()` in `v3-worker-entry.mjs` to exit `1` before case 1 (`eng/C/low`) began executing.
- **Not a V6 containment or timing failure:** The qualified V6 DLL loaded cleanly, applied and read back `0x2308`, spawned `node.exe`, captured the stderr crash cleanly, verified `activeAfter: 0` / `pidsAfter: 0`, and removed the temporary directory.

## Host & Timing Telemetry

- `prelaunchAvailableMiB`: `2760.59` (`>= 2048` PASS)
- `minDuringAvailableMiB`: `2760.59` (`>= 1536` PASS)
- `logicalCpus`: `12` (`>= 4` PASS)
- `acStatus`: `Online` (PASS)
- `totalDurationMs`: `1100.645` (`eng/C/low` `durationMs: 872.482`)
- `monitor.ndjson` phases captured: `prelaunch` (`0 ms`), `handshake` (`251 ms`), `persisting` (`561 ms`), `cleanup` (`672 ms`), `complete` (`774 ms`).

## Evidence Paths

- [packet.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v3/packet.json) (`572126d6d7647061ab2b81f7594bc73c2fb3877b62bcf6fa69a48502b5ad22d7`, untouched)
- [approval.engineering.inactive.archive.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v3/approval.engineering.inactive.archive.json)
- [approval.engineering.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v3/approval.engineering.json)
- [attempt.engineering.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v3/attempt.engineering.json)
- [run-result.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v3/runs/screen3-20261225T081614Z/run-result.json)
- [stderr.txt](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v3/runs/screen3-20261225T081614Z/eng_C_low/stderr.txt)
- [stdout.ndjson](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v3/runs/screen3-20261225T081614Z/eng_C_low/stdout.ndjson)
- [monitor.ndjson](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v3/runs/screen3-20261225T081614Z/eng_C_low/monitor.ndjson)

## Preservation Verification

Verified read-only post-run:

- `screen3PacketMatch`: `true` (`572126d6...`)
- Protected files: **224 / 224** (`0` failures)
- V5 DLL (`5c7402ea...`): **INTACT (`v5Intact: true`)**
- V6 DLL (`dc936f93...`): **INTACT (`v6Intact: true`)**
- `calibration/region-lab/native/stressforge-owned-host-v6.dll`: **ABSENT (`v6CopiedToNative: false`)**
- Temp working directory: **REMOVED (`tempDirAbsent: true`)**
- `STRESSFORGE_UPGRADE_ANALYSIS.md`: untouched; zero commits or pushes.

## Next Step

Because `screen3` is **consumed**, do not retry it. Prepare a fresh additive **R3-v4 (`screen4`)** inactive packet with:
1. `New-Object System.Text.UTF8Encoding($false)` (UTF-8 **without** BOM) for `WriteAllText` in `Run-EngineeringQualification-v4.ps1`.
2. BOM-stripping (`.replace(/^\uFEFF/, '')`) before `JSON.parse` in `v4-worker-entry.mjs` (plus an offline regression test with a BOM-prefixed `input.json`).
3. Also write a `running` monitor sample immediately after resume so short runs never miss a `running` phase tag.

Then obtain separate owner authorization before executing `screen4`.
