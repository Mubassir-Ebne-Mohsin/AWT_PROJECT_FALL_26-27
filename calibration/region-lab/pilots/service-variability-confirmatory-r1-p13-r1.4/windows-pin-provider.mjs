// Windows CreateFileW(FILE_SHARE_READ) + DuplicateHandle Pin Bridge (Stage 2A R1.3.4, Design R10 d84e6ad1...).
// Centralized fail-closed validation policy across acquire, check, acquire-recovery, and release.
// Covers GAP-7, GAP-9, GAP-12, GAP-14, and GAP-17. SOURCE-ONLY: no real CLR helper process spawned.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { check, freeze } from './contract.mjs';
import { registerWindowsPinBridgeProvider } from './storage-store.mjs';
import {
  STAGE4_QUALIFICATION_PINS,
  assertWindowsBackslashPath,
  validateLivePinQualificationProof,
} from './stage4-qualification-pins.mjs';
import { createLivePinSyncTransport } from './live-pin-sync-transport.mjs';

function defaultPinHashFile(filePath) {
  const st = fs.lstatSync(filePath);
  check(!st.isSymbolicLink() && st.isFile(), `PIN_HASH_TARGET_UNSAFE:${filePath}`);
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

export const WIN32_PIN_CONTRACT = freeze({
  contractVersion: 'RL_SV_CONFIRMATORY_COLLECTION_PIN_V1',
  okToken: 'PIN_INTACT_CONFIRMED',
  genericReadHex: '0x80000000',
  fileShareReadHex: '0x00000001',
  allowFileShareWrite: false,
  allowFileShareDelete: false,
  openExisting: 3,
  fileFlagOpenReparsePointNormalHex: '0x00200080',
  duplicateSameAccess: 2,
  duplicateCloseSource: 1,
  syncWaitTimeoutMs: 5000,
  helperSelfDestructWatchdogMs: 30000,
  liveWin32Qualified: false,
});

const OPTIONAL_BOOLEAN_FIELDS = freeze([
  'ok',
  'intact',
  'released',
  'nonDeletable',
  'nonWritable',
  'duplicatesHandleIntoParent',
  'duplicatedIntoParent',
  'parentHandleClosed',
  'helperHandleClosed',
  'timedOut',
]);

function sameBigIntId(a, b) {
  return String(a) === String(b);
}

function safeErrorMessage(err, fallback = 'UNKNOWN_ERROR') {
  try {
    const raw = err != null && typeof err === 'object' ? err.message : err;
    if (raw === undefined || raw === null) return fallback;
    const text = String(raw);
    return text.length > 0 ? text : fallback;
  } catch {
    return fallback;
  }
}

function isPlainObject(v) {
  return v != null && typeof v === 'object' && !Array.isArray(v);
}

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function isPositiveSafeHandle(v) {
  return typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
}

function isNonNegativeSafeHandle(v) {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}

function isValidIdField(v) {
  if (typeof v === 'string') return /^\d+$/.test(v);
  if (typeof v === 'number') return Number.isSafeInteger(v) && v >= 0;
  if (typeof v === 'bigint') return v >= 0n;
  return false;
}

function makeUncertainError(message) {
  const err = new Error(message);
  err.pinHandleClosureUncertain = true;
  err.pinReleaseFailed = true;
  err.manualAuditRequired = true;
  return err;
}

/**
 * Centralized fail-closed consistency validator invoked FIRST by acquisition,
 * integrity check, acquisition recovery, and release paths.
 * Uncertainty always takes precedence over apparent success or clean closure.
 */
export function inspectReplyConsistency(reply) {
  if (!isPlainObject(reply)) {
    return freeze({ ok: false, code: 'MALFORMED_REPLY_OBJECT' });
  }

  // Uncertainty precedence: explicit true or malformed indicator invalidates any reply.
  if (Object.prototype.hasOwnProperty.call(reply, 'handleStateUncertain') && reply.handleStateUncertain !== undefined) {
    if (typeof reply.handleStateUncertain !== 'boolean') {
      return freeze({ ok: false, code: 'MALFORMED_UNCERTAINTY_FLAG' });
    }
    if (reply.handleStateUncertain === true) {
      return freeze({ ok: false, code: 'HELPER_REPORTED_HANDLE_STATE_UNCERTAIN' });
    }
  }

  // Strict optional-boolean typing (prevents truthy/falsy coercion of proof fields).
  for (const key of OPTIONAL_BOOLEAN_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(reply, key) && reply[key] !== undefined && typeof reply[key] !== 'boolean') {
      return freeze({ ok: false, code: `MALFORMED_BOOLEAN_FIELD:${key}` });
    }
  }

  // Strict optional handle typing.
  if (Object.prototype.hasOwnProperty.call(reply, 'hParentPin') && reply.hParentPin !== undefined) {
    if (!isNonNegativeSafeHandle(reply.hParentPin)) {
      return freeze({ ok: false, code: 'MALFORMED_HANDLE_FIELD' });
    }
  }

  const hasPositiveHandle = typeof reply.hParentPin === 'number' && reply.hParentPin > 0;

  // Contradictory duplication flags.
  if (
    (reply.duplicatedIntoParent === true && reply.duplicatesHandleIntoParent === false) ||
    (reply.duplicatedIntoParent === false && reply.duplicatesHandleIntoParent === true)
  ) {
    return freeze({ ok: false, code: 'CONTRADICTORY_DUPLICATION_FLAGS' });
  }

  // Contradictory non-zero handle when duplication is denied.
  if (
    (reply.duplicatedIntoParent === false || reply.duplicatesHandleIntoParent === false) &&
    hasPositiveHandle
  ) {
    return freeze({ ok: false, code: 'CONTRADICTORY_HANDLE_FOR_NON_DUPLICATED' });
  }

  // Active vs released / closed contradictions.
  if (reply.intact === true && reply.released === true) {
    return freeze({ ok: false, code: 'CONTRADICTORY_INTACT_AND_RELEASED' });
  }
  if (reply.intact === true && (reply.parentHandleClosed === true || reply.helperHandleClosed === true)) {
    return freeze({ ok: false, code: 'CONTRADICTORY_INTACT_AND_CLOSED' });
  }
  if (reply.released === true && (reply.parentHandleClosed === false || reply.helperHandleClosed === false)) {
    return freeze({ ok: false, code: 'CONTRADICTORY_RELEASED_WITH_UNCLOSED_HANDLE' });
  }
  if (reply.released === true && hasPositiveHandle) {
    return freeze({ ok: false, code: 'CONTRADICTORY_RELEASED_WITH_ACTIVE_HANDLE' });
  }
  if (reply.ok === false && reply.intact === true) {
    return freeze({ ok: false, code: 'CONTRADICTORY_FAILED_AND_INTACT' });
  }
  if (reply.ok === false && reply.duplicatedIntoParent === false && reply.parentHandleClosed === false) {
    return freeze({ ok: false, code: 'CONTRADICTORY_NON_DUPLICATED_PARENT_NOT_CLOSED' });
  }
  if (reply.ok === false && reply.duplicatedIntoParent === true && (reply.parentHandleClosed === false || reply.helperHandleClosed === false)) {
    return freeze({ ok: false, code: 'INCOMPLETE_ROLLBACK_CLOSURE' });
  }
  if (
    (reply.ok === true || reply.intact === true || reply.released === true) &&
    typeof reply.error === 'string' &&
    reply.error.trim().length > 0
  ) {
    return freeze({ ok: false, code: 'CONTRADICTORY_SUCCESS_WITH_ERROR' });
  }

  return freeze({ ok: true, code: null });
}

function validateAcquireSuccessReply(acq, { resolvedCol, openStat }) {
  const acqCons = inspectReplyConsistency(acq);
  if (!acqCons.ok) {
    throw new Error(`PIN_ACQUIRE_CONTRADICTORY:${acqCons.code}`);
  }
  check(acq.ok === true && acq.intact === true && acq.status === WIN32_PIN_CONTRACT.okToken, 'PIN_ACQUIRE_FAILED');
  check(isNonEmptyString(acq.pinId), 'PIN_ID_INVALID');
  check(acq.released === false || acq.released === undefined, 'PIN_ACQUIRE_ALREADY_RELEASED');
  check(
    acq.contractVersion === undefined || acq.contractVersion === WIN32_PIN_CONTRACT.contractVersion,
    'PIN_CONTRACT_VERSION_MISMATCH'
  );
  check(
    acq.duplicatesHandleIntoParent === true && acq.duplicatedIntoParent !== false && isPositiveSafeHandle(acq.hParentPin),
    'DUPLICATE_HANDLE_REQUIRED'
  );
  check(acq.nonDeletable === true && acq.nonWritable === true, 'PIN_SHARE_MODE_INVALID');
  check(
    isNonEmptyString(acq.canonicalPath) && path.resolve(acq.canonicalPath) === resolvedCol,
    'PIN_CANONICAL_PATH_MISMATCH'
  );
  check(
    isValidIdField(acq.dev) &&
      isValidIdField(acq.ino) &&
      isValidIdField(acq.size) &&
      sameBigIntId(acq.dev, openStat.dev) &&
      sameBigIntId(acq.ino, openStat.ino) &&
      sameBigIntId(acq.size, openStat.size),
    'PIN_PAIRED_FD_IDENTITY_MISMATCH'
  );
}

/**
 * Strict dual-handle closure-proof validator shared by normal release()
 * and acquisition-recovery release.
 */
function validateReleaseReply(rel, expectedPinId) {
  const relCons = inspectReplyConsistency(rel);
  if (!relCons.ok) {
    return freeze({ ok: false, detail: relCons.code });
  }
  if (rel.pinId !== expectedPinId) {
    return freeze({ ok: false, detail: 'PIN_ID_MISMATCH' });
  }
  if (rel.ok !== true) {
    return freeze({ ok: false, detail: safeErrorMessage(rel.error, 'RELEASE_OK_FALSE') });
  }
  if (rel.released !== true) {
    return freeze({ ok: false, detail: 'RELEASED_FLAG_NOT_TRUE' });
  }
  if (rel.parentHandleClosed !== true) {
    return freeze({ ok: false, detail: 'PARENT_HANDLE_NOT_CLOSED' });
  }
  if (rel.helperHandleClosed !== true) {
    return freeze({ ok: false, detail: 'HELPER_HANDLE_NOT_CLOSED' });
  }
  if (rel.hParentPin !== undefined && rel.hParentPin !== 0) {
    return freeze({ ok: false, detail: 'ACTIVE_HANDLE_REMAINS' });
  }
  if (rel.intact === true) {
    return freeze({ ok: false, detail: 'CONTRADICTORY_INTACT_AND_RELEASED' });
  }
  return freeze({ ok: true, detail: null });
}

function classifyAcquireFailureReply(acq, { invokeThrew }) {
  if (invokeThrew) {
    return freeze({ outcome: 'HANDLE_CLOSURE_UNCERTAIN', detail: 'ACQUIRE_IPC_UNCERTAIN' });
  }
  if (!isPlainObject(acq)) {
    return freeze({ outcome: 'HANDLE_CLOSURE_UNCERTAIN', detail: 'MALFORMED_ACQUIRE_REPLY' });
  }
  const failCons = inspectReplyConsistency(acq);
  if (!failCons.ok) {
    return freeze({ outcome: 'HANDLE_CLOSURE_UNCERTAIN', detail: failCons.code });
  }

  // Clean Case 1: explicit positive, internally consistent proof that duplication NEVER occurred
  // and no unresolved handle remains.
  if (
    acq.ok === false &&
    acq.duplicatedIntoParent === false &&
    acq.duplicatesHandleIntoParent !== true &&
    acq.hParentPin === 0 &&
    acq.parentHandleClosed === true &&
    acq.helperHandleClosed === true &&
    acq.released !== true &&
    acq.intact !== true
  ) {
    return freeze({ outcome: 'NEVER_DUPLICATED_VERIFIED_CLEAN', detail: null });
  }

  // Clean Case 2: explicit positive proof that helper rolled back duplicated handle AND closed both handles.
  if (
    acq.ok === false &&
    acq.duplicatedIntoParent === true &&
    acq.duplicatesHandleIntoParent !== false &&
    acq.hParentPin === 0 &&
    acq.parentHandleClosed === true &&
    acq.helperHandleClosed === true &&
    acq.released !== true &&
    acq.intact !== true
  ) {
    return freeze({ outcome: 'HELPER_ROLLBACK_VERIFIED_CLEAN', detail: null });
  }

  // Recovery Case 3: helper returned ok with pinId and duplicated handle -> request verified dual-handle release.
  const mayHoldDup =
    acq.duplicatesHandleIntoParent === true ||
    acq.duplicatedIntoParent === true ||
    isPositiveSafeHandle(acq.hParentPin);
  if (acq.ok === true && isNonEmptyString(acq.pinId) && mayHoldDup) {
    return freeze({ outcome: 'NEEDS_RECOVERY_RELEASE', detail: null });
  }

  // Default fail-closed Case 4: missing/incomplete positive closure proof.
  return freeze({ outcome: 'HANDLE_CLOSURE_UNCERTAIN', detail: 'MISSING_POSITIVE_HANDLE_CLOSURE_PROOF' });
}

function validateCheckReply(chk, { pinId, hParentPin, resolvedCol, openStat }) {
  const chkCons = inspectReplyConsistency(chk);
  if (!chkCons.ok) {
    return freeze({
      intact: false,
      status: `PIN_CHECK_UNCERTAIN:${chkCons.code}`,
      pinId: isNonEmptyString(chk?.pinId) ? chk.pinId : null,
      canonicalPath: isNonEmptyString(chk?.canonicalPath) ? chk.canonicalPath : null,
      released: chk?.released === true,
      handleStateUncertain: true,
      pinHandleClosureUncertain: true,
      manualAuditRequired: true,
    });
  }
  if (chk.ok !== true || chk.intact !== true) {
    return freeze({
      intact: false,
      status: safeErrorMessage(chk.status, 'PIN_LOST'),
      pinId: chk.pinId ?? null,
      canonicalPath: chk.canonicalPath ?? null,
      released: chk.released === true,
      handleStateUncertain: false,
      pinHandleClosureUncertain: false,
      manualAuditRequired: false,
    });
  }

  // Protection and duplication guarantees must remain intact throughout the pin lifetime.
  const protectionMatch =
    chk.duplicatesHandleIntoParent === true &&
    chk.duplicatedIntoParent !== false &&
    (chk.hParentPin === undefined || chk.hParentPin === hParentPin);
  if (!protectionMatch) {
    return freeze({
      intact: false,
      status: 'PIN_CHECK_UNCERTAIN:DUPLICATION_OR_HANDLE_MISMATCH',
      pinId: chk.pinId ?? null,
      canonicalPath: chk.canonicalPath ?? null,
      released: chk.released === true,
      handleStateUncertain: true,
      pinHandleClosureUncertain: true,
      manualAuditRequired: true,
    });
  }

  const canonicalMatch =
    isNonEmptyString(chk.canonicalPath) &&
    path.resolve(chk.canonicalPath) === resolvedCol;
  const contractMatch =
    chk.contractVersion === undefined || chk.contractVersion === WIN32_PIN_CONTRACT.contractVersion;
  const identityMatch =
    chk.status === WIN32_PIN_CONTRACT.okToken &&
    chk.released === false &&
    contractMatch &&
    chk.pinId === pinId &&
    canonicalMatch &&
    isValidIdField(chk.dev) &&
    isValidIdField(chk.ino) &&
    isValidIdField(chk.size) &&
    sameBigIntId(chk.dev, openStat.dev) &&
    sameBigIntId(chk.ino, openStat.ino) &&
    sameBigIntId(chk.size, openStat.size) &&
    chk.nonDeletable === true &&
    chk.nonWritable === true;
  if (!identityMatch) {
    return freeze({
      intact: false,
      status: 'PIN_CHECK_IDENTITY_MISMATCH',
      pinId: chk.pinId ?? null,
      canonicalPath: chk.canonicalPath ?? null,
      released: chk.released === true,
      handleStateUncertain: false,
      pinHandleClosureUncertain: false,
      manualAuditRequired: false,
    });
  }

  return freeze({
    intact: true,
    status: WIN32_PIN_CONTRACT.okToken,
    pinId,
    canonicalPath: resolvedCol,
    dev: openStat.dev,
    ino: openStat.ino,
    size: openStat.size,
    released: false,
    nonDeletable: true,
    nonWritable: true,
    duplicatesHandleIntoParent: true,
    duplicatedIntoParent: true,
    handleStateUncertain: false,
    hParentPin,
  });
}

/**
 * Synchronous bridge adapter over an injected Atomics.wait/worker_threads transport double.
 * Real CLR Win32CollectionPinHelper.exe launching is strictly forbidden in Stage 2A.
 */
export function createWindowsPinBridge({
  studyDir,
  transport = null,
  fsOps = fs,
  parentPid = process.pid,
  syntheticTestOnly = true,
} = {}) {
  check(syntheticTestOnly === true, 'STAGE2A_REAL_PIN_HELPER_FORBIDDEN');
  check(typeof studyDir === 'string' && path.isAbsolute(studyDir), 'PIN_BRIDGE_STUDY_DIR_ABSOLUTE_REQUIRED');
  check(transport != null && typeof transport.sendSync === 'function', 'STAGE2A_PIN_TRANSPORT_DOUBLE_REQUIRED');
  const resolvedStudyDir = path.resolve(studyDir);

  function invokeSync(msg) {
    let raw;
    try {
      raw = transport.sendSync(msg, WIN32_PIN_CONTRACT.syncWaitTimeoutMs);
    } catch (err) {
      throw new Error(`PIN_HELPER_UNAVAILABLE:${safeErrorMessage(err, 'IPC_SEND_FAILED')}`);
    }
    let reply = raw;
    if (typeof raw === 'string') {
      try {
        reply = JSON.parse(raw.trim());
      } catch {
        throw new Error('PIN_HELPER_UNAVAILABLE:MALFORMED_JSON');
      }
    }
    if (!isPlainObject(reply)) {
      throw new Error('PIN_HELPER_UNAVAILABLE:EMPTY_REPLY');
    }
    if (reply.timedOut === true) {
      throw new Error('PIN_HELPER_TIMEOUT');
    }
    if (Object.prototype.hasOwnProperty.call(reply, 'timedOut') && reply.timedOut !== undefined && typeof reply.timedOut !== 'boolean') {
      throw new Error('PIN_HELPER_UNAVAILABLE:MALFORMED_TIMEOUT_FLAG');
    }
    return reply;
  }

  const provider = freeze({
    contractVersion: WIN32_PIN_CONTRACT.contractVersion,
    guaranteesNonDeletableReadLock: true,
    guaranteesNonWritableReadLock: true,
    duplicatesHandleIntoParent: true,
    syntheticTestOnly: true,
    acquireReadPin(canonicalColPath) {
      const resolvedCol = path.resolve(String(canonicalColPath));
      check(resolvedCol.startsWith(resolvedStudyDir + path.sep), 'COLLECTION_PIN_PATH_OUTSIDE_STUDY');

      const fd = fsOps.openSync(resolvedCol, 'r');
      let openStat;
      try {
        openStat = fsOps.fstatSync(fd, { bigint: true });
        check(openStat.isFile(), 'COLLECTION_PIN_TARGET_NOT_FILE');
      } catch (err) {
        try { fsOps.closeSync(fd); } catch { /* ignore */ }
        throw err;
      }

      let acq = null;
      let invokeThrew = false;
      try {
        try {
          acq = invokeSync({ cmd: 'acquire', path: resolvedCol, parentPid });
        } catch (invErr) {
          invokeThrew = true;
          throw invErr;
        }
        validateAcquireSuccessReply(acq, { resolvedCol, openStat });
      } catch (err) {
        try { fsOps.closeSync(fd); } catch { /* ignore */ }

        const annotateUncertain = (baseErr, detail) => {
          if (typeof transport.forceKill === 'function') {
            try { transport.forceKill(); } catch { /* best-effort kill */ }
          }
          const baseMsg = safeErrorMessage(baseErr, 'PIN_ACQUIRE_FAILED');
          const wrapped = makeUncertainError(`${baseMsg}:PIN_ACQUIRE_RECOVERY_UNCERTAIN:${detail}`);
          wrapped.pinAcquireRecovery = 'HANDLE_CLOSURE_UNCERTAIN';
          return wrapped;
        };

        const cls = classifyAcquireFailureReply(acq, { invokeThrew });
        if (cls.outcome === 'NEVER_DUPLICATED_VERIFIED_CLEAN' || cls.outcome === 'HELPER_ROLLBACK_VERIFIED_CLEAN') {
          err.pinAcquireRecovery = cls.outcome;
          err.pinHandleClosureUncertain = false;
          err.manualAuditRequired = false;
          throw err;
        }
        if (cls.outcome === 'NEEDS_RECOVERY_RELEASE') {
          let rel;
          try {
            rel = invokeSync({ cmd: 'release', pinId: acq.pinId });
          } catch (relErr) {
            throw annotateUncertain(err, `RECOVERY_RELEASE_THREW:${safeErrorMessage(relErr, 'IPC_RELEASE_FAILED')}`);
          }
          const relVerdict = validateReleaseReply(rel, acq.pinId);
          if (relVerdict.ok) {
            err.pinAcquireRecovery = 'RELEASED_VERIFIED_CLEAN';
            err.pinHandleClosureUncertain = false;
            err.manualAuditRequired = false;
            throw err;
          }
          throw annotateUncertain(err, `RECOVERY_RELEASE_UNVERIFIED:${relVerdict.detail}`);
        }
        throw annotateUncertain(err, cls.detail);
      }

      const pinId = acq.pinId;
      const hParentPin = acq.hParentPin;
      let released = false;
      let releaseUncertain = false;
      let lastReleaseFailureDetail = null;

      function assertPinIntact() {
        if (releaseUncertain) {
          return freeze({
            intact: false,
            status: `PIN_RELEASE_UNCERTAIN:${lastReleaseFailureDetail ?? 'UNKNOWN'}`,
            pinId,
            canonicalPath: resolvedCol,
            released: false,
            handleStateUncertain: true,
            pinHandleClosureUncertain: true,
            manualAuditRequired: true,
          });
        }
        if (released) {
          return freeze({ intact: false, status: 'PIN_RELEASED', pinId, canonicalPath: resolvedCol, released: true });
        }
        const chk = invokeSync({ cmd: 'check', pinId });
        return validateCheckReply(chk, { pinId, hParentPin, resolvedCol, openStat });
      }

      function forceKillHelper() {
        if (typeof transport.forceKill === 'function') {
          try { transport.forceKill(); } catch { /* best-effort kill */ }
        }
        try { fsOps.closeSync(fd); } catch { /* ignore */ }
      }

      function release() {
        if (releaseUncertain) {
          throw makeUncertainError(`PIN_RELEASE_HANDLES_UNVERIFIED:PRIOR_RELEASE_UNCERTAIN:${lastReleaseFailureDetail ?? 'UNKNOWN'}`);
        }
        if (released) return true;
        let rel;
        try {
          rel = invokeSync({ cmd: 'release', pinId });
        } catch (relErr) {
          releaseUncertain = true;
          lastReleaseFailureDetail = safeErrorMessage(relErr, 'IPC_RELEASE_FAILED');
          throw makeUncertainError(`PIN_RELEASE_HANDLES_UNVERIFIED:${lastReleaseFailureDetail}`);
        }
        const relVerdict = validateReleaseReply(rel, pinId);
        if (!relVerdict.ok) {
          releaseUncertain = true;
          lastReleaseFailureDetail = relVerdict.detail;
          throw makeUncertainError(`PIN_RELEASE_HANDLES_UNVERIFIED:${relVerdict.detail}`);
        }
        try {
          fsOps.closeSync(fd);
        } catch (closeErr) {
          releaseUncertain = true;
          lastReleaseFailureDetail = `LOCAL_FD_CLOSE_FAILED:${safeErrorMessage(closeErr, 'CLOSE_FAILED')}`;
          throw makeUncertainError(`PIN_RELEASE_HANDLES_UNVERIFIED:${lastReleaseFailureDetail}`);
        }
        released = true;
        return true;
      }

      return freeze({
        pinId,
        fd,
        hParentPin,
        canonicalPath: resolvedCol,
        nonDeletable: true,
        nonWritable: true,
        duplicatesHandleIntoParent: true,
        assertPinIntact,
        release,
        forceKillHelper,
      });
    },
  });

  registerWindowsPinBridgeProvider(provider, { studyDir: resolvedStudyDir, syntheticTestOnly: true });
  return provider;
}

/**
 * Stage 4 live-qualified Win32 CreateFileW(FILE_SHARE_READ) + DuplicateHandle pin bridge factory.
 * Requires verified Stage 2B qualification proof AND exact on-disk SHA-256 verification of
 * Win32CollectionPinHelper.exe BEFORE spawning/connecting the sync transport.
 * Zero fallback to synthetic mode.
 */
export function createLiveQualifiedWindowsPinBridge({
  studyDir,
  helperExePath,
  qualificationProof,
  hashFile = defaultPinHashFile,
  transportFactory = createLivePinSyncTransport,
  fsOps = fs,
  parentPid = process.pid,
  allowInjectedDoublesForTestOnly = false,
} = {}) {
  const verifiedProof = validateLivePinQualificationProof(qualificationProof);
  check(typeof studyDir === 'string' && path.isAbsolute(studyDir), 'PIN_BRIDGE_STUDY_DIR_ABSOLUTE_REQUIRED');
  assertWindowsBackslashPath(helperExePath, 'helperExePath');
  check(typeof hashFile === 'function', 'HASH_FILE_FN_REQUIRED');
  check(typeof transportFactory === 'function', 'TRANSPORT_FACTORY_REQUIRED');

  const usesInjectedDoubles =
    hashFile !== defaultPinHashFile || transportFactory !== createLivePinSyncTransport;
  if (usesInjectedDoubles && allowInjectedDoublesForTestOnly !== true) {
    throw new Error('LIVE_PIN_INJECTED_DOUBLE_FORBIDDEN');
  }

  const actualExeSha = hashFile(helperExePath);
  check(
    actualExeSha === STAGE4_QUALIFICATION_PINS.qualifiedPinHelperExeSha256,
    'LIVE_PIN_HELPER_ARTIFACT_HASH_MISMATCH'
  );

  const transport = transportFactory({ helperExePath });
  check(transport != null && typeof transport.sendSync === 'function', 'LIVE_PIN_TRANSPORT_INVALID');

  const resolvedStudyDir = path.resolve(studyDir);

  function invokeSync(msg) {
    let raw;
    try {
      raw = transport.sendSync(msg, WIN32_PIN_CONTRACT.syncWaitTimeoutMs);
    } catch (err) {
      throw new Error(`PIN_HELPER_UNAVAILABLE:${safeErrorMessage(err, 'IPC_SEND_FAILED')}`);
    }
    let reply = raw;
    if (typeof raw === 'string') {
      try {
        reply = JSON.parse(raw.trim());
      } catch {
        throw new Error('PIN_HELPER_UNAVAILABLE:MALFORMED_JSON');
      }
    }
    if (!isPlainObject(reply)) {
      throw new Error('PIN_HELPER_UNAVAILABLE:EMPTY_REPLY');
    }
    if (reply.timedOut === true) {
      throw new Error('PIN_HELPER_TIMEOUT');
    }
    if (Object.prototype.hasOwnProperty.call(reply, 'timedOut') && reply.timedOut !== undefined && typeof reply.timedOut !== 'boolean') {
      throw new Error('PIN_HELPER_UNAVAILABLE:MALFORMED_TIMEOUT_FLAG');
    }
    return reply;
  }

  const provider = freeze({
    contractVersion: WIN32_PIN_CONTRACT.contractVersion,
    guaranteesNonDeletableReadLock: true,
    guaranteesNonWritableReadLock: true,
    duplicatesHandleIntoParent: true,
    syntheticTestOnly: usesInjectedDoubles,
    liveWin32Qualified: !usesInjectedDoubles,
    ...(usesInjectedDoubles ? { injectedTestDoublesUsed: true } : {}),
    stage2bVerificationSha256: verifiedProof.stage2bVerificationSha256,
    acquireReadPin(canonicalColPath) {
      const resolvedCol = path.resolve(String(canonicalColPath));
      check(resolvedCol.startsWith(resolvedStudyDir + path.sep), 'COLLECTION_PIN_PATH_OUTSIDE_STUDY');

      const fd = fsOps.openSync(resolvedCol, 'r');
      let openStat;
      try {
        openStat = fsOps.fstatSync(fd, { bigint: true });
        check(openStat.isFile(), 'COLLECTION_PIN_TARGET_NOT_FILE');
      } catch (err) {
        try { fsOps.closeSync(fd); } catch { /* ignore */ }
        throw err;
      }

      let acq = null;
      let invokeThrew = false;
      try {
        try {
          acq = invokeSync({ cmd: 'acquire', path: resolvedCol, parentPid });
        } catch (invErr) {
          invokeThrew = true;
          throw invErr;
        }
        validateAcquireSuccessReply(acq, { resolvedCol, openStat });
      } catch (err) {
        try { fsOps.closeSync(fd); } catch { /* ignore */ }

        const annotateUncertain = (baseErr, detail) => {
          if (typeof transport.forceKill === 'function') {
            try { transport.forceKill(); } catch { /* best-effort kill */ }
          }
          const baseMsg = safeErrorMessage(baseErr, 'PIN_ACQUIRE_FAILED');
          const wrapped = makeUncertainError(`${baseMsg}:PIN_ACQUIRE_RECOVERY_UNCERTAIN:${detail}`);
          wrapped.pinAcquireRecovery = 'HANDLE_CLOSURE_UNCERTAIN';
          return wrapped;
        };

        const cls = classifyAcquireFailureReply(acq, { invokeThrew });
        if (cls.outcome === 'NEVER_DUPLICATED_VERIFIED_CLEAN' || cls.outcome === 'HELPER_ROLLBACK_VERIFIED_CLEAN') {
          err.pinAcquireRecovery = cls.outcome;
          err.pinHandleClosureUncertain = false;
          err.manualAuditRequired = false;
          throw err;
        }
        if (cls.outcome === 'NEEDS_RECOVERY_RELEASE') {
          let rel;
          try {
            rel = invokeSync({ cmd: 'release', pinId: acq.pinId });
          } catch (relErr) {
            throw annotateUncertain(err, `RECOVERY_RELEASE_THREW:${safeErrorMessage(relErr, 'IPC_RELEASE_FAILED')}`);
          }
          const relVerdict = validateReleaseReply(rel, acq.pinId);
          if (relVerdict.ok) {
            err.pinAcquireRecovery = 'RELEASED_VERIFIED_CLEAN';
            err.pinHandleClosureUncertain = false;
            err.manualAuditRequired = false;
            throw err;
          }
          throw annotateUncertain(err, `RECOVERY_RELEASE_UNVERIFIED:${relVerdict.detail}`);
        }
        throw annotateUncertain(err, cls.detail);
      }

      const pinId = acq.pinId;
      const hParentPin = acq.hParentPin;
      let released = false;
      let releaseUncertain = false;
      let lastReleaseFailureDetail = null;

      function assertPinIntact() {
        if (releaseUncertain) {
          return freeze({
            intact: false,
            status: `PIN_RELEASE_UNCERTAIN:${lastReleaseFailureDetail ?? 'UNKNOWN'}`,
            pinId,
            canonicalPath: resolvedCol,
            released: false,
            handleStateUncertain: true,
            pinHandleClosureUncertain: true,
            manualAuditRequired: true,
          });
        }
        if (released) {
          return freeze({ intact: false, status: 'PIN_RELEASED', pinId, canonicalPath: resolvedCol, released: true });
        }
        const chk = invokeSync({ cmd: 'check', pinId });
        return validateCheckReply(chk, { pinId, hParentPin, resolvedCol, openStat });
      }

      function forceKillHelper() {
        if (typeof transport.forceKill === 'function') {
          try { transport.forceKill(); } catch { /* best-effort kill */ }
        }
        try { fsOps.closeSync(fd); } catch { /* ignore */ }
      }

      function release() {
        if (releaseUncertain) {
          throw makeUncertainError(`PIN_RELEASE_HANDLES_UNVERIFIED:PRIOR_RELEASE_UNCERTAIN:${lastReleaseFailureDetail ?? 'UNKNOWN'}`);
        }
        if (released) return true;
        let rel;
        try {
          rel = invokeSync({ cmd: 'release', pinId });
        } catch (relErr) {
          releaseUncertain = true;
          lastReleaseFailureDetail = safeErrorMessage(relErr, 'IPC_RELEASE_FAILED');
          throw makeUncertainError(`PIN_RELEASE_HANDLES_UNVERIFIED:${lastReleaseFailureDetail}`);
        }
        const relVerdict = validateReleaseReply(rel, pinId);
        if (!relVerdict.ok) {
          releaseUncertain = true;
          lastReleaseFailureDetail = relVerdict.detail;
          throw makeUncertainError(`PIN_RELEASE_HANDLES_UNVERIFIED:${relVerdict.detail}`);
        }
        try {
          fsOps.closeSync(fd);
        } catch (closeErr) {
          releaseUncertain = true;
          lastReleaseFailureDetail = `LOCAL_FD_CLOSE_FAILED:${safeErrorMessage(closeErr, 'CLOSE_FAILED')}`;
          throw makeUncertainError(`PIN_RELEASE_HANDLES_UNVERIFIED:${lastReleaseFailureDetail}`);
        }
        released = true;
        return true;
      }

      return freeze({
        pinId,
        fd,
        hParentPin,
        canonicalPath: resolvedCol,
        nonDeletable: true,
        nonWritable: true,
        duplicatesHandleIntoParent: true,
        assertPinIntact,
        release,
        forceKillHelper,
      });
    },
  });

  // Injected doubles can NEVER register as liveWin32Qualified: true.
  if (usesInjectedDoubles) {
    registerWindowsPinBridgeProvider(provider, { studyDir: resolvedStudyDir, syntheticTestOnly: true });
    return provider;
  }

  registerWindowsPinBridgeProvider(provider, {
    studyDir: resolvedStudyDir,
    syntheticTestOnly: false,
    liveQualificationProof: verifiedProof,
  });
  return provider;
}
