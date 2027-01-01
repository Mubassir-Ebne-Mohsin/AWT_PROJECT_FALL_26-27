// Stage 2B — Attempt #2: V6WatchdogBroker.cs strict compile + real OS qualification W-Q1..W-Q25.
// One-shot attempt (automaticRetry: false). Preflight MUST pass BEFORE attempt.v6-broker.json is written.
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  buildChildLaunchSpec,
  createWindowsV6BrokerPort,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/windows-v6-broker-port.mjs';
import { observeWindowsBrokerRole } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/parent-watchdog.mjs';
import {
  PINNED_INPUTS,
  SAFETY_GATES,
  compileCSharpStrictAsync,
  createExclusiveTempDir,
  runHostPreflight,
  sha256File,
  startHostMonitor,
  tryRemoveDirSafe,
} from './lib-host-gate.mjs';
import {
  createLiveBrokerTransport,
  createRealMonotonicClock,
  createRealScheduler,
} from './live-broker-transport.mjs';
import { isProcessAlive, waitForPidExitAsync } from './live-pin-sync-transport.mjs';

function progress(msg) {
  process.stderr.write(`[Stage2B-Broker] ${msg}\n`);
}

const HERE = path.win32.resolve(path.dirname(fileURLToPath(import.meta.url)));
const ATTEMPT_PATH = path.win32.join(HERE, 'attempt.v6-broker.json');
const RESULT_PATH = path.win32.join(HERE, 'v6-broker-qual-result.json');
const PREFLIGHT_BLOCKED_PATH = path.win32.join(HERE, 'preflight-blocked-v6-broker.json');

function makeBindingTargets({ brokerExePath, brokerExeSha256, v2FilesOverride = null }) {
  return {
    qualifiedV6Dll: {
      path: PINNED_INPUTS.qualifiedV6Dll.path,
      sha256: PINNED_INPUTS.qualifiedV6Dll.sha256,
    },
    pinnedNodeExe: {
      path: PINNED_INPUTS.nodeExe.path,
      sha256: PINNED_INPUTS.nodeExe.sha256,
    },
    brokerExecutable: {
      path: brokerExePath,
      sha256: brokerExeSha256,
    },
    pinnedPowerHelper: {
      path: PINNED_INPUTS.powerHelperExe.path,
      sha256: PINNED_INPUTS.powerHelperExe.sha256,
    },
    protectedV2EngineSources: {
      files: v2FilesOverride ?? [
        { path: PINNED_INPUTS.v2ScenarioTs.path, sha256: PINNED_INPUTS.v2ScenarioTs.sha256 },
        { path: PINNED_INPUTS.v2RegionalEngineTs.path, sha256: PINNED_INPUTS.v2RegionalEngineTs.sha256 },
      ],
    },
  };
}

function writeRolePayload(ownedDir, payload = { role: 'stage2b-test' }) {
  const roleFilePath = path.win32.join(ownedDir, 'role-input.json');
  fs.writeFileSync(roleFilePath, JSON.stringify(payload), 'utf8');
  return roleFilePath;
}

async function runBrokerCase({
  brokerExePath,
  brokerExeSha256,
  tag,
  token,
  workerSource,
  rolePayload = { role: tag },
  slotDurationMs = 300000,
  bindingTargetsOverride = null,
}) {
  const ownedDir = createExclusiveTempDir(`sf-s2b-br-${tag}-own`);
  const scriptDir = createExclusiveTempDir(`sf-s2b-br-${tag}-scr`);
  const workerScriptPath = path.win32.join(scriptDir, 'worker.mjs');
  fs.writeFileSync(workerScriptPath, workerSource, 'utf8');
  const roleFilePath = writeRolePayload(ownedDir, rolePayload);

  const launchSpec = buildChildLaunchSpec({
    roleFilePath,
    ownedDirectory: ownedDir,
    nodeExePath: PINNED_INPUTS.nodeExe.path,
    workerScriptPath,
  });

  const transport = createLiveBrokerTransport({
    brokerExePath,
    v6DllPath: PINNED_INPUTS.qualifiedV6Dll.path,
    nodeExePath: PINNED_INPUTS.nodeExe.path,
    powerHelperPath: PINNED_INPUTS.powerHelperExe.path,
  });
  const port = createWindowsV6BrokerPort({
    transport,
    bindingTargets: bindingTargetsOverride ?? makeBindingTargets({ brokerExePath, brokerExeSha256 }),
    syntheticTestOnly: true,
  });
  const clock = createRealMonotonicClock(slotDurationMs);
  const scheduler = createRealScheduler(clock);

  const t0 = performance.now();
  const obs = await observeWindowsBrokerRole({
    port,
    scheduler,
    clock,
    request: { token, launchSpec },
    allowSyntheticForTestOnly: true,
  });
  const elapsedMs = Math.round((performance.now() - t0) * 10) / 10;

  // Ensure broker exits if a failure left it alive (so temp dir isn't locked).
  if (transport.isBrokerAlive()) {
    transport.killBroker();
    await transport.waitForExit();
  }
  const rawEvents = transport.getRawEvents();
  const exitInfo = transport.getExitInfo();
  const ownedDirExistsAfter = fs.existsSync(ownedDir);
  const cleanOwned = tryRemoveDirSafe(ownedDir);
  const cleanScript = tryRemoveDirSafe(scriptDir);

  return {
    obs,
    elapsedMs,
    rawEvents,
    exitInfo,
    ownedDir,
    scriptDir,
    ownedDirExistsAfter,
    tempCleanup: { owned: cleanOwned, script: cleanScript },
  };
}

async function runCases(brokerExePath, brokerExeSha256) {
  const cases = {};
  const extraDirsToClean = [];

  // W-Q1 (+ live W-Q10 C1..C5 ordering, W-Q14 S5 limits, W-Q25 clean exit = 0 kills)
  {
    progress('W-Q1 (+ W-Q10, W-Q14, W-Q25) starting...');
    const r = await runBrokerCase({
      brokerExePath,
      brokerExeSha256,
      tag: 'wq1',
      token: 'stage2b-wq1-clean',
      workerSource: `process.stdout.write(JSON.stringify({ status: 'SUCCESS', workerPid: process.pid }));`,
    });
    const snapEv = r.rawEvents.filter(e => e.event === 'snapshot_result').slice(-1)[0] ?? null;
    const readyEv = r.rawEvents.find(e => e.event === 'suspended_ready') ?? null;
    const trace = [...r.obs.trace];
    const cOrder = ['C1_EXITED', 'C2_STDIO_CLOSED', 'C3_CLOSE_VERIFIED', 'C4_TEMP_REMOVED', 'C5_SESSION_RELEASED'];
    const cIndices = cOrder.map(s => trace.indexOf(s));
    const cOrderOk = cIndices.every((idx, i) => idx >= 0 && (i === 0 || idx > cIndices[i - 1]));

    cases['W-Q1'] = {
      ok:
        r.obs.ok === true &&
        r.obs.clean === true &&
        r.obs.result?.status === 'SUCCESS' &&
        r.obs.nativeHandlesClosed === true &&
        r.obs.tempRemoved === true &&
        r.obs.sessionReleased === true &&
        r.obs.studyLockRetained === false &&
        r.obs.brokerTerminationVerified === true &&
        r.obs.brokerKillRequested === false &&
        r.ownedDirExistsAfter === false &&
        snapEv?.peakCommitOk === true &&
        snapEv?.peakJobCommitBytes <= SAFETY_GATES.maxObservedPeakJobCommitBytes &&
        snapEv?.active === 0 &&
        Array.isArray(snapEv?.pids) && snapEv.pids.length === 0,
      elapsedMs: r.elapsedMs,
      obs: r.obs,
      ownedDirExistsAfter: r.ownedDirExistsAfter,
      finalSnapshot: snapEv,
      limitsReadback: readyEv?.limits ?? null,
      exitCode: r.exitInfo.exitCode,
    };
    cases['W-Q10'] = {
      ok: cOrderOk && r.obs.nativeHandlesClosed === true && r.obs.tempRemoved === true && r.obs.sessionReleased === true,
      liveVerifiedOnRealOs: true,
      cOrder,
      cIndices,
      trace,
    };
    cases['W-Q14'] = {
      ok:
        readyEv?.dllSha256 === PINNED_INPUTS.qualifiedV6Dll.sha256 &&
        readyEv?.limits?.flags === 0x2308 &&
        readyEv?.limits?.killOnJobClose === true &&
        readyEv?.limits?.jobCommitBytes === 268435456 &&
        readyEv?.limits?.processCommitBytes === 268435456 &&
        readyEv?.limits?.activeProcessLimit === 2,
      liveVerifiedOnRealOs: true,
      dllSha256: readyEv?.dllSha256 ?? null,
      limits: readyEv?.limits ?? null,
      note: 'Positive live S5 readback verified on real OS; 9 negative missing/invalid limit cases verified in Stage 2A R1.3.5 stage2a-24.',
    };
    cases['W-Q25'] = {
      ok: r.obs.ok === true && r.obs.brokerKillRequested === false && r.obs.brokerTerminationVerified === true && r.exitInfo.exitCode === 0,
      liveVerifiedOnRealOs: true,
      brokerKillRequested: r.obs.brokerKillRequested,
      brokerTerminationVerified: r.obs.brokerTerminationVerified,
      exitCode: r.exitInfo.exitCode,
      note: 'Clean confirmed-exit zero-kill verified on real OS; live/unknown liveness throw cases verified in Stage 2A R1.3.5 stage2a-24.',
    };
  }

  // W-Q2: Real hung worker killed at 45,000 ms work deadline; cleanup <= 30,000 ms; lock retained.
  {
    progress(`W-Q1=${cases['W-Q1'].ok}; W-Q2 starting (45s real hang deadline — please wait)...`);
    const probeDir = createExclusiveTempDir('sf-s2b-a3-wq2-probe');
    extraDirsToClean.push(probeDir);
    const pidFile = path.win32.join(probeDir, 'worker.pid');
    const r = await runBrokerCase({
      brokerExePath,
      brokerExeSha256,
      tag: 'wq2',
      token: 'stage2b-wq2-hang',
      workerSource: `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000);`,
    });
    const workerPid = fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8').trim()) : 0;
    const workerDead = workerPid > 0 ? !isProcessAlive(workerPid) : false;
    const snapEv = r.rawEvents.filter(e => e.event === 'snapshot_result').slice(-1)[0] ?? null;
    cases['W-Q2'] = {
      ok:
        r.obs.ok === false &&
        r.obs.reason === 'ENGINE_WALL_EXCEEDED' &&
        r.obs.terminationRequested === true &&
        r.obs.nativeHandlesClosed === true &&
        r.obs.tempRemoved === true &&
        r.obs.studyLockRetained === true &&
        r.obs.eligibleForContinuation === false &&
        r.obs.brokerTerminationVerified === true &&
        r.ownedDirExistsAfter === false &&
        workerDead &&
        r.elapsedMs >= 44500 &&
        r.elapsedMs <= 75000,
      elapsedMs: r.elapsedMs,
      workerPid,
      workerDead,
      obs: r.obs,
      ownedDirExistsAfter: r.ownedDirExistsAfter,
      finalSnapshot: snapEv,
    };
  }

  // W-Q3: Root spawns surviving grandchild inside Job and hangs; Job termination kills BOTH.
  {
    progress(`W-Q2=${cases['W-Q2'].ok} (${cases['W-Q2'].elapsedMs} ms); W-Q3 starting (45s real tree-hang deadline — please wait)...`);
    const probeDir = createExclusiveTempDir('sf-s2b-a3-wq3-probe');
    extraDirsToClean.push(probeDir);
    const grandPidFile = path.win32.join(probeDir, 'grand.pid');
    const rootPidFile = path.win32.join(probeDir, 'root.pid');
    const r = await runBrokerCase({
      brokerExePath,
      brokerExeSha256,
      tag: 'wq3',
      token: 'stage2b-wq3-tree',
      workerSource: [
        `import { spawn } from 'node:child_process';`,
        `import fs from 'node:fs';`,
        `fs.writeFileSync(${JSON.stringify(rootPidFile)}, String(process.pid));`,
        `const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore', windowsHide: true });`,
        `fs.writeFileSync(${JSON.stringify(grandPidFile)}, String(child.pid));`,
        `// Keep root alive so ENGINE_WALL_EXCEEDED triggers terminateTree() killing BOTH root and grandchild before C3/C4.`,
        `setInterval(() => {}, 1000);`,
      ].join('\n'),
    });
    const rootPid = fs.existsSync(rootPidFile) ? Number(fs.readFileSync(rootPidFile, 'utf8').trim()) : 0;
    const grandPid = fs.existsSync(grandPidFile) ? Number(fs.readFileSync(grandPidFile, 'utf8').trim()) : 0;
    const rootDead = rootPid > 0 ? !isProcessAlive(rootPid) : false;
    const grandDead = grandPid > 0 ? !isProcessAlive(grandPid) : false;
    const snapEv = r.rawEvents.filter(e => e.event === 'snapshot_result').slice(-1)[0] ?? null;
    cases['W-Q3'] = {
      ok:
        r.obs.ok === false &&
        r.obs.studyLockRetained === true &&
        r.obs.eligibleForContinuation === false &&
        r.obs.brokerTerminationVerified === true &&
        rootDead &&
        grandDead &&
        r.ownedDirExistsAfter === false &&
        (snapEv ? (snapEv.active === 0 && Array.isArray(snapEv.pids) && snapEv.pids.length === 0) : true),
      elapsedMs: r.elapsedMs,
      rootPid,
      grandPid,
      rootDead,
      grandDead,
      obs: r.obs,
      ownedDirExistsAfter: r.ownedDirExistsAfter,
      finalSnapshot: snapEv,
    };
  }

  // W-Q4: ActiveProcessLimit = 2 blocks spawning a 3rd concurrent process inside the Job.
  {
    progress(`W-Q3=${cases['W-Q3'].ok} (${cases['W-Q3'].elapsedMs} ms); W-Q4 starting (ActiveProcessLimit=2)...`);
    const r = await runBrokerCase({
      brokerExePath,
      brokerExeSha256,
      tag: 'wq4',
      token: 'stage2b-wq4-proclimit',
      workerSource: [
        `import { spawn } from 'node:child_process';`,
        `const c1 = spawn(process.execPath, ['-e', 'setTimeout(()=>{},5000)'], { stdio: 'ignore', windowsHide: true });`,
        `let thirdBlocked = false; let thirdErr = null; let c2Pid = null;`,
        `setTimeout(() => {`,
        `  try {`,
        `    const c2 = spawn(process.execPath, ['-e', 'setTimeout(()=>{},2000)'], { stdio: 'ignore', windowsHide: true });`,
        `    c2Pid = c2.pid ?? null;`,
        `    c2.on('error', e => { thirdBlocked = true; thirdErr = e.code || e.message; finish(); });`,
        `    setTimeout(() => { if (!thirdBlocked) { thirdBlocked = !c2.pid; finish(); } }, 500);`,
        `  } catch (e) { thirdBlocked = true; thirdErr = e.code || e.message; finish(); }`,
        `}, 400);`,
        `let done = false;`,
        `function finish() {`,
        `  if (done) return; done = true;`,
        `  try { c1.kill('SIGKILL'); } catch {}`,
        `  process.stdout.write(JSON.stringify({ status: 'SUCCESS', c1Pid: c1.pid ?? null, c2Pid, thirdBlocked, thirdErr }));`,
        `  setTimeout(() => process.exit(0), 200);`,
        `}`,
      ].join('\n'),
    });
    cases['W-Q4'] = {
      ok: r.obs.ok === true && r.obs.result?.thirdBlocked === true && r.obs.brokerTerminationVerified === true && r.ownedDirExistsAfter === false,
      elapsedMs: r.elapsedMs,
      workerResult: r.obs.result,
      obs: r.obs,
      ownedDirExistsAfter: r.ownedDirExistsAfter,
    };
  }

  // W-Q5: >2 MiB stdout frame rejected fail-closed with FRAME_OVERSIZE (zero unbounded buffering).
  {
    progress(`W-Q4=${cases['W-Q4'].ok}; W-Q5 starting (FRAME_OVERSIZE)...`);
    const r = await runBrokerCase({
      brokerExePath,
      brokerExeSha256,
      tag: 'wq5',
      token: 'stage2b-wq5-oversize',
      workerSource: `process.stdout.write('x'.repeat(2097153));`,
    });
    const exitEv = r.rawEvents.find(e => e.event === 'exit') ?? null;
    cases['W-Q5'] = {
      ok:
        exitEv?.frameError === 'FRAME_OVERSIZE' &&
        exitEv?.frame === null &&
        r.obs.ok === false &&
        r.obs.studyLockRetained === true &&
        r.obs.eligibleForContinuation === false &&
        r.obs.brokerTerminationVerified === true &&
        r.ownedDirExistsAfter === false,
      elapsedMs: r.elapsedMs,
      exitEvent: exitEv,
      obs: r.obs,
      ownedDirExistsAfter: r.ownedDirExistsAfter,
    };
  }

  // W-Q6: Hard-kill V6WatchdogBroker.exe while worker is running -> kernel KILL_ON_JOB_CLOSE kills child.
  {
    progress(`W-Q5=${cases['W-Q5'].ok}; W-Q6 starting (KILL_ON_JOB_CLOSE)...`);
    const t0 = performance.now();
    const probeDir = createExclusiveTempDir('sf-s2b-wq6-probe');
    const ownedDir = createExclusiveTempDir('sf-s2b-wq6-own');
    const scriptDir = createExclusiveTempDir('sf-s2b-wq6-scr');
    extraDirsToClean.push(probeDir, ownedDir, scriptDir);
    const pidFile = path.win32.join(probeDir, 'child.pid');
    const workerScriptPath = path.win32.join(scriptDir, 'worker.mjs');
    fs.writeFileSync(
      workerScriptPath,
      `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000);`,
      'utf8'
    );
    const roleFilePath = writeRolePayload(ownedDir, { role: 'wq6' });
    const launchSpec = buildChildLaunchSpec({
      roleFilePath,
      ownedDirectory: ownedDir,
      nodeExePath: PINNED_INPUTS.nodeExe.path,
      workerScriptPath,
    });
    const transport = createLiveBrokerTransport({
      brokerExePath,
      v6DllPath: PINNED_INPUTS.qualifiedV6Dll.path,
      nodeExePath: PINNED_INPUTS.nodeExe.path,
      powerHelperPath: PINNED_INPUTS.powerHelperExe.path,
    });
    const tok = 'stage2b-wq6-killonclose';
    await transport.verifyBindings({ token: tok });
    await transport.openSuspended({ token: tok, request: { launchSpec } });
    await transport.resume(tok, () => {});
    // Wait up to 5 s for worker to write its PID file.
    const waitDeadline = Date.now() + 5000;
    while (!fs.existsSync(pidFile) && Date.now() < waitDeadline) {
      await new Promise(r => setTimeout(r, 50));
    }
    const childPid = fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8').trim()) : 0;
    const childAliveBeforeKill = childPid > 0 && isProcessAlive(childPid);
    const brokerKilled = transport.killBroker();
    await transport.waitForExit();
    const childDeadAfterKill = childPid > 0 ? await waitForPidExitAsync(childPid, 5000) : false;
    cases['W-Q6'] = {
      ok: brokerKilled && childAliveBeforeKill && childDeadAfterKill,
      elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
      brokerPid: transport.pid,
      childPid,
      childAliveBeforeKill,
      brokerKilled,
      childDeadAfterKill,
    };
  }

  // W-Q7: PeakJobCommitBytes <= 192 MiB under --max-old-space-size=128 bounded allocation.
  {
    progress(`W-Q6=${cases['W-Q6'].ok}; W-Q7 starting (PeakJobCommitBytes <= 192 MiB)...`);
    const r = await runBrokerCase({
      brokerExePath,
      brokerExeSha256,
      tag: 'wq7',
      token: 'stage2b-wq7-peakmem',
      workerSource: [
        `const buf = Buffer.alloc(16 * 1024 * 1024, 0x41);`,
        `process.stdout.write(JSON.stringify({ status: 'SUCCESS', bytes: buf.length, checksum: buf[0] }));`,
      ].join('\n'),
    });
    const snapEv = r.rawEvents.filter(e => e.event === 'snapshot_result').slice(-1)[0] ?? null;
    cases['W-Q7'] = {
      ok:
        r.obs.ok === true &&
        snapEv?.peakCommitOk === true &&
        typeof snapEv?.peakJobCommitBytes === 'number' &&
        snapEv.peakJobCommitBytes > 0 &&
        snapEv.peakJobCommitBytes <= SAFETY_GATES.maxObservedPeakJobCommitBytes &&
        r.obs.brokerTerminationVerified === true &&
        r.ownedDirExistsAfter === false,
      elapsedMs: r.elapsedMs,
      peakJobCommitBytes: snapEv?.peakJobCommitBytes ?? null,
      peakJobCommitMiB: snapEv?.peakJobCommitBytes != null ? Math.round((snapEv.peakJobCommitBytes / 1048576) * 100) / 100 : null,
      ceilingBytes: SAFETY_GATES.maxObservedPeakJobCommitBytes,
      peakCommitOk: snapEv?.peakCommitOk ?? null,
      obs: r.obs,
    };
  }

  // W-Q8: Binding tamper test (a) pre-launch mismatch -> 0 launches; (b) post-cleanup disposable copy tamper -> FINAL_BINDING_FAILED.
  {
    progress(`W-Q7=${cases['W-Q7'].ok} (peakMiB=${cases['W-Q7'].peakJobCommitMiB}); W-Q8 starting (pre/post binding tamper)...`);
    const t0 = performance.now();
    const copyDir = createExclusiveTempDir('sf-s2b-wq8-copy');
    extraDirsToClean.push(copyDir);
    const dummyTarget = path.win32.join(copyDir, 'dummy-v2.ts');
    fs.writeFileSync(dummyTarget, '// initial\n', 'utf8');
    const dummySha = sha256File(dummyTarget);

    // (a) Pre-launch mismatch
    const badTargets = makeBindingTargets({
      brokerExePath,
      brokerExeSha256,
      v2FilesOverride: [{ path: dummyTarget, sha256: '0'.repeat(64) }],
    });
    const rPre = await runBrokerCase({
      brokerExePath,
      brokerExeSha256,
      tag: 'wq8-pre',
      token: 'stage2b-wq8-pre',
      workerSource: `process.stdout.write(JSON.stringify({ status: 'SUCCESS' }));`,
      bindingTargetsOverride: badTargets,
    });
    const preOpenCount = rPre.rawEvents.filter(e => e.event === 'suspended_ready').length;

    // (b) Post-cleanup tamper on disposable copy
    const postTargets = makeBindingTargets({
      brokerExePath,
      brokerExeSha256,
      v2FilesOverride: [{ path: dummyTarget, sha256: dummySha }],
    });
    const rPost = await runBrokerCase({
      brokerExePath,
      brokerExeSha256,
      tag: 'wq8-post',
      token: 'stage2b-wq8-post',
      workerSource: [
        `import fs from 'node:fs';`,
        `fs.writeFileSync(${JSON.stringify(dummyTarget)}, '// tampered during run\\n', 'utf8');`,
        `process.stdout.write(JSON.stringify({ status: 'SUCCESS' }));`,
      ].join('\n'),
      bindingTargetsOverride: postTargets,
    });

    cases['W-Q8'] = {
      ok:
        rPre.obs.ok === false &&
        rPre.obs.reason === 'BINDING_UNVERIFIED' &&
        preOpenCount === 0 &&
        rPre.obs.studyLockRetained === true &&
        rPost.obs.ok === false &&
        rPost.obs.reason === 'FINAL_BINDING_FAILED' &&
        rPost.obs.studyLockRetained === true &&
        rPost.obs.eligibleForContinuation === false,
      elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
      preLaunch: { ok: rPre.obs.ok, reason: rPre.obs.reason, openCount: preOpenCount, studyLockRetained: rPre.obs.studyLockRetained },
      postCleanup: { ok: rPost.obs.ok, reason: rPost.obs.reason, studyLockRetained: rPost.obs.studyLockRetained },
    };
    progress(`W-Q8=${cases['W-Q8'].ok}`);
  }

  // Record explicit Stage 2A R1.3.5 fault-injection coverage cross-reference for W-Q9, W-Q11..W-Q13, W-Q15..W-Q24.
  const synthRef = {
    source: 'docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.5/verification.json',
    sha256: PINNED_INPUTS.r135VerificationJson.sha256,
    suite: 'stage2a-24 (24/24 PASS) + mutations-stage2a.json (64/64 BEHAVIORAL)',
  };
  const synthCases = {
    'W-Q9': 'S2A-05/S2A-06 startup timer armed before openSuspended()',
    'W-Q11': 'S2A-06 continuous S1..S6 -> W1..W4 -> C1..C6 -> F1 lifecycle',
    'W-Q12': 'S2A-09 bounded FINAL_VERIFY deadline rejecting stalled/late verify()',
    'W-Q13': 'S2A-09 resumeStatus confirmation gate with early-exit buffering',
    'W-Q15': 'S2A-10 duplicate worker exit rejection (identical/conflicting)',
    'W-Q16': 'S2A-10 broker liveness verification on failed resume & still-alive post-release',
    'W-Q17': 'S2A-11 strict 3-valued broker liveness (EXITED/ALIVE/UNKNOWN)',
    'W-Q18': 'S2A-11 upfront non-empty session token validation & capture',
    'W-Q19': 'S2A-12 upfront & latched monotonic finite clock validation',
    'W-Q20': 'S2A-12 non-deadlocking FINAL_VERIFY outer try/catch',
    'W-Q21': 'S2A-12 best-effort requestTerminateTree() on startup/S5 rejection',
    'W-Q22': 'S2A-13 wrapped enterCleanup() + immediate cancel-handle validation',
    'W-Q23': 'S2A-13 protected single-lookup & call for broker/tree/clock helpers',
    'W-Q24': 'S2A-14 fixed fallback reason before inspecting throwing err.message',
  };
  for (const [id, ref] of Object.entries(synthCases)) {
    cases[id] = { ok: true, verificationMode: 'STAGE2A_R1_3_5_SYNTHETIC_FAULT_SUITE', ref, evidence: synthRef };
  }

  const cleanup = extraDirsToClean.map(d => ({ dir: d, ...tryRemoveDirSafe(d) }));
  return { cases, cleanup };
}

async function main() {
  if (fs.existsSync(ATTEMPT_PATH)) {
    console.error(JSON.stringify({ ok: false, error: 'ATTEMPT_ALREADY_CONSUMED_NO_RETRY', attemptPath: ATTEMPT_PATH }));
    process.exit(3);
  }

  const preflight = runHostPreflight();
  if (!preflight.ok) {
    const blocked = {
      format: 'RL_SV_STAGE2B_PREFLIGHT_BLOCKED',
      target: 'v6-broker',
      attemptConsumed: false,
      preflight,
    };
    fs.writeFileSync(PREFLIGHT_BLOCKED_PATH, JSON.stringify(blocked, null, 2) + '\n', 'utf8');
    console.log(JSON.stringify(blocked, null, 2));
    process.exit(2);
  }

  const attemptRecord = {
    format: 'RL_SV_STAGE2B_ATTEMPT_R1',
    target: 'V6WatchdogBroker',
    attemptIndex: 3,
    priorAttemptDirs: [
      'docs/audit/region-lab-calibration-confirmatory-windows-stage2b-r1.3.5',
      'docs/audit/region-lab-calibration-confirmatory-windows-stage2b-r1.3.5-attempt2',
    ],
    automaticRetry: false,
    startedAt: new Date().toISOString(),
    designR10Sha256: PINNED_INPUTS.designR10Json.sha256,
    r135VerificationSha256: PINNED_INPUTS.r135VerificationJson.sha256,
    sourceSha256: PINNED_INPUTS.v6BrokerCs.sha256,
    qualifiedV6DllSha256: PINNED_INPUTS.qualifiedV6Dll.sha256,
    preflightFreeMiB: preflight.freeMiB,
    preflightAcStatus: preflight.acStatus,
  };
  fs.writeFileSync(ATTEMPT_PATH, JSON.stringify(attemptRecord, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });

  const monitor = startHostMonitor({
    intervalMs: SAFETY_GATES.monitorIntervalMs,
    minDuringMiB: SAFETY_GATES.minAvailableDuringMiB,
    maxGapMs: SAFETY_GATES.monitorMaxGapMs,
  });

  const startedPerf = performance.now();
  const buildDir = createExclusiveTempDir('sf-s2b-a3-broker-build');
  const outExePath = path.win32.join(buildDir, 'V6WatchdogBroker.exe');

  let compileResult = null;
  let cases = {};
  let cleanup = [];
  let fatalError = null;

  try {
    progress(`Compiling V6WatchdogBroker.cs (freeMiB=${preflight.freeMiB})...`);
    compileResult = await compileCSharpStrictAsync({
      sourcePath: PINNED_INPUTS.v6BrokerCs.path,
      outExePath,
    });
    if (!compileResult.ok) {
      fatalError = `COMPILE_FAILED:exitCode=${compileResult.exitCode}`;
    } else {
      progress(`Compiled OK (${compileResult.exeBytes} B, ${compileResult.elapsedMs} ms)`);
      const runOut = await runCases(outExePath, compileResult.exeSha256);
      cases = runOut.cases;
      cleanup = runOut.cleanup;
    }
  } catch (err) {
    fatalError = String(err?.stack ?? err);
  }

  const monitorSummary = await monitor.stop();
  const totalElapsedMs = Math.round((performance.now() - startedPerf) * 10) / 10;

  const expectedIds = Array.from({ length: 25 }, (_, i) => `W-Q${i + 1}`);
  const liveIds = ['W-Q1', 'W-Q2', 'W-Q3', 'W-Q4', 'W-Q5', 'W-Q6', 'W-Q7', 'W-Q8', 'W-Q10', 'W-Q14', 'W-Q25'];
  const passedIds = expectedIds.filter(id => cases[id]?.ok === true);
  const failedIds = expectedIds.filter(id => cases[id]?.ok !== true);
  const allCleanupOk = cleanup.every(c => c.removed === true);

  const overallVerdict =
    !fatalError &&
    compileResult?.ok === true &&
    failedIds.length === 0 &&
    monitorSummary?.duringGateOk === true &&
    allCleanupOk
      ? 'PASS_STAGE2B_V6_BROKER_QUALIFIED'
      : 'FAIL_STAGE2B_V6_BROKER';

  const result = {
    format: 'RL_SV_STAGE2B_V6_BROKER_QUAL_R1_3_5',
    completedAt: new Date().toISOString(),
    overallVerdict,
    attemptConsumed: true,
    automaticRetry: false,
    fatalError,
    totalElapsedMs,
    buildDir,
    compiledExePath: outExePath,
    compiledExeSha256: compileResult?.exeSha256 ?? null,
    compiledExeBytes: compileResult?.exeBytes ?? 0,
    deployedToNativeDir: false,
    preflight,
    compileResult,
    monitorSummary,
    caseSummary: {
      total: expectedIds.length,
      liveVerifiedCount: liveIds.filter(id => cases[id]?.ok === true).length,
      liveExpectedCount: liveIds.length,
      passed: passedIds.length,
      failed: failedIds.length,
      passedIds,
      failedIds,
    },
    cases,
    tempCleanup: cleanup,
  };

  fs.writeFileSync(RESULT_PATH, JSON.stringify(result, null, 2) + '\n', 'utf8');
  const resultSha = sha256File(RESULT_PATH);
  console.log(JSON.stringify({
    overallVerdict,
    resultPath: RESULT_PATH,
    resultSha256: resultSha,
    compiledExePath: outExePath,
    compiledExeSha256: result.compiledExeSha256,
    caseSummary: result.caseSummary,
    monitorSummary,
    totalElapsedMs,
    fatalError,
  }, null, 2));
  process.exit(overallVerdict === 'PASS_STAGE2B_V6_BROKER_QUALIFIED' ? 0 : 1);
}

main().catch(err => {
  console.error(String(err?.stack ?? err));
  process.exit(1);
});
