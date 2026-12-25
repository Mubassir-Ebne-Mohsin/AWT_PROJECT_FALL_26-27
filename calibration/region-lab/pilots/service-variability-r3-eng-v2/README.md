# Service-variability pilot R3-v2 — concrete Win32 runtime adapter (`screen2`)

Status: **SOURCE-ONLY & OFFLINE-VERIFIED; `screen2` packet INACTIVE / NOT authorized for execution.**

Preserves frozen `screen1` (`../service-variability-r3-eng/`), R1, R2, Stage 8/9, legacy code/tests, and `STRESSFORGE_UPGRADE_ANALYSIS.md` byte-for-byte untouched (**190 protected files** + 2 frozen Win32 `.exe` helpers + 2 frozen Win32 `.cs` sources).

## Modules

- `baseline.json` — 190 protected files + hashes of frozen Broker v5 (`4f472660...`) / Power-Status v2 (`78a85817...`) `.exe` and `.cs` sources.
- `broker-v5-adapter.mjs` — concrete injectable client speaking the frozen Broker v5 JSON-lines RPC protocol (`protocolVersion === 6`, `brokerVersion === 5`, `--mode=power-status-v2`, 4096-byte control cap, `Online`/`Offline`/`Unknown`, `remainingProcessImages`/`win32Error`).
- `worker-protocol.mjs` — concrete stdio JSON-lines codec & `runWorkerSession(...)` with monotonic `hrtime.bigint()` handshake (`rttNs <= 50 ms`), bounded streaming row ingestion, crash/stall/early-EOF handling, and cleanup verification.
- `monitor-sampler.mjs` — concrete injectable `500 ms` phased monitor sampler (`prelaunch` → `handshake` → `running` → `persisting` → `cleanup` → `complete`).
- `runtime-adapter.mjs` — wires Broker v5 + worker protocol + `500 ms` phased monitor + persistence into unchanged `service-variability-r3-eng/driver.mjs`.
- `v2.test.mjs` — offline fake-transport/slow-I/O regressions + 12 baseline-gated in-memory deliberate faults.

## Honest OS Containment Boundary

Frozen `timing-r2-win32-job-broker-v5.exe` (`timing-r2-win32-job-broker-v5.cs:602-608`) strictly supports ONLY `--mode=power-status-v2` and `--mode=controlled-self-test-v2`; it does **not** launch arbitrary `node.exe` workers. Therefore:
- **OS-enforced Win32 Job Object containment** covers the pinned `power-status-v2.exe` AC-power helper.
- **The `node.exe` fixture worker** relies on Node V8 `--max-old-space-size=192` + parent PID/descendant tracking unless separately wrapped in an existing frozen Job host (`inv03-owned-host-tree-v5.dll`) or an explicit Broker extension approved by the owner.

## Offline test command

```powershell
node --max-old-space-size=768 --test --test-reporter=tap --test-concurrency=1 calibration/region-lab/pilots/service-variability-r3-eng-v2/v2.test.mjs
```
