# Stage 9 INV-04 V5 Run 1 Result Audit (2026-12-15)

**Status:** `FAILED_MID_BUILD_HOST_RAM_GATE` (`attemptConsumed: true`, `buildsPassed: false`, `imagesProduced: false`)
**Author:** Antigravity (solo; read-only evidence audit)

> [!WARNING]
> - Attempt `1/1` for `INV-04 V5` (`b7db81af98fc596f64e3b1345bfbdbddefdce6555718cd338761b08c3f8a9f5b`) is **CONSUMED** and preserved untouched. Do **not** rerun, modify, or delete `docs/audit/s9-m7-inv04-v5-20261215/`.
> - Zero thresholds were altered during this audit. An explicit owner decision is required below before preparing `INV-04 V6`.
> - `INV-05 V4` remains **BLOCKED** and **INACTIVE**. **Stage 8:** COMPLETE · **Stage 9:** INCOMPLETE · **`productionCalibrated: false`**.

---

## 1. What Passed Live on Hardware (Proving V5 Fixes Worked)

1. **Relative `-Packet` path fix:** Worked cleanly.
2. **Bounded 5-phase `OwnedTree` launch fix:**
   - `inv04-init` (`PID 14308`): completed cleanly in `4 s` (`exitCode: 0`, `rootExited: true`, `activeProcesses: 0`, `verified: true`), creating the byte-exact `1,231`-file `source/` snapshot.
   - `inv04-api` (`PID 2656`): verified image tag absent (`absence-api.log`), started `docker build` cleanly on `node:22-bookworm-slim`, transferred `1.50 MB` build context, hit cached `WORKDIR`/`pnpm@10.34.7`, and started `RUN pnpm install --frozen-lockfile` (`+842` packages).
3. **Clean emergency teardown:** When the 5-second monitor tripped, `OwnedTree` terminated `inv04-api` (`exitCode: 125`, `outcome: terminated-or-failure-cleanup`, `rootExited: true`, `activeProcesses: 0`, `verified: true`), leaving `cleanupErrors: []` and `hostDescendantsVerifiedEmpty: true`.
4. **Strict verifier fail-closed:** `verify-build.cjs` exited `1` (`ENOENT` on missing `build-result.json`).

---

## 2. Exact Empirical Hardware Finding (`8 GiB` Laptop + WSL 2 `vmmemWSL`)

| Timestamp (UTC) | Phase | Free Windows RAM | AC |
| --- | --- | ---: | --- |
| `08:47:48.037Z` | Preflight | **2,956 MiB** (`12` CPUs) | `Online` |
| `08:47:48.468Z` | `inv04-init` start | **2,899 MiB** | `Online` |
| `08:47:53.703Z` | `inv04-api` start | **2,845 MiB** | `Online` |
| `08:47:59.065Z` | `5.3 s` into `pnpm install` (`268/842` pkgs) | **1,934 MiB** (**`-911 MiB`**; `114 MiB` below `2,048`) | `Online` |

**Physical cause:** On an 8 GiB Windows 11 laptop, Windows + idle Docker Desktop/WSL 2 leave `~2.9–3.0 GiB` free. Once `docker build` runs `pnpm install` (`842` packages), `nest build`, and later `next build`, WSL 2's `vmmemWSL` legitimately grows by `~900–1,500 MiB` (Linux page cache + Node/BuildKit working set), pushing Windows `FreePhysicalMemory` below `2,048 MiB` within 5 seconds even with Codex/Antigravity closed.

*(Unlike Stage 8 / `INV-01` sub-millisecond timing campaigns, `INV-04` is a deterministic container-image build verified by source snapshot hashes + immutable `sha256` image IDs, and `INV-05` runs 5 live containers + Chrome inside WSL 2.)*

---

## 3. Preserved Evidence

- Artifact inventory (`11` top/run log files + `1,231` snapshot files, SHA-256 `80a0bab8e0031e8818f8cf6e5197d215a52e18314a54bd0dbd48f837c1fc1179`): `docs/audit/s9-m7-inv04-v5-run1-result-20261215/artifact-inventory.json`
- Result verification: `docs/audit/s9-m7-inv04-v5-run1-result-20261215/result-verification.json`
- Preserved V5 directory: `docs/audit/s9-m7-inv04-v5-20261215/`

---

## 4. Explicit Owner Decision Required Before Preparing `INV-04 V6`

- **Decision Option 1 (Recommended — separate preflight vs. mid-run OOM-safety floor ONLY for M7 Docker builds & rehearsal, leaving Stage 8 / `INV-01`–`INV-03` & container limits untouched):**
  - Keep **preflight** `availableMiB >= 2,048` (`>= 4` CPUs, AC `Online`) unchanged before consuming `INV-04` / `INV-05`.
  - Add an explicit registered **`midRunMinAvailableMiB: 512`** (or `768`) OOM-safety floor for `INV-04`/`INV-05` 5-second sampling (keeping AC `Online`, `18 min`/`14 min` wall limits, `120 s` cleanup, `256 MiB`/`0` swap/`32` PIDs on `region-worker` & `region-operations`, zero retry, and all Stage 8/`INV-01`–`INV-03` thresholds unchanged) in `contracts.cjs`, `Run-Release.ps1`, and `verify-build.cjs`.
- **Decision Option 2 (Keep `2,048 MiB` continuous mid-build gate unchanged):**
  - Requires owner to free additional host RAM before running (e.g., reboot + cap WSL 2 memory in `%USERPROFILE%\.wslconfig` to `1536MB`–`2048MB`) and accept higher risk of `vmmemWSL` still dipping below `2,048 MiB` during `next build` or `INV-05`.
