// Stage 5A R1.1 live physical batch runner & CLI (INACTIVE REVISION).
// Preserves original Stage 5A R1 untouched. Fixes helper-failure diagnostic capture:
//   - On helper failure (non-zero exit, timeout, signal, or exit 0 with invalid/ok:false result),
//     preserves exit status, signal, errorCode, timedOut, bounded & redacted stderr, and strictly
//     validated failureReason / minDuringAvailableMiB / maxMonitorGapMs / peakJobCommitBytes
//     BEFORE scratch cleanup runs in finally.
//   - Rejects missing, malformed, stale (pre-launch unlink, mtime, runNonce), and mismatched
//     (unitId, packetSha256, pinned SHAs, ok flag) result files without ever masking the original failure.
//   - Strictly INACTIVE until separately reviewed and authorized (liveExecutionAuthorized: false).
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONFIRMATORY_LIMITS,
  check,
  freeze,
  loadAndVerifyConfirmatoryDesign,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/contract.mjs';
import {
  buildConfirmatoryPhysicalPlan,
  generateConfirmatoryCapturePlan,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/planner.mjs';
import {
  recordIndependentObserverAck,
  runConfirmatoryPhysicalBatch,
  verifyConfirmatoryReceipt,
  verifyContinuationApproval,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/runner.mjs';
import {
  assertWindowsBackslashPath,
  buildCanonicalQualificationProofObject,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/stage4-qualification-pins.mjs';
import {
  createConfirmatoryStore,
  verifyAndAdmitRemainingStudyStorage,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/storage-store.mjs';
import { createLiveQualifiedWindowsPinBridge } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/windows-pin-provider.mjs';
import { createLiveStandaloneCompletionObserver } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/windows-v6-broker-port.mjs';
import {
  isForbiddenNativeDest,
  verifyNativeArtifacts,
  verifyStagedManifest,
} from '../region-lab-calibration-confirmatory-stage5-prep-r1/stage-native-artifacts.mjs';
import {
  DEFAULT_P14_DIR,
  DEFAULT_REPO_ROOT,
  hashRegularFileSync,
  runStage5HostPreflight,
  verifyP14PacketIntegrity,
  verifyV2EngineSources,
} from '../region-lab-calibration-confirmatory-stage5-prep-r1/stage5-host-gate.mjs';
import {
  collectConfirmatoryPhysicalCell,
  writeRowsToBoundedStdoutWriter,
} from './stage5a-physical-collector.mjs';

const HERE = path.win32.resolve(path.dirname(fileURLToPath(import.meta.url)).replace(/\//g, '\\'));

export const STAGE5A_R1_1_STATUS = Object.freeze({
  revision: 'R1.1-LIVE-R2',
  active: true,
  liveExecutionAuthorized: true,
  baselineVerificationSha256: '592b22578087dbf78ecd32163268877c35e8d52f96b68443371a15a5f62f5646',
  reason: 'OWNER_AUTHORIZED_CONFIRMATORY_R2_BATCH_1_FIT_1_ONLY',
});

export const DEFAULT_R2_P14_DIR = path.win32.join(
  DEFAULT_REPO_ROOT,
  'docs\\audit\\region-lab-calibration-confirmatory-exec-r2-p14'
);

export const DEFAULT_STAGED_MANIFEST_PATH = 'C:\\Users\\mubas\\stressforge-stage5-bin\\staged-manifest.json';

export const MAX_DIAGNOSTIC_STDERR_BYTES = 2048;
export const MAX_RAW_STDERR_READ_BYTES = 16384;
export const MAX_DIAGNOSTIC_RESULT_BYTES = 2 * 1024 * 1024;
export const MAX_DIAGNOSTIC_REASON_BYTES = 256;
export const MAX_DIAGNOSTIC_ORIGINAL_ERROR_BYTES = 512;
export const STALE_MTIME_TOLERANCE_MS = 5;

const HEX64_RE = /^[a-f0-9]{64}$/;
const TRUNCATION_MARKER = '\n...[TRUNCATED]';
const MAX_MIN_DURING_MIB = 1048576;
const MAX_MONITOR_GAP_MS = 3600000;
const MAX_PEAK_COMMIT_BYTES_BOUND = 1099511627776;

export const STAGE5A_PHYSICAL_BATCH_IDS = Object.freeze([
  'fit-1',
  'fit-2',
  'heldout-1',
  'heldout-2',
  'heldout-3',
]);

export const STAGE5A_PRIOR_BATCH_BY_BATCH = Object.freeze({
  'fit-1': null,
  'fit-2': 'fit-1',
  'heldout-1': 'fit-2',
  'heldout-2': 'heldout-1',
  'heldout-3': 'heldout-2',
});

export const STAGE5A_NEXT_BATCH_BY_BATCH = Object.freeze({
  'fit-1': 'fit-2',
  'fit-2': 'heldout-1',
  'heldout-1': 'heldout-2',
  'heldout-2': 'heldout-3',
  'heldout-3': 'offline-1',
});

export const STAGE5A_CONTINUATION_FILE_BY_BATCH = Object.freeze({
  'fit-2': 'continuation.fit-1-to-fit-2.json',
  'heldout-1': 'continuation.fit-2-to-heldout-1.json',
  'heldout-2': 'continuation.heldout-1-to-heldout-2.json',
  'heldout-3': 'continuation.heldout-2-to-heldout-3.json',
});

export const STAGE5A_PROPOSAL_FILE_BY_BATCH = Object.freeze({
  'fit-1': 'continuation.fit-1-to-fit-2.proposal.json',
  'fit-2': 'continuation.fit-2-to-heldout-1.proposal.json',
  'heldout-1': 'continuation.heldout-1-to-heldout-2.proposal.json',
  'heldout-2': 'continuation.heldout-2-to-heldout-3.proposal.json',
  'heldout-3': 'continuation.heldout-3-to-offline.proposal.json',
});

export const FORBIDDEN_LIVE_KEYS = Object.freeze([
  'allowSyntheticForTestOnly',
  'allowInjectedDoublesForTestOnly',
  'isDryRunForTestOnly',
  'deps',
  'hostProbe',
  'workerLauncher',
  'execHelper',
  'nowEpochMs',
  'hashFile',
  'transportFactory',
  'brokerTransportFactory',
  'pinTransportFactory',
  'brokerPortFactory',
  'pinBridgeFactory',
  'observerFactory',
  'storeFactory',
  'clock',
  'receipt',
  'continuationReceipt',
  'syntheticTestOnly',
]);

const PHYSICAL_BATCH_ID_SET = new Set(STAGE5A_PHYSICAL_BATCH_IDS);
const FORBIDDEN_LIVE_KEY_SET = new Set(FORBIDDEN_LIVE_KEYS);
const STAGE5A_SCRIPT_NAMES = Object.freeze([
  'stage5a-physical-runner.mjs',
  'stage5a-physical-worker.mjs',
  'stage5a-physical-collector.mjs',
  'Invoke-V6PhysicalUnit.ps1',
]);

const PEM_COMPLETE_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g;
const PEM_TRUNCATED_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*$/g;
const AUTH_BEARER_RE = /(Authorization\s*[:=]\s*Bearer\s+)\S+/gi;
const BARE_BEARER_RE = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{6,}/gi;
const PROVIDER_KEY_RE = /\b(?:gsk_[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{8,}|AIza[A-Za-z0-9_-]{12,})\b/g;
const SECRET_KV_RE = /\b(GROQ[_-]?API[_-]?KEY|API[_-]?KEY|APIKEY|PRIVATE[_-]?KEY|ACCESS[_-]?KEY|SESSION[_-]?TOKEN|SET-COOKIE|COOKIE|AUTHORIZATION|AUTH|SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL|DATABASE[_-]?URL|REDIS[_-]?URL)(\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;"'\r\n]+)/gi;
const WIN_BS_USER_RE = /([A-Za-z]:\\Users\\)([^\\\s"'`<>|*?]+)/gi;
const WIN_FS_USER_RE = /([A-Za-z]:\/Users\/)([^/\s"'`<>|*?]+)/gi;
const POSIX_USERS_RE = /(\/Users\/)([^/\s"'`]+)/g;
const POSIX_HOME_RE = /(\/home\/)([^/\s"'`]+)/g;
const CONTROL_CHARS_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isPlainObject(v) {
  if (v == null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function truncateUtf8Safe(str, maxBytes) {
  if (maxBytes <= 0) return '';
  const buf = Buffer.from(str, 'utf8');
  if (buf.length <= maxBytes) return str;
  let end = maxBytes;
  // Walk back past UTF-8 continuation bytes (10xxxxxx) so we never split a codepoint.
  while (end > 0 && (buf[end] & 0xc0) === 0x80) {
    end -= 1;
  }
  return buf.subarray(0, end).toString('utf8');
}

/**
 * Safely extracts an error message string without ever throwing (handles throwing getters,
 * null-prototype objects, and values with throwing toString/valueOf).
 */
export function safeErrorMessage(err, fallback = 'UNKNOWN_ERROR') {
  try {
    if (err == null) return fallback;
    if (typeof err === 'string') return err.length > 0 ? err : fallback;
    if (typeof err === 'object') {
      const msg = err.message;
      if (typeof msg === 'string' && msg.length > 0) return msg;
    }
    const coerced = String(err);
    return coerced.length > 0 ? coerced : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Bounds raw input before regex work, normalizes line endings, strips control chars,
 * redacts ephemeral tokens, secrets, auth headers, PEM blocks, and OS user profile paths,
 * and truncates strictly to <= maxBytes on UTF-8 codepoint boundaries.
 */
export function redactAndBoundText(input, { maxBytes = MAX_DIAGNOSTIC_STDERR_BYTES, redactTokens = [] } = {}) {
  const safeMax = Number.isInteger(maxBytes) && maxBytes >= 0 ? maxBytes : MAX_DIAGNOSTIC_STDERR_BYTES;
  let rawStr = '';
  if (Buffer.isBuffer(input)) {
    rawStr = input.toString('utf8');
  } else if (typeof input === 'string') {
    rawStr = input;
  } else if (input != null) {
    rawStr = safeErrorMessage(input, '');
  }

  const originalBytes = Buffer.byteLength(rawStr, 'utf8');
  let truncated = false;
  let text = rawStr;
  if (originalBytes > MAX_RAW_STDERR_READ_BYTES) {
    text = truncateUtf8Safe(text, MAX_RAW_STDERR_READ_BYTES);
    truncated = true;
  }

  text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(CONTROL_CHARS_RE, '');

  if (Array.isArray(redactTokens)) {
    for (const tok of redactTokens) {
      if (typeof tok === 'string' && tok.length >= 6) {
        const re = new RegExp(escapeRegExp(tok), 'g');
        text = text.replace(re, '[REDACTED_TOKEN]');
      }
    }
  }

  text = text.replace(PEM_COMPLETE_RE, '[REDACTED_PRIVATE_KEY]');
  text = text.replace(PEM_TRUNCATED_RE, '[REDACTED_PRIVATE_KEY]');
  text = text.replace(AUTH_BEARER_RE, '$1[REDACTED]');
  text = text.replace(BARE_BEARER_RE, '$1[REDACTED]');
  text = text.replace(PROVIDER_KEY_RE, '[REDACTED_KEY]');
  text = text.replace(SECRET_KV_RE, '$1$2[REDACTED]');
  text = text.replace(WIN_BS_USER_RE, '$1[REDACTED_USER]');
  text = text.replace(WIN_FS_USER_RE, '$1[REDACTED_USER]');
  text = text.replace(POSIX_USERS_RE, '$1[REDACTED_USER]');
  text = text.replace(POSIX_HOME_RE, '$1[REDACTED_USER]');

  const redactedBytes = Buffer.byteLength(text, 'utf8');
  if (redactedBytes > safeMax) {
    truncated = true;
    const markerBytes = Buffer.byteLength(TRUNCATION_MARKER, 'utf8');
    if (safeMax > markerBytes) {
      text = truncateUtf8Safe(text, safeMax - markerBytes) + TRUNCATION_MARKER;
    } else {
      text = truncateUtf8Safe(text, safeMax);
    }
  } else if (truncated) {
    const markerBytes = Buffer.byteLength(TRUNCATION_MARKER, 'utf8');
    if (redactedBytes + markerBytes <= safeMax) {
      text = text + TRUNCATION_MARKER;
    } else if (safeMax > markerBytes) {
      text = truncateUtf8Safe(text, safeMax - markerBytes) + TRUNCATION_MARKER;
    } else {
      text = truncateUtf8Safe(text, safeMax);
    }
  }

  return { text, truncated, originalBytes };
}

/**
 * Reads at most maxReadBytes from a regular, non-symlink file.
 * Returns { missing: true } if absent, { error } on unsafe target / read failure,
 * or { text, fileBytes, truncatedAtRead }.
 */
export function readBoundedRegularTextFile(filePath, maxReadBytes = MAX_RAW_STDERR_READ_BYTES) {
  let fd = null;
  try {
    assertWindowsBackslashPath(filePath, 'diagnosticFilePath');
    let st;
    try {
      st = fs.lstatSync(filePath);
    } catch (statErr) {
      if (statErr?.code === 'ENOENT') return { missing: true };
      throw statErr;
    }
    if (st.isSymbolicLink() || !st.isFile()) {
      return { error: `FILE_TARGET_UNSAFE:${path.win32.basename(filePath)}` };
    }
    const toRead = Math.min(st.size, maxReadBytes);
    const buf = Buffer.alloc(toRead);
    fd = fs.openSync(filePath, 'r');
    let offset = 0;
    while (offset < toRead) {
      const n = fs.readSync(fd, buf, offset, toRead - offset, offset);
      if (!Number.isInteger(n) || n <= 0) break;
      offset += n;
    }
    return {
      text: buf.subarray(0, offset).toString('utf8').replace(/^\uFEFF/, ''),
      fileBytes: st.size,
      truncatedAtRead: st.size > maxReadBytes,
    };
  } catch (err) {
    return { error: safeErrorMessage(err, 'READ_BOUNDED_FILE_FAILED') };
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
  }
}

function makeNullValidatedFields() {
  return {
    failureReason: null,
    minDuringAvailableMiB: null,
    maxMonitorGapMs: null,
    peakJobCommitBytes: null,
  };
}

/**
 * Strictly validates v6-unit-result.json against the exact launch identity, freshness,
 * pinned SHA-256 hashes, expected ok flag, and per-field numeric/string bounds.
 * Never throws; classifies into MISSING | MALFORMED | STALE | MISMATCHED | VALID.
 */
export function validateHelperResultObject({
  resultPath,
  launchWallStartMs,
  expected,
  redactTokens = [],
}) {
  try {
    assertWindowsBackslashPath(resultPath, 'v6UnitResult');
  } catch (err) {
    return {
      resultStatus: 'MALFORMED',
      resultRejectionReasons: [`RESULT_PATH_INVALID:${safeErrorMessage(err, 'INVALID_PATH')}`],
      fieldValidationErrors: [],
      validated: null,
      parsed: null,
    };
  }

  let st;
  try {
    st = fs.lstatSync(resultPath);
  } catch (statErr) {
    if (statErr?.code === 'ENOENT') {
      return {
        resultStatus: 'MISSING',
        resultRejectionReasons: ['RESULT_FILE_MISSING'],
        fieldValidationErrors: [],
        validated: null,
        parsed: null,
      };
    }
    return {
      resultStatus: 'MALFORMED',
      resultRejectionReasons: [`RESULT_STAT_ERROR:${safeErrorMessage(statErr, 'STAT_ERROR')}`],
      fieldValidationErrors: [],
      validated: null,
      parsed: null,
    };
  }

  if (st.isSymbolicLink() || !st.isFile()) {
    return {
      resultStatus: 'MALFORMED',
      resultRejectionReasons: ['RESULT_FILE_UNSAFE_TARGET'],
      fieldValidationErrors: [],
      validated: null,
      parsed: null,
    };
  }

  if (st.size > MAX_DIAGNOSTIC_RESULT_BYTES) {
    return {
      resultStatus: 'MALFORMED',
      resultRejectionReasons: [`RESULT_FILE_TOO_LARGE:${st.size}`],
      fieldValidationErrors: [],
      validated: null,
      parsed: null,
    };
  }

  let parsed;
  try {
    const raw = fs.readFileSync(resultPath, 'utf8').replace(/^\uFEFF/, '');
    if (raw.trim().length === 0) {
      return {
        resultStatus: 'MALFORMED',
        resultRejectionReasons: ['RESULT_FILE_EMPTY'],
        fieldValidationErrors: [],
        validated: null,
        parsed: null,
      };
    }
    parsed = JSON.parse(raw);
  } catch (parseErr) {
    return {
      resultStatus: 'MALFORMED',
      resultRejectionReasons: [`RESULT_JSON_PARSE_ERROR:${safeErrorMessage(parseErr, 'PARSE_ERROR')}`],
      fieldValidationErrors: [],
      validated: null,
      parsed: null,
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      resultStatus: 'MALFORMED',
      resultRejectionReasons: ['RESULT_NOT_PLAIN_OBJECT'],
      fieldValidationErrors: [],
      validated: null,
      parsed: null,
    };
  }

  const staleReasons = [];
  const mismatchReasons = [];

  if (typeof launchWallStartMs !== 'number' || !Number.isFinite(launchWallStartMs)) {
    staleReasons.push('STALE_LAUNCH_CLOCK_INVALID');
  } else if (st.mtimeMs < launchWallStartMs - STALE_MTIME_TOLERANCE_MS) {
    staleReasons.push('STALE_MTIME_BEFORE_LAUNCH');
  }

  if (typeof parsed.runNonce !== 'string' || !HEX64_RE.test(parsed.runNonce)) {
    staleReasons.push('STALE_RUN_NONCE_MISSING_OR_INVALID');
  } else if (parsed.runNonce !== expected?.runNonce) {
    staleReasons.push('STALE_RUN_NONCE_MISMATCH');
  }

  if (parsed.unitId !== expected?.unitId) {
    mismatchReasons.push('MISMATCH_UNIT_ID');
  }
  if (parsed.packetSha256 !== expected?.packetSha256) {
    mismatchReasons.push('MISMATCH_PACKET_SHA256');
  }
  if (parsed.v6DllSha256 !== expected?.v6DllSha256) {
    mismatchReasons.push('MISMATCH_V6_DLL_SHA256');
  }
  if (parsed.nodeExeSha256 !== expected?.nodeExeSha256) {
    mismatchReasons.push('MISMATCH_NODE_EXE_SHA256');
  }
  if (parsed.powerHelperSha256 !== expected?.powerHelperSha256) {
    mismatchReasons.push('MISMATCH_POWER_HELPER_SHA256');
  }
  if (parsed.workerScriptSha256 !== expected?.workerScriptSha256) {
    mismatchReasons.push('MISMATCH_WORKER_SCRIPT_SHA256');
  }
  if (expected?.expectFailureResult === true && parsed.ok !== false) {
    mismatchReasons.push('MISMATCH_OK_NOT_FALSE_ON_FAILURE');
  }

  if (staleReasons.length > 0 || mismatchReasons.length > 0) {
    let resultStatus;
    if (mismatchReasons.length > 0 && staleReasons.length === 0) {
      resultStatus = 'MISMATCHED';
    } else if (staleReasons.length > 0 && mismatchReasons.length === 0) {
      resultStatus = 'STALE';
    } else if (
      staleReasons.includes('STALE_MTIME_BEFORE_LAUNCH') ||
      (staleReasons.some(r => r.startsWith('STALE_RUN_NONCE')) && parsed.unitId === expected?.unitId)
    ) {
      resultStatus = 'STALE';
    } else {
      resultStatus = 'MISMATCHED';
    }
    return {
      resultStatus,
      resultRejectionReasons: [...staleReasons, ...mismatchReasons],
      fieldValidationErrors: [],
      validated: makeNullValidatedFields(),
      parsed: null,
    };
  }

  const fieldValidationErrors = [];
  const validated = makeNullValidatedFields();

  if (parsed.failureReason === null) {
    validated.failureReason = null;
  } else if (typeof parsed.failureReason === 'string' && parsed.failureReason.trim().length > 0) {
    validated.failureReason = redactAndBoundText(parsed.failureReason.trim(), {
      maxBytes: MAX_DIAGNOSTIC_REASON_BYTES,
      redactTokens,
    }).text;
  } else {
    validated.failureReason = null;
    fieldValidationErrors.push('INVALID_FAILURE_REASON');
  }

  if (
    typeof parsed.minDuringAvailableMiB === 'number' &&
    Number.isFinite(parsed.minDuringAvailableMiB) &&
    parsed.minDuringAvailableMiB >= 0 &&
    parsed.minDuringAvailableMiB <= MAX_MIN_DURING_MIB
  ) {
    validated.minDuringAvailableMiB = parsed.minDuringAvailableMiB;
  } else {
    validated.minDuringAvailableMiB = null;
    fieldValidationErrors.push('INVALID_MIN_DURING_AVAILABLE_MIB');
  }

  if (
    typeof parsed.maxMonitorGapMs === 'number' &&
    Number.isFinite(parsed.maxMonitorGapMs) &&
    parsed.maxMonitorGapMs >= 0 &&
    parsed.maxMonitorGapMs <= MAX_MONITOR_GAP_MS
  ) {
    validated.maxMonitorGapMs = parsed.maxMonitorGapMs;
  } else {
    validated.maxMonitorGapMs = null;
    fieldValidationErrors.push('INVALID_MAX_MONITOR_GAP_MS');
  }

  if (
    typeof parsed.peakJobCommitBytes === 'number' &&
    Number.isSafeInteger(parsed.peakJobCommitBytes) &&
    parsed.peakJobCommitBytes >= 0 &&
    parsed.peakJobCommitBytes <= MAX_PEAK_COMMIT_BYTES_BOUND
  ) {
    validated.peakJobCommitBytes = parsed.peakJobCommitBytes;
  } else {
    validated.peakJobCommitBytes = null;
    fieldValidationErrors.push('INVALID_PEAK_JOB_COMMIT_BYTES');
  }

  return {
    resultStatus: 'VALID',
    resultRejectionReasons: [],
    fieldValidationErrors,
    validated,
    parsed,
  };
}

function readJsonRegularFile(filePath, label) {
  assertWindowsBackslashPath(filePath, label);
  const st = fs.lstatSync(filePath);
  check(!st.isSymbolicLink() && st.isFile(), `FILE_TARGET_UNSAFE:${label}:${filePath}`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
}

function writeAtomicJsonFile(filePath, obj) {
  assertWindowsBackslashPath(filePath, 'outputJsonPath');
  const dir = path.win32.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const buf = Buffer.from(JSON.stringify(obj, null, 2) + '\n', 'utf8');
  const tmpPath = `${filePath}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
  let fd = null;
  try {
    fd = fs.openSync(tmpPath, 'wx');
    let off = 0;
    while (off < buf.length) {
      const n = fs.writeSync(fd, buf, off, buf.length - off);
      check(Number.isInteger(n) && n > 0, `SHORT_WRITE:${filePath}`);
      off += n;
    }
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
    if (fs.existsSync(tmpPath)) {
      try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
    }
    throw err;
  }
  return { path: filePath, sha256: crypto.createHash('sha256').update(buf).digest('hex'), byteLength: buf.length };
}

function assertSafePhysicalBatchId(batchId) {
  check(
    typeof batchId === 'string' && PHYSICAL_BATCH_ID_SET.has(batchId),
    `STAGE5A_PHYSICAL_BATCH_ID_INVALID:${String(batchId)}`
  );
  return batchId;
}

function assertSafeStudyDir(studyDir, { repoRoot = DEFAULT_REPO_ROOT, p14Dir = DEFAULT_P14_DIR } = {}) {
  check(typeof studyDir === 'string' && studyDir.trim().length > 0, 'STUDY_DIR_REQUIRED');
  check(!isForbiddenNativeDest(studyDir, repoRoot), `STUDY_DIR_FORBIDDEN_NATIVE_DIR:${studyDir}`);
  assertWindowsBackslashPath(studyDir, 'studyDir');
  const resolvedStudy = path.win32.resolve(studyDir).replace(/\\+$/, '').toLowerCase();
  const resolvedP14 = path.win32.resolve(String(p14Dir).replace(/\//g, '\\')).replace(/\\+$/, '').toLowerCase();
  check(
    resolvedStudy !== resolvedP14 && !resolvedStudy.startsWith(resolvedP14 + '\\'),
    `STUDY_DIR_FORBIDDEN_INSIDE_P14:${studyDir}`
  );
  return path.win32.resolve(studyDir);
}

function verifyStage5aFiles({ baseDir = HERE, hashFile = hashRegularFileSync } = {}) {
  const failures = [];
  const hashes = {};
  for (const name of STAGE5A_SCRIPT_NAMES) {
    const fullPath = path.win32.join(baseDir, name);
    try {
      assertWindowsBackslashPath(fullPath, name);
      hashes[name] = hashFile(fullPath);
    } catch (err) {
      hashes[name] = null;
      failures.push(`STAGE5A_FILE_ERROR:${name}:${safeErrorMessage(err, 'HASH_ERROR')}`);
    }
  }
  return { ok: failures.length === 0, failures, hashes };
}

function tryReadDefaultManifestExists(manifestPath) {
  try {
    return fs.existsSync(manifestPath);
  } catch {
    return false;
  }
}

function resolveArtifactCheck({ manifestPath = null, allowFallbackWhenDefaultAbsent = false, hashFile = null, repoRoot = DEFAULT_REPO_ROOT }) {
  if (manifestPath != null) {
    const res = verifyStagedManifest(manifestPath, hashFile ? { hashFile, repoRoot } : { repoRoot });
    return { res, manifestPathUsed: manifestPath, manifestVerified: res.ok };
  }
  if (tryReadDefaultManifestExists(DEFAULT_STAGED_MANIFEST_PATH)) {
    try {
      const res = verifyStagedManifest(DEFAULT_STAGED_MANIFEST_PATH, hashFile ? { hashFile, repoRoot } : { repoRoot });
      if (res.ok || !allowFallbackWhenDefaultAbsent) {
        return { res, manifestPathUsed: DEFAULT_STAGED_MANIFEST_PATH, manifestVerified: res.ok };
      }
    } catch {
      if (!allowFallbackWhenDefaultAbsent) throw new Error(`STAGED_MANIFEST_UNREADABLE:${DEFAULT_STAGED_MANIFEST_PATH}`);
    }
  }
  const res = verifyNativeArtifacts(hashFile ? { hashFile, repoRoot } : { repoRoot });
  return { res, manifestPathUsed: null, manifestVerified: false };
}

function makeLiveClock() {
  const origin = performance.now();
  return {
    nowMs: () => Math.max(0, performance.now() - origin),
    isoNow: () => new Date().toISOString(),
  };
}

function makeInvocationId(batchId) {
  const stamp = Date.now().toString(36);
  const rand = crypto.randomBytes(4).toString('hex');
  return `s5a_r1_1_${batchId}_${stamp}_${rand}`.slice(0, 64);
}

function parseNdjsonFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '').trim();
  if (!raw) return [];
  return raw.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
}

function resolveArtifactPaths(artifactsResult) {
  return {
    v6DllPath: artifactsResult.artifacts?.v6Dll?.path,
    nodeExePath: artifactsResult.artifacts?.nodeExe?.path,
    powerHelperPath: artifactsResult.artifacts?.powerHelperExe?.path,
    pinHelperExePath: artifactsResult.artifacts?.pinHelperExe?.path,
    v6DllSha256: artifactsResult.artifacts?.v6Dll?.expectedSha256,
    nodeExeSha256: artifactsResult.artifacts?.nodeExe?.expectedSha256,
    powerHelperSha256: artifactsResult.artifacts?.powerHelperExe?.expectedSha256,
  };
}

/**
 * Builds an inactive continuation proposal matching exec-r1-p14/continuation.*.json.
 */
export function buildInactiveContinuationProposal({ fromBatch, packetSha256, batchResult }) {
  assertSafePhysicalBatchId(fromBatch);
  check(typeof packetSha256 === 'string' && HEX64_RE.test(packetSha256), 'PROPOSAL_PACKET_SHA_INVALID');
  const toBatch = STAGE5A_NEXT_BATCH_BY_BATCH[fromBatch];
  return freeze({
    approvalStatement: null,
    approvedAt: null,
    approvedBy: null,
    authoritativeCommitPoint: 'CONTINUATION_GRANT_ATOMIC_RENAME',
    authorized: false,
    collectionPinContractRequired: 'RL_SV_CONFIRMATORY_COLLECTION_PIN_V1',
    format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1',
    fromBatch,
    observerModeRequired: 'LIVE_PARENT_OBSERVER',
    ownerApproved: false,
    packetId: 'rl-sv-confirmatory-r1-p14',
    packetSha256,
    priorAttemptSha256: batchResult?.attemptSha256 ?? null,
    priorContinuationGrantSha256: batchResult?.continuationGrantSha256 ?? null,
    priorFinalizationSha256: batchResult?.finalizationSha256 ?? null,
    priorObservedPostAckMs: batchResult?.observedPostAckElapsedMs ?? null,
    priorObserverAckSha256: batchResult?.observerAckSha256 ?? null,
    priorTranscriptSha256: batchResult?.transcriptSha256 ?? null,
    templateOnly: true,
    toBatch,
  });
}

function resolveBatchUnits({ batchId, design, store, packetSha256, lockedFitC = null, lockedFitV = null, isDryRunForTestOnly = false }) {
  const phys = buildConfirmatoryPhysicalPlan(design);
  if (batchId === 'fit-1' || batchId === 'fit-2') {
    const units = phys.fitUnits.filter(u => u.batchId === batchId);
    const planByUnitId = Object.fromEntries(units.map(u => [u.unitId, generateConfirmatoryCapturePlan(u, null)]));
    return { units, planByUnitId, admission: null };
  }
  const remainingFrom = {
    'heldout-1': ['heldout-1', 'heldout-2', 'heldout-3'],
    'heldout-2': ['heldout-2', 'heldout-3'],
    'heldout-3': ['heldout-3'],
  };
  const admission = verifyAndAdmitRemainingStudyStorage({
    store,
    design,
    lockedFitC,
    lockedFitV,
    remainingPhysicalBatchIds: remainingFrom[batchId],
    remainingOfflineSlots: 2,
    verifiedPersistedOfflineCount: 0,
    packetSha256,
    isDryRunForTestOnly,
  });
  const units = admission.heldoutPlans.physicalPlan.heldoutUnits.filter(u => u.batchId === batchId);
  const planByUnitId = Object.fromEntries(
    units.map(u => [u.unitId, admission.heldoutPlans.plansByCellId[u.unitId]])
  );
  return { units, planByUnitId, admission };
}

function collectRedactedStderr({ execErr, stderrCopyPath, stderrPath, redactTokens }) {
  const parts = [];
  const readErrors = [];

  if (execErr && execErr.stderr != null) {
    const errChunk = Buffer.isBuffer(execErr.stderr)
      ? execErr.stderr.toString('utf8')
      : safeErrorMessage(execErr.stderr, '');
    if (errChunk.trim().length > 0) parts.push(errChunk);
  }

  let fileRead = readBoundedRegularTextFile(stderrCopyPath, MAX_RAW_STDERR_READ_BYTES);
  if (fileRead.missing) {
    fileRead = readBoundedRegularTextFile(stderrPath, MAX_RAW_STDERR_READ_BYTES);
  }
  if (fileRead.error) {
    readErrors.push(fileRead.error);
  } else if (!fileRead.missing && typeof fileRead.text === 'string' && fileRead.text.trim().length > 0) {
    if (!parts.some(p => p.trim() === fileRead.text.trim())) {
      parts.push(fileRead.text);
    }
  }

  const combined = parts.join('\n');
  const bounded = redactAndBoundText(combined, {
    maxBytes: MAX_DIAGNOSTIC_STDERR_BYTES,
    redactTokens,
  });
  const stderrReadError = readErrors.length > 0
    ? redactAndBoundText(readErrors.join(';'), { maxBytes: MAX_DIAGNOSTIC_REASON_BYTES, redactTokens }).text
    : null;

  return {
    stderr: bounded.text,
    stderrTruncated: bounded.truncated || fileRead.truncatedAtRead === true,
    stderrOriginalBytes: Math.max(bounded.originalBytes, fileRead.fileBytes ?? 0),
    stderrReadError,
  };
}

function formatHelperFailureErrorMessage(diagnostic) {
  return (
    `V6_UNIT_HELPER_FAILED:${diagnostic.unitId}` +
    `:exit=${diagnostic.exitCode ?? 'null'}` +
    `:signal=${diagnostic.signal ?? 'none'}` +
    `:code=${diagnostic.errorCode ?? 'none'}` +
    `:result=${diagnostic.resultStatus}` +
    `:reason=${diagnostic.failureReason ?? 'UNCONFIRMED'}` +
    `:minRamMiB=${diagnostic.minDuringAvailableMiB ?? 'null'}` +
    `:maxGapMs=${diagnostic.maxMonitorGapMs ?? 'null'}` +
    `:peakCommitB=${diagnostic.peakJobCommitBytes ?? 'null'}` +
    `:orig=${diagnostic.originalError}`
  );
}

function defaultExecHelper(psArgs, execOpts) {
  return execFileSync('powershell.exe', psArgs, execOpts);
}

function tryUnlinkIfPresent(filePath) {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // Best-effort pre-launch stale cleanup; validation still enforces mtime + runNonce.
  }
}

function createPowerShellUnitLauncher({
  studyDir,
  packetSha256,
  store,
  planByUnitId,
  artifactPaths,
  workerScriptPath,
  workerScriptSha256,
  ps1Path,
  execHelper = defaultExecHelper,
  nowEpochMs = () => Date.now(),
  onHelperFailureDiagnostic = null,
}) {
  return function workerLauncher(unit) {
    const generated = planByUnitId[unit.unitId];
    check(generated != null && generated.plan != null, `UNIT_PLAN_MISSING:${unit.unitId}`);

    const safeName = unit.unitId.replace(/[^a-zA-Z0-9._-]/g, '_');
    const unitScratchDir = path.win32.join(studyDir, 'stage5a-scratch', safeName);
    const ownedDir = path.win32.join(unitScratchDir, 'owned');
    const payloadPath = path.win32.join(unitScratchDir, 'payload.json');
    const stdoutPath = path.win32.join(ownedDir, 'stdout.ndjson');
    const stderrPath = path.win32.join(ownedDir, 'stderr.txt');
    const resultPath = path.win32.join(unitScratchDir, 'v6-unit-result.json');
    const stdoutCopyPath = `${resultPath}.stdout.ndjson`;
    const stderrCopyPath = `${resultPath}.stderr.txt`;

    fs.mkdirSync(ownedDir, { recursive: true });
    // Remove any leftover stale result/copy files before launching this unit.
    tryUnlinkIfPresent(resultPath);
    tryUnlinkIfPresent(stdoutCopyPath);
    tryUnlinkIfPresent(stderrCopyPath);

    const token = crypto.randomBytes(32).toString('hex');
    const runNonce = crypto.randomBytes(32).toString('hex');
    const redactTokens = [token, runNonce];
    const originNs = process.hrtime.bigint().toString();
    const payload = {
      plan: generated.plan,
      handshake: { parentOriginNs: originNs, handshakeStartParentNs: originNs },
      physicalEvidenceToken: token,
    };
    writeAtomicJsonFile(payloadPath, payload);

    const psArgs = [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      ps1Path,
      '-PayloadPath',
      payloadPath,
      '-WorkerScript',
      workerScriptPath,
      '-NodeExePath',
      artifactPaths.nodeExePath,
      '-V6DllPath',
      artifactPaths.v6DllPath,
      '-PowerHelperPath',
      artifactPaths.powerHelperPath,
      '-OwnedDir',
      ownedDir,
      '-StdoutPath',
      stdoutPath,
      '-StderrPath',
      stderrPath,
      '-ResultPath',
      resultPath,
      '-ExpectedNodeSha',
      artifactPaths.nodeExeSha256,
      '-ExpectedDllSha',
      artifactPaths.v6DllSha256,
      '-ExpectedPowerSha',
      artifactPaths.powerHelperSha256,
      '-ExpectedWorkerSha',
      workerScriptSha256,
      '-UnitId',
      unit.unitId,
      '-RunNonce',
      runNonce,
      '-ExpectedPacketSha',
      packetSha256,
      '-WorkTimeoutMs',
      String(CONFIRMATORY_LIMITS.maxSingleWorkMs),
      '-CleanupTimeoutMs',
      String(CONFIRMATORY_LIMITS.cleanupMaxMs),
      '-MinDuringMiB',
      String(CONFIRMATORY_LIMITS.minAvailableDuringMiB),
      '-MaxPeakJobCommitBytes',
      '201326592',
      '-MonitorIntervalMs',
      '400',
      '-AcRequired',
    ];
    const execOpts = {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      timeout: CONFIRMATORY_LIMITS.maxSingleWorkMs + CONFIRMATORY_LIMITS.cleanupMaxMs + 30000,
    };

    const launchWallStartMs = nowEpochMs();
    let recordedDiagnostic = null;

    const recordAndThrowFailure = ({
      exitCode,
      signal,
      errorCode,
      timedOut,
      originalError,
      execErr,
      expectFailureResult,
      prevalidated = null,
    }) => {
      let val = prevalidated;
      let diagnosticReadError = null;
      if (!val) {
        try {
          val = validateHelperResultObject({
            resultPath,
            launchWallStartMs,
            expected: {
              unitId: unit.unitId,
              runNonce,
              packetSha256,
              v6DllSha256: artifactPaths.v6DllSha256,
              nodeExeSha256: artifactPaths.nodeExeSha256,
              powerHelperSha256: artifactPaths.powerHelperSha256,
              workerScriptSha256,
              expectFailureResult,
            },
            redactTokens,
          });
        } catch (valErr) {
          diagnosticReadError = redactAndBoundText(safeErrorMessage(valErr, 'DIAGNOSTIC_VALIDATION_ERROR'), {
            maxBytes: MAX_DIAGNOSTIC_REASON_BYTES,
            redactTokens,
          }).text;
          val = {
            resultStatus: 'MALFORMED',
            resultRejectionReasons: ['DIAGNOSTIC_VALIDATION_THREW'],
            fieldValidationErrors: [],
            validated: makeNullValidatedFields(),
            parsed: null,
          };
        }
      }

      let stderrInfo;
      try {
        stderrInfo = collectRedactedStderr({ execErr, stderrCopyPath, stderrPath, redactTokens });
      } catch (seErr) {
        stderrInfo = {
          stderr: '',
          stderrTruncated: false,
          stderrOriginalBytes: 0,
          stderrReadError: redactAndBoundText(safeErrorMessage(seErr, 'STDERR_COLLECTION_ERROR'), {
            maxBytes: MAX_DIAGNOSTIC_REASON_BYTES,
            redactTokens,
          }).text,
        };
      }

      const fields = val.resultStatus === 'VALID' && val.validated
        ? val.validated
        : makeNullValidatedFields();

      const diagnostic = {
        unitId: unit.unitId,
        exitCode,
        signal,
        errorCode,
        timedOut,
        originalError,
        resultStatus: val.resultStatus,
        resultRejectionReasons: [...(val.resultRejectionReasons ?? [])],
        fieldValidationErrors: [...(val.fieldValidationErrors ?? [])],
        failureReason: fields.failureReason,
        minDuringAvailableMiB: fields.minDuringAvailableMiB,
        maxMonitorGapMs: fields.maxMonitorGapMs,
        peakJobCommitBytes: fields.peakJobCommitBytes,
        stderr: stderrInfo.stderr,
        stderrTruncated: stderrInfo.stderrTruncated,
        stderrOriginalBytes: stderrInfo.stderrOriginalBytes,
        stderrReadError: stderrInfo.stderrReadError,
        diagnosticReadError,
        capturedBeforeScratchCleanup: true,
        scratchCleanedAfterFailure: null,
      };
      recordedDiagnostic = diagnostic;
      if (typeof onHelperFailureDiagnostic === 'function') {
        onHelperFailureDiagnostic(diagnostic);
      }
      throw new Error(formatHelperFailureErrorMessage(diagnostic));
    };

    try {
      let execErr = null;
      try {
        execHelper(psArgs, execOpts);
      } catch (err) {
        execErr = err;
      }

      if (execErr !== null) {
        const exitCode = (() => {
          try { return Number.isInteger(execErr?.status) ? execErr.status : null; } catch { return null; }
        })();
        const signal = (() => {
          try { return typeof execErr?.signal === 'string' && execErr.signal.length > 0 ? execErr.signal : null; } catch { return null; }
        })();
        const errorCode = (() => {
          try { return typeof execErr?.code === 'string' && execErr.code.length > 0 ? execErr.code : null; } catch { return null; }
        })();
        const timedOut = (() => {
          try { return execErr?.code === 'ETIMEDOUT' || (execErr?.killed === true && execErr?.signal === 'SIGTERM'); } catch { return false; }
        })();
        const originalError = redactAndBoundText(safeErrorMessage(execErr, 'HELPER_EXEC_FAILED'), {
          maxBytes: MAX_DIAGNOSTIC_ORIGINAL_ERROR_BYTES,
          redactTokens,
        }).text;

        recordAndThrowFailure({
          exitCode,
          signal,
          errorCode,
          timedOut,
          originalError,
          execErr,
          expectFailureResult: true,
        });
      }

      // Helper returned exit 0: strictly validate v6-unit-result.json before trusting it.
      const val = validateHelperResultObject({
        resultPath,
        launchWallStartMs,
        expected: {
          unitId: unit.unitId,
          runNonce,
          packetSha256,
          v6DllSha256: artifactPaths.v6DllSha256,
          nodeExeSha256: artifactPaths.nodeExeSha256,
          powerHelperSha256: artifactPaths.powerHelperSha256,
          workerScriptSha256,
          expectFailureResult: false,
        },
        redactTokens,
      });

      if (val.resultStatus !== 'VALID' || val.parsed?.ok !== true) {
        const originalError = val.resultStatus === 'VALID'
          ? 'HELPER_EXIT_ZERO_WITH_OK_FALSE'
          : `HELPER_EXIT_ZERO_RESULT_${val.resultStatus}`;
        recordAndThrowFailure({
          exitCode: 0,
          signal: null,
          errorCode: null,
          timedOut: false,
          originalError,
          execErr: null,
          expectFailureResult: false,
          prevalidated: val,
        });
      }

      const psRes = val.parsed;
      check(typeof psRes.stdoutCopyPath === 'string' && fs.existsSync(psRes.stdoutCopyPath), `V6_UNIT_STDOUT_MISSING:${unit.unitId}`);

      const lines = parseNdjsonFile(psRes.stdoutCopyPath);
      const hsAck = lines.find(l => l.type === 'handshake_ack');
      const capture = lines.find(l => l.type === 'capture');
      check(hsAck && capture, `V6_UNIT_WORKER_OUTPUT_INCOMPLETE:${unit.unitId}`);
      check(psRes.handshakeStartParentNs != null && psRes.handshakeEndParentNs != null, `V6_UNIT_HANDSHAKE_MISSING:${unit.unitId}`);

      const handshakeRttMs = Number(BigInt(psRes.handshakeEndParentNs) - BigInt(psRes.handshakeStartParentNs)) / 1e6;
      const hostProvenance = {
        v6DllSha256: psRes.v6DllSha256,
        limitsFlags: psRes.limitsFlags,
        jobCommitBytes: psRes.jobCommitBytes,
        processCommitBytes: psRes.processCommitBytes,
        activeProcessLimit: psRes.activeProcessLimit,
        peakJobCommitBytes: psRes.peakJobCommitBytes,
        exitCode: psRes.exitCode,
        timedOut: psRes.timedOut,
        terminationError: psRes.terminationError,
        rootExited: psRes.rootExited,
        jobEmptyVerified: psRes.jobEmptyVerified,
        activeAfter: psRes.activeAfter,
        pidsAfter: psRes.pidsAfter,
        tempRemoved: psRes.tempRemoved,
        acStatus: psRes.acStatus,
        logicalCpus: psRes.logicalCpus,
        handshakeRttMs,
        physicalEvidenceToken: token,
        workDurationMs: psRes.workDurationMs,
        cleanupDurationMs: psRes.cleanupDurationMs,
        minDuringAvailableMiB: psRes.minDuringAvailableMiB,
        maxMonitorGapMs: psRes.maxMonitorGapMs,
      };

      const collection = collectConfirmatoryPhysicalCell({
        plan: generated.plan,
        capture,
        monitoring: psRes.monitoring,
        hostProvenance,
        packetSha256,
      });

      const stdoutWriter = store.createBoundedStdoutWriter(unit.unitId, {
        expectedRootCount: generated.arrivalCount,
      });
      writeRowsToBoundedStdoutWriter(stdoutWriter, collection.rows);

      return {
        v6DllSha256: psRes.v6DllSha256,
        limitsFlags: psRes.limitsFlags,
        jobCommitBytes: psRes.jobCommitBytes,
        activeProcessLimit: psRes.activeProcessLimit,
        timedOut: psRes.timedOut,
        terminationError: psRes.terminationError,
        rootExited: psRes.rootExited,
        jobEmptyVerified: psRes.jobEmptyVerified,
        minDuringAvailableMiB: psRes.minDuringAvailableMiB,
        maxMonitorGapMs: psRes.maxMonitorGapMs,
        exitCode: psRes.exitCode,
        signal: null,
        workDurationMs: psRes.workDurationMs,
        cleanupDurationMs: psRes.cleanupDurationMs,
        activeAfter: psRes.activeAfter,
        pidsAfter: psRes.pidsAfter,
        tempRemoved: psRes.tempRemoved,
        collection,
        stdoutWriter,
        monitorSamples: psRes.monitoring,
      };
    } finally {
      let cleaned = false;
      try {
        if (fs.existsSync(unitScratchDir)) {
          fs.rmSync(unitScratchDir, { recursive: true, force: true });
        }
        cleaned = !fs.existsSync(unitScratchDir);
      } catch {
        cleaned = false;
      }
      if (recordedDiagnostic !== null) {
        recordedDiagnostic.scratchCleanedAfterFailure = cleaned;
        if (typeof onHelperFailureDiagnostic === 'function') {
          onHelperFailureDiagnostic({ ...recordedDiagnostic });
        }
      }
    }
  };
}

/**
 * Read-only verification for Stage 5A R1.1 physical batch runner (INACTIVE).
 * Never activates P14, never executes Invoke-V6PhysicalUnit.ps1, never writes runs/.
 */
export function runStage5aVerifyOnly({
  repoRoot = DEFAULT_REPO_ROOT,
  p14Dir = DEFAULT_R2_P14_DIR,
  manifestPath = null,
} = {}) {
  const p14 = verifyP14PacketIntegrity({ repoRoot, p14Dir });
  const v2Sources = verifyV2EngineSources({ repoRoot });
  const artifactInfo = resolveArtifactCheck({
    manifestPath,
    allowFallbackWhenDefaultAbsent: true,
    repoRoot,
  });
  const stage5aFiles = verifyStage5aFiles();

  const failures = [
    ...p14.failures,
    ...v2Sources.failures,
    ...artifactInfo.res.failures,
    ...stage5aFiles.failures,
  ];
  return {
    ok: failures.length === 0,
    mode: 'VERIFY_ONLY',
    runnerRevision: STAGE5A_R1_1_STATUS.revision,
    runnerActive: STAGE5A_R1_1_STATUS.active,
    liveExecutionAuthorized: STAGE5A_R1_1_STATUS.liveExecutionAuthorized,
    failures,
    packetId: p14.packet?.packetId ?? null,
    packetStatus: p14.packet?.packetStatus ?? null,
    packetSha256: p14.packetSha256,
    pinnedFilesVerified: p14.pinnedFilesVerified,
    qualificationPinsExact: p14.qualificationPinsExact,
    receiptAuthorized: p14.receipt?.authorized === true,
    attemptsAuthorized: p14.receipt?.attemptsAuthorized ?? null,
    templatesCount: p14.templatesCount,
    templatesInactive: p14.templatesInactive,
    runsDirExists: p14.runsDirExists,
    v2SourcesVerified: v2Sources.results ? Object.values(v2Sources.results).filter(r => r.ok).length : 0,
    nativeArtifactsVerified: artifactInfo.res.artifacts
      ? Object.values(artifactInfo.res.artifacts).filter(r => r.ok).length
      : 0,
    manifestPathUsed: artifactInfo.manifestPathUsed,
    manifestVerified: artifactInfo.manifestVerified,
    stage5aFileHashes: stage5aFiles.hashes,
    batchAllowlist: [...STAGE5A_PHYSICAL_BATCH_IDS],
    livePathExecutes: false,
  };
}

/**
 * Fail-closed Stage 5A R1.1 live physical batch entrypoint.
 * Strictly forbids any synthetic/test-only overrides or injected doubles.
 * INACTIVE until separately reviewed and authorized.
 */
export async function runStage5aPhysicalBatch(opts = {}) {
  check(opts && typeof opts === 'object' && !Array.isArray(opts), 'STAGE5A_OPTS_INVALID');
  for (const key of Reflect.ownKeys(opts)) {
    if (typeof key === 'string' && FORBIDDEN_LIVE_KEY_SET.has(key)) {
      throw new Error(`LIVE_PATH_SYNTHETIC_INJECTION_FORBIDDEN:${key}`);
    }
  }

  const {
    batchId,
    studyDir = null,
    manifestPath = null,
    continuationPath = null,
    priorEvidencePath = null,
    proposalOutPath = null,
    repoRoot = DEFAULT_REPO_ROOT,
    p14Dir = DEFAULT_R2_P14_DIR,
  } = opts;

  // Step 1: P14 integrity (8e755d51..., 43 pins, qualificationPins, approval binding, 6 templates).
  const p14 = verifyP14PacketIntegrity({ repoRoot, p14Dir });
  check(p14.ok, `P14_INTEGRITY_FAILED:${p14.failures.join(';')}`);

  // Step 2: Physical batch allowlist ONLY (rejects offline-1, offline-2, unknown).
  assertSafePhysicalBatchId(batchId);

  // Step 3: Active owner-signed receipt check (isDryRunForTestOnly: false).
  verifyConfirmatoryReceipt(p14.receipt, {
    expectedPacketSha256: p14.packetSha256,
    expectedUnitOrBatch: batchId,
    isDryRunForTestOnly: false,
  });

  // Step 4: Continuation approval check for every non-fit-1 batch (exact transition map).
  const priorBatchId = STAGE5A_PRIOR_BATCH_BY_BATCH[batchId];
  let continuationReceipt = null;
  let priorBatchEvidence = null;
  if (priorBatchId !== null) {
    const resolvedContPath =
      continuationPath ??
      path.win32.join(
        path.win32.resolve(String(p14Dir).replace(/\//g, '\\')),
        STAGE5A_CONTINUATION_FILE_BY_BATCH[batchId]
      );
    continuationReceipt = readJsonRegularFile(resolvedContPath, 'continuationReceipt');
    check(typeof priorEvidencePath === 'string' && priorEvidencePath.trim().length > 0, 'PRIOR_EVIDENCE_PATH_REQUIRED');
    priorBatchEvidence = readJsonRegularFile(priorEvidencePath, 'priorBatchEvidence');
    check(priorBatchEvidence.batchId === priorBatchId, `PRIOR_BATCH_ID_MISMATCH:expected=${priorBatchId}:actual=${priorBatchEvidence.batchId}`);
    verifyContinuationApproval(continuationReceipt, {
      expectedPacketSha256: p14.packetSha256,
      expectedFromBatch: priorBatchId,
      expectedToBatch: batchId,
      expectedPriorAttemptSha256: priorBatchEvidence.attemptSha256,
      expectedPriorTranscriptSha256: priorBatchEvidence.transcriptSha256,
      expectedPriorFinalizationSha256: priorBatchEvidence.finalizationSha256,
      expectedPriorObserverAckSha256: priorBatchEvidence.observerAckSha256,
      expectedPriorContinuationGrantSha256: priorBatchEvidence.continuationGrantSha256,
      expectedPriorObservedPostAckMs: priorBatchEvidence.observedPostAckMs ?? null,
      isDryRunForTestOnly: false,
    });
  }

  // Step 4.5: R1.1 inactive revision gate (hard-blocks live execution before host/pin/worker init).
  check(STAGE5A_R1_1_STATUS.liveExecutionAuthorized === true, 'STAGE5A_R1_1_RUNNER_INACTIVE_EXECUTION_DISABLED');

  // Step 5: Safe studyDir + host preflight + staged/native artifact check + Stage 5A file hashes.
  const resolvedStudyDir = assertSafeStudyDir(studyDir, { repoRoot, p14Dir });

  const hostPreflight = runStage5HostPreflight({
    repoRoot,
    p14Dir,
    includeP14: false,
    includeV2Sources: true,
    verifyPowerHelper: true,
  });
  check(hostPreflight.ok, `HOST_PREFLIGHT_FAILED:${hostPreflight.failures.join(';')}`);

  const artifactInfo = resolveArtifactCheck({
    manifestPath,
    allowFallbackWhenDefaultAbsent: false,
    repoRoot,
  });
  check(artifactInfo.res.ok, `NATIVE_ARTIFACTS_FAILED:${artifactInfo.res.failures.join(';')}`);

  const stage5aFiles = verifyStage5aFiles();
  check(stage5aFiles.ok, `STAGE5A_FILES_FAILED:${stage5aFiles.failures.join(';')}`);

  // Step 6: Live-qualified pin bridge (NEVER allowInjectedDoublesForTestOnly), store, live observer.
  const proof = buildCanonicalQualificationProofObject();
  const artifactPaths = resolveArtifactPaths(artifactInfo.res);
  const clock = makeLiveClock();

  const pinBridge = createLiveQualifiedWindowsPinBridge({
    studyDir: resolvedStudyDir,
    helperExePath: artifactPaths.pinHelperExePath,
    qualificationProof: proof,
  });
  check(pinBridge.liveWin32Qualified === true && pinBridge.syntheticTestOnly === false, 'LIVE_PIN_BRIDGE_REQUIRED');

  const store = createConfirmatoryStore({
    studyDir: resolvedStudyDir,
    allowCreate: batchId === 'fit-1',
    collectionPinProvider: pinBridge,
  });

  const completionObserver = createLiveStandaloneCompletionObserver({
    clock,
    qualificationProof: proof,
    onAck: ctx => {
      recordIndependentObserverAck({
        store: ctx.store,
        unitId: ctx.unitId,
        invocationId: ctx.invocationId,
        packetSha256: ctx.packetSha256,
        attemptSha256: ctx.attemptSha256,
        transcriptSha256: ctx.transcriptSha256,
        finalizationSha256: ctx.finalizationSha256,
        workerResult: ctx.workerResult,
        observedPostAckElapsedMs: clock.nowMs() - ctx.postAckStartMs,
        observerId: 'stage5a-r1.1-live-parent-observer',
        observerClockDomain: 'WINDOWS_MONOTONIC_PARENT',
        observerMode: 'LIVE_PARENT_OBSERVER',
        syntheticTestOnly: false,
        clock,
        postAckStartMs: ctx.postAckStartMs,
      });
    },
  });

  // Step 7: Build canonical batch units (reconstructing locked 4x fits from disk for held-out).
  const { design } = loadAndVerifyConfirmatoryDesign(repoRoot);
  const { units, planByUnitId, admission } = resolveBatchUnits({
    batchId,
    design,
    store,
    packetSha256: p14.packetSha256,
    isDryRunForTestOnly: false,
  });

  // Step 8: Execute runConfirmatoryPhysicalBatch synchronously via Invoke-V6PhysicalUnit.ps1.
  let helperFailureDiagnostic = null;
  const workerLauncher = createPowerShellUnitLauncher({
    studyDir: resolvedStudyDir,
    packetSha256: p14.packetSha256,
    store,
    planByUnitId,
    artifactPaths,
    workerScriptPath: path.win32.join(HERE, 'stage5a-physical-worker.mjs'),
    workerScriptSha256: stage5aFiles.hashes['stage5a-physical-worker.mjs'],
    ps1Path: path.win32.join(HERE, 'Invoke-V6PhysicalUnit.ps1'),
    onHelperFailureDiagnostic: diag => { helperFailureDiagnostic = freeze({ ...diag }); },
  });

  const batchResult = runConfirmatoryPhysicalBatch({
    batchId,
    units,
    design,
    expectedAdmission: admission
      ? {
          lockedFitCHash: admission.lockedFitCHash,
          lockedFitVHash: admission.lockedFitVHash,
          aggregatePlanHash: admission.aggregatePlanHash,
          planIdentityHash: admission.planIdentityHash,
        }
      : null,
    packetSha256: p14.packetSha256,
    receipt: p14.receipt,
    continuationReceipt,
    priorBatchEvidence,
    store,
    hostProbe: () => ({
      availableMiB: hostPreflight.freeMiB,
      logicalCpus: hostPreflight.logicalCpus,
      acStatus: hostPreflight.acStatus,
    }),
    workerLauncher,
    clock,
    invocationId: makeInvocationId(batchId),
    completionObserver,
    isDryRunForTestOnly: false,
  });

  // Step 9: Write post-batch summary JSON + inactive continuation proposal JSON.
  const summaryPath = path.win32.join(resolvedStudyDir, 'stage5a-summaries', `batch-${batchId}.summary.json`);
  const summaryObj = {
    format: 'RL_SV_STAGE5A_BATCH_SUMMARY_R1_1',
    runnerRevision: STAGE5A_R1_1_STATUS.revision,
    batchId,
    packetSha256: p14.packetSha256,
    manifestPathUsed: artifactInfo.manifestPathUsed,
    stage5aFileHashes: stage5aFiles.hashes,
    status: batchResult.status,
    eligibleForContinuation: batchResult.eligibleForContinuation ?? false,
    invocationId: batchResult.invocationId ?? null,
    attemptSha256: batchResult.attemptSha256 ?? null,
    transcriptSha256: batchResult.transcriptSha256 ?? null,
    finalizationSha256: batchResult.finalizationSha256 ?? null,
    observerAckSha256: batchResult.observerAckSha256 ?? null,
    continuationGrantSha256: batchResult.continuationGrantSha256 ?? null,
    observedPostAckElapsedMs: batchResult.observedPostAckElapsedMs ?? null,
    chargedStudyBytes: batchResult.chargedStudyBytes ?? null,
    completedUnits: batchResult.completedUnits ?? [],
    error: batchResult.error ?? null,
    helperFailureDiagnostic,
  };
  const summaryWritten = writeAtomicJsonFile(summaryPath, summaryObj);

  const proposal = buildInactiveContinuationProposal({
    fromBatch: batchId,
    packetSha256: p14.packetSha256,
    batchResult,
  });
  const resolvedProposalPath =
    proposalOutPath ??
    path.win32.join(resolvedStudyDir, 'stage5a-proposals', STAGE5A_PROPOSAL_FILE_BY_BATCH[batchId]);
  const proposalWritten = writeAtomicJsonFile(resolvedProposalPath, proposal);

  return freeze({
    ok: batchResult.status === 'VERIFIED_COMPLETED',
    runnerRevision: STAGE5A_R1_1_STATUS.revision,
    batchId,
    packetSha256: p14.packetSha256,
    batchResult,
    helperFailureDiagnostic,
    summaryPath: summaryWritten.path,
    summarySha256: summaryWritten.sha256,
    proposalPath: proposalWritten.path,
    proposalSha256: proposalWritten.sha256,
    proposal,
  });
}

/**
 * Explicit offline test-only runner strictly gated by allowSyntheticForTestOnly === true.
 * Preserves exact pre-init check order and can NEVER report liveQualified: true.
 */
export async function runStage5aPhysicalBatchForTestOnly({
  allowSyntheticForTestOnly = false,
  batchId,
  studyDir,
  manifestPath = null,
  proposalOutPath = null,
  repoRoot = DEFAULT_REPO_ROOT,
  p14Dir = DEFAULT_P14_DIR,
  receipt = null,
  continuationReceipt = null,
  priorBatchEvidence = null,
  lockedFitC = null,
  lockedFitV = null,
  dryRunOnly = false,
  deps = {},
  trace = [],
} = {}) {
  check(allowSyntheticForTestOnly === true, 'SYNTHETIC_TEST_ONLY_REQUIRED');
  check(deps && typeof deps === 'object' && !Array.isArray(deps), 'TEST_DEPS_INVALID');

  // Step 1: P14 integrity
  trace.push('p14_integrity');
  const p14 = deps.verifyP14
    ? deps.verifyP14({ repoRoot, p14Dir })
    : verifyP14PacketIntegrity({ repoRoot, p14Dir });
  check(p14.ok, `P14_INTEGRITY_FAILED:${(p14.failures ?? []).join(';')}`);

  // Step 2: Physical batch allowlist
  trace.push('batch_allowlist');
  assertSafePhysicalBatchId(batchId);

  // Step 3: Receipt check
  trace.push('receipt_check');
  const activeReceipt = receipt ?? p14.receipt;
  verifyConfirmatoryReceipt(activeReceipt, {
    expectedPacketSha256: p14.packetSha256,
    expectedUnitOrBatch: batchId,
    isDryRunForTestOnly: true,
  });

  // Step 4: Continuation approval check for non-fit-1
  const priorBatchId = STAGE5A_PRIOR_BATCH_BY_BATCH[batchId];
  if (priorBatchId !== null) {
    trace.push('continuation_check');
    verifyContinuationApproval(continuationReceipt, {
      expectedPacketSha256: p14.packetSha256,
      expectedFromBatch: priorBatchId,
      expectedToBatch: batchId,
      expectedPriorAttemptSha256: priorBatchEvidence?.attemptSha256,
      expectedPriorTranscriptSha256: priorBatchEvidence?.transcriptSha256,
      expectedPriorFinalizationSha256: priorBatchEvidence?.finalizationSha256,
      expectedPriorObserverAckSha256: priorBatchEvidence?.observerAckSha256,
      expectedPriorContinuationGrantSha256: priorBatchEvidence?.continuationGrantSha256,
      expectedPriorObservedPostAckMs: priorBatchEvidence?.observedPostAckMs ?? null,
      isDryRunForTestOnly: true,
    });
  }

  // Step 5: Safe studyDir + host preflight + artifact check + Stage 5A file hashes
  trace.push('study_dir_check');
  const resolvedStudyDir = assertSafeStudyDir(studyDir, { repoRoot, p14Dir });

  trace.push('host_preflight');
  const hostRes = deps.hostPreflight
    ? deps.hostPreflight()
    : runStage5HostPreflight({
        repoRoot,
        p14Dir,
        includeP14: false,
        includeV2Sources: true,
        verifyPowerHelper: true,
        readAcStatus: deps.readAcStatus,
        duringSamples: deps.duringSamples,
        platform: deps.platform,
        arch: deps.arch,
        logicalCpus: deps.logicalCpus,
        freeMiB: deps.freeMiB,
        hashFile: deps.hashFile,
      });
  check(hostRes.ok, `HOST_PREFLIGHT_FAILED:${(hostRes.failures ?? []).join(';')}`);

  trace.push('artifact_check');
  const artifactsRes = deps.verifyArtifacts
    ? deps.verifyArtifacts()
    : resolveArtifactCheck({
        manifestPath,
        allowFallbackWhenDefaultAbsent: true,
        hashFile: deps.hashFile,
        repoRoot,
      }).res;
  check(artifactsRes.ok, `NATIVE_ARTIFACTS_FAILED:${(artifactsRes.failures ?? []).join(';')}`);

  const stage5aFiles = deps.verifyStage5aFiles
    ? deps.verifyStage5aFiles()
    : verifyStage5aFiles({ hashFile: deps.hashFile ?? hashRegularFileSync });
  check(stage5aFiles.ok, `STAGE5A_FILES_FAILED:${(stage5aFiles.failures ?? []).join(';')}`);

  // Step 6: Synthetic pin bridge / store / observer wiring
  trace.push('wire_factories');
  check(deps.clock && typeof deps.clock.nowMs === 'function', 'TEST_CLOCK_REQUIRED');
  const proof = buildCanonicalQualificationProofObject();
  const artifactPaths = deps.artifactPaths ?? resolveArtifactPaths(artifactsRes);

  const pinBridge = deps.pinBridge
    ? deps.pinBridge
    : createLiveQualifiedWindowsPinBridge({
        studyDir: resolvedStudyDir,
        helperExePath: artifactPaths.pinHelperExePath,
        qualificationProof: proof,
        hashFile: deps.hashFile,
        transportFactory: deps.pinTransportFactory,
        allowInjectedDoublesForTestOnly: true,
      });
  if (pinBridge.liveWin32Qualified !== false || pinBridge.syntheticTestOnly !== true) {
    throw new Error('TEST_PIN_BRIDGE_MUST_BE_SYNTHETIC');
  }

  const store = deps.store
    ? deps.store
    : createConfirmatoryStore({
        studyDir: resolvedStudyDir,
        allowCreate: batchId === 'fit-1',
        collectionPinProvider: pinBridge,
      });

  const observer = deps.observer !== undefined ? deps.observer : undefined;

  if (dryRunOnly) {
    return freeze({
      ok: true,
      runnerRevision: STAGE5A_R1_1_STATUS.revision,
      syntheticTestOnly: true,
      liveQualified: false,
      batchId,
      priorBatchId,
      packetSha256: p14.packetSha256,
      studyDir: resolvedStudyDir,
      trace: Object.freeze([...trace]),
      pinBridge,
      store,
    });
  }

  // Step 7: Build canonical batch units
  trace.push('build_units');
  const design = deps.design ?? loadAndVerifyConfirmatoryDesign(repoRoot).design;
  const { units, planByUnitId, admission } = resolveBatchUnits({
    batchId,
    design,
    store,
    packetSha256: p14.packetSha256,
    lockedFitC,
    lockedFitV,
    isDryRunForTestOnly: true,
  });

  // Step 8: Execute runConfirmatoryPhysicalBatch with synthetic workerLauncher or injected execHelper
  trace.push('run_batch');
  let helperFailureDiagnostic = null;
  let workerLauncherFn;
  if (typeof deps.execHelper === 'function') {
    workerLauncherFn = createPowerShellUnitLauncher({
      studyDir: resolvedStudyDir,
      packetSha256: p14.packetSha256,
      store,
      planByUnitId,
      artifactPaths,
      workerScriptPath: deps.workerScriptPath ?? path.win32.join(HERE, 'stage5a-physical-worker.mjs'),
      workerScriptSha256: stage5aFiles.hashes['stage5a-physical-worker.mjs'],
      ps1Path: deps.ps1Path ?? path.win32.join(HERE, 'Invoke-V6PhysicalUnit.ps1'),
      execHelper: deps.execHelper,
      nowEpochMs: typeof deps.nowEpochMs === 'function' ? deps.nowEpochMs : () => Date.now(),
      onHelperFailureDiagnostic: diag => { helperFailureDiagnostic = freeze({ ...diag }); },
    });
  } else {
    check(typeof deps.workerLauncher === 'function', 'TEST_WORKER_LAUNCHER_REQUIRED');
    workerLauncherFn = unit => deps.workerLauncher(unit, { store, planByUnitId, packetSha256: p14.packetSha256 });
  }

  const invocationId = deps.invocationId ?? makeInvocationId(batchId);
  const batchResult = runConfirmatoryPhysicalBatch({
    batchId,
    units,
    design,
    expectedAdmission: admission
      ? {
          lockedFitCHash: admission.lockedFitCHash,
          lockedFitVHash: admission.lockedFitVHash,
          aggregatePlanHash: admission.aggregatePlanHash,
          planIdentityHash: admission.planIdentityHash,
        }
      : null,
    packetSha256: p14.packetSha256,
    receipt: activeReceipt,
    continuationReceipt,
    priorBatchEvidence,
    store,
    hostProbe: () => ({
      availableMiB: hostRes.freeMiB ?? 4096,
      logicalCpus: hostRes.logicalCpus ?? 8,
      acStatus: hostRes.acStatus ?? 'Online',
    }),
    workerLauncher: workerLauncherFn,
    clock: deps.clock,
    invocationId,
    completionObserver: observer,
    isDryRunForTestOnly: true,
  });

  // Step 9: Write post-batch summary JSON + inactive continuation proposal JSON
  trace.push('write_summary_and_proposal');
  const summaryPath = path.win32.join(resolvedStudyDir, 'stage5a-summaries', `batch-${batchId}.summary.json`);
  const summaryWritten = writeAtomicJsonFile(summaryPath, {
    format: 'RL_SV_STAGE5A_BATCH_SUMMARY_R1_1',
    runnerRevision: STAGE5A_R1_1_STATUS.revision,
    syntheticTestOnly: true,
    liveQualified: false,
    batchId,
    packetSha256: p14.packetSha256,
    status: batchResult.status,
    eligibleForContinuation: batchResult.eligibleForContinuation ?? false,
    invocationId: batchResult.invocationId ?? null,
    attemptSha256: batchResult.attemptSha256 ?? null,
    transcriptSha256: batchResult.transcriptSha256 ?? null,
    finalizationSha256: batchResult.finalizationSha256 ?? null,
    observerAckSha256: batchResult.observerAckSha256 ?? null,
    continuationGrantSha256: batchResult.continuationGrantSha256 ?? null,
    observedPostAckElapsedMs: batchResult.observedPostAckElapsedMs ?? null,
    completedUnits: batchResult.completedUnits ?? [],
    error: batchResult.error ?? null,
    helperFailureDiagnostic,
  });

  const proposal = buildInactiveContinuationProposal({
    fromBatch: batchId,
    packetSha256: p14.packetSha256,
    batchResult,
  });
  const resolvedProposalPath =
    proposalOutPath ??
    path.win32.join(resolvedStudyDir, 'stage5a-proposals', STAGE5A_PROPOSAL_FILE_BY_BATCH[batchId]);
  const proposalWritten = writeAtomicJsonFile(resolvedProposalPath, proposal);

  return freeze({
    ok: batchResult.status === 'VERIFIED_COMPLETED',
    runnerRevision: STAGE5A_R1_1_STATUS.revision,
    syntheticTestOnly: true,
    liveQualified: false,
    batchId,
    priorBatchId,
    packetSha256: p14.packetSha256,
    studyDir: resolvedStudyDir,
    trace: Object.freeze([...trace]),
    batchResult,
    helperFailureDiagnostic,
    summaryPath: summaryWritten.path,
    summarySha256: summaryWritten.sha256,
    proposalPath: proposalWritten.path,
    proposalSha256: proposalWritten.sha256,
    proposal,
  });
}

function parseCliArgs(argv) {
  let verifyOnly = false;
  let batchId = null;
  let studyDir = null;
  let manifestPath = null;
  let p14Dir = null;
  let continuationPath = null;
  let priorEvidencePath = null;
  let proposalOutPath = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--verify-only') {
      verifyOnly = true;
    } else if (arg === '--batch') {
      batchId = argv[++i] ?? '';
    } else if (arg === '--study-dir') {
      studyDir = argv[++i] ?? '';
    } else if (arg === '--manifest') {
      manifestPath = argv[++i] ?? '';
    } else if (arg === '--p14-dir') {
      p14Dir = argv[++i] ?? '';
    } else if (arg === '--continuation') {
      continuationPath = argv[++i] ?? '';
    } else if (arg === '--prior-evidence') {
      priorEvidencePath = argv[++i] ?? '';
    } else if (arg === '--proposal-out') {
      proposalOutPath = argv[++i] ?? '';
    } else {
      throw new Error(`UNKNOWN_CLI_ARG:${arg}`);
    }
  }
  if (verifyOnly && batchId !== null) {
    throw new Error('CONFLICTING_CLI_FLAGS:VERIFY_ONLY_AND_BATCH');
  }
  if (!verifyOnly && batchId === null) {
    throw new Error('CLI_MODE_REQUIRED:USE_VERIFY_ONLY_OR_BATCH');
  }
  return {
    verifyOnly,
    batchId,
    studyDir,
    manifestPath,
    p14Dir,
    continuationPath,
    priorEvidencePath,
    proposalOutPath,
  };
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.verifyOnly) {
    const out = runStage5aVerifyOnly({
      manifestPath: args.manifestPath,
      ...(args.p14Dir ? { p14Dir: args.p14Dir } : {}),
    });
    console.log(JSON.stringify(out, null, 2));
    if (!out.ok) process.exitCode = 1;
    return;
  }
  const out = await runStage5aPhysicalBatch({
    batchId: args.batchId,
    studyDir: args.studyDir,
    manifestPath: args.manifestPath,
    ...(args.p14Dir ? { p14Dir: args.p14Dir } : {}),
    continuationPath: args.continuationPath,
    priorEvidencePath: args.priorEvidencePath,
    proposalOutPath: args.proposalOutPath,
  });
  console.log(JSON.stringify(out, null, 2));
  if (!out.ok) process.exitCode = 1;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch(err => {
    console.error(JSON.stringify({ ok: false, error: safeErrorMessage(err, 'STAGE5A_R1_1_CLI_FAILED') }));
    process.exitCode = 1;
  });
}
