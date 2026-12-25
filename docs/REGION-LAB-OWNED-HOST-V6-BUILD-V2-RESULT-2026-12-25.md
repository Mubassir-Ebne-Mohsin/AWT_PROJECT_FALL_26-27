# Region Lab Owned Host V6 Build-Only v2 Result (2026-12-25)

## Verdict

- **Status:** **PASS (`RL_SV_V6_BUILD_RESULT_2`)** — clean compile with `/warn:4 /warnaserror+`, zero stdout/stderr bytes, exit code `0`.
- **Single attempt consumed:** **YES (`attemptConsumed: true`)** — `automaticRetry: false`.
- **Compilation ≠ native qualification:** The DLL was **NOT** loaded, reflected, executed, copied to `calibration/region-lab/native/`, or used to overwrite V5 (`nativeLoaded: false`, `nativeQualified: false`, `physicalExecuted: false`).
- **Cleanup status:** **PASS** (`compilerExited: true`, `cleanupPassed: true`, `compilerDurationMs: 129.053`, `cleanupDurationMs: 0`, `childPid: 21412`).

## Output DLL & Pure Raw-Byte PE Metadata (Never Loaded)

- **Path:** `C:\Users\mubas\AppData\Local\Temp\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f\stressforge-owned-host-v6.dll`
- **Size:** `21504` bytes
- **SHA-256:** `dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a`
- **PE / COFF / CLR metadata (parsed strictly from raw file bytes; `loadedIntoRuntime: false`):**
  - `isValidPe`: `true` (`peOffset: 128`)
  - `peFormat`: `PE32+` (`optionalMagic: 0x20b`)
  - `machine`: `0x8664` (`isAmd64: true`)
  - `characteristics`: `0x2022` (`isDll: true`)
  - `numberOfSections`: `2`
  - `timeDateStamp`: `1798185704`
  - `numberOfRvaAndSizes`: `16`
  - `clrHeaderRva`: `0x2000`, `clrHeaderSize`: `72` (`hasClrHeader: true`, `isDotNetAssembly: true`)

## Host, Timing & Monitor Telemetry

Executed at `2026-12-25T08:01:43.970Z` – `2026-12-25T08:01:44.104Z`:

| Metric | Observed | Gate / Budget |
| --- | --- | --- |
| Prelaunch available RAM | `2302.609 MiB` | `>= 2048 MiB` (PASS) |
| Logical CPUs | `12` | `>= 4` (PASS) |
| AC power status | `Online` | `Online` required (PASS) |
| Minimum during-run RAM | `2291.25 MiB` | `>= 1536 MiB` (PASS) |
| Max monitor gap | `128.93 ms` | `<= 1000 ms` (PASS) |
| Monitor samples | `2` (`pre_spawn`, `post_exit`) | `500 ms` interval (PASS) |
| Max artifact bytes | `21504` | `<= 67108864` (64 MiB) (PASS) |
| Compiler duration | `129.053 ms` | `<= 60000 ms` (PASS) |
| Cleanup duration | `0 ms` | `<= 30000 ms` (PASS) |
| Compiler exit | `exitCode: 0`, `signal: null`, `spawnError: null` | `0` required (**PASS**) |
| Compiler stdout / stderr | `0` / `0` bytes | `/warn:4 /warnaserror+` (**PASS**) |

## Evidence Paths

- [bound-plan.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-binding-v2/bound-plan.json) (`9f6bee9fe99c2a4deded79fd0f3f00122e78c99bf4794b91c8776f48d7425b29`, untouched)
- [approval.v6-build-v2.inactive.archive.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-binding-v2/approval.v6-build-v2.inactive.archive.json) (archived inactive receipt)
- [approval.v6-build-v2.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-binding-v2/approval.v6-build-v2.json) (activated owner authorization)
- [attempt.v6-build-v2.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-binding-v2/attempt.v6-build-v2.json) (atomic consumed-attempt ledger)
- [build-result.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-binding-v2/build-result.json)
- [stdout.log](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-binding-v2/stdout.log) (`0` bytes) & [stderr.log](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-binding-v2/stderr.log) (`0` bytes)
- [monitor.ndjson](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-binding-v2/monitor.ndjson)
- [review.tap](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-binding-v2/review.tap) (7/7 offline supervisor/verifier tests, 9/9 behavioral faults)

## Preservation Verification

Verified read-only post-build:

- `bound-plan.json` SHA-256 (`9f6bee9f...`): **MATCH (`planShaMatch: true`)**
- Protected files: **224 / 224** (`0` failures)
- Toolchain files: **3 / 3** (`0` failures)
- Superseded v1 consumed-failure evidence: **4 / 4** (`0` failures)
- Frozen V5 DLL (`inv03-owned-host-tree-v5.dll`, `5c7402ea...`): **INTACT (`v5Intact: true`)**
- `calibration/region-lab/native/stressforge-owned-host-v6.dll`: **ABSENT (`v6CopiedToNative: false`)**
- `STRESSFORGE_UPGRADE_ANALYSIS.md`: untouched; zero commits or pushes.

## Next Step

Native loading, reflection, containment qualification, runtime wiring (R3-v3 / `screen3`), and physical execution all remain **pending separate owner authorization**. Preserve the built DLL at its temp path pinned by SHA-256 `dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a`.
