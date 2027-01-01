// Host preflight, pinned-hash verification, background RAM/AC monitor, and strict csc.exe compiler.
// Stage 2B — Windows OS qualification for frozen Stage 2A R1.3.5.
import { execFile, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.win32.resolve(HERE, '..\\..\\..');

export const SAFETY_GATES = Object.freeze({
  minAvailableBeforeMiB: 2048,
  minAvailableDuringMiB: 1536,
  minLogicalCpus: 4,
  requiredAcStatus: 'Online',
  monitorIntervalMs: 500,
  monitorMaxGapMs: 1000,
  maxArtifactBytes: 67108864, // 64 MiB
  maxObservedPeakJobCommitBytes: 201326592, // 192 MiB
  workTimeoutMs: 45000,
  cleanupTimeoutMs: 30000,
  automaticRetry: false,
});

export const PINNED_INPUTS = Object.freeze({
  cscExe: Object.freeze({
    path: 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
    sha256: 'eca02e6b15cde93009a59a3d129d5a77fb5008f2e1cf62cf573b6737c747ecc3',
  }),
  mscorlibDll: Object.freeze({
    path: 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\mscorlib.dll',
    sha256: '83462fc783328ba88eec03e45c9298f66d3eae419f6c6c520304af3f168351dd',
  }),
  systemDll: Object.freeze({
    path: 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\System.dll',
    sha256: '5e61f29bfbd4737eb43ad0c2d89b578b378aa8104a23dcd6698f2cb3ee8d7d7a',
  }),
  nodeExe: Object.freeze({
    path: 'C:\\Program Files\\nodejs\\node.exe',
    sha256: '58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f',
  }),
  qualifiedV6Dll: Object.freeze({
    path: 'C:\\Users\\mubas\\AppData\\Local\\Temp\\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f\\stressforge-owned-host-v6.dll',
    sha256: 'dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a',
  }),
  powerHelperExe: Object.freeze({
    path: path.win32.join(REPO_ROOT, 'calibration\\region-lab\\native\\timing-r2-win32-power-status-v2.exe'),
    sha256: '78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91',
  }),
  r135VerificationJson: Object.freeze({
    path: path.win32.join(REPO_ROOT, 'docs\\audit\\region-lab-calibration-confirmatory-windows-stage2a-r1.3.5\\verification.json'),
    sha256: '1eb746bf46bad3924a5181aa7f19db9074bf19daa9b446e49884f1c10295b681',
  }),
  v6BrokerCs: Object.freeze({
    path: path.win32.join(REPO_ROOT, 'calibration\\region-lab\\pilots\\service-variability-confirmatory-r1-p13-r1.3.5\\native\\V6WatchdogBroker.cs'),
    sha256: '001486782d4660baac4caa4f6a4ab8eaad1eccb029d9c1d9cdb971c0474b6b88',
  }),
  pinHelperCs: Object.freeze({
    path: path.win32.join(REPO_ROOT, 'calibration\\region-lab\\pilots\\service-variability-confirmatory-r1-p13-r1.3.5\\native\\Win32CollectionPinHelper.cs'),
    sha256: 'a499385ac140919b626cf8ca2a3ea791548aadf8e491b5d919097df808734f8a',
  }),
  designR10Json: Object.freeze({
    path: path.win32.join(REPO_ROOT, 'docs\\audit\\region-lab-calibration-windows-integration-design-r10\\design.json'),
    sha256: 'd84e6ad18a89332e9885a51a86fea09bed28895a6c51a1dbaba243c725a9e23b',
  }),
  frozenP12PacketJson: Object.freeze({
    path: path.win32.join(REPO_ROOT, 'docs\\audit\\region-lab-calibration-confirmatory-exec-r1\\packet.json'),
    sha256: 'a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c',
  }),
  v2ScenarioTs: Object.freeze({
    path: path.win32.join(REPO_ROOT, 'nest-boilerplate\\nest-boilerplate\\src\\modules\\region-lab\\engine\\v2\\scenario-v2.ts'),
    sha256: '1e34b978c4bcfe7b3f45d3e9ddb3c715ad8daa8cfeaa67f2d2062bd2c718f251',
  }),
  v2RegionalEngineTs: Object.freeze({
    path: path.win32.join(REPO_ROOT, 'nest-boilerplate\\nest-boilerplate\\src\\modules\\region-lab\\engine\\v2\\regional-engine-v2.ts'),
    sha256: '935ae8a8f94cb65c8fab6a9f8924fde5448b73c20b8bb036b515341e89e239f0',
  }),
});

export function assertWindowsBackslashPath(p, label = 'PATH') {
  if (typeof p !== 'string' || !/^[A-Za-z]:\\/.test(p) || p.includes('/')) {
    throw new Error(`WINDOWS_BACKSLASH_PATH_REQUIRED:${label}:${String(p)}`);
  }
  return p;
}

export function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function verifyAllPinnedInputs() {
  const results = {};
  const failures = [];
  for (const [key, spec] of Object.entries(PINNED_INPUTS)) {
    try {
      assertWindowsBackslashPath(spec.path, key);
      if (!fs.existsSync(spec.path)) {
        failures.push(`MISSING:${key}:${spec.path}`);
        results[key] = { path: spec.path, expected: spec.sha256, actual: null, ok: false };
        continue;
      }
      const actual = sha256File(spec.path);
      const ok = actual === spec.sha256;
      if (!ok) failures.push(`HASH_MISMATCH:${key}:expected=${spec.sha256}:actual=${actual}`);
      results[key] = { path: spec.path, expected: spec.sha256, actual, ok };
    } catch (err) {
      failures.push(`ERROR:${key}:${String(err?.message ?? err)}`);
      results[key] = { path: spec.path, expected: spec.sha256, actual: null, ok: false };
    }
  }
  return { ok: failures.length === 0, failures, results };
}

export function readAcStatusSync() {
  const helper = PINNED_INPUTS.powerHelperExe.path;
  const out = execFileSync(helper, [], {
    encoding: 'utf8',
    timeout: 5000,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return String(out).trim();
}

export function readAcStatusAsync() {
  return new Promise(resolve => {
    execFile(
      PINNED_INPUTS.powerHelperExe.path,
      [],
      { encoding: 'utf8', timeout: 3000, windowsHide: true },
      (err, stdout) => {
        if (err) {
          resolve('ERROR');
          return;
        }
        resolve(String(stdout ?? '').trim());
      }
    );
  });
}

export function getRealTmpRoot() {
  const real = path.win32.resolve(fs.realpathSync(os.tmpdir()));
  assertWindowsBackslashPath(real, 'TMP_ROOT');
  return real;
}

export function createExclusiveTempDir(prefix) {
  const realTmp = getRealTmpRoot();
  const suffix = crypto.randomBytes(8).toString('hex');
  const dir = path.win32.join(realTmp, `${prefix}-${suffix}`);
  fs.mkdirSync(dir, { recursive: false });
  const verified = path.win32.resolve(fs.realpathSync(dir));
  assertWindowsBackslashPath(verified, 'TEMP_DIR');
  return verified;
}

export function runHostPreflight() {
  const failures = [];
  const freeBytes = os.freemem();
  const totalBytes = os.totalmem();
  const freeMiB = Math.round((freeBytes / 1048576) * 10) / 10;
  const totalMiB = Math.round((totalBytes / 1048576) * 10) / 10;
  const logicalCpus = os.cpus().length;
  let acStatus = 'UNKNOWN';

  if (process.platform !== 'win32') failures.push(`PLATFORM_INVALID:${process.platform}`);
  if (process.arch !== 'x64') failures.push(`ARCH_INVALID:${process.arch}`);
  if (logicalCpus < SAFETY_GATES.minLogicalCpus) {
    failures.push(`LOGICAL_CPUS_BELOW_MIN:${logicalCpus}<${SAFETY_GATES.minLogicalCpus}`);
  }
  if (freeMiB < SAFETY_GATES.minAvailableBeforeMiB) {
    failures.push(`FREE_RAM_BELOW_BEFORE_MIN:${freeMiB}<${SAFETY_GATES.minAvailableBeforeMiB}`);
  }

  const pins = verifyAllPinnedInputs();
  if (!pins.ok) failures.push(...pins.failures);

  if (pins.results.powerHelperExe?.ok) {
    try {
      acStatus = readAcStatusSync();
      if (acStatus !== SAFETY_GATES.requiredAcStatus) {
        failures.push(`AC_STATUS_NOT_ONLINE:${acStatus}`);
      }
    } catch (err) {
      acStatus = 'ERROR';
      failures.push(`AC_STATUS_READ_FAILED:${String(err?.message ?? err)}`);
    }
  } else {
    acStatus = 'HELPER_UNVERIFIED';
  }

  return {
    ok: failures.length === 0,
    timestamp: new Date().toISOString(),
    platform: process.platform,
    arch: process.arch,
    logicalCpus,
    freeMiB,
    totalMiB,
    acStatus,
    failures,
    pinnedHashes: Object.fromEntries(
      Object.entries(pins.results).map(([k, v]) => [k, { sha256: v.actual, ok: v.ok }])
    ),
  };
}

export function startHostMonitor({
  intervalMs = SAFETY_GATES.monitorIntervalMs,
  minDuringMiB = SAFETY_GATES.minAvailableDuringMiB,
  maxGapMs = SAFETY_GATES.monitorMaxGapMs,
} = {}) {
  const startedAt = performance.now();
  let lastTick = startedAt;
  let maxGapMsObserved = 0;
  let minFreeMiB = Infinity;
  let maxFreeMiB = 0;
  let samples = 0;
  let acAlwaysOnline = true;
  const acStatuses = new Set();
  const sampleFailures = [];
  let stopped = false;
  let acInFlight = false;
  let timer = null;

  function sampleOnce() {
    if (stopped) return;
    const now = performance.now();
    const gap = now - lastTick;
    lastTick = now;
    if (gap > maxGapMsObserved) maxGapMsObserved = gap;

    const freeMiB = Math.round((os.freemem() / 1048576) * 10) / 10;
    if (freeMiB < minFreeMiB) minFreeMiB = freeMiB;
    if (freeMiB > maxFreeMiB) maxFreeMiB = freeMiB;
    samples += 1;

    if (freeMiB < minDuringMiB) {
      sampleFailures.push({ tMs: Math.round(now - startedAt), code: 'FREE_RAM_BELOW_DURING_MIN', freeMiB });
    }
    if (gap > maxGapMs) {
      sampleFailures.push({ tMs: Math.round(now - startedAt), code: 'MONITOR_GAP_EXCEEDED', gapMs: Math.round(gap * 10) / 10 });
    }

    if (!acInFlight) {
      acInFlight = true;
      readAcStatusAsync().then(status => {
        acInFlight = false;
        if (stopped) return;
        acStatuses.add(status);
        if (status !== SAFETY_GATES.requiredAcStatus) {
          acAlwaysOnline = false;
          sampleFailures.push({ tMs: Math.round(performance.now() - startedAt), code: 'AC_NOT_ONLINE', status });
        }
      });
    }
  }

  sampleOnce();
  timer = setInterval(sampleOnce, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();

  return {
    async stop() {
      if (stopped) return null;
      stopped = true;
      if (timer) clearInterval(timer);
      let finalAc = 'UNKNOWN';
      try {
        finalAc = await readAcStatusAsync();
        acStatuses.add(finalAc);
        if (finalAc !== SAFETY_GATES.requiredAcStatus) {
          acAlwaysOnline = false;
          sampleFailures.push({ tMs: Math.round(performance.now() - startedAt), code: 'AC_NOT_ONLINE_FINAL', status: finalAc });
        }
      } catch {
        acAlwaysOnline = false;
      }
      const durationMs = Math.round((performance.now() - startedAt) * 10) / 10;
      const finalFreeMiB = Math.round((os.freemem() / 1048576) * 10) / 10;
      if (finalFreeMiB < minFreeMiB) minFreeMiB = finalFreeMiB;
      if (finalFreeMiB > maxFreeMiB) maxFreeMiB = finalFreeMiB;
      const duringGateOk =
        samples > 0 &&
        minFreeMiB >= minDuringMiB &&
        maxGapMsObserved <= maxGapMs &&
        acAlwaysOnline;
      return {
        intervalMs,
        durationMs,
        samples,
        minFreeMiB: Number.isFinite(minFreeMiB) ? minFreeMiB : null,
        maxFreeMiB,
        finalFreeMiB,
        maxGapMsObserved: Math.round(maxGapMsObserved * 10) / 10,
        minDuringMiB,
        maxGapMs,
        acStatuses: [...acStatuses].sort(),
        acAlwaysOnline,
        duringGateOk,
        sampleFailures: sampleFailures.slice(0, 20),
      };
    },
  };
}

export function compileCSharpStrict({
  cscPath = PINNED_INPUTS.cscExe.path,
  sourcePath,
  outExePath,
  mscorlibPath = PINNED_INPUTS.mscorlibDll.path,
  systemDllPath = PINNED_INPUTS.systemDll.path,
  timeoutMs = 30000,
}) {
  assertWindowsBackslashPath(cscPath, 'cscPath');
  assertWindowsBackslashPath(sourcePath, 'sourcePath');
  assertWindowsBackslashPath(outExePath, 'outExePath');
  assertWindowsBackslashPath(mscorlibPath, 'mscorlibPath');
  assertWindowsBackslashPath(systemDllPath, 'systemDllPath');

  const args = [
    '/nologo',
    '/noconfig',
    '/nostdlib+',
    '/target:exe',
    '/platform:x64',
    '/optimize+',
    '/checked+',
    '/warn:4',
    '/warnaserror+',
    `/reference:${mscorlibPath}`,
    `/reference:${systemDllPath}`,
    `/out:${outExePath}`,
    sourcePath,
  ];

  const t0 = performance.now();
  let exitCode = null;
  let stdout = '';
  let stderr = '';
  let spawnError = null;
  try {
    stdout = execFileSync(cscPath, args, {
      encoding: 'utf8',
      timeout: timeoutMs,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    exitCode = 0;
  } catch (err) {
    exitCode = typeof err?.status === 'number' ? err.status : -1;
    stdout = String(err?.stdout ?? '');
    stderr = String(err?.stderr ?? '');
    if (err?.code) spawnError = String(err.code);
  }
  const elapsedMs = Math.round((performance.now() - t0) * 10) / 10;

  let exeSha256 = null;
  let exeBytes = 0;
  if (exitCode === 0 && fs.existsSync(outExePath)) {
    const stat = fs.statSync(outExePath);
    exeBytes = stat.size;
    exeSha256 = sha256File(outExePath);
  }

  return {
    ok: exitCode === 0 && exeSha256 != null,
    cscPath,
    sourcePath,
    outExePath,
    args,
    exitCode,
    spawnError,
    stdout: stdout.trim(),
    stderr: stderr.trim(),
    elapsedMs,
    exeSha256,
    exeBytes,
  };
}

export function compileCSharpStrictAsync({
  cscPath = PINNED_INPUTS.cscExe.path,
  sourcePath,
  outExePath,
  mscorlibPath = PINNED_INPUTS.mscorlibDll.path,
  systemDllPath = PINNED_INPUTS.systemDll.path,
  timeoutMs = 30000,
}) {
  assertWindowsBackslashPath(cscPath, 'cscPath');
  assertWindowsBackslashPath(sourcePath, 'sourcePath');
  assertWindowsBackslashPath(outExePath, 'outExePath');
  assertWindowsBackslashPath(mscorlibPath, 'mscorlibPath');
  assertWindowsBackslashPath(systemDllPath, 'systemDllPath');

  const args = [
    '/nologo',
    '/noconfig',
    '/nostdlib+',
    '/target:exe',
    '/platform:x64',
    '/optimize+',
    '/checked+',
    '/warn:4',
    '/warnaserror+',
    `/reference:${mscorlibPath}`,
    `/reference:${systemDllPath}`,
    `/out:${outExePath}`,
    sourcePath,
  ];

  const t0 = performance.now();
  return new Promise(resolve => {
    execFile(
      cscPath,
      args,
      { encoding: 'utf8', timeout: timeoutMs, windowsHide: true },
      (err, stdout, stderr) => {
        const exitCode = err == null ? 0 : (typeof err?.code === 'number' ? err.code : -1);
        const spawnError = err != null && typeof err?.code === 'string' ? err.code : null;
        const elapsedMs = Math.round((performance.now() - t0) * 10) / 10;
        let exeSha256 = null;
        let exeBytes = 0;
        if (exitCode === 0 && fs.existsSync(outExePath)) {
          const stat = fs.statSync(outExePath);
          exeBytes = stat.size;
          exeSha256 = sha256File(outExePath);
        }
        resolve({
          ok: exitCode === 0 && exeSha256 != null,
          cscPath,
          sourcePath,
          outExePath,
          args,
          exitCode,
          spawnError,
          stdout: String(stdout ?? '').trim(),
          stderr: String(stderr ?? '').trim(),
          elapsedMs,
          exeSha256,
          exeBytes,
        });
      }
    );
  });
}

export function tryRemoveDirSafe(dirPath) {
  if (!dirPath || !fs.existsSync(dirPath)) return { removed: true, error: null };
  try {
    fs.rmSync(dirPath, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    return { removed: !fs.existsSync(dirPath), error: null };
  } catch (err) {
    return { removed: false, error: String(err?.message ?? err) };
  }
}
