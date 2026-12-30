# Stage 9 M7 — INV-04 V6 Run 1 Saved-Evidence Verification (ACCEPTED FOR INV-05 BINDING)

**Date:** 2026-12-15  
**Scope:** Independent read-only saved-evidence review of owner-executed standalone `INV-04 V6` (`s9-m7-build-20261215-run1`)  
**Verdict:** `INV04_BUILDS_ACCEPTED_FOR_INV05_BINDING`  
**Stage 8:** `COMPLETE` (`1baef714...`, unchanged)  
**Stage 9:** `INCOMPLETE` (`productionCalibrated: false`, `stage9Complete: false`)

## 1. Execution Summary

- **Packet:** `docs/audit/s9-m7-inv04-v6-20261215/release-packet.proposed.json`  
  **SHA-256:** `f82010c97261e6e11c2c4388ab3859ace5cf3e31631f8e45141fd1812cb56037`
- **Active Receipt:** `docs/audit/s9-m7-inv04-v6-20261215/approval.active.json`  
  **SHA-256:** `2ff9d7b230c4c160d74ece61e6ff48ac48222fc08166c5b2bf21aa36884d313b`
- **Consumption Marker:** `docs/audit/s9-m7-inv04-v6-20261215/invocation-consumed.json`  
  **SHA-256:** `b4556d8aad5df208b5a1b54f14986dd04f06a506f98cc88eb688130382f373bc` (`consumed: true`, attempt consumed once; no retry)
- **Standalone Outcome:** `INV-04 builds finished; saved image evidence review required before INV-05.`
- **Independent Verifier (`deploy/stage9/verify-build.cjs:verifyBuild`):** `verified: true`
- **Saved Audit Artifacts:**
  - `docs/audit/s9-m7-inv04-v6-run1-result-20261215/result-verification.json`
  - `docs/audit/s9-m7-inv04-v6-run1-result-20261215/artifact-inventory.json` (SHA-256 `f216c2e05c524cb6540e4556435106068e82573f1484ee9940ad35691396223a`, `29` top/run/log files + `1,231` snapshot files)

## 2. Verified Immutable Image Identities

Built serially (`api` -> `web` -> `proxy`) from the exact original 1,231-file snapshot (`sourceManifestSha256: e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81`, `verificationSourceManifestSha256: aa04bca37ea6f093414bfbeafa10366d77a4eb4368107cc567a620e492303fac`, `identityKind: LOCAL_IMAGE_CONFIG_ID`, `releaseScope: ISOLATED_VERIFICATION_ONLY`, `cleanGitCommitRecorded: false`):

| Service | Immutable Image ID | Non-Root User | Pre-Build Absence Log | Inspect Log SHA-256 | Build Log SHA-256 |
|---|---|---|---|---|---|
| `api` | `sha256:f9f27a341adb108ae8f55e61659eb06981f8a4a9f6f7b1bddca2a82b9d217ea8` | `node` | Verified absent (`No such image`) | `3418e9fe8015222b30f504a469969601ccef67baedcb5f58a40b728d8afcc0ca` | `9b7e150b443cc0d19347676e493c1b6d1e7b4580dedf4732f9a883c2bce99894` |
| `web` | `sha256:7250a91f6624f142bde69fd72061fccd30d70e77d02b73a3cd802b20f776971d` | `node` | Verified absent (`No such image`) | `c39a2d0eb002a2fc3fd59e6983e3dca66bfd1587eff17b8a8ccf4cc2bbf497eb` | `433d5964e89a4508a1e700be16bd2408f5b71e60a5cb7c4fd8a07ff7ef0cd43c` |
| `proxy` | `sha256:cd5fe614a58493d97d94a9968c650781ca4b250b560c21bdafa7381038e570f5` | `1000:1000` | Verified absent (`No such image`) | `38e9d5e664aa7990c6a5dc5f70d3d73f8aa95b7d20e0220ade8e83d0103c0f6f` | `5aed3d2e204623e0cd2bb0556cc63bf5a2a34d2d511605807b7d70dfb8987efb` |

- `image-manifest.json` SHA-256: `592b5db9134ff9dad3dc9b906af1555b6a685d8f951ddf16312066a22d170d30`
- `build-result.json` SHA-256: `e28b17c1ea7ad078aa00d4238a4f3feca564ae2ac9a3056b7743932af2ad0e3d` (`buildsPassed: true`)

## 3. Host Containment, Resource Observations & Cleanup Proof

From `docs/audit/s9-m7-inv04-v6-20261215/inv04-host-result.json` (SHA-256 `acdffd1528e654daac5f3387036bd3a0d00959b4cf8334d923cddc7ad175585e`):

- **Native Job-Tree Records (`5/5` passed):** `inv04-init`, `inv04-api`, `inv04-web`, `inv04-proxy`, `inv04-finalize` — every phase returned `exitCode: 0`, `outcome: "completed"`, `rootExited: true`, `activeProcesses: 0`, `verified: true` under frozen qualified native library `calibration/region-lab/native/inv03-owned-host-tree-v5.dll` (`5c7402ea32472d310f7dc0f9f6448d397ecc40b35d139f1e2015f65d5c895e20`).
- **Resource Samples (`16` total, ~74 s wall time):**
  - Preflight: `2,662 MiB` available RAM (`>= 2,048 MiB`), `12` logical CPUs (`>= 4`), AC `Online`.
  - Mid-run: minimum observed `544 MiB` (`>= 512 MiB` registered `midRunMinAvailableMiB` OOM-safety floor), ending at `800 MiB`, AC `Online` throughout.
- **Cleanup:** `failure: null`, `cleanupErrors: []`, `hostDescendantsVerifiedEmpty: true`.
- **Preserved History:** Prior failed attempts `INV-04 V4` (`eccb8255...`) and `INV-04 V5` (`b7db81af...`), plus unbound `INV-05 V4` (`08642be8...`), remain preserved untouched.

## 4. Boundaries & Next Action

- Accepted `INV-04 V6` evidence unblocks binding a fresh **inactive** `INV-05 V5` packet via `deploy/stage9/registry.cjs:bindRehearsal`.
- It does **not** authorize `INV-05` execution, does **not** establish production calibration (`productionCalibrated: false`), and does **not** close Stage 9.
