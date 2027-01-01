// Short-lived child Node runner for Stage 2B pin-helper kill cases (P-Q7, P-Q9, P-Q10).
// Running helper-kill cases in a child process ensures any OS-duplicated hParentPin handle
// is cleanly released by Windows when this child exits, so temp directories delete cleanly.
import fs from 'node:fs';
import path from 'node:path';
import { createWindowsPinBridge } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/windows-pin-provider.mjs';
import { createConfirmatoryStore } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/storage-store.mjs';
import { createLivePinSyncTransport, isProcessAlive } from './live-pin-sync-transport.mjs';

const [, , mode, helperExePath, studyDir] = process.argv;

function makeRow(id = 0) {
  return {
    id, scheduledMs: 1, targetMs: 20, stubTargetMs: 5,
    dispatchMs: 1, serviceStartMs: 1, serviceEndMs: 21,
    stubStartMs: 21, stubEndMs: 26, appReleaseMs: 26, terminalMs: 26,
    outcome: 'SUCCESS',
  };
}

function tryUnlinkExpectBusy(filePath) {
  try {
    fs.unlinkSync(filePath);
    return { blocked: false, code: null };
  } catch (err) {
    return { blocked: err?.code === 'EBUSY' || err?.code === 'EPERM' || err?.code === 'EACCES', code: err?.code ?? 'UNKNOWN' };
  }
}

function tryWriteExpectBusy(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r+');
    fs.closeSync(fd);
    return { blocked: false, code: null };
  } catch (err) {
    return { blocked: err?.code === 'EBUSY' || err?.code === 'EPERM' || err?.code === 'EACCES', code: err?.code ?? 'UNKNOWN' };
  }
}

function setupUnit(fsOpsOverride = fs) {
  const transport = createLivePinSyncTransport({ helperExePath });
  const bridge = createWindowsPinBridge({
    studyDir,
    transport,
    fsOps: fsOpsOverride,
    parentPid: process.pid,
    syntheticTestOnly: true,
  });
  const store = createConfirmatoryStore({
    studyDir,
    allowCreate: true,
    fsOps: fsOpsOverride,
    collectionPinProvider: bridge,
  });
  const row = makeRow(0);
  const col = store.writePhysicalCollection('fit/C/1', {
    unitId: 'fit/C/1',
    packetSha256: 'a'.repeat(64),
    rows: [row],
  }, { expectedRootCount: 1 });
  // Clear read-only attribute (0o444) so EBUSY checks prove Win32 FILE_SHARE_READ sharing lock survives helper death.
  fs.chmodSync(col.absPath, 0o666);
  const writer = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 1 });
  writer.writeRow(row);
  writer.close();
  return { transport, bridge, store, col, writer };
}

async function main() {
  if (mode === 'P-Q7') {
    // Phase 1A: kill helper BEFORE final pre-unlink re-hash (inside beforeUnlinkHook).
    const s = setupUnit();
    let killed = false;
    let helperAliveAfterKill = null;
    let errMsg = null;
    let errProps = {};
    try {
      s.writer.disposeAfterVerifiedCommit({
        collectionPath: s.col.absPath,
        expectedCollectionSha256: s.col.sha256,
        expectedPacketSha256: 'a'.repeat(64),
        allowSyntheticPinForTestOnly: true,
        beforeUnlinkHook: () => {
          killed = s.transport.forceKill();
          helperAliveAfterKill = isProcessAlive(s.transport.getHelperPid());
        },
      });
    } catch (err) {
      errMsg = String(err?.message ?? err);
      errProps = {
        pinHandleClosureUncertain: err?.pinHandleClosureUncertain === true,
        pinReleaseFailed: err?.pinReleaseFailed === true,
        manualAuditRequired: err?.manualAuditRequired === true,
      };
    }
    const rawStillExists = fs.existsSync(s.writer.absPath);
    const ebusyUnlinkAfterKill = tryUnlinkExpectBusy(s.col.absPath);
    const ebusyWriteAfterKill = tryWriteExpectBusy(s.col.absPath);
    const stats = s.writer.getStats();
    await s.transport.dispose();
    console.log(JSON.stringify({
      mode, killed, helperAliveAfterKill, errMsg, errProps, rawStillExists,
      ebusyUnlinkAfterKill, ebusyWriteAfterKill, stats,
    }));
    return;
  }

  if (mode === 'P-Q9') {
    // Phase 3: kill real helper right BEFORE pin.release() (triggered via a one-shot
    // kill on the lstat/open right after AFTER_UNLINK check completes, i.e., after raw unlink & post-unlink hash).
    let transportRef = null;
    let armedForPhase3 = false;
    let phase3Killed = false;
    let helperAliveAtKill = null;
    const baseOpenSync = fs.openSync.bind(fs);
    const wrappedFs = Object.create(fs);
    let colOpensAfterBeforeHook = 0;
    let beforeHookSeen = false;
    wrappedFs.openSync = (p, flags, modeArg) => {
      const res = baseOpenSync(p, flags, modeArg);
      if (beforeHookSeen && path.resolve(String(p)).endsWith('fit_C_1.collection.json')) {
        colOpensAfterBeforeHook += 1;
        // open #1 is re-hash BEFORE IMMEDIATELY_BEFORE_UNLINK; open #2 is post-unlink hash right BEFORE pin.release().
        if (colOpensAfterBeforeHook === 2 && !armedForPhase3 && transportRef) {
          armedForPhase3 = true;
          phase3Killed = transportRef.forceKill();
          helperAliveAtKill = isProcessAlive(transportRef.getHelperPid());
        }
      }
      return res;
    };
    const s = setupUnit(wrappedFs);
    transportRef = s.transport;
    let errMsg = null;
    let errProps = {};
    try {
      s.writer.disposeAfterVerifiedCommit({
        collectionPath: s.col.absPath,
        expectedCollectionSha256: s.col.sha256,
        expectedPacketSha256: 'a'.repeat(64),
        allowSyntheticPinForTestOnly: true,
        beforeUnlinkHook: () => {
          beforeHookSeen = true;
        },
      });
    } catch (err) {
      errMsg = String(err?.message ?? err);
      errProps = {
        pinHandleClosureUncertain: err?.pinHandleClosureUncertain === true,
        pinReleaseFailed: err?.pinReleaseFailed === true,
        manualAuditRequired: err?.manualAuditRequired === true,
      };
    }
    const stats = s.writer.getStats();
    await s.transport.dispose();
    console.log(JSON.stringify({
      mode, armedForPhase3, phase3Killed, helperAliveAtKill, errMsg, errProps,
      rawDeleted: !fs.existsSync(s.writer.absPath), stats,
    }));
    return;
  }

  if (mode === 'P-Q10-BEFORE-UNLINK' || mode === 'P-Q10-AFTER-UNLINK') {
    // GAP-14 / GAP-17: Kill real helper immediately BEFORE unlinkSync (after IMMEDIATELY_BEFORE_UNLINK
    // check has succeeded) vs immediately AFTER unlinkSync. Verify OS EBUSY survives helper death via
    // hParentPin, and both converge on POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED.
    let transportRef = null;
    let beforeHookSeen = false;
    let killed = false;
    let helperAliveAfterKill = null;
    let ebusyUnlinkAfterKill = null;
    let ebusyWriteAfterKill = null;
    const baseUnlinkSync = fs.unlinkSync.bind(fs);
    const wrappedFs = Object.create(fs);
    wrappedFs.unlinkSync = p => {
      if (beforeHookSeen && String(p).endsWith('.stdout.ndjson') && !killed && transportRef) {
        if (mode === 'P-Q10-BEFORE-UNLINK') {
          killed = transportRef.forceKill();
          helperAliveAfterKill = isProcessAlive(transportRef.getHelperPid());
          ebusyUnlinkAfterKill = tryUnlinkExpectBusy(colPathRef);
          ebusyWriteAfterKill = tryWriteExpectBusy(colPathRef);
          return baseUnlinkSync(p);
        }
        const r = baseUnlinkSync(p);
        killed = transportRef.forceKill();
        helperAliveAfterKill = isProcessAlive(transportRef.getHelperPid());
        ebusyUnlinkAfterKill = tryUnlinkExpectBusy(colPathRef);
        ebusyWriteAfterKill = tryWriteExpectBusy(colPathRef);
        return r;
      }
      return baseUnlinkSync(p);
    };
    const s = setupUnit(wrappedFs);
    transportRef = s.transport;
    const colPathRef = s.col.absPath;
    let errMsg = null;
    let errProps = {};
    try {
      s.writer.disposeAfterVerifiedCommit({
        collectionPath: s.col.absPath,
        expectedCollectionSha256: s.col.sha256,
        expectedPacketSha256: 'a'.repeat(64),
        allowSyntheticPinForTestOnly: true,
        beforeUnlinkHook: () => {
          beforeHookSeen = true;
        },
      });
    } catch (err) {
      errMsg = String(err?.message ?? err);
      errProps = {
        pinHandleClosureUncertain: err?.pinHandleClosureUncertain === true,
        pinReleaseFailed: err?.pinReleaseFailed === true,
        manualAuditRequired: err?.manualAuditRequired === true,
      };
    }
    const stats = s.writer.getStats();
    await s.transport.dispose();
    console.log(JSON.stringify({
      mode, killed, helperAliveAfterKill, ebusyUnlinkAfterKill, ebusyWriteAfterKill,
      errMsg, errProps, rawDeleted: !fs.existsSync(s.writer.absPath), stats,
    }));
    return;
  }

  throw new Error(`UNKNOWN_MODE:${mode}`);
}

main().catch(err => {
  console.error(String(err?.stack ?? err));
  process.exit(1);
});
