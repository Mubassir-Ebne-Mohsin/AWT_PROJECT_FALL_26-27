# V6 owned host: source candidate only

Additive candidate in `StressForge.RegionPilot.HostV6`; frozen V5 is not modified or replaced. This is pilot tooling, not a change to the production simulator or Stage 8/9 acceptance.

`OwnedHostTreeV6.cs` is uncompiled C# source. `contract.mjs` defines the proposed fixed policy; `host-model.mjs` is a fake-interface oracle, not a native binding; `source-check.mjs` checks source structure, not C# syntax or Windows behavior. Run only the offline suite with `node --test host.test.mjs`.

## Proposed native contract

- x64 Windows ABI; private constructor, one owned Job per outer Node driver.
- Fixed Job committed-memory cap 256 MiB; per-process committed-memory cap 256 MiB within that aggregate; two active processes (driver plus one worker). Exact flag readback `0x2308`: kill-on-close, Job memory, process memory and active-process limit. No breakaway or post-create assignment fallback.
- Install and read back limits before atomic Job-list suspended process creation; check membership before returning, and recheck membership/limits before explicit resume.
- Absolute, hash-pinned `node.exe`, quoted argument vector, explicit four-name environment (`SystemRoot`, `WINDIR`, `TEMP`, `TMP`), owned temporary directory and exclusive stdout/stderr files. Outer driver can create its worker with internal Node pipes; that integration is not wired here.
- Work deadline at most 300000 ms; cleanup at most 30000 ms. Monotonic callback rechecks early wakeups. A managed timer is not an OS-enforced wall-time guarantee if its controller stalls.
- Verified close requires root exit, active-process count zero and empty PID list. Query, termination, wait or close failures remain failures. Emergency/finalizer close requests termination and never proves cleanup.

Windows Job memory limits constrain **committed memory**, not resident physical memory (RSS). Keep host-RAM, RSS, monitor-gap, AC, artifact, V8-heap and numerical gates unchanged. This policy does not prove that the driver and worker fit in 256 MiB. No fit, timing, accuracy or native-qualification claim is made.

## Evidence and next boundary

`baseline.json` pins 212 existing source/evidence files; `build-plan.json` pins candidate source, compiler and references. All authorization booleans are false. No binary, build launcher or active execution receipt is supplied. The output directory is deliberately unbound: bind a fresh unique directory and review the exact build-only plan before separately requesting build authorization.

After a separately approved build, inspect/pin the resulting DLL without treating compilation as qualification. Native loading and controlled Windows qualification require their own approval. Only then prepare a new engineering runtime adapter and inactive run packet. Existing screen1/screen2 packets remain unchanged and blocked.

See `docs/REGION-LAB-OWNED-HOST-V6-SOURCE-REVIEW.md` and `docs/audit/region-lab-owned-host-v6-source/` for results and remaining qualification cases.
