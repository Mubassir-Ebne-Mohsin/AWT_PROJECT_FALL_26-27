// Stage 5 prep host preflight, V2 source pin verification, and P14 packet integrity gate.
// Read-only by default; never spawns the power helper unless runStage5HostPreflight() executes
// without an injected readAcStatus probe. Zero edits to P14, P12, r1.4, or native binaries.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  STAGE4_QUALIFICATION_PINS,
  assertWindowsBackslashPath,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/stage4-qualification-pins.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_REPO_ROOT = path.win32.resolve(HERE, '..\\..\\..');
export const DEFAULT_P14_DIR = path.win32.join(
  DEFAULT_REPO_ROOT,
  'docs\\audit\\region-lab-calibration-confirmatory-exec-r1-p14'
);

export const STAGE5_HOST_GATES = Object.freeze({
  requiredPlatform: 'win32',
  requiredArch: 'x64',
  minLogicalCpus: 4,
  minAvailableBeforeMiB: 2048,
  minAvailableDuringMiB: 1536,
  requiredAcStatus: 'Online',
  monitorIntervalMs: 500,
  monitorMaxGapMs: 1000,
  automaticRetry: false,
});

export const STAGE5_EXPECTED_P14 = Object.freeze({
  packetId: 'rl-sv-confirmatory-r1-p14',
  packetStatus: 'READY_FOR_INDEPENDENT_REVIEW_INACTIVE',
  packetSha256: '8e755d51f9c9f36f131c894cb2350ba30cfd77c84722d30549406dec7ee42db0',
  pinnedFilesCount: 43,
  templatesCount: 6,
});

export const STAGE5_PINNED_V2_SOURCES = Object.freeze({
  scenarioV2Ts: Object.freeze({
    relPath: 'nest-boilerplate\\nest-boilerplate\\src\\modules\\region-lab\\engine\\v2\\scenario-v2.ts',
    sha256: '1e34b978c4bcfe7b3f45d3e9ddb3c715ad8daa8cfeaa67f2d2062bd2c718f251',
  }),
  regionalEngineV2Ts: Object.freeze({
    relPath: 'nest-boilerplate\\nest-boilerplate\\src\\modules\\region-lab\\engine\\v2\\regional-engine-v2.ts',
    sha256: '935ae8a8f94cb65c8fab6a9f8924fde5448b73c20b8bb036b515341e89e239f0',
  }),
});

export const STAGE5_POWER_HELPER = Object.freeze({
  relPath: 'calibration\\region-lab\\native\\timing-r2-win32-power-status-v2.exe',
  sha256: STAGE4_QUALIFICATION_PINS.pinnedPowerHelperSha256,
});

export const STAGE5_TEMPLATE_FILES = Object.freeze([
  'continuation.fit-1-to-fit-2.json',
  'continuation.fit-2-to-heldout-1.json',
  'continuation.heldout-1-to-heldout-2.json',
  'continuation.heldout-2-to-heldout-3.json',
  'continuation.heldout-3-to-offline.json',
  'continuation.offline-1-to-offline-2.json',
]);

const HEX64_RE = /^[a-f0-9]{64}$/;

export function hashRegularFileSync(filePath) {
  const st = fs.lstatSync(filePath);
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new Error(`HASH_TARGET_UNSAFE:${filePath}`);
  }
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function readRegularJsonSync(filePath, label) {
  const st = fs.lstatSync(filePath);
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new Error(`JSON_TARGET_UNSAFE:${label}:${filePath}`);
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function isPlainObject(v) {
  if (v == null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function verifyExactQualificationPins(pinsObj) {
  if (!isPlainObject(pinsObj)) {
    return { ok: false, error: 'QUALIFICATION_PINS_MISSING' };
  }
  const expectedEntries = Object.entries(STAGE4_QUALIFICATION_PINS);
  const actualKeys = Reflect.ownKeys(pinsObj);
  if (actualKeys.length !== expectedEntries.length) {
    return { ok: false, error: `QUALIFICATION_PINS_KEY_COUNT_MISMATCH:${actualKeys.length}!=${expectedEntries.length}` };
  }
  for (const [key, expectedVal] of expectedEntries) {
    const desc = Object.getOwnPropertyDescriptor(pinsObj, key);
    if (!desc || 'get' in desc || 'set' in desc || typeof desc.value !== 'string' || desc.value !== expectedVal) {
      return { ok: false, error: `QUALIFICATION_PINS_MISMATCH:${key}` };
    }
  }
  return { ok: true, error: null };
}

export function verifyV2EngineSources({
  repoRoot = DEFAULT_REPO_ROOT,
  hashFile = hashRegularFileSync,
} = {}) {
  const failures = [];
  const results = {};
  const resolvedRoot = path.win32.resolve(repoRoot.replace(/\//g, '\\'));
  assertWindowsBackslashPath(resolvedRoot, 'repoRoot');

  for (const [key, spec] of Object.entries(STAGE5_PINNED_V2_SOURCES)) {
    const fullPath = path.win32.join(resolvedRoot, spec.relPath);
    try {
      assertWindowsBackslashPath(fullPath, key);
      if (hashFile === hashRegularFileSync && !fs.existsSync(fullPath)) {
        failures.push(`V2_SOURCE_MISSING:${key}:${fullPath}`);
        results[key] = { path: fullPath, expectedSha256: spec.sha256, actualSha256: null, ok: false };
        continue;
      }
      const actualSha256 = hashFile(fullPath);
      const ok = actualSha256 === spec.sha256;
      if (!ok) {
        failures.push(`V2_SOURCE_HASH_MISMATCH:${key}:expected=${spec.sha256}:actual=${actualSha256}`);
      }
      results[key] = { path: fullPath, expectedSha256: spec.sha256, actualSha256, ok };
    } catch (err) {
      failures.push(`V2_SOURCE_ERROR:${key}:${String(err?.message ?? err)}`);
      results[key] = { path: fullPath, expectedSha256: spec.sha256, actualSha256: null, ok: false };
    }
  }
  return { ok: failures.length === 0, failures, results };
}

export function verifyP14PacketIntegrity({
  repoRoot = DEFAULT_REPO_ROOT,
  p14Dir = DEFAULT_P14_DIR,
  expectedPacketSha256 = STAGE5_EXPECTED_P14.packetSha256,
  hashFile = hashRegularFileSync,
} = {}) {
  const failures = [];
  const resolvedRoot = path.win32.resolve(String(repoRoot).replace(/\//g, '\\'));
  const resolvedP14Dir = path.win32.resolve(String(p14Dir).replace(/\//g, '\\'));
  assertWindowsBackslashPath(resolvedRoot, 'repoRoot');
  assertWindowsBackslashPath(resolvedP14Dir, 'p14Dir');

  if (typeof expectedPacketSha256 !== 'string' || !HEX64_RE.test(expectedPacketSha256)) {
    failures.push('EXPECTED_PACKET_SHA_INVALID');
    return {
      ok: false,
      failures,
      packet: null,
      packetSha256: null,
      receipt: null,
      pinnedFilesVerified: 0,
      templatesCount: 0,
      templatesInactive: false,
      runsDirExists: false,
      qualificationPinsExact: false,
    };
  }

  const packetPath = path.win32.join(resolvedP14Dir, 'packet.json');
  const receiptPath = path.win32.join(resolvedP14Dir, 'approval.confirmatory.json');
  const runsDirExists = fs.existsSync(path.win32.join(resolvedP14Dir, 'runs'));

  if (!fs.existsSync(packetPath)) {
    failures.push(`PACKET_MISSING:${packetPath}`);
    return {
      ok: false,
      failures,
      packet: null,
      packetSha256: null,
      receipt: null,
      pinnedFilesVerified: 0,
      templatesCount: 0,
      templatesInactive: false,
      runsDirExists,
      qualificationPinsExact: false,
    };
  }
  if (!fs.existsSync(receiptPath)) {
    failures.push(`RECEIPT_MISSING:${receiptPath}`);
    return {
      ok: false,
      failures,
      packet: null,
      packetSha256: null,
      receipt: null,
      pinnedFilesVerified: 0,
      templatesCount: 0,
      templatesInactive: false,
      runsDirExists,
      qualificationPinsExact: false,
    };
  }

  let packetSha256 = null;
  let packet = null;
  let receipt = null;
  try {
    packetSha256 = hashFile(packetPath);
    packet = readRegularJsonSync(packetPath, 'packet.json');
    receipt = readRegularJsonSync(receiptPath, 'approval.confirmatory.json');
  } catch (err) {
    failures.push(`P14_READ_ERROR:${String(err?.message ?? err)}`);
    return {
      ok: false,
      failures,
      packet,
      packetSha256,
      receipt,
      pinnedFilesVerified: 0,
      templatesCount: 0,
      templatesInactive: false,
      runsDirExists,
      qualificationPinsExact: false,
    };
  }

  if (packetSha256 !== expectedPacketSha256) {
    failures.push(`PACKET_SHA_MISMATCH:expected=${expectedPacketSha256}:actual=${packetSha256}`);
  }
  if (packet?.packetId !== STAGE5_EXPECTED_P14.packetId) {
    failures.push(`PACKET_ID_MISMATCH:${String(packet?.packetId)}`);
  }
  if (packet?.packetStatus !== STAGE5_EXPECTED_P14.packetStatus) {
    failures.push(`PACKET_STATUS_INVALID:${String(packet?.packetStatus)}`);
  }
  if (
    packet?.liveOsEnforcement !== STAGE4_QUALIFICATION_PINS.requiredLiveOsStatus ||
    packet?.liveProducerCompatibility !== STAGE4_QUALIFICATION_PINS.requiredLiveProducerStatus
  ) {
    failures.push('QUALIFICATION_STATUS_INVALID');
  }

  const qpCheck = verifyExactQualificationPins(packet?.qualificationPins);
  if (!qpCheck.ok) {
    failures.push(qpCheck.error);
  }

  let pinnedFilesVerified = 0;
  if (!Array.isArray(packet?.pinnedFiles) || packet.pinnedFiles.length !== STAGE5_EXPECTED_P14.pinnedFilesCount) {
    failures.push(
      `PINNED_FILES_COUNT_INVALID:expected=${STAGE5_EXPECTED_P14.pinnedFilesCount}:actual=${Array.isArray(packet?.pinnedFiles) ? packet.pinnedFiles.length : 'non-array'}`
    );
  } else {
    const rootWithSep = resolvedRoot.replace(/\\+$/, '') + '\\';
    const rootWithSepLower = rootWithSep.toLowerCase();
    const seen = new Set();

    for (const row of packet.pinnedFiles) {
      if (typeof row?.path !== 'string' || row.path.trim().length === 0) {
        failures.push(`INVALID_PIN_PATH:${String(row?.path)}`);
        continue;
      }
      if (typeof row?.sha256 !== 'string' || !HEX64_RE.test(row.sha256)) {
        failures.push(`INVALID_PIN_SHA:${row.path}`);
        continue;
      }
      const slashed = row.path.replace(/\\/g, '/');
      if (slashed.startsWith('/') || /^[A-Za-z]:/.test(slashed) || slashed.includes('\0')) {
        failures.push(`PIN_PATH_ABSOLUTE_OR_UNSAFE:${row.path}`);
        continue;
      }
      const normPosix = path.posix.normalize(slashed);
      if (normPosix === '..' || normPosix.startsWith('../') || normPosix === '.') {
        failures.push(`PIN_PATH_ESCAPES_ROOT:${row.path}`);
        continue;
      }
      const normKey = normPosix.toLowerCase();
      if (seen.has(normKey)) {
        failures.push(`DUPLICATE_PIN_PATH:${row.path}`);
        continue;
      }
      seen.add(normKey);

      const full = path.win32.resolve(resolvedRoot, normPosix.replace(/\//g, '\\'));
      if (!full.toLowerCase().startsWith(rootWithSepLower)) {
        failures.push(`PIN_PATH_ESCAPES_ROOT:${row.path}`);
        continue;
      }
      try {
        if (hashFile === hashRegularFileSync && !fs.existsSync(full)) {
          failures.push(`PIN_FILE_MISSING:${row.path}`);
          continue;
        }
        const actual = hashFile(full);
        if (actual !== row.sha256) {
          failures.push(`PIN_FILE_HASH_MISMATCH:${row.path}`);
          continue;
        }
        pinnedFilesVerified += 1;
      } catch (err) {
        failures.push(`PIN_FILE_ERROR:${row.path}:${String(err?.message ?? err)}`);
      }
    }
  }

  if (receipt?.format !== 'RL_SV_CONFIRMATORY_APPROVAL_R1') {
    failures.push(`RECEIPT_FORMAT_INVALID:${String(receipt?.format)}`);
  }
  if (receipt?.packetId !== packet?.packetId) {
    failures.push('RECEIPT_PACKET_ID_MISMATCH');
  }
  if (receipt?.packetSha256 !== packetSha256) {
    failures.push('RECEIPT_PACKET_SHA_MISMATCH');
  }
  if (receipt?.packetStatus !== packet?.packetStatus) {
    failures.push('RECEIPT_PACKET_STATUS_MISMATCH');
  }

  let templatesCount = 0;
  let templatesInactive = true;
  for (const tf of STAGE5_TEMPLATE_FILES) {
    const tfPath = path.win32.join(resolvedP14Dir, tf);
    if (!fs.existsSync(tfPath)) {
      failures.push(`CONTINUATION_TEMPLATE_MISSING:${tf}`);
      templatesInactive = false;
      continue;
    }
    try {
      const obj = readRegularJsonSync(tfPath, tf);
      if (obj?.packetId !== packet?.packetId || obj?.packetSha256 !== packetSha256) {
        failures.push(`CONTINUATION_TEMPLATE_BINDING_MISMATCH:${tf}`);
      }
      if (!(obj?.authorized === false && obj?.ownerApproved === false && obj?.templateOnly === true)) {
        templatesInactive = false;
      }
      templatesCount += 1;
    } catch (err) {
      failures.push(`CONTINUATION_TEMPLATE_ERROR:${tf}:${String(err?.message ?? err)}`);
      templatesInactive = false;
    }
  }

  return {
    ok: failures.length === 0,
    failures,
    packet,
    packetSha256,
    receipt,
    pinnedFilesVerified,
    templatesCount,
    templatesInactive,
    runsDirExists,
    qualificationPinsExact: qpCheck.ok,
  };
}

export function readPowerAcStatusSync(
  helperPath = path.win32.join(DEFAULT_REPO_ROOT, STAGE5_POWER_HELPER.relPath),
  { hashFile = hashRegularFileSync } = {}
) {
  assertWindowsBackslashPath(helperPath, 'powerHelperPath');
  const actualSha = hashFile(helperPath);
  if (actualSha !== STAGE5_POWER_HELPER.sha256) {
    throw new Error(`POWER_HELPER_HASH_MISMATCH:expected=${STAGE5_POWER_HELPER.sha256}:actual=${actualSha}`);
  }
  const out = execFileSync(helperPath, [], {
    encoding: 'utf8',
    timeout: 5000,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return String(out ?? '').trim();
}

export function evaluateDuringSamples(
  duringSamples,
  {
    minAvailableDuringMiB = STAGE5_HOST_GATES.minAvailableDuringMiB,
    maxGapMs = STAGE5_HOST_GATES.monitorMaxGapMs,
    requiredAcStatus = STAGE5_HOST_GATES.requiredAcStatus,
  } = {}
) {
  const failures = [];
  if (!Array.isArray(duringSamples) || duringSamples.length === 0) {
    return {
      ok: false,
      samples: 0,
      minFreeMiB: null,
      maxGapMsObserved: null,
      acAlwaysOnline: false,
      failures: ['DURING_SAMPLES_EMPTY'],
    };
  }

  let prevT = null;
  let maxGapMsObserved = 0;
  let minFreeMiB = Infinity;
  let acAlwaysOnline = true;

  for (let i = 0; i < duringSamples.length; i++) {
    const s = duringSamples[i];
    if (!isPlainObject(s)) {
      failures.push(`DURING_SAMPLE_INVALID:${i}`);
      continue;
    }
    if (typeof s.tMs !== 'number' || !Number.isFinite(s.tMs) || s.tMs < 0) {
      failures.push(`DURING_SAMPLE_TIME_INVALID:${i}`);
    } else if (prevT !== null) {
      const gap = s.tMs - prevT;
      if (gap < 0) {
        failures.push(`DURING_SAMPLE_TIME_REGRESSION:${i}:${gap}`);
      } else {
        if (gap > maxGapMsObserved) maxGapMsObserved = gap;
        if (gap > maxGapMs) {
          failures.push(`MONITOR_GAP_EXCEEDED:${gap}>${maxGapMs}`);
        }
      }
      prevT = s.tMs;
    } else {
      prevT = s.tMs;
    }

    if (typeof s.freeMiB !== 'number' || !Number.isFinite(s.freeMiB)) {
      failures.push(`DURING_SAMPLE_RAM_INVALID:${i}`);
    } else {
      if (s.freeMiB < minFreeMiB) minFreeMiB = s.freeMiB;
      if (s.freeMiB < minAvailableDuringMiB) {
        failures.push(`FREE_RAM_BELOW_DURING_MIN:${s.freeMiB}<${minAvailableDuringMiB}`);
      }
    }

    if (s.acStatus !== requiredAcStatus) {
      acAlwaysOnline = false;
      failures.push(`AC_STATUS_NOT_ONLINE_DURING:${String(s.acStatus)}`);
    }
  }

  return {
    ok: failures.length === 0,
    samples: duringSamples.length,
    minFreeMiB: Number.isFinite(minFreeMiB) ? minFreeMiB : null,
    maxGapMsObserved,
    acAlwaysOnline,
    failures,
  };
}

export function runStage5HostPreflight({
  repoRoot = DEFAULT_REPO_ROOT,
  p14Dir = DEFAULT_P14_DIR,
  expectedPacketSha256 = STAGE5_EXPECTED_P14.packetSha256,
  hashFile = hashRegularFileSync,
  powerHelperPath = null,
  platform = process.platform,
  arch = process.arch,
  logicalCpus = os.cpus().length,
  freeMiB = Math.round((os.freemem() / 1048576) * 10) / 10,
  readAcStatus = null,
  duringSamples = undefined,
  verifyPowerHelper = true,
  includeP14 = true,
  includeV2Sources = true,
} = {}) {
  const failures = [];
  const resolvedRoot = path.win32.resolve(String(repoRoot).replace(/\//g, '\\'));
  const resolvedHelperPath = powerHelperPath ?? path.win32.join(resolvedRoot, STAGE5_POWER_HELPER.relPath);
  const usesInjectedProbes =
    readAcStatus !== null ||
    duringSamples !== undefined ||
    hashFile !== hashRegularFileSync ||
    platform !== process.platform ||
    arch !== process.arch;

  if (platform !== STAGE5_HOST_GATES.requiredPlatform) {
    failures.push(`PLATFORM_INVALID:${String(platform)}`);
  }
  if (arch !== STAGE5_HOST_GATES.requiredArch) {
    failures.push(`ARCH_INVALID:${String(arch)}`);
  }
  if (!Number.isSafeInteger(logicalCpus) || logicalCpus < STAGE5_HOST_GATES.minLogicalCpus) {
    failures.push(`LOGICAL_CPUS_BELOW_MIN:${String(logicalCpus)}<${STAGE5_HOST_GATES.minLogicalCpus}`);
  }
  if (typeof freeMiB !== 'number' || !Number.isFinite(freeMiB) || freeMiB < STAGE5_HOST_GATES.minAvailableBeforeMiB) {
    failures.push(`FREE_RAM_BELOW_BEFORE_MIN:${String(freeMiB)}<${STAGE5_HOST_GATES.minAvailableBeforeMiB}`);
  }

  let v2Sources = null;
  if (includeV2Sources) {
    v2Sources = verifyV2EngineSources({ repoRoot: resolvedRoot, hashFile });
    if (!v2Sources.ok) failures.push(...v2Sources.failures);
  }

  let p14 = null;
  if (includeP14) {
    p14 = verifyP14PacketIntegrity({
      repoRoot: resolvedRoot,
      p14Dir,
      expectedPacketSha256,
      hashFile,
    });
    if (!p14.ok) failures.push(...p14.failures);
  }

  let powerHelper = { path: resolvedHelperPath, expectedSha256: STAGE5_POWER_HELPER.sha256, actualSha256: null, ok: true };
  if (verifyPowerHelper) {
    try {
      assertWindowsBackslashPath(resolvedHelperPath, 'powerHelperPath');
      const actualSha = hashFile(resolvedHelperPath);
      const ok = actualSha === STAGE5_POWER_HELPER.sha256;
      powerHelper = { path: resolvedHelperPath, expectedSha256: STAGE5_POWER_HELPER.sha256, actualSha256: actualSha, ok };
      if (!ok) {
        failures.push(`POWER_HELPER_HASH_MISMATCH:expected=${STAGE5_POWER_HELPER.sha256}:actual=${actualSha}`);
      }
    } catch (err) {
      powerHelper = { path: resolvedHelperPath, expectedSha256: STAGE5_POWER_HELPER.sha256, actualSha256: null, ok: false };
      failures.push(`POWER_HELPER_ERROR:${String(err?.message ?? err)}`);
    }
  }

  let acStatus = 'UNKNOWN';
  if (typeof readAcStatus === 'function') {
    try {
      acStatus = String(readAcStatus() ?? '').trim();
      if (acStatus !== STAGE5_HOST_GATES.requiredAcStatus) {
        failures.push(`AC_STATUS_NOT_ONLINE:${acStatus}`);
      }
    } catch (err) {
      acStatus = 'ERROR';
      failures.push(`AC_STATUS_READ_FAILED:${String(err?.message ?? err)}`);
    }
  } else if (powerHelper.ok) {
    try {
      acStatus = readPowerAcStatusSync(resolvedHelperPath, { hashFile });
      if (acStatus !== STAGE5_HOST_GATES.requiredAcStatus) {
        failures.push(`AC_STATUS_NOT_ONLINE:${acStatus}`);
      }
    } catch (err) {
      acStatus = 'ERROR';
      failures.push(`AC_STATUS_READ_FAILED:${String(err?.message ?? err)}`);
    }
  } else {
    acStatus = 'HELPER_UNVERIFIED';
  }

  let during = null;
  if (duringSamples !== undefined) {
    during = evaluateDuringSamples(duringSamples);
    if (!during.ok) failures.push(...during.failures);
  }

  return {
    ok: failures.length === 0,
    failures,
    platform,
    arch,
    logicalCpus,
    freeMiB,
    acStatus,
    during,
    v2Sources,
    p14,
    powerHelper,
    usesInjectedProbes,
    gates: STAGE5_HOST_GATES,
  };
}
