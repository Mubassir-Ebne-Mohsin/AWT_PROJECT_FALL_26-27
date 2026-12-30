import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync, spawn as nodeSpawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  ROOT,
  EXPECTED_PACKET_SHA256,
  EXPECTED_LIMITS,
  ORIGINAL_PATH,
  ORIGINAL_SHA256,
  assertWinBackslashPath,
  check,
  digest as defaultDigest,
  toWinPath,
  validatePlanV2 as defaultValidatePlan,
} from './verify.mjs';

export { ROOT, EXPECTED_PACKET_SHA256, EXPECTED_LIMITS, ORIGINAL_SHA256 };

export const DEFAULT_EXEC_DIR = path.join(ROOT, 'docs', 'audit', 'region-lab-owned-host-v6-build-binding-v2');
export const BOUND_PLAN_FILE = path.join(DEFAULT_EXEC_DIR, 'bound-plan.json');
export const POWER_HELPER_PATH = path.join(ROOT, 'calibration', 'region-lab', 'native', 'timing-r2-win32-power-status-v2.exe');
export const POWER_HELPER_SHA256 = '78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91';

function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]));
  }
  return v;
}

function equalJson(a, b) {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

function sha256Buffer(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function assertNoReparseAncestors(targetPath, fsImpl) {
  let current = path.resolve(targetPath);
  for (;;) {
    if (fsImpl.existsSync(current)) {
      check(!fsImpl.lstatSync(current).isSymbolicLink(), 'REPARSE_ANCESTOR:' + current);
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
}

function computeDirBytes(dirPath, fsImpl) {
  if (!fsImpl.existsSync(dirPath)) return 0;
  let total = 0;
  const stack = [dirPath];
  while (stack.length > 0) {
    const cur = stack.pop();
    const stat = fsImpl.lstatSync(cur);
    check(!stat.isSymbolicLink(), 'OUTPUT_SYMLINK_DETECTED:' + cur);
    if (stat.isDirectory()) {
      for (const entry of fsImpl.readdirSync(cur)) {
        stack.push(path.join(cur, entry));
      }
    } else if (stat.isFile()) {
      total += stat.size;
    }
  }
  return total;
}

export function validateApprovalV2(approval, expectedPacketSha256 = EXPECTED_PACKET_SHA256) {
  check(approval && typeof approval === 'object', 'APPROVAL_INVALID');
  check(approval.authorized === true, 'APPROVAL_NOT_AUTHORIZED');
  check(approval.packetSha256 === expectedPacketSha256, 'APPROVAL_PACKET_MISMATCH');
  check(approval.scope && typeof approval.scope === 'object', 'APPROVAL_SCOPE_MISSING');
  check(approval.scope.buildOnly === true, 'APPROVAL_BUILD_ONLY_REQUIRED');
  check(approval.scope.nativeLoading === false, 'APPROVAL_NATIVE_LOADING_FORBIDDEN');
  check(approval.scope.physicalExecution === false, 'APPROVAL_PHYSICAL_EXECUTION_FORBIDDEN');
  check(approval.attemptsAuthorized === 1, 'APPROVAL_ATTEMPTS_MUST_BE_ONE');
  check(approval.automaticRetry === false, 'APPROVAL_AUTO_RETRY_FORBIDDEN');
  return true;
}

export function validateInvocationArgumentsV2(plan, original) {
  check(plan.invocation && typeof plan.invocation === 'object', 'INVOCATION_MISSING');
  check(plan.invocation.useShellExecute === false, 'SHELL_EXECUTE_FORBIDDEN');
  check(plan.invocation.loadCandidateAfterBuild === false, 'POST_BUILD_LOAD_FORBIDDEN');
  check(plan.invocation.pathStyle === 'windows-backslash-only', 'PATH_STYLE_MISMATCH');
  assertWinBackslashPath(plan.invocation.executable, 'EXECUTABLE_PATH');
  assertWinBackslashPath(plan.invocation.workingDirectory, 'WORKING_DIR_PATH');
  check(plan.invocation.executable === toWinPath(original.compiler.path), 'EXECUTABLE_MISMATCH');
  check(Array.isArray(plan.invocation.arguments), 'ARGUMENTS_NOT_ARRAY');
  check(plan.invocation.arguments.length === original.arguments.length, 'ARGUMENTS_LENGTH_MISMATCH');

  const expectedArgs = original.arguments.map((arg) => {
    if (arg.startsWith('/reference:')) return '/reference:' + toWinPath(arg.slice('/reference:'.length));
    if (arg.startsWith('/out:')) return '/out:' + plan.output.file;
    if (arg.startsWith('/')) return arg;
    return toWinPath(arg);
  });

  for (let i = 0; i < expectedArgs.length; i++) {
    const actual = plan.invocation.arguments[i];
    check(typeof actual === 'string', 'ARGUMENT_NOT_STRING:' + i);
    check(!actual.startsWith('@'), 'RESPONSE_FILE_FORBIDDEN:' + i);
    if (actual.startsWith('/reference:')) {
      assertWinBackslashPath(actual.slice('/reference:'.length), 'REF_PATH:' + i);
    } else if (actual.startsWith('/out:')) {
      assertWinBackslashPath(actual.slice('/out:'.length), 'OUT_PATH:' + i);
    } else if (!actual.startsWith('/')) {
      assertWinBackslashPath(actual, 'SOURCE_PATH:' + i);
    }
    check(actual === expectedArgs[i], 'ARGUMENT_MISMATCH:' + i);
  }
  return expectedArgs;
}

/**
 * Pure raw-byte PE/COFF/CLR metadata inspector.
 * NEVER loads, reflects, or executes the target DLL.
 */
export function inspectPeMetadata(filePath, fsImpl = fs) {
  const buf = fsImpl.readFileSync(filePath);
  const sha256 = sha256Buffer(buf);
  const base = {
    path: filePath,
    fileBytes: buf.length,
    sha256,
    loadedIntoRuntime: false,
    isValidPe: false,
    isAmd64: false,
    isDll: false,
    hasClrHeader: false,
    isDotNetAssembly: false,
  };
  if (buf.length < 0x40) return { ...base, error: 'FILE_TOO_SMALL_FOR_DOS_HEADER' };
  const mz = buf.readUInt16LE(0);
  if (mz !== 0x5a4d) return { ...base, dosMagic: '0x' + mz.toString(16), error: 'INVALID_DOS_MAGIC' };

  const peOffset = buf.readUInt32LE(0x3c);
  if (peOffset + 24 > buf.length) return { ...base, peOffset, error: 'PE_OFFSET_OUT_OF_RANGE' };
  const peSig = buf.readUInt32LE(peOffset);
  if (peSig !== 0x00004550) return { ...base, peOffset, peSignature: '0x' + peSig.toString(16), error: 'INVALID_PE_SIGNATURE' };

  const machine = buf.readUInt16LE(peOffset + 4);
  const numberOfSections = buf.readUInt16LE(peOffset + 6);
  const timeDateStamp = buf.readUInt32LE(peOffset + 8);
  const sizeOfOptionalHeader = buf.readUInt16LE(peOffset + 20);
  const characteristics = buf.readUInt16LE(peOffset + 22);

  const optOffset = peOffset + 24;
  if (optOffset + sizeOfOptionalHeader > buf.length || sizeOfOptionalHeader < 2) {
    return { ...base, peOffset, error: 'OPTIONAL_HEADER_TRUNCATED' };
  }
  const optionalMagic = buf.readUInt16LE(optOffset);
  const isPe32Plus = optionalMagic === 0x020b;
  const isPe32 = optionalMagic === 0x010b;
  if (!isPe32Plus && !isPe32) {
    return {
      ...base,
      peOffset,
      machine: '0x' + machine.toString(16),
      optionalMagic: '0x' + optionalMagic.toString(16),
      error: 'UNKNOWN_OPTIONAL_HEADER_MAGIC',
    };
  }

  const rvaCountOffset = optOffset + (isPe32Plus ? 108 : 92);
  const dataDirOffset = optOffset + (isPe32Plus ? 112 : 96);
  let numberOfRvaAndSizes = 0;
  let clrHeaderRva = 0;
  let clrHeaderSize = 0;
  if (rvaCountOffset + 4 <= optOffset + sizeOfOptionalHeader) {
    numberOfRvaAndSizes = buf.readUInt32LE(rvaCountOffset);
  }
  const clrDirOffset = dataDirOffset + 14 * 8;
  if (numberOfRvaAndSizes > 14 && clrDirOffset + 8 <= optOffset + sizeOfOptionalHeader) {
    clrHeaderRva = buf.readUInt32LE(clrDirOffset);
    clrHeaderSize = buf.readUInt32LE(clrDirOffset + 4);
  }

  const isAmd64 = machine === 0x8664;
  const isDll = (characteristics & 0x2000) !== 0;
  const hasClrHeader = clrHeaderRva !== 0 && clrHeaderSize !== 0;

  return {
    ...base,
    isValidPe: true,
    peOffset,
    machine: '0x' + machine.toString(16),
    numberOfSections,
    timeDateStamp,
    characteristics: '0x' + characteristics.toString(16),
    optionalMagic: '0x' + optionalMagic.toString(16),
    peFormat: isPe32Plus ? 'PE32+' : 'PE32',
    numberOfRvaAndSizes,
    clrHeaderRva: '0x' + clrHeaderRva.toString(16),
    clrHeaderSize,
    isAmd64,
    isDll,
    hasClrHeader,
    isDotNetAssembly: isDll && hasClrHeader,
  };
}

export function defaultPowerProbe() {
  try {
    const out = execFileSync(POWER_HELPER_PATH, [], {
      shell: false,
      windowsHide: true,
      timeout: 5000,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return String(out).trim();
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    throw Object.assign(new Error('POWER_PROBE_FAILED:' + msg), { code: 'POWER_PROBE_FAILED' });
  }
}

export function defaultKillTree(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
      shell: false,
      windowsHide: true,
      timeout: 5000,
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

function readJsonFile(filePath, fsImpl) {
  const stat = fsImpl.statSync(filePath);
  check(stat.size <= 524288, 'JSON_SIZE_EXCEEDED:' + filePath);
  return JSON.parse(fsImpl.readFileSync(filePath, 'utf8'));
}

function appendChunkBounded(chunks, state, chunk, maxBytes) {
  const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
  state.totalBytes += buf.length;
  if (state.totalBytes > maxBytes) {
    return false;
  }
  chunks.push(buf);
  return true;
}

export async function runAuthorizedV6BuildV2(options = {}, deps = {}) {
  const execDir = options.execDir ?? DEFAULT_EXEC_DIR;
  const boundPlanPath = options.boundPlanPath ?? BOUND_PLAN_FILE;
  const originalPlanPath = options.originalPlanPath ?? path.join(ROOT, ORIGINAL_PATH);
  const approvalPath = options.approvalPath ?? path.join(execDir, 'approval.v6-build-v2.json');
  const attemptPath = options.attemptPath ?? path.join(execDir, 'attempt.v6-build-v2.json');
  const expectedPacketSha256 = options.expectedPacketSha256 ?? EXPECTED_PACKET_SHA256;
  const verifyPowerHelperHash = options.verifyPowerHelperHash ?? true;
  const verifySupersedes = options.verifySupersedes ?? true;
  const powerHelperPath = options.powerHelperPath ?? POWER_HELPER_PATH;
  const expectedPowerHelperSha256 = options.expectedPowerHelperSha256 ?? POWER_HELPER_SHA256;
  const rootDir = options.rootDir ?? ROOT;

  const fsImpl = deps.fsImpl ?? fs;
  const osImpl = deps.osImpl ?? os;
  const nowMs = deps.nowMs ?? (() => Number(process.hrtime.bigint()) / 1e6);
  const isoNow = deps.isoNow ?? (() => new Date().toISOString());
  const setIntervalImpl = deps.setIntervalImpl ?? setInterval;
  const clearIntervalImpl = deps.clearIntervalImpl ?? clearInterval;
  const setTimeoutImpl = deps.setTimeoutImpl ?? setTimeout;
  const clearTimeoutImpl = deps.clearTimeoutImpl ?? clearTimeout;
  const spawnImpl = deps.spawnImpl ?? nodeSpawn;
  const killTreeImpl = deps.killTreeImpl ?? defaultKillTree;
  const powerProbe = deps.powerProbe ?? defaultPowerProbe;
  const digestImpl = deps.digestImpl ?? defaultDigest;
  const validatePlanImpl = deps.validatePlanImpl ?? defaultValidatePlan;

  // ── PHASE 1: Pre-ledger verification (failures leave attempt UNUSED) ──
  check(fsImpl.existsSync(boundPlanPath), 'BOUND_PLAN_MISSING');
  check((await digestImpl(boundPlanPath)) === expectedPacketSha256, 'BOUND_PLAN_HASH_MISMATCH');
  check(fsImpl.existsSync(originalPlanPath), 'ORIGINAL_PLAN_MISSING');
  check((await digestImpl(originalPlanPath)) === ORIGINAL_SHA256, 'ORIGINAL_PLAN_HASH_MISMATCH');

  const plan = readJsonFile(boundPlanPath, fsImpl);
  const original = readJsonFile(originalPlanPath, fsImpl);
  validatePlanImpl(plan, original, { exists: (p) => fsImpl.existsSync(p) });

  check(equalJson(plan.limits, EXPECTED_LIMITS), 'LIMITS_MISMATCH');
  const limits = EXPECTED_LIMITS;
  const verifiedArgs = validateInvocationArgumentsV2(plan, original);

  // Separate owner authorization receipt
  check(fsImpl.existsSync(approvalPath), 'APPROVAL_MISSING');
  const approval = readJsonFile(approvalPath, fsImpl);
  validateApprovalV2(approval, expectedPacketSha256);

  // Single-attempt guard
  check(!fsImpl.existsSync(attemptPath), 'ATTEMPT_ALREADY_CONSUMED');

  // Verify superseded v1 consumed-failure evidence
  if (verifySupersedes) {
    for (const [rel, expected] of [
      [plan.supersedes.packetPath, plan.supersedes.packetSha256],
      [plan.supersedes.attemptPath, plan.supersedes.attemptSha256],
      [plan.supersedes.buildResultPath, plan.supersedes.buildResultSha256],
      [plan.supersedes.stdoutPath, plan.supersedes.stdoutSha256],
    ]) {
      const full = path.join(rootDir, rel);
      check(fsImpl.existsSync(full), 'SUPERSEDES_MISSING:' + rel);
      check((await digestImpl(full)) === expected, 'SUPERSEDES_HASH_MISMATCH:' + rel);
    }
  }

  // Verify toolchain + protected inputs
  for (const entry of [plan.compiler, ...plan.references]) {
    check(fsImpl.existsSync(entry.path), 'TOOLCHAIN_MISSING:' + entry.path);
    check((await digestImpl(entry.path)) === entry.sha256, 'TOOLCHAIN_HASH_MISMATCH:' + entry.path);
  }
  for (const entry of plan.protectedFiles) {
    check(!path.win32.isAbsolute(entry.path) && !entry.path.split('/').includes('..'), 'PROTECTED_PATH_INVALID:' + entry.path);
    const full = path.join(rootDir, entry.path);
    check(fsImpl.existsSync(full), 'PROTECTED_MISSING:' + entry.path);
    check((await digestImpl(full)) === entry.sha256, 'PROTECTED_HASH_MISMATCH:' + entry.path);
  }

  // Verify frozen power helper hash before invoking it
  if (verifyPowerHelperHash) {
    check(fsImpl.existsSync(powerHelperPath), 'POWER_HELPER_MISSING');
    check((await digestImpl(powerHelperPath)) === expectedPowerHelperSha256, 'POWER_HELPER_HASH_MISMATCH');
  }

  // Host preflight eligibility (RAM, CPU, AC)
  const prelaunchAvailableMiB = osImpl.freemem() / (1024 * 1024);
  const logicalCpus = osImpl.cpus().length;
  check(prelaunchAvailableMiB >= limits.minAvailableBeforeMiB, 'PRELAUNCH_RAM_BELOW_2048:' + prelaunchAvailableMiB.toFixed(2));
  check(logicalCpus >= limits.minCpus, 'PRELAUNCH_CPU_BELOW_4:' + logicalCpus);
  const acStatus = powerProbe();
  check(acStatus === 'Online', 'AC_POWER_NOT_ONLINE:' + acStatus);

  // Output path collision, reparse, and accessibility checks BEFORE attempt consumption
  const outputDir = plan.output.directory;
  const outputFile = plan.output.file;
  const outputParent = plan.output.parent;
  check(!fsImpl.existsSync(outputDir) && !fsImpl.existsSync(outputFile), 'OUTPUT_ALREADY_EXISTS');
  assertNoReparseAncestors(outputDir, fsImpl);
  check(fsImpl.existsSync(outputParent) && fsImpl.statSync(outputParent).isDirectory(), 'OUTPUT_PARENT_MISSING');
  fsImpl.accessSync(outputParent, fs.constants.W_OK);
  fsImpl.accessSync(plan.invocation.executable, fs.constants.R_OK);

  fsImpl.mkdirSync(execDir, { recursive: true });

  // ── PHASE 2: Exclusive output directory + atomic attempt consumption ──
  fsImpl.mkdirSync(outputDir, { recursive: false });
  const startedAt = isoNow();
  const attemptRecord = {
    format: 'RL_SV_V6_BUILD_ATTEMPT_2',
    packetSha256: expectedPacketSha256,
    startedAt,
    executable: plan.invocation.executable,
    arguments: verifiedArgs,
    workingDirectory: outputDir,
    outputFile,
    pathStyle: 'windows-backslash-only',
    supervisorPid: process.pid,
    limits,
    attemptConsumed: true,
    automaticRetry: false,
  };
  fsImpl.writeFileSync(attemptPath, JSON.stringify(attemptRecord, null, 2) + '\n', { flag: 'wx', encoding: 'utf8' });

  // ── PHASE 3: Single monitored compiler execution (NO RETRY) ──
  const tStart = nowMs();
  let lastSampleMs = tStart;
  let minDuringAvailableMiB = prelaunchAvailableMiB;
  let maxMonitorGapMs = 0;
  let maxArtifactBytes = 0;
  const monitorSamples = [];
  const stdoutChunks = [];
  const stderrChunks = [];
  const captureState = { totalBytes: 0 };

  let abortReason = null;
  let spawnError = null;
  let childPid = null;
  let exitCode = null;
  let signal = null;
  let compilerExited = false;
  let cleanupStartMs = null;
  let cleanupDurationMs = 0;
  let child = null;
  let monitorTimer = null;
  let wallTimer = null;
  let cleanupTimer = null;

  function triggerAbort(reason) {
    if (!abortReason) abortReason = reason;
    if (cleanupStartMs === null) cleanupStartMs = nowMs();
    if (child && !compilerExited) {
      try { child.kill(); } catch { /* fall through */ }
      if (childPid) {
        try { killTreeImpl(childPid); } catch { /* tracked via cleanupPassed */ }
      }
    }
  }

  function takeSample(phase) {
    const t = nowMs();
    const gapMs = Math.max(0, t - lastSampleMs);
    lastSampleMs = t;
    const elapsedMs = Math.max(0, t - tStart);
    const availableMiB = osImpl.freemem() / (1024 * 1024);
    let outputDirBytes = 0;
    let outputScanError = null;
    try {
      outputDirBytes = computeDirBytes(outputDir, fsImpl);
    } catch (err) {
      outputScanError = err && err.message ? err.message : String(err);
    }
    const artifactBytes = outputDirBytes + captureState.totalBytes;

    if (availableMiB < minDuringAvailableMiB) minDuringAvailableMiB = availableMiB;
    if (gapMs > maxMonitorGapMs) maxMonitorGapMs = gapMs;
    if (artifactBytes > maxArtifactBytes) maxArtifactBytes = artifactBytes;

    const sample = {
      phase,
      at: isoNow(),
      elapsedMs: Number(elapsedMs.toFixed(3)),
      gapMs: Number(gapMs.toFixed(3)),
      availableMiB: Number(availableMiB.toFixed(3)),
      outputDirBytes,
      capturedStreamBytes: captureState.totalBytes,
      artifactBytes,
    };
    if (outputScanError) sample.outputScanError = outputScanError;
    monitorSamples.push(sample);

    if (outputScanError) triggerAbort('OUTPUT_SCAN_FAILED:' + outputScanError);
    else if (gapMs > limits.monitorMaxGapMs) triggerAbort('MONITOR_GAP_EXCEEDED:' + gapMs.toFixed(1));
    else if (availableMiB < limits.minAvailableDuringMiB) triggerAbort('DURING_RUN_RAM_BELOW_1536:' + availableMiB.toFixed(2));
    else if (artifactBytes > limits.maxArtifactBytes) triggerAbort('ARTIFACT_CAP_EXCEEDED:' + artifactBytes);
    return sample;
  }

  takeSample('pre_spawn');

  if (!abortReason) {
    monitorTimer = setIntervalImpl(() => takeSample('during_build'), limits.monitorIntervalMs);
    wallTimer = setTimeoutImpl(() => triggerAbort('COMPILER_WALL_TIMEOUT:' + limits.compilerWallMs), limits.compilerWallMs);

    await new Promise((resolve) => {
      let settled = false;
      function finish() {
        if (settled) return;
        settled = true;
        resolve();
      }

      try {
        child = spawnImpl(plan.invocation.executable, verifiedArgs, {
          cwd: outputDir,
          shell: false,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        childPid = child && Number.isInteger(child.pid) ? child.pid : null;
      } catch (err) {
        spawnError = err && err.message ? err.message : String(err);
        abortReason = abortReason ?? ('SPAWN_FAILED:' + spawnError);
        compilerExited = true;
        finish();
        return;
      }

      if (child.stdout) {
        child.stdout.on('data', (chunk) => {
          if (!appendChunkBounded(stdoutChunks, captureState, chunk, limits.maxArtifactBytes)) {
            triggerAbort('ARTIFACT_CAP_EXCEEDED:STREAM_CAPTURE');
          }
        });
      }
      if (child.stderr) {
        child.stderr.on('data', (chunk) => {
          if (!appendChunkBounded(stderrChunks, captureState, chunk, limits.maxArtifactBytes)) {
            triggerAbort('ARTIFACT_CAP_EXCEEDED:STREAM_CAPTURE');
          }
        });
      }

      child.on('error', (err) => {
        spawnError = err && err.message ? err.message : String(err);
        abortReason = abortReason ?? ('SPAWN_ERROR_EVENT:' + spawnError);
        compilerExited = true;
        finish();
      });

      child.on('close', (code, sig) => {
        exitCode = code;
        signal = sig;
        compilerExited = true;
        if (cleanupStartMs !== null) {
          cleanupDurationMs = Math.max(0, nowMs() - cleanupStartMs);
        }
        finish();
      });

      cleanupTimer = setTimeoutImpl(() => {
        if (!compilerExited) {
          triggerAbort('CLEANUP_BUDGET_EXCEEDED');
          cleanupDurationMs = cleanupStartMs !== null ? Math.max(0, nowMs() - cleanupStartMs) : limits.cleanupMs;
          finish();
        }
      }, limits.compilerWallMs + limits.cleanupMs);
    });
  }

  if (wallTimer !== null) clearTimeoutImpl(wallTimer);
  if (cleanupTimer !== null) clearTimeoutImpl(cleanupTimer);
  if (monitorTimer !== null) clearIntervalImpl(monitorTimer);

  const compilerDurationMs = Math.max(0, nowMs() - tStart);
  takeSample('post_exit');

  const cleanupPassed = compilerExited && cleanupDurationMs <= limits.cleanupMs;

  // ── PHASE 4: Persist logs & inspect raw PE metadata (NO DLL LOAD) ──
  const stdoutText = Buffer.concat(stdoutChunks).toString('utf8');
  const stderrText = Buffer.concat(stderrChunks).toString('utf8');
  const stdoutPath = path.join(execDir, 'stdout.log');
  const stderrPath = path.join(execDir, 'stderr.log');
  const monitorPath = path.join(execDir, 'monitor.ndjson');
  const resultPath = path.join(execDir, 'build-result.json');

  fsImpl.writeFileSync(stdoutPath, stdoutText, 'utf8');
  fsImpl.writeFileSync(stderrPath, stderrText, 'utf8');
  fsImpl.writeFileSync(monitorPath, monitorSamples.map((s) => JSON.stringify(s)).join('\n') + '\n', 'utf8');

  let outputDll = null;
  let failureReason = abortReason;
  if (!failureReason && spawnError) failureReason = 'SPAWN_FAILED:' + spawnError;
  if (!failureReason && !compilerExited) failureReason = 'COMPILER_DID_NOT_EXIT';
  if (!failureReason && cleanupDurationMs > limits.cleanupMs) failureReason = 'CLEANUP_BUDGET_EXCEEDED';
  if (!failureReason && signal !== null) failureReason = 'COMPILER_SIGNAL:' + signal;
  if (!failureReason && exitCode !== 0) failureReason = 'COMPILER_EXIT_NONZERO:' + exitCode;

  if (!failureReason) {
    if (!fsImpl.existsSync(outputFile)) {
      failureReason = 'OUTPUT_DLL_MISSING';
    } else {
      outputDll = inspectPeMetadata(outputFile, fsImpl);
      if (!outputDll.isValidPe) failureReason = 'OUTPUT_INVALID_PE:' + (outputDll.error ?? 'UNKNOWN');
      else if (!outputDll.isAmd64) failureReason = 'OUTPUT_NOT_AMD64:' + outputDll.machine;
      else if (!outputDll.isDll) failureReason = 'OUTPUT_NOT_DLL:' + outputDll.characteristics;
      else if (!outputDll.hasClrHeader) failureReason = 'OUTPUT_NO_CLR_HEADER';
    }
  } else if (fsImpl.existsSync(outputFile)) {
    try {
      outputDll = inspectPeMetadata(outputFile, fsImpl);
    } catch {
      outputDll = { path: outputFile, loadedIntoRuntime: false, error: 'PE_INSPECT_FAILED' };
    }
  }

  const finishedAt = isoNow();
  const status = failureReason === null && cleanupPassed ? 'PASS' : 'FAIL';
  const result = {
    format: 'RL_SV_V6_BUILD_RESULT_2',
    status,
    failureReason,
    packetSha256: expectedPacketSha256,
    sourceSha256: plan.source.sha256,
    attemptConsumed: true,
    automaticRetry: false,
    nativeLoaded: false,
    nativeQualified: false,
    physicalExecuted: false,
    startedAt,
    finishedAt,
    invocation: {
      executable: plan.invocation.executable,
      arguments: verifiedArgs,
      workingDirectory: outputDir,
      useShellExecute: false,
      pathStyle: 'windows-backslash-only',
      childPid,
      exitCode,
      signal,
      spawnError,
    },
    host: {
      prelaunchAvailableMiB: Number(prelaunchAvailableMiB.toFixed(3)),
      logicalCpus,
      acStatus,
      minDuringAvailableMiB: Number(minDuringAvailableMiB.toFixed(3)),
      maxMonitorGapMs: Number(maxMonitorGapMs.toFixed(3)),
      maxArtifactBytes,
      monitorSampleCount: monitorSamples.length,
    },
    timing: {
      compilerDurationMs: Number(compilerDurationMs.toFixed(3)),
      cleanupDurationMs: Number(cleanupDurationMs.toFixed(3)),
      compilerWallBudgetMs: limits.compilerWallMs,
      cleanupBudgetMs: limits.cleanupMs,
    },
    cleanup: {
      compilerExited,
      cleanupPassed,
    },
    outputDll,
    evidence: {
      approvalPath,
      attemptPath,
      stdoutPath,
      stderrPath,
      monitorPath,
      resultPath,
      stdoutBytes: Buffer.byteLength(stdoutText, 'utf8'),
      stderrBytes: Buffer.byteLength(stderrText, 'utf8'),
    },
  };

  fsImpl.writeFileSync(resultPath, JSON.stringify(result, null, 2) + '\n', 'utf8');
  return result;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv.length !== 3 || process.argv[2] !== '--execute') {
    console.error('USAGE: node supervisor.mjs --execute');
    process.exit(2);
  }
  runAuthorizedV6BuildV2()
    .then((result) => {
      console.log(JSON.stringify(result, null, 2));
      process.exit(result.status === 'PASS' ? 0 : 1);
    })
    .catch((err) => {
      const code = err && err.code ? err.code : 'SUPERVISOR_ERROR';
      console.error(JSON.stringify({ status: 'FAIL', attemptConsumed: false, code, message: err?.message ?? String(err) }));
      process.exit(1);
    });
}
