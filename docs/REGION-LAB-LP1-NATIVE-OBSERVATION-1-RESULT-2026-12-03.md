# LP1 native observation-1 physical evidence review (`H2_NON_ROOT_PROCESS_OBSERVED`)

2026-12-03 (Asia/Dhaka). **Attempt status:** `CONSUMED` (single authorized attempt used; do NOT rerun or reset receipt/marker). **Offline verification:** `PASSED` (`verified: true`, 5 files, `153,288` bytes). **Stage 8: INCOMPLETE (`S8-M1` ACTIVE; `S8-M2`–`S8-M4` WAITING; `stageBPassed: false`, `stage8Accepted: false`; latest complete full simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42`).**

---

## 1. Executive finding

The single bounded LP1 Phase-1 physical observation (`lp1-native-observation-1`) **reproduced `SAMPLE_INVALID:OWNED_QUERY_TERMINATED`** under completely clean host/RAM/CPU/AC conditions on sample 20 (`sampleIndex: 19`, `job-20`) and captured the exact raw Broker V4 wire reply before forced termination:

```json
{"reqId":61,"ok":true,"jobId":"job-20","exited":false,"verified":true,"descendantsChecked":true,"rootExited":true,"assignedCount":1,"remainingPids":[16588],"reason":"OWNED_TREE_REMAINS"}
```

- **Classification (verified offline via full raw-wire replay):** **`H2_NON_ROOT_PROCESS_OBSERVED`**.
- **Root PID vs remaining PID:** Root helper (`timing-r2-win32-power-status.exe`) had `rootPid: 12756` and had **already exited cleanly** (`exitCode: 0`, `stdout: "Online\n"`, `rootExited: true`). A **different, non-root process (`PID 16588`, not equal to `12756` and not equal to any prior sample's root PID)** remained assigned to `job-20` `1.39 ms` after `job-exited`.
- **Refuted hypotheses for this event:** **H1 (root-only rundown lag)** and **H3 (`JOB_QUERY_FAILED`)** are both ruled out for this reproduced failure. Notably, the earlier speculative 50 ms root-only drain (`pids[0] == job.Pid`) would **not** have triggered on `PID 16588 != 12756`.
- **Cleanup integrity:** Existing forced `terminate` (`reqId: 62`) and post-terminate `verify` (`reqId: 63`) succeeded within `1.87 ms` (`assignedCount: 0`, `remainingPids: []`, `reason: null`), followed by `set-cleanup-cutoff` (`reqId: 64`) and `shutdown` (`reqId: 65`, `exitCode: 0`, `allVerifiedEmpty: true`, `unresolvedCount: 0`, `cleanupProof.cleanupComplete: true`, `unresolvedContainers: 0`).

---

## 2. Verified artifacts and cryptographic hashes

All 5 evidence files under `docs/audit/region-lab-calibration-2026-11-28/lp1-native-observation-1/` passed `node --max-old-space-size=192 calibration/region-lab/timing-feasibility-r2-lp1-native.mjs --verify docs/audit/region-lab-calibration-2026-11-28/lp1-native-observation-1` (`exitCode: 0`, `verified: true`, `totalBytes: 153288`, `nativeExecuted: false`):

| File | Bytes | SHA-256 |
|---|---:|---|
| `manifest.json` | 623 | `ed54f416e7523195ed1379ba4fea4e6ea6d59a5dfe7fa12a6a5254844d76bea3` |
| `phase.json` | 106,733 | `df0d451cd3bd42fe4b7b1c2cb3caee2b49ac58267d8521e766bac1cc82b70162` |
| `capture.json` | 44,680 | `498ef52f30c11bda2ed1a3f7bdf330b29f7ea364e508a85258c3e2b22dd7de5e` |
| `summary.json` | 487 | `ce1b6e9fd6baef004b01d476a7d3de3088ff43e2e005b72054bb40065d98da3d` |
| `execution-started.json` | 765 | `ffc2bd0dbfd7d9f4bf9b46d49f9334fa0d2075db64b3fc17c611dd30cc8975a9` |

Bound identities confirmed unchanged (`0` mismatches across all 49 frozen sources):
- Packet: `calibration/region-lab/lp1-native-observation-1.proposed.json` (`2f82d2b647bc2b304b00d0325c908af1b7a6617cd9c70483789bfb010734428e`)
- 49-source inventory: `aec963b1c87d6c02e6c4e8422b208b2de7ade85d63a4db06d25b5eec08ea07b2`
- Registration: `00a71a00a77309c91b781c4670b2c16606ae2a792390fbb773f3150f86c00b78`
- Consumed owner receipt: `ee3d712378ac27860cc11b6bf801c5939e05ae7b8c5cdd687963f9502bd1fe8b`
- Runtime: `win32` / `x64` / Node `v24.14.1` (`58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f`) / OS `10.0.26300`

---

## 3. Host conditions, sample timeline, and wire trace

- **Started UTC:** `2026-12-03T10:07:15.608Z`
- **Preflight host:** `2930.86 MiB` available RAM (`>= 2048 MiB`), `12` logical CPUs (`>= 4`).
- **During-run host:** `2969.16`–`3081.96 MiB` available RAM (`>= 1536 MiB`), `20/20` samples AC **`Online`**, `0` overlaps, `20/20` monotonic sub-phases.
- **Observer capture integrity:** `150` wire entries, `17,223` captured raw bytes, `0` dropped bytes, `0` uncountable chunks, `fault: null`.
- **Samples 0–18 (`19` samples):** All `valid: true`, `cleanupComplete: true`, `acPower: true`, initial verify affirmative (`assignedCount: 0`, `remainingPids: []`), lifecycle `37.874`–`140.609 ms` (sample 0 cold start `140.609 ms`), cleanup `1.276`–`4.477 ms`.
- **Sample 19 (`sampleIndex: 19`, `scopeId: "stageb-p1-seq-q20"`, `jobId: "job-20"`, `rootPid: 12756`, `availableMiB: 3072.40 MiB`):**

| Seq | Dir | `atMs` | Raw wire summary |
|---:|:---:|---:|---|
| 135 | out | `19878.6257` | `{"reqId":59,"type":"launch","scopeId":"stageb-p1-seq-q20","profile":"power_status_v2_exact"}` |
| 136 | in | `19881.3270` | `{"reqId":59,"ok":true,"state":"suspended","jobId":"job-20",...,"pid":12756,...}` |
| 137 | out | `19881.4309` | `{"reqId":60,"type":"resume","jobId":"job-20"}` |
| 138 | in | `19881.8846` | `{"reqId":60,"ok":true,"state":"running","jobId":"job-20","pid":12756}` |
| 139 | in | `19917.5129` | `{"type":"job-exited","jobId":"job-20",...,"pid":12756,"exitCode":0,"stdout":"Online\n","stderr":"","outputBytes":7,"outputBudgetExceeded":false}` |
| 140 | out | `19918.6565` | `{"reqId":61,"type":"verify","jobId":"job-20"}` |
| 141 | in | `19918.9039` | `{"reqId":61,"ok":true,"jobId":"job-20","exited":false,"verified":true,"descendantsChecked":true,"rootExited":true,"assignedCount":1,"remainingPids":[16588],"reason":"OWNED_TREE_REMAINS"}` |
| 142 | out | `19919.1653` | `{"reqId":62,"type":"terminate","jobId":"job-20"}` |
| 143 | in | `19920.3964` | `{"reqId":62,"ok":true,"jobId":"job-20","terminated":true,"inBudget":true}` |
| 144 | out | `19920.4999` | `{"reqId":63,"type":"verify","jobId":"job-20"}` |
| 145 | in | `19920.7741` | `{"reqId":63,"ok":true,"jobId":"job-20","exited":true,"verified":true,"descendantsChecked":true,"rootExited":true,"assignedCount":0,"remainingPids":[],"reason":null}` |
| 146–149 | out/in | `19925.69–19929.58` | `set-cleanup-cutoff` (`reqId: 64`, `cutoffBoundByParent: true`) + `shutdown` (`reqId: 65`, `allVerifiedEmpty: true`, `unresolvedCount: 0`, broker exit `0`) |

---

## 4. Confirmed facts vs mechanistic hypothesis for `PID 16588`

- **Confirmed directly from verified wire evidence:**
  1. The helper process (`pid: 12756`) completed its AC query (`Online\n`, `exitCode: 0`) and exited (`rootExited: true`).
  2. `1.39 ms` later, `QueryInformationJobObject(JobObjectBasicProcessIdList)` on `job-20` returned `assignedCount: 1`, `remainingPids: [16588]`, where `16588 !== 12756` (and `16588` was not any prior sample's `rootPid`).
  3. `timing-r2-win32-power-status.cs` performs only `GetSystemPowerStatus` + stdout write and contains **zero** child-process creation APIs.
  4. Forced `TerminateJobObject` cleared `PID 16588` within `1.87 ms` (`assignedCount: 0`, `remainingPids: []`, `unresolvedContainers: 0`).
- **Leading mechanistic hypothesis (not directly named on frozen wire, because Broker V4 omits process image names for `remainingPids`):**
  - `timing-r2-win32-power-status.exe` is compiled with `/target:exe` (`IMAGE_SUBSYSTEM_WINDOWS_CUI`, Console Subsystem), and `timing-r2-win32-job-broker-v4.cs:1414–1430` spawns it with `CREATE_SUSPENDED | CREATE_NO_WINDOW | EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT`.
  - On Windows 10/11, spawning a Console Subsystem (`CUI`) executable with `CREATE_NO_WINDOW` still allocates a hidden console session hosted by **`conhost.exe`** attached inside the child's Job Object. When the root CUI process exits, Windows tears down `conhost.exe` asynchronously; in most queries `conhost.exe` exits before `HandleVerify`, but occasionally it is still winding down `~1–2 ms` after `job-exited`, causing `QueryInformationJobObject` to report `remainingPids: [<conhost pid>]` -> `OWNED_TREE_REMAINS` -> forced termination -> `SAMPLE_INVALID:OWNED_QUERY_TERMINATED`.
  - Because the frozen Broker V4 wire protocol reports only the integer PID (`16588`) and not the executable image name, other Windows/CLR/security-agent job-inherited helper processes are not ruled out with 100% direct observation — though `conhost.exe` from `CREATE_NO_WINDOW` + `/target:exe` is the textbook Win32 mechanism matching zero-child CUI binaries.

---

## 5. Recommended next step under `S8-M1` (source-only design/scoping — NOT yet implemented)

Do **not** relax `OWNED_QUERY_TERMINATED`, weaken forced-cleanup validity rules, or add a blind non-root wait/ignore rule. Instead, prepare a reviewed **source-only Stage B V8 correction proposal** (new versioned artifacts; preserving all V7/LP1 frozen sources, binaries, receipts, and evidence) combining two surgical, gate-preserving improvements:

1. **Eliminate hidden console-host (`conhost.exe`) creation for the headless power-status helper:**
   - Compile versioned power-status helper V2 with `/target:winexe` (non-console Windows subsystem, while still writing explicitly to redirected `STARTF_USESTDHANDLES` stdout/stderr streams), AND evaluate `DETACHED_PROCESS` vs `CREATE_NO_WINDOW` in versioned Broker V5 for headless redirected launches (carefully checking Phase 3 fixture and Stage C Node.js compatibility before choosing flags).
2. **Add bounded process-image provenance on non-empty `verify` replies in versioned Broker V5:**
   - When `remainingPids` is non-empty, perform read-only `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION)` + `QueryFullProcessImageNameW` (bounded, best-effort, never altering proof/termination verdicts) plus `win32Error` on query failure, so any future non-empty job snapshot directly records the remaining process image name on the wire.

Next action: owner authorization for **source-only Stage B V8 correction design + implementation** (keeping all existing gates, deadlines, cadence, RAM/CPU/AC bounds, and `OWNED_QUERY_TERMINATED` strictness unchanged), followed by independent review and a fresh separately authorized native validation run (`S8-M2` remains WAITING until `S8-M1` correction & packet review complete).
