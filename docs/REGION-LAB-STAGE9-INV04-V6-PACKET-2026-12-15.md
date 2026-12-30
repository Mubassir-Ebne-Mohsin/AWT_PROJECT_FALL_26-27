# Stage 9 INV-04 V6 Option-1 Mid-Run OOM-Safety Floor Packet (2026-12-15)

**Status:** `INACTIVE_ACCEPTED_FOR_SEPARATE_EXECUTION_AUTHORIZATION`
**Author:** Antigravity (solo; owner-approved Option 1, source-only)

> [!IMPORTANT]
> - `executionAuthorized: false` · `readyForExecution: true` · `productionCalibrated: false`
> - `approval.active.json`, `invocation-consumed.json`, and run directory are **ABSENT** (`attemptsAuthorized: 0`).
> - Zero native rebuild (`5c7402ea...` unchanged), zero application build-context edits (`imageSourceHash` `e42a2485...` byte-identical to V4/V5), zero Stage 8 / `INV-01`–`INV-03` threshold changes, zero Docker/builds/commits/pushes.
> - `INV-04 V4` (`eccb8255...`), `INV-04 V5` (`b7db81af...`), and `INV-05 V4` (`08642be8...`, still BLOCKED/INACTIVE) preserved untouched.

---

## 1. Owner-Approved Option 1 Contract Change (M7 Docker Builds & Rehearsal Only)

- **Preflight host gate (UNCHANGED):** `availableMiB >= 2,048`, `cpus >= 4`, `ac === 'Online'`, checked both before attempt consumption (`Run-Release.ps1:20`) and on `resourceSamples[0]` in `verify-build.cjs:verifyHost`.
- **Mid-run OOM-safety floor (NEW explicit registered field `midRunMinAvailableMiB: 512`):** Checked every 5 seconds during `INV-04`/`INV-05` (`Run-Release.ps1:55`) and on all `resourceSamples` in `verify-build.cjs:verifyHost` (which also backs `rehearsal-plan.cjs:finalizeRehearsal`), keeping AC `Online`, `18 min`/`14 min` wall limits, `120 s` cleanup, `256 MiB`/`0` swap/`32` PIDs container caps, and zero retry unchanged.

---

## 2. Exact V6 Identities & Offline Verification

| Artifact | Path | SHA-256 |
| --- | --- | --- |
| **INV-04 V6 Packet** | `docs/audit/s9-m7-inv04-v6-20261215/release-packet.proposed.json` (`1,231` source, `14` control pins) | `f82010c97261e6e11c2c4388ab3859ace5cf3e31631f8e45141fd1812cb56037` |
| Inactive Receipt | `docs/audit/s9-m7-inv04-v6-20261215/approval.inactive.json` (`attemptsAuthorized: 0`) | `1bd100b7b23d7a70ed2af72e0c6ce41b7f9d7197356b4892e60d4db94def0518` |
| Application Image-Context Manifest | `imageSourceHash(sourcePins)` (byte-identical to V4/V5) | `e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81` |
| Frozen Qualified Native DLL | `calibration/region-lab/native/inv03-owned-host-tree-v5.dll` | `5c7402ea32472d310f7dc0f9f6448d397ecc40b35d139f1e2015f65d5c895e20` |

- `24/24` CommonJS syntax checks: **PASS**.
- `99/99` `deploy/stage9` unit & fake-native PS5 lifecycle tests: **PASS** (including preflight `2047` rejection, mid-run `511` rejection, mid-run `1400` acceptance with `>= 2048` preflight, and `midRunMinAvailableMiB` mutation rejection).
- `7/7` adapter source faults & `6/6` readiness source faults detected (`sourceMutated: false`).
- `registry.cjs --verify`: **PASS** (`f82010c9...`).
- `Run-Release.ps1` review-only from `C:\WINDOWS\system32` with relative `-Packet`: **PASS**.
- `registry.cjs --check-approval` without `approval.active.json`: **FAILS CLOSED** (`exit 1`).

---

## 3. Next Step

Obtain separate explicit owner authorization for `INV-04 V6` (`f82010c9...`, run `s9-m7-build-20261215-run1` under `docs/audit/s9-m7-inv04-v6-20261215/`), activate ONLY its receipt, and hand off the standalone PowerShell command.
