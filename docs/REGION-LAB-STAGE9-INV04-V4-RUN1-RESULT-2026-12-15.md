# Stage 9 INV-04 V4 Run 1 Result Audit (2026-12-15)

**Status:** `FAILED_NATIVE_900S_PER_LAUNCH_CAP` (`attemptConsumed: true`, `buildsPassed: false`, `imagesProduced: false`)
**Author:** Antigravity (solo; read-only evidence audit)

> [!WARNING]
> - Attempt `1/1` for `INV-04 V4` (`eccb82559fd0c54a7c5c49215666f17173285b3e30d9a8cc35c3ec35dcffcd6e`) is **CONSUMED** and preserved untouched. Do **not** rerun, modify, or delete `docs/audit/s9-m7-inv04-v4-20261215/`.
> - `INV-05 V4` remains **BLOCKED** and **INACTIVE**.
> - **Stage 8:** COMPLETE · **Stage 9:** INCOMPLETE · **`productionCalibrated: false`**.

---

## 1. Exact Root Cause (100% Proven from Source)

1. **Primary failure (`Run-Release.ps1:41` vs. frozen `OwnedHostTree.cs:256`):**
   - The frozen qualified native DLL `calibration/region-lab/native/inv03-owned-host-tree-v5.dll` (`5c7402ea...`, compiled from `OwnedHostTree.cs:256`) enforces a strict per-process Job watchdog upper bound of **15 minutes (`900,000 ms`)**:
     ```csharp
     if (durationMs < 1 || durationMs > 900000 || ...) throw new ArgumentException("Invalid owned launch");
     ```
   - `Run-Release.ps1:41` launched a single `INV-04` parent Node process with `-PhaseMs $p.wallMs` (`1,080,000 ms` = 18 minutes), causing `CreateSuspended` to reject `durationMs ≈ 1,080,000 > 900,000` with `ArgumentException("Invalid owned launch")`.
   - Offline tests (`release-lifecycle.ps1`) missed this because the fake `HostTreeFactory` did not enforce the real DLL's `durationMs <= 900,000` bound.
   - *(Note: `INV-05`'s `wallMs` is `840,000 ms` (14 min) `<= 900,000 ms`, so only `INV-04` exceeded the per-launch cap.)*
2. **Secondary defect observed in the prior pre-consumption attempt (`Run-Release.ps1:5`):**
   - `[IO.Path]::GetFullPath($Packet)` resolves relative paths against `.NET`'s `[Environment]::CurrentDirectory` (`C:\WINDOWS\system32`) rather than `$repository`, causing relative `-Packet` paths to fail before `--consume`.

---

## 2. What Passed on the Live Host

- Packet verification (`eccb8255...`, `1,231` source / `14` control pins) and active receipt (`229b4f73...`) verified cleanly.
- Host preflight passed (`inv04-host-result.json`): `2,241 MiB` free RAM (`>= 2,048`), `12` CPUs (`>= 4`), AC `Online`, Docker Desktop Linux engine running.
- Frozen native DLL (`5c7402ea...`) verified hash and loaded cleanly.
- Clean teardown: `cleanupErrors: []`, `hostDescendantsVerifiedEmpty: true`, zero containers or images created.
- `verify-build.cjs` fails closed (`exit 1`, `ENOENT` on missing `build-result.json`).

---

## 3. Preserved Evidence

- Artifact inventory (`5` files hashed, SHA-256 `6375e9d6396890c918fa85d848dfb5fc60d696aa6d5b9d8c33ad80d5d496419a`): `docs/audit/s9-m7-inv04-v4-run1-result-20261215/artifact-inventory.json`
- Result verification: `docs/audit/s9-m7-inv04-v4-run1-result-20261215/result-verification.json`
- Preserved V4 directory: `docs/audit/s9-m7-inv04-v4-20261215/`

---

## 4. Recommended Zero-Native-Rebuild Fix (`INV-04 V5`)

Without rebuilding the frozen DLL (`5c7402ea...`), altering application image build contexts (`e42a2485...`), or changing the 18-minute total budget / safety rules:
1. Split `INV-04` inside `Run-Release.ps1` + `build-release.cjs` into **4 bounded serial `OwnedTree` phases** (`--init` snapshot `<= 60 s`, `--step api <= 540 s`, `--step web <= 540 s`, `--step proxy <= 240 s` + finalize) all capped by `min(phaseCapMs, remaining($deadline))` against the **unchanged single 18-minute (`1,080,000 ms`) `$deadline`** — mathematically guaranteeing every `CreateSuspended` call has `durationMs <= 540,000 <= 900,000` while giving each build its own verified Job Object teardown (`verify-build.cjs` already verifies every record in `host.records`).
2. Fix `Run-Release.ps1:5` to resolve relative `-Packet` paths against `$repository`.
3. Add a regression in `release-lifecycle.ps1` whose fake `HostTreeFactory` enforces `OwnedHostTree.cs:256`'s exact `1 <= durationMs <= 900000` bound (proving the original single-1080s launch fails and the 4-phase serial launch passes!).
4. Run all `deploy/stage9` offline tests + faults + syntax + review-only checks and prepare a fresh **inactive `INV-04 V5` packet** (`docs/audit/s9-m7-inv04-v5-20261215/`, `runId: s9-m7-build-20261215-run2`) preserving `INV-04 V4` untouched.
