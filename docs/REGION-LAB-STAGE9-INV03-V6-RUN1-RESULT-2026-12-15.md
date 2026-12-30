# Stage 9 INV-03 V6 Run 1 Result Audit (2026-12-15)

**Status:** `FAILED_DOCKER_DAEMON_NOT_RUNNING` (`attemptConsumed: true`, `backendAndContainmentChecksPassed: false`)
**Author:** Antigravity (solo; read-only evidence audit)

> [!WARNING]
> - Attempt `1/1` for V6 packet `0311c0b0b4c96cf992c1779b9ca2c071edfa9778f73981ceff2be45603f06c51` is **CONSUMED** (`invocation-consumed.json` preserved). Do **not** rerun, delete, or overwrite `docs/audit/s9-m6-inv03-v6-20261213/s9-m6-backend-containment-run1/`.
> - **M4-G2 and M6 remain OPEN; Stage 9 remains INCOMPLETE; `productionCalibrated: false`.**

---

## 1. Exact Root Cause (Zero Code Defects)

The first owned Docker inventory command (`docker container ls --all --format {{.Names}}`, `Run-M6BackendAndContainment.ps1:151`) exited with code `1` because **Docker Desktop was not started**:

```text
failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine; check if the path is correct and if the daemon is running: open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified.
```

---

## 2. What Passed on the Live Host Before the Daemon Stop

1. **V6 protocol integrity:** `472/472` source/native pins and `4/4` frozen baselines verified (`0311c0b0...`).
2. **Owner receipt & attempt accounting:** `approval.active.json` (`63d5d850...`) verified and consumed cleanly (`invocation-consumed.json`).
3. **Host preflight:** AC `Online`, RAM `>= 2,048 MiB`, CPUs `>= 4`, isolated ports `5562` and `6396` free.
4. **Live frozen native library execution (`calibration/region-lab/native/inv03-owned-host-tree-v5.dll`, `5c7402ea...`):** Loaded cleanly via rooted path, spawned `docker.exe` (`PID 3792`) inside an atomic Windows Job Object, captured stderr (`docker-1.err.log`, `224` bytes), joined root + descendants (`rootExited: true`, `activeProcesses: 0`, `verified: true`), and closed cleanly.
5. **Clean teardown (`teardown.json` + `host-tree-proof.json`):** `cleanupErrors: []`, `remainingOwnedContainers: 0`, `unresolvedCreateIntents: []`, `hostDescendantsVerifiedEmpty: true`, `ownershipReconciled: true`, `port5562Free: true`, `port6396Free: true`.
6. **Strict verifier fail-closed check:** `verify-m6-protocol.mjs --verify-run` exited with code `1` as required for an incomplete run.

---

## 3. Preserved Evidence & Audit Artifacts

- Artifact inventory (`7` files hashed, SHA-256 `1165e1b6e709d678de9557f4e90b09b8d40c0a67e5d92924410227baa47f4316`): `docs/audit/s9-m6-inv03-v6-run1-result-20261215/artifact-inventory.json`
- Result verification: `docs/audit/s9-m6-inv03-v6-run1-result-20261215/result-verification.json`
- Preserved run1 directory: `docs/audit/s9-m6-inv03-v6-20261213/s9-m6-backend-containment-run1/`

---

## 4. Next Step

Prepare a fresh additive **inactive V7 packet** (`docs/audit/s9-m6-inv03-v7-20261215/`, `runId: s9-m6-backend-containment-run2`), reusing the exact same already-frozen and 8/8-qualified native binary `calibration/region-lab/native/inv03-owned-host-tree-v5.dll` (`5c7402ea...`, zero native rebuild), while preserving V6 and `run1` byte-for-byte untouched. Before activating and executing V7, ensure **Docker Desktop (Linux engine)** is started and running.
