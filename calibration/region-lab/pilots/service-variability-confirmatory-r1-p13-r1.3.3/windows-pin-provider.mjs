// Windows CreateFileW(FILE_SHARE_READ) + DuplicateHandle Pin Bridge (Stage 2A, Design R10 d84e6ad1...).
// Covers GAP-7, GAP-9, GAP-12, GAP-14, and GAP-17. SOURCE-ONLY: no real CLR helper process spawned.
import fs from 'node:fs';
import path from 'node:path';
import { check, freeze } from './contract.mjs';
import { registerWindowsPinBridgeProvider } from './storage-store.mjs';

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

function sameBigIntId(a, b) {
  return String(a) === String(b);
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
      throw new Error(`PIN_HELPER_UNAVAILABLE:${String(err?.message ?? err)}`);
    }
    let reply = raw;
    if (typeof raw === 'string') {
      try {
        reply = JSON.parse(raw.trim());
      } catch {
        throw new Error('PIN_HELPER_UNAVAILABLE:MALFORMED_JSON');
      }
    }
    if (reply == null || typeof reply !== 'object' || Array.isArray(reply)) {
      throw new Error('PIN_HELPER_UNAVAILABLE:EMPTY_REPLY');
    }
    if (reply.timedOut === true) {
      throw new Error('PIN_HELPER_TIMEOUT');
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
        check(acq.ok === true && acq.intact === true && acq.status === WIN32_PIN_CONTRACT.okToken, 'PIN_ACQUIRE_FAILED');
        check(typeof acq.pinId === 'string' && acq.pinId.trim().length > 0, 'PIN_ID_INVALID');
        check(acq.released === false || acq.released === undefined, 'PIN_ACQUIRE_ALREADY_RELEASED');
        check(
          acq.contractVersion == null || acq.contractVersion === WIN32_PIN_CONTRACT.contractVersion,
          'PIN_CONTRACT_VERSION_MISMATCH'
        );
        check(acq.duplicatesHandleIntoParent === true && acq.hParentPin != null && acq.hParentPin !== 0, 'DUPLICATE_HANDLE_REQUIRED');
        check(acq.nonDeletable === true && acq.nonWritable === true, 'PIN_SHARE_MODE_INVALID');
        check(path.resolve(String(acq.canonicalPath ?? '')) === resolvedCol, 'PIN_CANONICAL_PATH_MISMATCH');
        check(
          sameBigIntId(acq.dev, openStat.dev) &&
            sameBigIntId(acq.ino, openStat.ino) &&
            sameBigIntId(acq.size, openStat.size),
          'PIN_PAIRED_FD_IDENTITY_MISMATCH'
        );
      } catch (err) {
        try { fsOps.closeSync(fd); } catch { /* ignore */ }

        const annotateUncertain = (baseErr, detail) => {
          if (typeof transport.forceKill === 'function') {
            try { transport.forceKill(); } catch { /* best-effort kill */ }
          }
          const wrapped = new Error(`${String(baseErr?.message ?? baseErr)}:PIN_ACQUIRE_RECOVERY_UNCERTAIN:${detail}`);
          wrapped.pinAcquireRecovery = 'HANDLE_CLOSURE_UNCERTAIN';
          wrapped.pinHandleClosureUncertain = true;
          wrapped.pinReleaseFailed = true;
          wrapped.manualAuditRequired = true;
          return wrapped;
        };

        const isZeroOrAbsentHandle = v => v === 0 || v === null || v === undefined;
        const hasNonZeroHandle = v => v != null && v !== 0;

        if (!invokeThrew && acq != null && typeof acq === 'object' && !Array.isArray(acq)) {
          if (acq.handleStateUncertain === true) {
            throw annotateUncertain(err, 'HELPER_REPORTED_HANDLE_STATE_UNCERTAIN');
          }
          const contradictoryDupFlags =
            (acq.duplicatedIntoParent === true && acq.duplicatesHandleIntoParent === false) ||
            (acq.duplicatedIntoParent === false && acq.duplicatesHandleIntoParent === true);
          if (contradictoryDupFlags) {
            throw annotateUncertain(err, 'CONTRADICTORY_DUPLICATION_FLAGS');
          }
          if (acq.duplicatedIntoParent === false && hasNonZeroHandle(acq.hParentPin)) {
            throw annotateUncertain(err, 'CONTRADICTORY_HANDLE_FOR_NON_DUPLICATED');
          }

          // Clean Case 1: explicit positive proof that duplication NEVER occurred and helper handle closed.
          if (
            acq.ok === false &&
            acq.duplicatedIntoParent === false &&
            acq.duplicatesHandleIntoParent !== true &&
            isZeroOrAbsentHandle(acq.hParentPin) &&
            acq.helperHandleClosed === true
          ) {
            err.pinAcquireRecovery = 'NEVER_DUPLICATED_VERIFIED_CLEAN';
            err.pinHandleClosureUncertain = false;
            err.manualAuditRequired = false;
            throw err;
          }

          // Clean Case 2: explicit positive proof that helper rolled back duplicated handle AND closed both handles.
          if (
            acq.ok === false &&
            acq.duplicatedIntoParent === true &&
            acq.parentHandleClosed === true &&
            acq.helperHandleClosed === true &&
            isZeroOrAbsentHandle(acq.hParentPin)
          ) {
            err.pinAcquireRecovery = 'HELPER_ROLLBACK_VERIFIED_CLEAN';
            err.pinHandleClosureUncertain = false;
            err.manualAuditRequired = false;
            throw err;
          }

          // JS Recovery Case 3: helper returned ok with pinId and duplicated handle -> request verified dual-handle release.
          const hasPinId = typeof acq.pinId === 'string' && acq.pinId.trim().length > 0;
          const mayHoldDup =
            acq.duplicatesHandleIntoParent === true ||
            acq.duplicatedIntoParent === true ||
            hasNonZeroHandle(acq.hParentPin);
          if (acq.ok === true && hasPinId && mayHoldDup) {
            let rel;
            try {
              rel = invokeSync({ cmd: 'release', pinId: acq.pinId });
            } catch (relErr) {
              throw annotateUncertain(err, `RECOVERY_RELEASE_THREW:${String(relErr?.message ?? relErr)}`);
            }
            const cleanClose =
              rel.ok === true &&
              rel.released === true &&
              rel.pinId === acq.pinId &&
              rel.parentHandleClosed === true &&
              rel.helperHandleClosed === true;
            if (cleanClose) {
              err.pinAcquireRecovery = 'RELEASED_VERIFIED_CLEAN';
              err.pinHandleClosureUncertain = false;
              err.manualAuditRequired = false;
              throw err;
            }
            const detail = rel.pinId !== acq.pinId
              ? 'PIN_ID_MISMATCH'
              : rel.parentHandleClosed !== true
                ? 'PARENT_HANDLE_NOT_CLOSED'
                : rel.helperHandleClosed !== true
                  ? 'HELPER_HANDLE_NOT_CLOSED'
                  : String(rel.error ?? 'UNVERIFIED');
            throw annotateUncertain(err, `RECOVERY_RELEASE_UNVERIFIED:${detail}`);
          }
        }

        // Default fail-closed Case 4: generic/ambiguous/contradictory/missing-proof reply or IPC throw/timeout.
        throw annotateUncertain(err, invokeThrew ? 'ACQUIRE_IPC_UNCERTAIN' : 'MISSING_POSITIVE_HANDLE_CLOSURE_PROOF');
      }

      const pinId = acq.pinId;
      const hParentPin = acq.hParentPin;
      let released = false;

      function assertPinIntact() {
        if (released) {
          return freeze({ intact: false, status: 'PIN_RELEASED', pinId, canonicalPath: resolvedCol, released: true });
        }
        const chk = invokeSync({ cmd: 'check', pinId });
        if (chk.ok !== true || chk.intact !== true) {
          return freeze({
            intact: false,
            status: String(chk.status ?? 'PIN_LOST'),
            pinId: chk.pinId ?? null,
            canonicalPath: chk.canonicalPath ?? null,
            released: chk.released === true,
          });
        }
        const canonicalMatch =
          typeof chk.canonicalPath === 'string' &&
          path.resolve(chk.canonicalPath) === resolvedCol;
        const identityMatch =
          chk.status === WIN32_PIN_CONTRACT.okToken &&
          chk.released === false &&
          chk.pinId === pinId &&
          canonicalMatch &&
          sameBigIntId(chk.dev, openStat.dev) &&
          sameBigIntId(chk.ino, openStat.ino) &&
          sameBigIntId(chk.size, openStat.size) &&
          chk.nonDeletable === true &&
          chk.nonWritable === true &&
          chk.duplicatesHandleIntoParent === true;
        if (!identityMatch) {
          return freeze({
            intact: false,
            status: 'PIN_CHECK_IDENTITY_MISMATCH',
            pinId: chk.pinId ?? null,
            canonicalPath: chk.canonicalPath ?? null,
            released: chk.released === true,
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
          hParentPin,
        });
      }

      function forceKillHelper() {
        if (typeof transport.forceKill === 'function') {
          try { transport.forceKill(); } catch { /* best-effort kill */ }
        }
        try { fsOps.closeSync(fd); } catch { /* ignore */ }
      }

      function release() {
        if (released) return true;
        const rel = invokeSync({ cmd: 'release', pinId });
        if (
          rel.ok !== true ||
          rel.released !== true ||
          rel.pinId !== pinId ||
          rel.parentHandleClosed !== true ||
          rel.helperHandleClosed !== true
        ) {
          const detail = rel.pinId !== pinId
            ? 'PIN_ID_MISMATCH'
            : rel.parentHandleClosed !== true
              ? 'PARENT_HANDLE_NOT_CLOSED'
              : rel.helperHandleClosed !== true
                ? 'HELPER_HANDLE_NOT_CLOSED'
                : String(rel.error ?? 'UNVERIFIED');
          throw new Error(`PIN_RELEASE_HANDLES_UNVERIFIED:${detail}`);
        }
        released = true;
        fsOps.closeSync(fd);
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
