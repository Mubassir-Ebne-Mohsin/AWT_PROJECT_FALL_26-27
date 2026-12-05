import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { repository } from './protocol.mjs';
import { fileHash } from './timing-r1-native-v3.mjs';
import { ensureR2, hashR2 } from './timing-r2-core.mjs';
import { PINNED_CSC_SHA256 } from './timing-r2-stage-b-runner.mjs';

export const TIMER_DIAG_PACKET_FORMAT = 'stressforge-m3-timer-diag-v1-packet';
export const TIMER_DIAG_RECEIPT_FORMAT = 'stressforge-m3-timer-diag-v1-receipt';
export const TIMER_DIAG_RUN_ID = 'm3-timer-diag-1';
export const TIMER_DIAG_RECEIPT_REL = 'calibration/region-lab/approval.m3-timer-diag-1.json';
export const TIMER_DIAG_PACKET_REL = 'calibration/region-lab/m3-timer-diag-1.proposed.json';
export const TIMER_DIAG_OUTPUT_REL = 'docs/audit/region-lab-calibration-2026-11-28/m3-timer-diag-1';
export const TIMER_DIAG_SOURCE_REL = 'calibration/region-lab/native/timing-r2-win32-timer-diag-v1.cs';
export const TIMER_DIAG_BINARY_REL = 'calibration/region-lab/native/timing-r2-win32-timer-diag-v1.exe';
export const TIMER_DIAG_PROVENANCE_REL = `${TIMER_DIAG_OUTPUT_REL}/timer-diag-v1-build-provenance.json`;
export const TIMER_DIAG_MARKER_REL = `${TIMER_DIAG_OUTPUT_REL}/execution-started.json`;

export const TIMER_DIAG_ADDITIVE_FILES = Object.freeze([
  'calibration/region-lab/native/timing-r2-win32-timer-diag-v1.cs',
  'calibration/region-lab/lib/timing-r2-m3-timer-diag-v1.mjs',
  'calibration/region-lab/timing-feasibility-r2-m3-timer-diag-v1.mjs',
  'calibration/region-lab/run-authorized-m3-timer-diag-v1.ps1',
  'calibration/region-lab/test/timing-r2-m3-timer-diag-v1.test.mjs',
]);

export const TIMER_DIAG_PRESERVED_PINS = Object.freeze({
  v2EngineeringManifest: {
    file: 'calibration/region-lab/timing-r2-m3-engineering.v2.proposed.json',
    sha256: '5eb7ba611787f4a3b631eed4f64557885cc7f99766a2e77d87a4ee9b7216f401',
  },
  v2PhysicalPacket: {
    file: 'calibration/region-lab/timing-r2-m3-measurement.v2.proposed.json',
    sha256: '0e9ed1c8cfefca6472d92187bdb031d84cb81e94d74f1892182b7fe1333aef4c',
  },
  frozenHelperV2: {
    file: 'calibration/region-lab/native/timing-r2-win32-power-status-v2.exe',
    sha256: '78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91',
  },
  frozenBrokerV5: {
    file: 'calibration/region-lab/native/timing-r2-win32-job-broker-v5.exe',
    sha256: '4f472660be7d958311c9505dba64322efe50c424c6a35c58813ab9ea1599bf83',
  },
  screen1Manifest: {
    file: 'calibration/region-lab/timing-feasibility-runs/timing-r2-m3-20261203-cleanup2-screen1/manifest.json',
    sha256: '1a5222885af046efe4b521af32ab54476343495c29193ab7290ea8ab6f5fc1ab',
  },
  consumedR2Ledger: {
    file: 'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json',
    sha256: '163682f68c363d6afb01d83bcb8d14e7877958f87411ab1c20ed7ac9e24994ee',
  },
  activatedV2Receipt: {
    file: 'calibration/region-lab/approval.timing-r2-m3-v2.json',
    sha256: '4b6d6f9af05398754f6242c040eee71f4ae7016c436f7f30eb957dad194631a1',
  },
});

const r3 = (x) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 1000) / 1000 : null);

/** Deterministic 200-target Poisson-like schedule (seed 9209, ~2.2 s total span, non-integer offsets). */
export function buildMicroDiagScheduleV1({ count = 200, seed = 9209, rps = 80 } = {}) {
  ensureR2(Number.isSafeInteger(count) && count >= 10 && count <= 512, 'TIMER_DIAG_COUNT_INVALID');
  const schedule = [];
  let at = 0;
  for (let id = 0; id < count; id++) {
    const u =
      (createHash('sha256').update(`m3-timer-diag-v1:${seed}:${rps}:${id}`).digest().readUInt32BE(0) + 0.5) /
      4294967296;
    const rawGap = (-Math.log1p(-u) * 1000) / rps;
    const gap = Math.min(30.0, Math.max(1.5, rawGap));
    at += gap;
    schedule.push({ id, offsetMs: Math.round(at * 1000) / 1000 });
  }
  return {
    seed,
    rps,
    count,
    totalSpanMs: schedule[schedule.length - 1].offsetMs,
    schedule,
    sha256: hashR2(schedule),
  };
}

export function summarizeLatenessMsV1(values) {
  ensureR2(Array.isArray(values) && values.length > 0 && values.every((v) => typeof v === 'number' && Number.isFinite(v)), 'TIMER_DIAG_VALUES_INVALID');
  const s = [...values].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  return {
    count: s.length,
    minMs: r3(s[0]),
    meanMs: r3(mean),
    p50Ms: r3(q(0.5)),
    p90Ms: r3(q(0.9)),
    p95Ms: r3(q(0.95)),
    p99Ms: r3(q(0.99)),
    maxMs: r3(s[s.length - 1]),
  };
}

/** Static safety audit of the C# source: forbids any global Windows timer/power mutation APIs. */
export function auditTimerDiagCSharpSafetyV1(sourceText) {
  ensureR2(typeof sourceText === 'string' && sourceText.length > 0, 'TIMER_DIAG_CS_EMPTY');
  const forbidden = [
    /\btimeBeginPeriod\b/,
    /\btimeEndPeriod\b/,
    /\bNtSetTimerResolution\b/,
    /\bZwSetTimerResolution\b/,
    /\bpowercfg\b/i,
    /\bSetThreadExecutionState\b/,
    /\bProcess\.Start\b/,
  ];
  // Strip // line comments before checking forbidden identifiers so safety comments can name banned APIs.
  const stripped = sourceText.replace(/\/\/[^\r\n]*/g, '');
  for (const rx of forbidden) {
    ensureR2(!rx.test(stripped), 'TIMER_DIAG_CS_FORBIDDEN_API_' + rx.source);
  }
  ensureR2(/\bNtQueryTimerResolution\b/.test(stripped), 'TIMER_DIAG_CS_MISSING_NTQUERY');
  ensureR2(/\bGetSystemTimeAdjustment\b/.test(stripped), 'TIMER_DIAG_CS_MISSING_TIMEADJ');
  ensureR2(/\bCREATE_WAITABLE_TIMER_HIGH_RESOLUTION\b/.test(stripped), 'TIMER_DIAG_CS_MISSING_HIRES_FLAG');
  ensureR2(/\bCreateWaitableTimerExW\b/.test(stripped), 'TIMER_DIAG_CS_MISSING_CREATEWAITABLE');
  return { safe: true };
}

export function verifyTimerDiagPacketV1({
  packetPath = TIMER_DIAG_PACKET_REL,
  receipt = null,
  requireReceipt = false,
  root = repository,
  hashFn = (full) => fileHash(full),
  existsFn = (full) => fs.existsSync(full),
  readFileFn = (full) => fs.readFileSync(full, 'utf8'),
} = {}) {
  const packetFull = path.resolve(root, packetPath);
  ensureR2(existsFn(packetFull), 'TIMER_DIAG_PACKET_MISSING');
  const packetSha256 = hashFn(packetFull);
  const packet = JSON.parse(readFileFn(packetFull));

  ensureR2(packet && packet.format === TIMER_DIAG_PACKET_FORMAT, 'TIMER_DIAG_PACKET_FORMAT');
  ensureR2(packet.runId === TIMER_DIAG_RUN_ID, 'TIMER_DIAG_RUN_ID');
  ensureR2(
    packet.executable === false &&
      packet.buildAndRunAuthorized === false &&
      packet.attemptsAuthorized === 0 &&
      packet.r2WorkloadAuthorized === false &&
      packet.r2LedgerTouchForbidden === true &&
      packet.noGlobalTimerMutation === true &&
      packet.automaticRetry === false,
    'TIMER_DIAG_PACKET_SCOPE_VIOLATION',
  );

  // Verify compiler & build flags
  const build = packet.buildSpec;
  ensureR2(build && build.compilerSha256 === PINNED_CSC_SHA256, 'TIMER_DIAG_COMPILER_PIN');
  ensureR2(existsFn(build.compilerExecutable) && hashFn(build.compilerExecutable) === PINNED_CSC_SHA256, 'TIMER_DIAG_COMPILER_SHA');
  ensureR2(
    Array.isArray(build.commandArgs) &&
      build.commandArgs.includes('/target:exe') &&
      build.commandArgs.includes('/platform:x64') &&
      build.commandArgs.includes('/optimize+') &&
      build.commandArgs.includes('/warnaserror+') &&
      build.commandArgs.includes('/debug-') &&
      !build.commandArgs.includes('/deterministic') &&
      build.commandArgs.some((a) => a.toLowerCase().includes('timing-r2-win32-timer-diag-v1.exe')) &&
      build.commandArgs.some((a) => a.toLowerCase().includes('timing-r2-win32-timer-diag-v1.cs')),
    'TIMER_DIAG_BUILD_FLAGS_INVALID',
  );

  // Verify exact additive source pins and C# safety contract
  const pins = packet.sourcePins;
  ensureR2(pins && typeof pins === 'object', 'TIMER_DIAG_PINS_MISSING');
  const pinKeys = Object.keys(pins).sort();
  const expectedKeys = [...TIMER_DIAG_ADDITIVE_FILES].sort();
  ensureR2(JSON.stringify(pinKeys) === JSON.stringify(expectedKeys), 'TIMER_DIAG_PIN_KEYS_MISMATCH');
  for (const rel of expectedKeys) {
    const full = path.resolve(root, rel);
    ensureR2(existsFn(full) && hashFn(full) === pins[rel], 'TIMER_DIAG_SOURCE_DRIFT_' + rel);
  }
  const inventorySha256 = hashR2(expectedKeys.map((k) => [k, pins[k]]));
  ensureR2(packet.sourceInventorySha256 === inventorySha256, 'TIMER_DIAG_INVENTORY_SHA_MISMATCH');

  auditTimerDiagCSharpSafetyV1(readFileFn(path.resolve(root, TIMER_DIAG_SOURCE_REL)));

  // Verify deterministic schedule hash
  const sched = buildMicroDiagScheduleV1(packet.scheduleSpec);
  ensureR2(packet.scheduleSha256 === sched.sha256, 'TIMER_DIAG_SCHEDULE_SHA_MISMATCH');

  // Verify preserved M3 V2 / V8 / ledger / receipt pins untouched
  ensureR2(packet.preservedPins && typeof packet.preservedPins === 'object', 'TIMER_DIAG_PRESERVED_MISSING');
  for (const [key, ref] of Object.entries(TIMER_DIAG_PRESERVED_PINS)) {
    const pRef = packet.preservedPins[key];
    ensureR2(pRef && pRef.file === ref.file && pRef.sha256 === ref.sha256, 'TIMER_DIAG_PRESERVED_PIN_MISMATCH_' + key);
    const full = path.resolve(root, ref.file);
    ensureR2(existsFn(full) && hashFn(full) === ref.sha256, 'TIMER_DIAG_PRESERVED_DRIFT_' + key);
  }

  if (requireReceipt) {
    ensureR2(
      receipt &&
        typeof receipt === 'object' &&
        receipt.format === TIMER_DIAG_RECEIPT_FORMAT &&
        receipt.runId === TIMER_DIAG_RUN_ID &&
        receipt.packetSha256 === packetSha256 &&
        receipt.sourceInventorySha256 === inventorySha256 &&
        receipt.buildAndRunAuthorized === true &&
        receipt.attemptsAuthorized === 1 &&
        receipt.attemptConsumed === false &&
        receipt.automaticRetry === false &&
        receipt.r2WorkloadAuthorized === false &&
        receipt.r2LedgerTouchForbidden === true &&
        receipt.noGlobalTimerMutation === true &&
        receipt.stage8Acceptance === false,
      'TIMER_DIAG_RECEIPT_INVALID',
    );
  }

  return {
    verified: true,
    nativeExecuted: false,
    packetSha256,
    sourceInventorySha256: inventorySha256,
    sourceCount: expectedKeys.length,
    scheduleSha256: sched.sha256,
    receiptVerified: Boolean(requireReceipt),
  };
}

export function buildTimerDiagBinaryV1({
  packet,
  packetSha256,
  root = repository,
  spawnCompiler = (exe, args, opts) => spawnSync(exe, args, opts),
  hashFn = (full) => fileHash(full),
  existsFn = (full) => fs.existsSync(full),
  writeExclusiveFn = (full, text) => {
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text, { flag: 'wx' });
  },
  nowIso = () => new Date().toISOString(),
} = {}) {
  const build = packet.buildSpec;
  const srcFull = path.resolve(root, TIMER_DIAG_SOURCE_REL);
  const binFull = path.resolve(root, TIMER_DIAG_BINARY_REL);
  const provFull = path.resolve(root, TIMER_DIAG_PROVENANCE_REL);

  ensureR2(!existsFn(binFull), 'TIMER_DIAG_BINARY_ALREADY_EXISTS');
  ensureR2(!existsFn(provFull), 'TIMER_DIAG_PROVENANCE_ALREADY_EXISTS');
  const srcBefore = hashFn(srcFull);
  ensureR2(srcBefore === packet.sourcePins[TIMER_DIAG_SOURCE_REL], 'TIMER_DIAG_SOURCE_SHA_BEFORE_COMPILE');

  const res = spawnCompiler(build.compilerExecutable, build.commandArgs, {
    cwd: root,
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  });

  const srcAfter = hashFn(srcFull);
  const binExists = existsFn(binFull);
  const binSha = binExists ? hashFn(binFull) : null;
  const ok = !res.error && res.status === 0 && (res.stdout || '') === '' && (res.stderr || '') === '' && binExists && srcBefore === srcAfter;

  const provenance = {
    kind: 'm3-timer-diag-v1-build-provenance',
    builtAtUtc: nowIso(),
    packetSha256,
    buildPassed: ok,
    compiler: { executable: build.compilerExecutable, sha256: build.compilerSha256 },
    commandArgs: build.commandArgs,
    source: { file: TIMER_DIAG_SOURCE_REL, sha256: srcBefore, sha256AfterCompile: srcAfter, stable: srcBefore === srcAfter },
    binary: { file: TIMER_DIAG_BINARY_REL, exists: binExists, sha256: binSha },
    buildOutput: { exitCode: res.status, signal: res.signal ?? null, error: res.error ? String(res.error) : null, stdout: res.stdout || '', stderr: res.stderr || '' },
  };
  writeExclusiveFn(provFull, JSON.stringify(provenance, null, 2) + '\n');
  ensureR2(ok, 'TIMER_DIAG_COMPILE_FAILED');
  return { binaryFile: TIMER_DIAG_BINARY_REL, binarySha256: binSha, provenanceFile: TIMER_DIAG_PROVENANCE_REL, provenance };
}

/** Arm A: Stock Node.js setTimeout wakeup benchmark on the exact deterministic schedule. */
export async function runNodeSetTimeoutArmV1({
  schedule,
  now = () => performance.now(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  eluFn = (prev) => performance.eventLoopUtilization(prev),
} = {}) {
  const eluStart = eluFn();
  const anchor = now();
  const latenessMs = [];
  let rearmCount = 0;
  const handles = new Set();

  try {
    await new Promise((resolve, reject) => {
      let remaining = schedule.length;
      for (const item of schedule) {
        const target = anchor + item.offsetMs;
        const arm = (isRearm) => {
          const delay = isRearm ? Math.max(1, Math.ceil(target - now())) : Math.max(0, target - now());
          const h = setTimer(() => {
            handles.delete(h);
            const at = now();
            if (at < target) {
              rearmCount++;
              arm(true);
              return;
            }
            latenessMs.push(at - target);
            remaining--;
            if (remaining === 0) resolve();
          }, delay);
          handles.add(h);
        };
        arm(false);
      }
      const guard = setTimer(() => reject(new Error('TIMER_DIAG_SETTIMEOUT_WATCHDOG')), 15000);
      handles.add(guard);
    });
  } finally {
    for (const h of handles) clearTimer(h);
    handles.clear();
  }

  const eluDelta = eluFn(eluStart);
  return {
    arm: 'node_setTimeout_baseline',
    sampleCount: latenessMs.length,
    rearmCount,
    eluUtilizationPct: r3(eluDelta.utilization * 100),
    stats: summarizeLatenessMsV1(latenessMs),
    latenessMs: latenessMs.map(r3),
  };
}

/** Arm C: End-to-end process-scoped C# high-res waitable timer -> stdout pipe -> Node.js libuv IOCP wakeup. */
export async function runPipePacerArmV1({
  binaryFullPath,
  schedule,
  spawnChild = (exe, args, opts) => spawn(exe, args, opts),
  now = () => performance.now(),
  eluFn = (prev) => performance.eventLoopUtilization(prev),
} = {}) {
  const eluStart = eluFn();
  const child = spawnChild(binaryFullPath, ['--pipe-ticks'], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let stdoutBuf = '';
  let stderrText = '';
  let nodeAnchor = null;
  let doneMeta = null;
  const ticks = [];
  const nodeLatenessMs = [];
  const helperLatenessMs = [];
  const pipeDeliveryDeltaMs = [];

  await new Promise((resolve, reject) => {
    const watchdog = setTimeout(() => {
      try { child.kill(); } catch {}
      reject(new Error('TIMER_DIAG_PIPE_ARM_WATCHDOG'));
    }, 15000);

    const finish = (err) => {
      clearTimeout(watchdog);
      if (err) reject(err);
      else resolve();
    };

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { stderrText += chunk; });

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      const recvAt = now();
      stdoutBuf += chunk;
      let nl;
      while ((nl = stdoutBuf.indexOf('\n')) !== -1) {
        const line = stdoutBuf.slice(0, nl).trim();
        stdoutBuf = stdoutBuf.slice(nl + 1);
        if (!line || line === 'READY') continue;
        const parts = line.split(',');
        if (parts[0] === 'ANCHOR') {
          nodeAnchor = recvAt - Number(parts[1]);
        } else if (parts[0] === 'T' && parts.length === 4) {
          if (nodeAnchor === null) {
            finish(new Error('TIMER_DIAG_PIPE_TICK_BEFORE_ANCHOR'));
            return;
          }
          const idx = Number(parts[1]);
          const targetMs = Number(parts[2]);
          const helperActualMs = Number(parts[3]);
          const nodeElapsedMs = recvAt - nodeAnchor;
          const helperLat = helperActualMs - targetMs;
          const nodeLat = nodeElapsedMs - targetMs;
          helperLatenessMs.push(helperLat);
          nodeLatenessMs.push(nodeLat);
          pipeDeliveryDeltaMs.push(nodeElapsedMs - helperActualMs);
          ticks.push({ id: idx, targetMs: r3(targetMs), helperLatMs: r3(helperLat), nodeLatMs: r3(nodeLat) });
        } else if (parts[0] === 'DONE' && parts.length === 4) {
          doneMeta = {
            beforeCurRes100ns: Number(parts[1]),
            afterCurRes100ns: Number(parts[2]),
            globalTimerResUnchanged: parts[3] === '1',
          };
        } else if (parts[0] === 'ERR') {
          finish(new Error('TIMER_DIAG_PIPE_HELPER_' + line));
          return;
        }
      }
    });

    child.stdin.on('error', () => {});
    child.on('error', (err) => finish(err));
    child.on('close', (code) => {
      if (code !== 0) finish(new Error(`TIMER_DIAG_PIPE_EXIT_${code}:${stderrText}`));
      else finish(null);
    });

    for (const item of schedule) {
      child.stdin.write(`S,${item.id},${item.offsetMs}\n`);
    }
    child.stdin.write('GO\n');
    child.stdin.end();
  });

  const eluDelta = eluFn(eluStart);
  ensureR2(ticks.length === schedule.length, 'TIMER_DIAG_PIPE_TICK_COUNT_MISMATCH');
  ensureR2(doneMeta && typeof doneMeta.globalTimerResUnchanged === 'boolean', 'TIMER_DIAG_PIPE_DONE_MISSING');

  return {
    arm: 'high_res_waitable_timer_pipe_to_node',
    sampleCount: ticks.length,
    eluUtilizationPct: r3(eluDelta.utilization * 100),
    globalTimerRes: doneMeta,
    helperWakeupStats: summarizeLatenessMsV1(helperLatenessMs),
    nodePipeWakeupStats: summarizeLatenessMsV1(nodeLatenessMs),
    pipeDeliveryDeltaStats: summarizeLatenessMsV1(pipeDeliveryDeltaMs),
    nodeLatenessMs: nodeLatenessMs.map(r3),
  };
}

export function classifyTimerDiagOutcomeV1({ setTimeoutArm, selfTestArm, pipeArm }) {
  const highResSupported = selfTestArm?.highResTimerSupported === true && selfTestArm?.selfTestOk === true;
  const globalUnchanged = selfTestArm?.after?.unchanged === true && pipeArm?.globalTimerRes?.globalTimerResUnchanged === true;
  const pipeMin = pipeArm?.nodePipeWakeupStats?.minMs ?? -Infinity;
  const pipeP99 = pipeArm?.nodePipeWakeupStats?.p99Ms ?? Infinity;
  const pipeMax = pipeArm?.nodePipeWakeupStats?.maxMs ?? Infinity;
  const pipeElu = pipeArm?.eluUtilizationPct ?? Infinity;
  const setTimeoutP99 = setTimeoutArm?.stats?.p99Ms ?? Infinity;
  const criteria = { targetPipeMinMs: -0.5, targetPipeP99Ms: 2.0, targetPipeMaxMs: 10.0, maxPipeEluPct: 10.0 };

  if (!highResSupported || !globalUnchanged) {
    return {
      classification: 'HIGH_RES_TIMER_UNAVAILABLE_OR_UNSAFE',
      supportsM3V3PipePacer: false,
      observed: { setTimeoutP99Ms: setTimeoutP99, pipeMinMs: pipeMin, pipeP99Ms: pipeP99, pipeMaxMs: pipeMax, pipeEluPct: pipeElu },
      criteria,
    };
  }
  const viable = pipeMin >= -0.5 && pipeP99 <= 2.0 && pipeMax <= 10.0 && pipeElu <= 10.0;
  return {
    classification: viable ? 'HIGH_RES_PIPE_PACER_VIABLE' : 'HIGH_RES_PIPE_PACER_INSUFFICIENT_MARGIN',
    supportsM3V3PipePacer: viable,
    observed: { setTimeoutP99Ms: setTimeoutP99, pipeMinMs: pipeMin, pipeP99Ms: pipeP99, pipeMaxMs: pipeMax, pipeEluPct: pipeElu },
    criteria,
  };
}

export async function executeTimerDiagV1({
  packetPath = TIMER_DIAG_PACKET_REL,
  receiptPath = TIMER_DIAG_RECEIPT_REL,
  root = repository,
  spawnCompiler,
  spawnSelfTest = (exe, args, opts) => spawnSync(exe, args, opts),
  spawnPipeChild,
  now = () => performance.now(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  eluFn = (prev) => performance.eventLoopUtilization(prev),
  nowIso = () => new Date().toISOString(),
  syntheticMode = false,
} = {}) {
  const receiptFull = path.resolve(root, receiptPath);
  ensureR2(fs.existsSync(receiptFull), 'TIMER_DIAG_RECEIPT_MISSING');
  const receipt = JSON.parse(fs.readFileSync(receiptFull, 'utf8'));
  const verified = verifyTimerDiagPacketV1({ packetPath, receipt, requireReceipt: true, root });
  const packet = JSON.parse(fs.readFileSync(path.resolve(root, packetPath), 'utf8'));

  // Exclusive start marker BEFORE any compilation or native spawn
  const markerFull = path.resolve(root, TIMER_DIAG_MARKER_REL);
  ensureR2(!fs.existsSync(markerFull), 'TIMER_DIAG_ATTEMPT_ALREADY_CONSUMED');
  fs.mkdirSync(path.dirname(markerFull), { recursive: true });
  fs.writeFileSync(
    markerFull,
    JSON.stringify({
      runId: TIMER_DIAG_RUN_ID,
      startedAtUtc: nowIso(),
      packetSha256: verified.packetSha256,
      sourceInventorySha256: verified.sourceInventorySha256,
      syntheticMode: Boolean(syntheticMode),
    }, null, 2) + '\n',
    { flag: 'wx' },
  );

  // Build helper once (one-build-and-freeze)
  const build = buildTimerDiagBinaryV1({
    packet,
    packetSha256: verified.packetSha256,
    root,
    spawnCompiler,
    nowIso,
  });

  const sched = buildMicroDiagScheduleV1(packet.scheduleSpec);

  // Arm A: Node setTimeout baseline
  const setTimeoutArm = await runNodeSetTimeoutArmV1({
    schedule: sched.schedule,
    now,
    setTimer,
    clearTimer,
    eluFn,
  });

  // Arm B: C# read-only NtQueryTimerResolution + in-process high-res waitable timer self-test
  const binFull = path.resolve(root, TIMER_DIAG_BINARY_REL);
  const selfRes = spawnSelfTest(binFull, ['--query-and-self-test'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true,
  });
  ensureR2(!selfRes.error && (selfRes.status === 0 || selfRes.status === 1) && (selfRes.stderr || '') === '' && (selfRes.stdout || '').trim().length > 0, 'TIMER_DIAG_SELFTEST_FAILED');
  const selfTestRaw = JSON.parse(selfRes.stdout.trim());
  const selfTestArm = {
    ...selfTestRaw,
    stats: Array.isArray(selfTestRaw.latenessMs) && selfTestRaw.latenessMs.length > 0 ? summarizeLatenessMsV1(selfTestRaw.latenessMs) : null,
  };

  // Arm C: End-to-end C# high-res waitable timer -> stdout pipe -> Node libuv IOCP wakeup (only if supported in Arm B)
  const pipeArm =
    selfTestArm.highResTimerSupported === true && selfTestArm.selfTestOk === true
      ? await runPipePacerArmV1({
          binaryFullPath: binFull,
          schedule: sched.schedule,
          spawnChild: spawnPipeChild,
          now,
          eluFn,
        })
      : { arm: 'high_res_waitable_timer_pipe_to_node', skippedReason: 'HIGH_RES_TIMER_UNSUPPORTED_IN_ARM_B', globalTimerRes: null };

  const decision = classifyTimerDiagOutcomeV1({ setTimeoutArm, selfTestArm, pipeArm });

  // Re-verify preserved R2 ledger/V2/V8 untouched after run
  const preservedAfter = {};
  for (const [k, ref] of Object.entries(TIMER_DIAG_PRESERVED_PINS)) {
    const actual = fileHash(path.resolve(root, ref.file));
    ensureR2(actual === ref.sha256, 'TIMER_DIAG_POST_RUN_PRESERVED_DRIFT_' + k);
    preservedAfter[k] = actual;
  }

  const summary = {
    format: 'stressforge-m3-timer-diag-v1-summary',
    completedAtUtc: nowIso(),
    runId: TIMER_DIAG_RUN_ID,
    syntheticMode: Boolean(syntheticMode),
    packetSha256: verified.packetSha256,
    sourceInventorySha256: verified.sourceInventorySha256,
    scheduleSha256: sched.sha256,
    host: {
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      osRelease: os.release(),
      logicalCpus: os.cpus().length,
      freeMemMiBAtEnd: r3(os.freemem() / 1048576),
    },
    build: { binaryFile: build.binaryFile, binarySha256: build.binarySha256, provenanceFile: build.provenanceFile },
    armA_nodeSetTimeout: setTimeoutArm,
    armB_win32QueryAndSelfTest: selfTestArm,
    armC_highResPipeToNode: pipeArm,
    decision,
    preservedAfter,
    r2LedgerUnmodified: true,
    stage8Complete: false,
  };

  const summaryRel = `${TIMER_DIAG_OUTPUT_REL}/timer-diag-summary.json`;
  const manifestRel = `${TIMER_DIAG_OUTPUT_REL}/manifest.json`;
  fs.writeFileSync(path.resolve(root, summaryRel), JSON.stringify(summary, null, 2) + '\n', { flag: 'wx' });

  const manifestFiles = {
    'execution-started.json': fileHash(markerFull),
    'timer-diag-v1-build-provenance.json': fileHash(path.resolve(root, TIMER_DIAG_PROVENANCE_REL)),
    'timer-diag-summary.json': fileHash(path.resolve(root, summaryRel)),
  };
  fs.writeFileSync(
    path.resolve(root, manifestRel),
    JSON.stringify({ runId: TIMER_DIAG_RUN_ID, packetSha256: verified.packetSha256, files: manifestFiles }, null, 2) + '\n',
    { flag: 'wx' },
  );

  return { ok: true, summaryRel, manifestRel, decision, binarySha256: build.binarySha256 };
}

export function verifyTimerDiagSavedRunV1({ runDir = TIMER_DIAG_OUTPUT_REL, root = repository } = {}) {
  const dirFull = path.resolve(root, runDir);
  const manifestFull = path.join(dirFull, 'manifest.json');
  ensureR2(fs.existsSync(manifestFull), 'TIMER_DIAG_MANIFEST_MISSING');
  const manifest = JSON.parse(fs.readFileSync(manifestFull, 'utf8'));
  for (const [name, expectedSha] of Object.entries(manifest.files || {})) {
    const f = path.join(dirFull, name);
    ensureR2(fs.existsSync(f) && fileHash(f) === expectedSha, 'TIMER_DIAG_ARTIFACT_DRIFT_' + name);
  }
  const summary = JSON.parse(fs.readFileSync(path.join(dirFull, 'timer-diag-summary.json'), 'utf8'));
  ensureR2(summary.runId === TIMER_DIAG_RUN_ID && summary.r2LedgerUnmodified === true && summary.stage8Complete === false, 'TIMER_DIAG_SUMMARY_INVALID');
  ensureR2(summary.armB_win32QueryAndSelfTest?.after?.unchanged === true, 'TIMER_DIAG_GLOBAL_RES_MUTATED');
  ensureR2(summary.armC_highResPipeToNode?.globalTimerRes?.globalTimerResUnchanged === true, 'TIMER_DIAG_PIPE_GLOBAL_RES_MUTATED');
  return {
    verified: true,
    nativeExecuted: false,
    runId: summary.runId,
    classification: summary.decision?.classification,
    supportsM3V3PipePacer: summary.decision?.supportsM3V3PipePacer,
    filesVerified: Object.keys(manifest.files).length,
  };
}
