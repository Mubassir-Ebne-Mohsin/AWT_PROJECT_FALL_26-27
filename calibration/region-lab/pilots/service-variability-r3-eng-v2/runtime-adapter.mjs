import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { check, freeze, hash, R2_RULES_SHA256, RULES } from '../service-variability-r3-eng/eng-contract.mjs';
import { runEngineeringScreen } from '../service-variability-r3-eng/driver.mjs';
import {
  queryAcPowerViaBrokerV5,
  FROZEN_BROKER_V5_EXE_SHA256,
  FROZEN_POWER_V2_EXE_SHA256,
  FROZEN_BROKER_V5_SRC_SHA256,
  FROZEN_POWER_V2_SRC_SHA256,
} from './broker-v5-adapter.mjs';
import { runWorkerSession } from './worker-protocol.mjs';
import { createPhasedMonitor } from './monitor-sampler.mjs';

export const R3_V2_VERSION = 'RL-SV-P1-R3-ENG-2';

const repoRoot = fs.realpathSync(fileURLToPath(new URL('../../../../', import.meta.url)));
const baseline = JSON.parse(fs.readFileSync(new URL('./baseline.json', import.meta.url), 'utf8'));

const shaFile = file => {
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(65536);
  const h = createHash('sha256');
  try {
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null))) h.update(buf.subarray(0, n));
    return h.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
};

export function verifyV2ProtectedBaseline() {
  check(baseline.head === 'ba246e651c7b4adc1f2ebe364bd28dfeb5819f20', 'BASELINE_HEAD');
  check(baseline.files.length === 190, 'V2_BASELINE_COUNT');
  for (const row of baseline.files) {
    check(typeof row.path === 'string' && !row.path.includes('..') && !row.path.includes('\\') && !path.isAbsolute(row.path) && !/(^|\/)\.env(?:\.|$)/.test(row.path), 'BASELINE_PATH');
    const resolved = path.resolve(repoRoot, row.path);
    check(fs.realpathSync(resolved) === resolved && shaFile(resolved) === row.sha256, 'PROTECTED_SOURCE_CHANGED:' + row.path);
  }
  const helperMap = new Map(baseline.nativeHelpers.map(h => [h.path, h.sha256]));
  check(helperMap.get('calibration/region-lab/native/timing-r2-win32-job-broker-v5.exe') === FROZEN_BROKER_V5_EXE_SHA256, 'BROKER_V5_EXE_PIN');
  check(helperMap.get('calibration/region-lab/native/timing-r2-win32-power-status-v2.exe') === FROZEN_POWER_V2_EXE_SHA256, 'POWER_V2_EXE_PIN');
  for (const exe of baseline.nativeHelpers) {
    const resolved = path.resolve(repoRoot, exe.path);
    check(fs.realpathSync(resolved) === resolved && shaFile(resolved) === exe.sha256, 'NATIVE_HELPER_CHANGED:' + exe.path);
  }
  const srcMap = new Map(baseline.nativeSources.map(s => [s.path, s.sha256]));
  check(srcMap.get('calibration/region-lab/native/timing-r2-win32-job-broker-v5.cs') === FROZEN_BROKER_V5_SRC_SHA256, 'BROKER_V5_SRC_PIN');
  check(srcMap.get('calibration/region-lab/native/timing-r2-win32-power-status-v2.cs') === FROZEN_POWER_V2_SRC_SHA256, 'POWER_V2_SRC_PIN');
  for (const src of baseline.nativeSources) {
    const resolved = path.resolve(repoRoot, src.path);
    check(fs.realpathSync(resolved) === resolved && shaFile(resolved) === src.sha256, 'NATIVE_SOURCE_CHANGED:' + src.path);
  }
  check(hash(RULES) === R2_RULES_SHA256, 'RULES_DRIFT_FROM_R2');
  return freeze({
    verified: true,
    files: baseline.files.length,
    nativeHelpers: baseline.nativeHelpers.length,
    nativeSources: baseline.nativeSources.length,
    baselineHash: hash(baseline),
  });
}

// Wires frozen Broker v5 (AC power-status query), worker stdio protocol (monotonic handshake +
// bounded NDJSON rows), and 500 ms phased monitoring (through persisting & cleanup) into
// the unchanged R3 driver.mjs. Purely injectable — zero real processes spawned offline.
export function createRuntimeAdapter({
  brokerTransportFactory,
  workerTransportFactory,
  sampleHost,
  persistCase,
  ledgerStore,
  artifactStore,
  clock,
  setIntervalFn,
  clearIntervalFn,
  sessionId = 'r3-eng-v2-session',
  mode = 'SYNTHETIC',
}) {
  check(typeof brokerTransportFactory === 'function', 'ADAPTER_BROKER_FACTORY_REQUIRED');
  check(typeof workerTransportFactory === 'function', 'ADAPTER_WORKER_FACTORY_REQUIRED');
  check(typeof sampleHost === 'function', 'ADAPTER_HOST_SAMPLER_REQUIRED');
  check(clock && typeof clock.nowMs === 'function' && typeof clock.nowNs === 'function' && typeof clock.isoNow === 'function', 'ADAPTER_CLOCK_REQUIRED');

  async function prelaunchProbe() {
    const hostSnap = await sampleHost('prelaunch');
    const power = await queryAcPowerViaBrokerV5({
      sessionId,
      transportFactory: brokerTransportFactory,
      clock,
    });
    return {
      availableMiB: hostSnap.availableMiB,
      logicalCpus: hostSnap.logicalCpus,
      acOnline: power.acOnline,
      powerProof: power,
    };
  }

  async function caseExecutor(plan, timeouts) {
    const monitor = createPhasedMonitor({
      clock,
      sampleHost,
      setIntervalFn,
      clearIntervalFn,
    });
    await monitor.start();
    const workerTransport = await workerTransportFactory(plan, { mode });
    let session;
    try {
      session = await runWorkerSession({
        plan,
        transport: workerTransport,
        clock,
        timeouts,
        onPhaseChange: async phase => { await monitor.setPhase(phase); },
      });
      await monitor.setPhase('persisting');
      if (typeof persistCase === 'function') {
        await persistCase(plan.caseId, session, monitor);
      }
      await monitor.setPhase('cleanup');
    } catch (err) {
      await monitor.stop().catch(() => {});
      throw err;
    }
    const monitorReport = await monitor.stop();
    return {
      handshake: session.handshake,
      capture: session.capture,
      monitoring: monitorReport.samples,
      cleanupProof: session.cleanupProof,
      monitorReport,
    };
  }

  return Object.freeze({
    version: R3_V2_VERSION,
    osContainmentScope: 'POWER_STATUS_V2_HELPER_VIA_BROKER_V5_ONLY_NODE_WORKER_OUTSIDE_BROKER_V5',
    prelaunchProbe,
    caseExecutor,
    run(params) {
      return runEngineeringScreen({
        ...params,
        mode,
        prelaunchProbe,
        ledgerStore,
        caseExecutor,
        artifactStore,
        clock,
      });
    },
  });
}
