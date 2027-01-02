// Stage 2B — Attempt #1: Win32CollectionPinHelper.cs strict compile + real OS qualification P-Q1..P-Q10.
// One-shot attempt (automaticRetry: false). Preflight MUST pass BEFORE attempt.pin-helper.json is written.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { createWindowsPinBridge } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/windows-pin-provider.mjs';
import { createConfirmatoryStore } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/storage-store.mjs';
import {
  PINNED_INPUTS,
  SAFETY_GATES,
  compileCSharpStrictAsync,
  createExclusiveTempDir,
  runHostPreflight,
  sha256File,
  startHostMonitor,
  tryRemoveDirSafe,
} from './lib-host-gate.mjs';
import { createLivePinSyncTransport, isProcessAlive } from './live-pin-sync-transport.mjs';

const HERE = path.win32.resolve(path.dirname(fileURLToPath(import.meta.url)));
const ATTEMPT_PATH = path.win32.join(HERE, 'attempt.pin-helper.json');
const RESULT_PATH = path.win32.join(HERE, 'pin-helper-qual-result.json');
const PREFLIGHT_BLOCKED_PATH = path.win32.join(HERE, 'preflight-blocked-pin-helper.json');
const CHILD_RUNNER = path.win32.join(HERE, 'pq10-child-runner.mjs');

function makeRow(id = 0) {
  return {
    id, scheduledMs: 1, targetMs: 20, stubTargetMs: 5,
    dispatchMs: 1, serviceStartMs: 1, serviceEndMs: 21,
    stubStartMs: 21, stubEndMs: 26, appReleaseMs: 26, terminalMs: 26,
    outcome: 'SUCCESS',
  };
}

function tryExpectSharingViolation(fn) {
  try {
    fn();
    return { blocked: false, code: null };
  } catch (err) {
    return {
      blocked: err?.code === 'EBUSY' || err?.code === 'EPERM' || err?.code === 'EACCES',
      code: err?.code ?? 'UNKNOWN',
      message: String(err?.message ?? err),
    };
  }
}

function progress(msg) {
  process.stderr.write(`[Stage2B-Pin] ${msg}\n`);
}

function runChildMode(mode, helperExePath, studyDir) {
  return new Promise((resolve, reject) => {
    execFile(
      PINNED_INPUTS.nodeExe.path,
      ['--max-old-space-size=128', CHILD_RUNNER, mode, helperExePath, studyDir],
      { encoding: 'utf8', timeout: 30000, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error(`CHILD_MODE_FAILED:${mode}:${String(err?.message ?? err)}:${String(stderr ?? '')}`));
          return;
        }
        const lines = String(stdout ?? '').trim().split(/\r?\n/).filter(Boolean);
        resolve(JSON.parse(lines[lines.length - 1]));
      }
    );
  });
}

async function runCases(helperExePath) {
  const cases = {};
  const tempDirsToClean = [];

  function mkStudy(tag) {
    const dir = createExclusiveTempDir(`sf-s2b-pin-${tag}`);
    tempDirsToClean.push(dir);
    return dir;
  }

  // P-Q1..P-Q4 + P-Q6 on a single real pinned collection lifecycle.
  {
    const t0 = performance.now();
    const studyDir = mkStudy('pq1-4-6');
    const transport = createLivePinSyncTransport({ helperExePath });
    const bridge = createWindowsPinBridge({
      studyDir,
      transport,
      parentPid: process.pid,
      syntheticTestOnly: true,
    });
    const store = createConfirmatoryStore({
      studyDir,
      allowCreate: true,
      collectionPinProvider: bridge,
    });
    const row = makeRow(0);
    const col = store.writePhysicalCollection('fit/C/1', {
      unitId: 'fit/C/1',
      packetSha256: 'a'.repeat(64),
      rows: [row],
    }, { expectedRootCount: 1 });
    // Clear read-only attribute (0o444) set by store so P-Q2..P-Q4 prove Win32 FILE_SHARE_READ sharing violations
    // (not FILE_ATTRIBUTE_READONLY EPERM) and P-Q6 post-release write/unlink succeeds cleanly.
    fs.chmodSync(col.absPath, 0o666);
    const originalSha = sha256File(col.absPath);
    const openFd = fs.openSync(col.absPath, 'r');
    const openStat = fs.fstatSync(openFd, { bigint: true });
    fs.closeSync(openFd);

    let pin = null;
    let helperPid = 0;
    try {
      progress('P-Q1..P-Q4 + P-Q6 starting...');
      pin = bridge.acquireReadPin(col.absPath);
      helperPid = transport.getHelperPid();
      const chk = pin.assertPinIntact();

      cases['P-Q1'] = {
        ok:
          pin.hParentPin > 0 &&
          pin.nonDeletable === true &&
          pin.nonWritable === true &&
          pin.duplicatesHandleIntoParent === true &&
          chk.intact === true &&
          chk.status === 'PIN_INTACT_CONFIRMED' &&
          chk.dev === openStat.dev &&
          chk.ino === openStat.ino &&
          chk.size === openStat.size &&
          helperPid > 0 &&
          isProcessAlive(helperPid),
        pinId: pin.pinId,
        hParentPin: pin.hParentPin,
        helperPid,
        dev: openStat.dev.toString(),
        ino: openStat.ino.toString(),
        size: openStat.size.toString(),
        checkStatus: chk.status,
        elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
      };

      const t2 = performance.now();
      const unlinkRes = tryExpectSharingViolation(() => fs.unlinkSync(col.absPath));
      cases['P-Q2'] = {
        ok: unlinkRes.blocked && fs.existsSync(col.absPath) && sha256File(col.absPath) === originalSha,
        ...unlinkRes,
        fileIntact: fs.existsSync(col.absPath),
        elapsedMs: Math.round((performance.now() - t2) * 10) / 10,
      };

      const t3 = performance.now();
      const renamedPath = path.win32.join(path.win32.dirname(col.absPath), 'renamed.collection.json');
      const renameRes = tryExpectSharingViolation(() => fs.renameSync(col.absPath, renamedPath));
      cases['P-Q3'] = {
        ok: renameRes.blocked && fs.existsSync(col.absPath) && !fs.existsSync(renamedPath) && sha256File(col.absPath) === originalSha,
        ...renameRes,
        fileIntact: fs.existsSync(col.absPath),
        elapsedMs: Math.round((performance.now() - t3) * 10) / 10,
      };

      const t4 = performance.now();
      const writeRes = tryExpectSharingViolation(() => {
        const wfd = fs.openSync(col.absPath, 'r+');
        fs.closeSync(wfd);
      });
      const shaAfter = sha256File(col.absPath);
      cases['P-Q4'] = {
        ok: writeRes.blocked && shaAfter === originalSha,
        ...writeRes,
        shaUnchanged: shaAfter === originalSha,
        elapsedMs: Math.round((performance.now() - t4) * 10) / 10,
      };

      const t6 = performance.now();
      const relOk = pin.release() === true;
      const helperExit = await transport.waitForHelperExitAsync(3000);
      let postReleaseWriteOk = false;
      let postReleaseUnlinkOk = false;
      try {
        fs.appendFileSync(col.absPath, ' ');
        postReleaseWriteOk = true;
        fs.unlinkSync(col.absPath);
        postReleaseUnlinkOk = !fs.existsSync(col.absPath);
      } catch {
        // leave false
      }
      cases['P-Q6'] = {
        ok: relOk && helperExit.exited && helperExit.exitCode === 0 && postReleaseWriteOk && postReleaseUnlinkOk,
        releaseReturnedTrue: relOk,
        helperExited: helperExit.exited,
        helperExitCode: helperExit.exitCode,
        postReleaseWriteOk,
        postReleaseUnlinkOk,
        elapsedMs: Math.round((performance.now() - t6) * 10) / 10,
      };
      progress(`P-Q1=${cases['P-Q1'].ok} P-Q2=${cases['P-Q2'].ok} P-Q3=${cases['P-Q3'].ok} P-Q4=${cases['P-Q4'].ok} P-Q6=${cases['P-Q6'].ok}`);
    } finally {
      await transport.dispose();
    }
  }

  // P-Q5: NTFS junction ancestor rejected fail-closed with clean recovery.
  {
    progress('P-Q5 starting (NTFS junction ancestor)...');
    const t0 = performance.now();
    const studyDir = mkStudy('pq5-junction');
    const realTargetDir = mkStudy('pq5-real');
    const targetFile = path.win32.join(realTargetDir, 'target.collection.json');
    fs.writeFileSync(targetFile, '{"ok":true}', 'utf8');
    const junctionDir = path.win32.join(studyDir, 'junction_ancestor');
    fs.symlinkSync(realTargetDir, junctionDir, 'junction');
    const viaJunction = path.win32.join(junctionDir, 'target.collection.json');

    const transport = createLivePinSyncTransport({ helperExePath });
    const bridge = createWindowsPinBridge({
      studyDir,
      transport,
      parentPid: process.pid,
      syntheticTestOnly: true,
    });
    let errMsg = null;
    let recovery = null;
    let uncertain = null;
    let manualAudit = null;
    let helperRawReply = null;
    try {
      bridge.acquireReadPin(viaJunction);
    } catch (err) {
      errMsg = String(err?.message ?? err);
      recovery = err?.pinAcquireRecovery ?? null;
      uncertain = err?.pinHandleClosureUncertain ?? null;
      manualAudit = err?.manualAuditRequired ?? null;
      helperRawReply = transport.getLastReply();
    } finally {
      await transport.dispose();
    }
    // Remove junction first so realTargetDir cleanup never recurses ambiguously.
    try { fs.rmdirSync(junctionDir); } catch { /* ignore */ }
    const helperRejectedReparse =
      helperRawReply?.ok === false &&
      /REPARSE_POINT_FORBIDDEN|FINAL_PATH_MISMATCH|TARGET_IS_REPARSE_POINT/.test(String(helperRawReply?.error ?? ''));
    const bridgeRejectedMsg =
      errMsg === 'PIN_ACQUIRE_FAILED' ||
      /REPARSE_POINT_FORBIDDEN|FINAL_PATH_MISMATCH|TARGET_IS_REPARSE_POINT/.test(String(errMsg));
    cases['P-Q5'] = {
      ok:
        bridgeRejectedMsg &&
        helperRejectedReparse &&
        recovery === 'NEVER_DUPLICATED_VERIFIED_CLEAN' &&
        uncertain === false &&
        manualAudit === false,
      errMsg,
      helperRawReply,
      pinAcquireRecovery: recovery,
      pinHandleClosureUncertain: uncertain,
      manualAuditRequired: manualAudit,
      elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
    };
    progress(`P-Q5=${cases['P-Q5'].ok} (helperError=${helperRawReply?.error ?? 'none'})`);
  }

  // P-Q7: Phase 1A helper kill BEFORE final pre-unlink re-hash preserves raw stdout & retains lock.
  {
    progress('P-Q7 starting (child process)...');
    const t0 = performance.now();
    const studyDir = mkStudy('pq7');
    const res = await runChildMode('P-Q7', helperExePath, studyDir);
    cases['P-Q7'] = {
      ok:
        res.killed === true &&
        res.helperAliveAfterKill === false &&
        res.rawStillExists === true &&
        res.ebusyUnlinkAfterKill?.blocked === true &&
        res.ebusyWriteAfterKill?.blocked === true &&
        res.stats?.manualAuditRequired === true &&
        res.stats?.pinHandleClosureUncertain === true &&
        res.stats?.pinReleaseFailed === true &&
        typeof res.errMsg === 'string' &&
        /COLLECTION_PIN_INTACT_CHECK_THREW/.test(res.errMsg) &&
        res.stats?.cleanupOutcome === 'PIN_RELEASE_FAILED',
      note: 'Frozen R1.3.5 invokeSync(check) throws plain Error without pinHandleClosureUncertain; finally calls pin.release() which sets PIN_RELEASE_FAILED while raw stdout stays preserved and hParentPin keeps EBUSY.',
      ...res,
      elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
    };
  }

  // P-Q8: Phase 2 post-deletion uncertain unlink error reports rawDeleted: null and retains reservation.
  {
    progress(`P-Q7=${cases['P-Q7'].ok}; P-Q8 starting...`);
    const t0 = performance.now();
    const studyDir = mkStudy('pq8');
    const baseUnlinkSync = fs.unlinkSync.bind(fs);
    const baseLstatSync = fs.lstatSync.bind(fs);
    const wrappedFs = Object.create(fs);
    let armed = false;
    wrappedFs.unlinkSync = p => {
      if (armed && String(p).endsWith('.stdout.ndjson')) {
        baseUnlinkSync(p);
        throw new Error('INJECTED_POST_UNLINK_IO_ERROR');
      }
      return baseUnlinkSync(p);
    };
    wrappedFs.lstatSync = (p, opts) => {
      if (armed && String(p).endsWith('.stdout.ndjson')) {
        throw new Error('INJECTED_PROBE_IO_ERROR');
      }
      return baseLstatSync(p, opts);
    };

    const transport = createLivePinSyncTransport({ helperExePath });
    const bridge = createWindowsPinBridge({
      studyDir,
      transport,
      fsOps: wrappedFs,
      parentPid: process.pid,
      syntheticTestOnly: true,
    });
    const store = createConfirmatoryStore({
      studyDir,
      allowCreate: true,
      fsOps: wrappedFs,
      collectionPinProvider: bridge,
    });
    const row = makeRow(0);
    const col = store.writePhysicalCollection('fit/C/1', {
      unitId: 'fit/C/1',
      packetSha256: 'a'.repeat(64),
      rows: [row],
    }, { expectedRootCount: 1 });
    const writer = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 1 });
    writer.writeRow(row);
    writer.close();
    let errMsg = null;
    try {
      writer.disposeAfterVerifiedCommit({
        collectionPath: col.absPath,
        expectedCollectionSha256: col.sha256,
        expectedPacketSha256: 'a'.repeat(64),
        allowSyntheticPinForTestOnly: true,
        beforeUnlinkHook: () => {
          armed = true;
        },
      });
    } catch (err) {
      errMsg = String(err?.message ?? err);
    }
    const stats = writer.getStats();
    const reservationDir = path.win32.join(studyDir, 'storage-reservations');
    const reservationStillPresent = fs.existsSync(reservationDir) && fs.readdirSync(reservationDir).length > 0;
    await transport.dispose();
    cases['P-Q8'] = {
      ok:
        typeof errMsg === 'string' &&
        errMsg.includes('STDOUT_UNLINK_UNCERTAIN') &&
        stats.rawDeleted === null &&
        stats.rawDeletionUncertain === true &&
        stats.cleanupOutcome === 'UNLINK_ERROR_RAW_STATE_UNCERTAIN' &&
        !fs.existsSync(writer.absPath) &&
        reservationStillPresent,
      errMsg,
      rawFileExistsOnDisk: fs.existsSync(writer.absPath),
      reservationStillPresent,
      stats,
      elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
    };
  }

  // P-Q9: Phase 3 pin.release() failure after raw deletion is NOT swallowed and sets pinReleaseFailed + manualAuditRequired.
  {
    progress(`P-Q8=${cases['P-Q8'].ok}; P-Q9 starting (child process)...`);
    const t0 = performance.now();
    const studyDir = mkStudy('pq9');
    const res = await runChildMode('P-Q9', helperExePath, studyDir);
    cases['P-Q9'] = {
      ok:
        res.armedForPhase3 === true &&
        res.phase3Killed === true &&
        res.helperAliveAtKill === false &&
        res.errProps?.pinReleaseFailed === true &&
        res.errProps?.pinHandleClosureUncertain === true &&
        res.errProps?.manualAuditRequired === true &&
        res.stats?.pinReleaseFailed === true &&
        res.stats?.manualAuditRequired === true &&
        res.stats?.cleanupOutcome === 'PIN_RELEASE_FAILED' &&
        typeof res.errMsg === 'string' &&
        res.errMsg.includes('PIN_RELEASE_FAILED'),
      ...res,
      elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
    };
  }

  // P-Q10: GAP-14/17 — real OS EBUSY survives helper death via hParentPin, and both
  // before-unlink and after-unlink kills converge on POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED.
  {
    progress(`P-Q9=${cases['P-Q9'].ok}; P-Q10 starting (2 child processes)...`);
    const t0 = performance.now();
    const dirBefore = mkStudy('pq10-before');
    const dirAfter = mkStudy('pq10-after');
    const rBefore = await runChildMode('P-Q10-BEFORE-UNLINK', helperExePath, dirBefore);
    const rAfter = await runChildMode('P-Q10-AFTER-UNLINK', helperExePath, dirAfter);
    const checkOne = r =>
      r.killed === true &&
      r.helperAliveAfterKill === false &&
      r.ebusyUnlinkAfterKill?.blocked === true &&
      r.ebusyWriteAfterKill?.blocked === true &&
      r.rawDeleted === true &&
      r.stats?.cleanupOutcome === 'POST_UNLINK_PIN_HELPER_UNAVAILABLE_RAW_DELETED' &&
      r.stats?.manualAuditRequired === true &&
      r.stats?.pinReleaseFailed === true &&
      r.stats?.pinHandleClosureUncertain === true;
    cases['P-Q10'] = {
      ok: checkOne(rBefore) && checkOne(rAfter) && rBefore.stats?.cleanupOutcome === rAfter.stats?.cleanupOutcome,
      beforeUnlinkKill: rBefore,
      afterUnlinkKill: rAfter,
      elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
    };
    progress(`P-Q10=${cases['P-Q10'].ok}`);
  }

  const cleanup = tempDirsToClean.map(d => ({ dir: d, ...tryRemoveDirSafe(d) }));
  return { cases, cleanup };
}

async function main() {
  if (fs.existsSync(ATTEMPT_PATH)) {
    console.error(JSON.stringify({ ok: false, error: 'ATTEMPT_ALREADY_CONSUMED_NO_RETRY', attemptPath: ATTEMPT_PATH }));
    process.exit(3);
  }

  const preflight = runHostPreflight();
  if (!preflight.ok) {
    const blocked = {
      format: 'RL_SV_STAGE2B_PREFLIGHT_BLOCKED',
      target: 'pin-helper',
      attemptConsumed: false,
      preflight,
    };
    fs.writeFileSync(PREFLIGHT_BLOCKED_PATH, JSON.stringify(blocked, null, 2) + '\n', 'utf8');
    console.log(JSON.stringify(blocked, null, 2));
    process.exit(2);
  }

  // Consume the owner-authorized Attempt #3 Pin Helper qualification attempt atomically.
  const attemptRecord = {
    format: 'RL_SV_STAGE2B_ATTEMPT_R1',
    target: 'Win32CollectionPinHelper',
    attemptIndex: 3,
    priorAttemptDirs: [
      'docs/audit/region-lab-calibration-confirmatory-windows-stage2b-r1.3.5',
      'docs/audit/region-lab-calibration-confirmatory-windows-stage2b-r1.3.5-attempt2',
    ],
    automaticRetry: false,
    startedAt: new Date().toISOString(),
    designR10Sha256: PINNED_INPUTS.designR10Json.sha256,
    r135VerificationSha256: PINNED_INPUTS.r135VerificationJson.sha256,
    sourceSha256: PINNED_INPUTS.pinHelperCs.sha256,
    preflightFreeMiB: preflight.freeMiB,
    preflightAcStatus: preflight.acStatus,
  };
  fs.writeFileSync(ATTEMPT_PATH, JSON.stringify(attemptRecord, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });

  const monitor = startHostMonitor({
    intervalMs: SAFETY_GATES.monitorIntervalMs,
    minDuringMiB: SAFETY_GATES.minAvailableDuringMiB,
    maxGapMs: SAFETY_GATES.monitorMaxGapMs,
  });

  const startedPerf = performance.now();
  const buildDir = createExclusiveTempDir('sf-s2b-a3-pin-build');
  const outExePath = path.win32.join(buildDir, 'Win32CollectionPinHelper.exe');

  let compileResult = null;
  let cases = {};
  let cleanup = [];
  let fatalError = null;

  try {
    progress(`Compiling Win32CollectionPinHelper.cs (freeMiB=${preflight.freeMiB})...`);
    compileResult = await compileCSharpStrictAsync({
      sourcePath: PINNED_INPUTS.pinHelperCs.path,
      outExePath,
    });
    if (!compileResult.ok) {
      fatalError = `COMPILE_FAILED:exitCode=${compileResult.exitCode}`;
    } else {
      progress(`Compiled OK (${compileResult.exeBytes} B, ${compileResult.elapsedMs} ms)`);
      const runOut = await runCases(outExePath);
      cases = runOut.cases;
      cleanup = runOut.cleanup;
    }
  } catch (err) {
    fatalError = String(err?.stack ?? err);
  }

  const monitorSummary = await monitor.stop();
  const totalElapsedMs = Math.round((performance.now() - startedPerf) * 10) / 10;

  const expectedIds = ['P-Q1', 'P-Q2', 'P-Q3', 'P-Q4', 'P-Q5', 'P-Q6', 'P-Q7', 'P-Q8', 'P-Q9', 'P-Q10'];
  const passedIds = expectedIds.filter(id => cases[id]?.ok === true);
  const failedIds = expectedIds.filter(id => cases[id]?.ok !== true);
  const allCleanupOk = cleanup.every(c => c.removed === true);

  const overallVerdict =
    !fatalError &&
    compileResult?.ok === true &&
    failedIds.length === 0 &&
    monitorSummary?.duringGateOk === true &&
    allCleanupOk
      ? 'PASS_STAGE2B_PIN_HELPER_QUALIFIED'
      : 'FAIL_STAGE2B_PIN_HELPER';

  const result = {
    format: 'RL_SV_STAGE2B_PIN_HELPER_QUAL_R1_3_5',
    completedAt: new Date().toISOString(),
    overallVerdict,
    attemptConsumed: true,
    automaticRetry: false,
    fatalError,
    totalElapsedMs,
    buildDir,
    compiledExePath: outExePath,
    compiledExeSha256: compileResult?.exeSha256 ?? null,
    compiledExeBytes: compileResult?.exeBytes ?? 0,
    deployedToNativeDir: false,
    preflight,
    compileResult,
    monitorSummary,
    caseSummary: {
      total: expectedIds.length,
      passed: passedIds.length,
      failed: failedIds.length,
      passedIds,
      failedIds,
    },
    cases,
    tempCleanup: cleanup,
  };

  fs.writeFileSync(RESULT_PATH, JSON.stringify(result, null, 2) + '\n', 'utf8');
  const resultSha = sha256File(RESULT_PATH);
  console.log(JSON.stringify({
    overallVerdict,
    resultPath: RESULT_PATH,
    resultSha256: resultSha,
    compiledExePath: outExePath,
    compiledExeSha256: result.compiledExeSha256,
    caseSummary: result.caseSummary,
    monitorSummary,
    totalElapsedMs,
    fatalError,
  }, null, 2));
  process.exit(overallVerdict === 'PASS_STAGE2B_PIN_HELPER_QUALIFIED' ? 0 : 1);
}

main().catch(err => {
  console.error(String(err?.stack ?? err));
  process.exit(1);
});
