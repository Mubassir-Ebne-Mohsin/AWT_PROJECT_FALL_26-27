import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { check, freeze, hash, R2_RULES_SHA256, RULES } from '../service-variability-r3-eng/eng-contract.mjs';
import { runEngineeringScreen } from '../service-variability-r3-eng/driver.mjs';
import { createPhasedMonitor } from '../service-variability-r3-eng-v2/monitor-sampler.mjs';
import {
  QUALIFIED_V6_DLL_SHA256,
  QUALIFIED_V6_PACKET_SHA256,
  PINNED_NODE_SHA256,
  PINNED_POWER_HELPER_SHA256,
  runV6ContainedCase,
} from './v6-host-adapter.mjs';

export const R3_V3_VERSION = 'RL-SV-P1-R3-ENG-3';

const defaultRepoRoot = () => fs.realpathSync(fileURLToPath(new URL('../../../../', import.meta.url)));

const shaFile = (file) => {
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

export function verifyV3ProtectedBaseline(repoRoot = defaultRepoRoot()) {
  const qualPacketPath = path.join(repoRoot, 'docs/audit/region-lab-owned-host-v6-qual/packet.json');
  check(shaFile(qualPacketPath) === QUALIFIED_V6_PACKET_SHA256, 'V6_QUAL_PACKET_HASH_MISMATCH');
  const qualPacket = JSON.parse(fs.readFileSync(qualPacketPath, 'utf8'));

  check(qualPacket.protectedFiles.length === 224, 'V3_BASELINE_COUNT');
  for (const row of qualPacket.protectedFiles) {
    check(typeof row.path === 'string' && !row.path.includes('..') && !path.isAbsolute(row.path), 'BASELINE_PATH');
    const resolved = path.resolve(repoRoot, row.path);
    check(shaFile(resolved) === row.sha256, 'PROTECTED_SOURCE_CHANGED:' + row.path);
  }

  check(shaFile(qualPacket.candidateDll.path) === QUALIFIED_V6_DLL_SHA256, 'V6_DLL_HASH_MISMATCH');
  check(shaFile(qualPacket.runtime.nodeExe) === PINNED_NODE_SHA256, 'NODE_EXE_HASH_MISMATCH');
  check(shaFile(qualPacket.powerHelper.path) === PINNED_POWER_HELPER_SHA256, 'POWER_HELPER_HASH_MISMATCH');

  const qualResultPath = path.join(repoRoot, 'docs/audit/region-lab-owned-host-v6-qual/qual-result.json');
  const qualResult = JSON.parse(fs.readFileSync(qualResultPath, 'utf8').replace(/^\uFEFF/, ''));
  check(qualResult.status === 'PASS' && qualResult.nativeQualified === true, 'V6_NOT_QUALIFIED');

  check(hash(RULES) === R2_RULES_SHA256, 'RULES_DRIFT_FROM_R2');
  return freeze({
    verified: true,
    protectedFiles: qualPacket.protectedFiles.length,
    v6DllSha256: QUALIFIED_V6_DLL_SHA256,
    v6QualPacketSha256: QUALIFIED_V6_PACKET_SHA256,
    v6QualResultSha256: shaFile(qualResultPath),
    nodeSha256: PINNED_NODE_SHA256,
    powerHelperSha256: PINNED_POWER_HELPER_SHA256,
    rulesSha256: R2_RULES_SHA256,
  });
}

/**
 * Wires the qualified V6 Win32 Job host contract (file-based stdout/stderr,
 * NUL stdin, 0x2308 / 256 MiB / ActiveProcessLimit=2), power-status-v2 probe,
 * and 500 ms phased monitor into the unchanged R3 driver.
 */
export function createRuntimeAdapterV3({
  powerProbe,
  hostLauncherFactory,
  sampleHost,
  persistCase,
  ledgerStore,
  artifactStore,
  clock,
  setIntervalFn,
  clearIntervalFn,
  mode = 'SYNTHETIC',
  physicalEvidenceToken = null,
}) {
  check(typeof powerProbe === 'function', 'ADAPTER_POWER_PROBE_REQUIRED');
  check(typeof hostLauncherFactory === 'function', 'ADAPTER_HOST_LAUNCHER_FACTORY_REQUIRED');
  check(typeof sampleHost === 'function', 'ADAPTER_HOST_SAMPLER_REQUIRED');
  check(clock && typeof clock.nowMs === 'function' && typeof clock.nowNs === 'function' && typeof clock.isoNow === 'function', 'ADAPTER_CLOCK_REQUIRED');

  async function prelaunchProbe() {
    const hostSnap = await sampleHost('prelaunch');
    const acStatus = await powerProbe();
    return {
      availableMiB: hostSnap.availableMiB,
      logicalCpus: hostSnap.logicalCpus,
      acOnline: acStatus === 'Online' || acStatus === true,
      acStatus,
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
    const hostLauncher = await hostLauncherFactory(plan, { mode });
    let result;
    try {
      result = await runV6ContainedCase({
        plan,
        hostLauncher,
        clock,
        timeouts,
        physicalEvidenceToken,
        onPhaseChange: async (phase) => { await monitor.setPhase(phase); },
      });
      await monitor.setPhase('persisting');
      if (typeof persistCase === 'function') {
        await persistCase(plan.caseId, result, monitor);
      }
      await monitor.setPhase('cleanup');
    } catch (err) {
      await monitor.stop().catch(() => {});
      throw err;
    }
    const monitorReport = await monitor.stop();
    return {
      handshake: result.handshake,
      capture: result.capture,
      monitoring: monitorReport.samples,
      cleanupProof: result.cleanupProof,
      monitorReport,
      limitsReadback: result.limitsReadback,
    };
  }

  return Object.freeze({
    version: R3_V3_VERSION,
    nodeWorkerOsJobContainmentBound: true,
    physicalRuntimeAdapterBound: true,
    osContainmentScope: 'NODE_WORKER_CONTAINED_IN_QUALIFIED_V6_WIN32_JOB_AND_POWER_VIA_FROZEN_HELPER_V2',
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
