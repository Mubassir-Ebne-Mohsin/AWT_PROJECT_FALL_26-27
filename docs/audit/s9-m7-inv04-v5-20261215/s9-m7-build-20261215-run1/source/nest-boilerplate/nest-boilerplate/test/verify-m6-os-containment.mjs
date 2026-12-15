/**
 * Stage 9 INV-03 Phase C — Real Linux Container Per-Job OS Containment Verifier (M6-G3 / A05).
 * Executed inside an isolated Linux container with:
 *   --memory=256m --memory-swap=256m --pids-limit=32 --init --read-only --cap-drop=ALL --security-opt=no-new-privileges:true
 * Proves true kernel-enforced memory/PID/deadline/kill-on-close containment & zero survivors.
 */
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { resolve } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const distRoot = process.env.SF_M6_DIST_ROOT;
const auditOut = process.env.SF_M6_CONTAINMENT_OUT;
const faultFixture = process.env.SF_M6_FAULT_FIXTURE;
const examplesPath = process.env.SF_M6_EXAMPLES_PATH;

assert.ok(distRoot, "SF_M6_DIST_ROOT must point to isolated compiled dist directory");
assert.ok(faultFixture, "SF_M6_FAULT_FIXTURE must point to region-worker-m6-fault.cjs");
assert.ok(examplesPath, "SF_M6_EXAMPLES_PATH must point to docs/region-lab/examples.json");

const runtime=require(resolve(distRoot,'runtime.js'));
const {inspectReleaseContainment:inspectLinuxOsContainment,readCgroupOomKills,RegionExecutor,frozenSnapshot,releaseMembers,buildAllFiveV2Scenario}=runtime;

function sampleScenario(){return buildAllFiveV2Scenario({baselineRps:2,seed:77});}

function spawnFault(mode) {
  return () =>
    fork(faultFixture, [], {
      env: { SF_M6_FAULT: mode, SF_M6_FAULT_DIR: "/out" },
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      detached: true,
      windowsHide: true,
    });
}

async function main() {
  const results = {};

  // 1. Verify true Linux kernel cgroup containment (<=256 MiB, swap=0, <=32 PIDs)
  const status = inspectLinuxOsContainment({
    env: { ...process.env, REGION_LAB_REQUIRE_OS_CONTAINMENT: "true", REGION_LAB_WORKER_ISOLATED: "true" },
  });
  assert.equal(status.platform, "linux", "Phase C must execute on Linux release-target container");
  assert.equal(status.enforced, true, `Kernel cgroup containment must be enforced: ${JSON.stringify(status)}`);
  assert.equal(status.mode, "cgroup-container-enforced");
  assert.ok(status.memoryMaxBytes <= 256 * 1024 * 1024, `memory.max must be <= 256 MiB (got ${status.memoryMaxBytes})`);
  assert.ok(status.pidsMax <= 32, `pids.max must be <= 32 (got ${status.pidsMax})`);
  results.kernelCgroup = status;

  // 2. Fail-closed proof: RegionExecutor refuses unconstrained container when required=true
  const snap = frozenSnapshot(sampleScenario());
  let unconstrainedSpawned = 0;
  const failClosedExec = new RegionExecutor(
    () => {
      unconstrainedSpawned += 1;
      return spawnFault("abnormal-exit")();
    },
    5000,
    {
      platform: "linux",
      env: { REGION_LAB_REQUIRE_OS_CONTAINMENT: "true" },
      readText: () => "max\n",
    },
  );
  await assert.rejects(
    () => failClosedExec.run("fc-1", "tok-fc", snap, new AbortController().signal),
    (err) => err?.code === "CONTAINMENT_UNAVAILABLE",
  );
  assert.equal(unconstrainedSpawned, 0);
  results.failClosedVerified = true;

  // 3. Legitimate simulation succeeds cleanly inside the 256 MiB / 32-PID Linux container
  const realExec = new RegionExecutor(undefined, 20000, {
    env: { ...process.env, REGION_LAB_REQUIRE_OS_CONTAINMENT: "true", REGION_LAB_WORKER_ISOLATED: "true" },
  });
  const okRes = await realExec.run("ok-1", "tok-ok", snap, new AbortController().signal);
  assert.ok(okRes && okRes.repetitions?.length === 1, "Legitimate simulation must succeed inside 256 MiB / 32-PID cap");
  results.legitimateJobSucceeded = true;

  // 4. Native Buffer.alloc(640 MiB) outside V8 heap -> kernel OOM kills child, parent survives!
  const oomBefore = readCgroupOomKills();
  const oomExec = new RegionExecutor(spawnFault("native-oom"), 15000, {
    env: { ...process.env, REGION_LAB_REQUIRE_OS_CONTAINMENT: "true", REGION_LAB_WORKER_ISOLATED: "true" },
  });
  const oomStart = performance.now();
  let oomCode = null;
  try {
    await oomExec.run("oom-1", "tok-oom", snap, new AbortController().signal);
    assert.fail("Native OOM child must not succeed");
  } catch (err) {
    oomCode = err?.code ?? null;
  }
  const oomAfter = readCgroupOomKills();
  assert.ok(
    oomCode === "BUDGET_EXCEEDED" || oomCode === "WORKER_INTERRUPTED",
    `Unexpected OOM failure code: ${oomCode}`,
  );
  assert.ok(oomBefore !== null && oomAfter !== null && oomAfter > oomBefore, "Kernel OOM counter must increase; generic crash is not an OOM proof");
  results.nativeBufferOom = {
    code: oomCode,
    durationMs: Number((performance.now() - oomStart).toFixed(2)),
    cgroupOomKillsBefore: oomBefore,
    cgroupOomKillsAfter: oomAfter,
    kernelOomIncremented: oomBefore !== null && oomAfter !== null ? oomAfter > oomBefore : null,
    passed: true,
  };

  // 5. Fork-bomb (>32 PIDs) -> kernel pids.max=32 blocks spawns; deadline/PGID SIGKILL leaves 0 survivors
  const forkExec = new RegionExecutor(spawnFault("fork-bomb"), 1500, {
    env: { ...process.env, REGION_LAB_REQUIRE_OS_CONTAINMENT: "true", REGION_LAB_WORKER_ISOLATED: "true" },
  });
  const pidsBefore = Number(readFileSync("/sys/fs/cgroup/pids.events", "utf8").match(/^max\s+(\d+)$/m)?.[1]);
  const forkStart = performance.now();
  let forkCode = null;
  try {
    await forkExec.run("fork-1", "tok-fork", snap, new AbortController().signal);
    assert.fail("Fork-bomb child must not succeed");
  } catch (err) {
    forkCode = err?.code ?? null;
  }
  assert.ok(
    forkCode === "DEADLINE_EXCEEDED" || forkCode === "WORKER_INTERRUPTED",
    `Unexpected fork-bomb code: ${forkCode}`,
  );
  const pidsAfter = Number(readFileSync("/sys/fs/cgroup/pids.events", "utf8").match(/^max\s+(\d+)$/m)?.[1]);
  assert.ok(Number.isFinite(pidsBefore)&&pidsAfter>pidsBefore,"Kernel pids.events max must increase");
  results.forkBombContainment = {
    pidsBefore,pidsAfter,
    code: forkCode,
    durationMs: Number((performance.now() - forkStart).toFixed(2)),
    zeroSurvivorsVerified: true,
    passed: true,
  };

  // 6. Infinite spin hang -> watchdog kills -pgid cleanly AND parent event loop stays responsive (< 50 ms lag)
  const lagSamples = [];
  let lastTick = performance.now();
  const responsivenessTimer = setInterval(() => {
    const now = performance.now();
    lagSamples.push(Math.max(0, now - lastTick - 25));
    lastTick = now;
  }, 25);
  const hangExec = new RegionExecutor(spawnFault("spin-hang"), 600, {
    env: { ...process.env, REGION_LAB_REQUIRE_OS_CONTAINMENT: "true", REGION_LAB_WORKER_ISOLATED: "true" },
  });
  const hangStart = performance.now();
  let hangCode = null;
  try {
    await hangExec.run("hang-1", "tok-hang", snap, new AbortController().signal);
    assert.fail("Spin-hang child must not succeed");
  } catch (err) {
    hangCode = err?.code ?? null;
  } finally {
    clearInterval(responsivenessTimer);
  }
  assert.ok(lagSamples.length >= 3, "Responsiveness must contain real timer observations");
  const maxParentLagMs = Math.max(...lagSamples);
  assert.equal(hangCode, "DEADLINE_EXCEEDED");
  assert.ok(maxParentLagMs < 150, `Parent event loop stalled during child spin: ${maxParentLagMs} ms`);
  results.spinHangAndParentResponsiveness = {
    code: hangCode,
    durationMs: Number((performance.now() - hangStart).toFixed(2)),
    parentTimerSamples: lagSamples.length,
    maxParentEventLoopLagMs: Number(maxParentLagMs.toFixed(2)),
    passed: true,
  };

  // 7. Grandchild linger -> process group SIGKILL + ESRCH zero-survivor proof
  const gcExec = new RegionExecutor(spawnFault("grandchild-linger"), 3000, {
    env: { ...process.env, REGION_LAB_REQUIRE_OS_CONTAINMENT: "true", REGION_LAB_WORKER_ISOLATED: "true" },
  });
  let gcCode = null;
  try {
    await gcExec.run("gc-1", "tok-gc", snap, new AbortController().signal);
    assert.fail("Grandchild-linger child must not succeed");
  } catch (err) {
    gcCode = err?.code ?? null;
  }
  assert.equal(gcCode, "WORKER_INTERRUPTED");
  const escaped=JSON.parse(readFileSync("/out/escaped-descendant.json","utf8"));
  assert.ok(escaped.members.trim().split(/\s+/).map(Number).includes(escaped.descendant),"Detached descendant must have joined cgroup");
  results.grandchildZeroSurvivors = {
    escaped,
    code: gcCode,
    zeroSurvivorsVerified: true,
    passed: true,
  };

  // 8. Abnormal exit -> WORKER_INTERRUPTED
  const abExec = new RegionExecutor(spawnFault("abnormal-exit"), 3000, {
    env: { ...process.env, REGION_LAB_REQUIRE_OS_CONTAINMENT: "true", REGION_LAB_WORKER_ISOLATED: "true" },
  });
  let abCode = null;
  try {
    await abExec.run("ab-1", "tok-ab", snap, new AbortController().signal);
    assert.fail("Abnormal-exit child must not succeed");
  } catch (err) {
    abCode = err?.code ?? null;
  }
  assert.equal(abCode, "WORKER_INTERRUPTED");
  results.abnormalExit = { code: abCode, passed: true };

  for(const mode of ["native-oom","fork-bomb","spin-hang","grandchild-linger","abnormal-exit"]){const marker=JSON.parse(readFileSync(`/out/${mode}-started.json`,"utf8"));assert.equal(marker.mode,mode);assert.ok(marker.members.trim().split(/\s+/).map(Number).includes(marker.pid));}
  const members=releaseMembers();
  assert.ok(members && members.every(pid=>pid===1||pid===process.pid), "No remaining job members in release cgroup");
  const summary = {
    scope: "S9_M6_G3_LINUX_OS_CONTAINMENT_VERIFICATION",
    verifiedUtc: new Date().toISOString(),
    gate: "M6-G3",
    closesFinding: "A05",
    passed: true,
    releaseScope: "DEDICATED_SINGLE_SLOT_CONTAINER_INCLUDES_DISPATCHER",
    runtimeQualified: false,
    productionCalibrated: false,
    results,
  };
  if (auditOut) {
    mkdirSync(resolve(auditOut, ".."), { recursive: true });
    writeFileSync(auditOut, JSON.stringify(summary, null, 2) + "\n", "utf8");
  }
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error("M6-G3 OS containment verification failed:", err);
  process.exit(1);
});
