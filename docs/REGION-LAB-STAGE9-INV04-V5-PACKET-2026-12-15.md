# Stage 9 INV-04 V5 Bounded Multi-Phase Release Packet (2026-12-15)

**Status:** `INACTIVE_ACCEPTED_FOR_SEPARATE_EXECUTION_AUTHORIZATION`
**Author:** Antigravity (solo; source-only)

> [!IMPORTANT]
> - `executionAuthorized: false` · `readyForExecution: true` · `productionCalibrated: false`
> - `approval.active.json`, `invocation-consumed.json`, and run directory are **ABSENT** (`attemptsAuthorized: 0`).
> - Zero native rebuild (`calibration/region-lab/native/inv03-owned-host-tree-v5.dll` `5c7402ea...` unchanged), zero application build-context edits (`imageSourceHash` `e42a2485...` byte-identical to V4), zero Docker/builds/commits/pushes.
> - `INV-04 V4` (`eccb8255...`) and `INV-05 V4` (`08642be8...`, still BLOCKED/INACTIVE) preserved untouched.

---

## 1. Fixes Applied (Zero Native Rebuild)

1. **`deploy/stage9/build-release.cjs`:** Added `--init`, `--step <api|web|proxy>` (enforcing strict serial order `api -> web -> proxy`, `stepTimeoutMs <= 720,000 <= 900,000`), and `--finalize` (emitting identical `image-manifest.json` and `build-result.json` verified by `verify-build.cjs`), preserving `executeBuild` for unit tests.
2. **`deploy/stage9/Run-Release.ps1`:**
   - Added `Get-BoundedPhaseMs` computing `min(CapMs, min(900000, remaining($deadline)))` against the unchanged single 18-minute (`1,080,000 ms`) `$deadline`.
   - Split `INV-04` into 5 bounded serial `OwnedTree` phases (`init <= 120 s`, `api <= 720 s`, `web <= 720 s`, `proxy <= 240 s`, `finalize <= 60 s`) — mathematically guaranteeing every `OwnedTree.CreateSuspended` call satisfies frozen `OwnedHostTree.cs:256`'s `1 <= durationMs <= 900,000` bound while verifying zero surviving descendants after every step (`verify-build.cjs` verifies all `host.records`).
   - Fixed line 5 relative `-Packet` path resolution to anchor against `$repository` instead of `.NET`'s `[Environment]::CurrentDirectory` (`C:\WINDOWS\system32`).
3. **`deploy/stage9/release-lifecycle.ps1` & `deploy/stage9/release.test.cjs`:** Hardened the fake `HostTreeFactory` to enforce `1 <= durationMs <= 900,000`, proving a raw `1,080,000 ms` launch throws `"Invalid owned launch"` while all 5 bounded phases pass and stay capped by remaining `$deadline`.

---

## 2. Exact V5 Identities & Offline Verification

| Artifact | Path | SHA-256 |
| --- | --- | --- |
| **INV-04 V5 Packet** | `docs/audit/s9-m7-inv04-v5-20261215/release-packet.proposed.json` (`1,231` source, `14` control pins) | `b7db81af98fc596f64e3b1345bfbdbddefdce6555718cd338761b08c3f8a9f5b` |
| Inactive Receipt | `docs/audit/s9-m7-inv04-v5-20261215/approval.inactive.json` (`attemptsAuthorized: 0`) | `9d72b0cbf8c6f7e3b0e1d28397a68bde4b99069c2202c7b61ee164677991d7a3` |
| Application Image-Context Manifest | `imageSourceHash(sourcePins)` (byte-identical to V4) | `e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81` |
| Frozen Qualified Native DLL | `calibration/region-lab/native/inv03-owned-host-tree-v5.dll` | `5c7402ea32472d310f7dc0f9f6448d397ecc40b35d139f1e2015f65d5c895e20` |

- `24/24` CommonJS syntax checks: **PASS**.
- `96/96` `deploy/stage9` unit & fake-native PS5 lifecycle tests: **PASS**.
- `7/7` adapter source faults & `6/6` readiness source faults detected (`sourceMutated: false`).
- `registry.cjs --verify`: **PASS** (`b7db81af...`).
- `Run-Release.ps1` review-only from `[Environment]::CurrentDirectory = 'C:\WINDOWS\system32'` with relative `-Packet`: **PASS**.
- `registry.cjs --check-approval` without `approval.active.json`: **FAILS CLOSED** (`exit 1`).

---

## 3. Next Step

Obtain separate explicit owner authorization for `INV-04 V5` (`b7db81af...`, run `s9-m7-build-20261215-run1` under `docs/audit/s9-m7-inv04-v5-20261215/`), activate ONLY its receipt, and hand off the standalone PowerShell command.
