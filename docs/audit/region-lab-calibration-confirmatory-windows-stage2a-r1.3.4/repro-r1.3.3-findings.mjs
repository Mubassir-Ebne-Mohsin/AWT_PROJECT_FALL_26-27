// Reproduces all four independently reported R1.3.3 pin-validation findings against UNTOUCHED frozen R1.3.3 (read-only).
// Uses disposable temp directories and in-memory transport doubles exclusively.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  QUALIFIED_V6_DLL_SHA256,
  EXPECTED_V6_JOB_LIMITS,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.3/v6-host-adapter.mjs';
import {
  WIN32_PIN_CONTRACT,
  createWindowsPinBridge,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.3/windows-pin-provider.mjs';
import { createConfirmatoryStore } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.3/storage-store.mjs';
import { runConfirmatoryPhysicalBatch } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.3/runner.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PACKET_SHA = 'a'.repeat(64);
const UNIT_ID = 'fit/C/1';

function makeRow(id = 0, baseMs = 1, appMs = 20, stubMs = 5) {
  return {
    id, scheduledMs: baseMs, targetMs: appMs, stubTargetMs: stubMs,
    dispatchMs: baseMs, serviceStartMs: baseMs, serviceEndMs: baseMs + appMs,
    stubStartMs: baseMs + appMs, stubEndMs: baseMs + appMs + stubMs,
    appReleaseMs: baseMs + appMs + stubMs, terminalMs: baseMs + appMs + stubMs,
    outcome: 'SUCCESS',
  };
}

function makeClock(start = 1000) {
  return {
    nowMs: () => start,
    isoNow: () => new Date(1798329600000 + start).toISOString(),
  };
}

function makeReceipt() {
  return {
    format: 'RL_SV_CONFIRMATORY_APPROVAL_R1',
    packetSha256: PACKET_SHA,
    authorized: true,
    authorizedBatches: ['fit-1'],
    automaticRetry: false,
    releasePromotionAuthorized: false,
    productionPromotionAuthorized: false,
    gateChangesAuthorized: false,
    syntheticTestOnly: true,
  };
}

function runBatchScenario(tag, { acquireReply, checkReply, releaseReply }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `sf-repro-r133-${tag}-`));
  let forceKilled = false;
  let releaseCalls = 0;
  let checkCalls = 0;
  let parentHandleHeld = false;
  let acquiredPinId = null;
  let capturedColPath = null;
  let rawPath = null;
  let directCheckResult = null;
  let runRes = null;
  let lockExists = false;
  let rawExistsAfter = null;
  const opOrder = [];

  try {
    const bridge = createWindowsPinBridge({
      studyDir: dir,
      syntheticTestOnly: true,
      transport: {
        forceKill() {
          forceKilled = true;
          opOrder.push('forceKill');
        },
        sendSync(msg) {
          opOrder.push(msg.cmd);
          if (msg.cmd === 'acquire') {
            capturedColPath = path.resolve(msg.path);
            const st = fs.lstatSync(capturedColPath, { bigint: true });
            const base = {
              ok: true,
              intact: true,
              status: WIN32_PIN_CONTRACT.okToken,
              contractVersion: WIN32_PIN_CONTRACT.contractVersion,
              pinId: `pin-repro-${tag}`,
              canonicalPath: capturedColPath,
              hParentPin: 5151,
              dev: String(st.dev),
              ino: String(st.ino),
              size: String(st.size),
              released: false,
              nonDeletable: true,
              nonWritable: true,
              duplicatesHandleIntoParent: true,
            };
            const reply = acquireReply(base, st);
            if (reply.ok === true && reply.hParentPin > 0) {
              parentHandleHeld = true;
              acquiredPinId = reply.pinId;
            } else if (reply.duplicatedIntoParent === true) {
              parentHandleHeld = true;
            }
            return JSON.stringify(reply);
          }
          if (msg.cmd === 'check') {
            checkCalls += 1;
            const st = fs.lstatSync(capturedColPath, { bigint: true });
            const base = {
              ok: true,
              intact: true,
              status: WIN32_PIN_CONTRACT.okToken,
              pinId: acquiredPinId ?? msg.pinId,
              canonicalPath: capturedColPath,
              dev: String(st.dev),
              ino: String(st.ino),
              size: String(st.size),
              released: false,
              nonDeletable: true,
              nonWritable: true,
              duplicatesHandleIntoParent: true,
            };
            const reply = checkReply ? checkReply(base, checkCalls) : base;
            if (checkCalls === 2) directCheckResult = reply;
            return JSON.stringify(reply);
          }
          if (msg.cmd === 'release') {
            releaseCalls += 1;
            const base = {
              ok: true,
              released: true,
              pinId: msg.pinId,
              parentHandleClosed: true,
              helperHandleClosed: true,
            };
            const reply = releaseReply ? releaseReply(base, msg.pinId) : base;
            if (reply.ok === true && reply.released === true && reply.parentHandleClosed === true && !reply.handleStateUncertain) {
              parentHandleHeld = false;
            }
            return JSON.stringify(reply);
          }
          throw new Error(`UNEXPECTED:${msg.cmd}`);
        },
      },
    });
    const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: fs, collectionPinProvider: bridge });
    const r0 = makeRow(0);
    runRes = runConfirmatoryPhysicalBatch({
      batchId: 'fit-1',
      units: [{ unitId: UNIT_ID, cellId: UNIT_ID, phase: 'fit', family: 'C', streamSeed: 1, rateRps: 1, warmupMs: 1000, measurementMs: 2000 }],
      packetSha256: PACKET_SHA,
      receipt: makeReceipt(),
      store,
      hostProbe: () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' }),
      workerLauncher: u => {
        const w = store.createBoundedStdoutWriter(u.unitId, { expectedRootCount: 1 });
        rawPath = w.absPath;
        w.writeRow(r0);
        w.close();
        return {
          v6DllSha256: QUALIFIED_V6_DLL_SHA256,
          limitsFlags: '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16),
          jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
          activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
          minDuringAvailableMiB: 3000,
          maxMonitorGapMs: 500,
          exitCode: 0,
          signal: null,
          workDurationMs: 1000,
          cleanupDurationMs: 100,
          timedOut: false,
          terminationError: 0,
          rootExited: true,
          jobEmptyVerified: true,
          activeAfter: 0,
          pidsAfter: 0,
          tempRemoved: true,
          collection: { unitId: u.unitId, cellId: u.unitId, phase: 'fit', family: 'C', packetSha256: PACKET_SHA, rows: [r0] },
          stdoutWriter: w,
        };
      },
      clock: makeClock(1000),
      invocationId: `inv-repro-r133-${tag}-001`,
      isDryRunForTestOnly: true,
    });
    lockExists = fs.existsSync(path.join(dir, 'study.lock.json'));
    rawExistsAfter = rawPath ? fs.existsSync(rawPath) : null;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  return {
    status: runRes?.status ?? null,
    error: runRes?.error ?? null,
    eligibleForContinuation: runRes?.eligibleForContinuation ?? null,
    studyLockRetained: runRes?.studyLockRetained ?? null,
    lockExists,
    rawExistsAfter,
    rawDeleted: runRes?.failedUnitCleanup?.rawDeleted ?? (runRes?.status === 'VERIFIED_COMPLETED' ? true : null),
    manualAuditRequired: runRes?.failedUnitCleanup?.manualAuditRequired ?? false,
    pinReleaseFailed: runRes?.failedUnitCleanup?.pinReleaseFailed ?? false,
    cleanupOutcome:
      runRes?.failedUnitCleanup?.cleanupOutcome ??
      runRes?.completedUnits?.[0]?.cleanupOutcome ??
      null,
    forceKilled,
    releaseCalls,
    checkCalls,
    parentHandleHeld,
    opOrder,
    directCheckResultSawUncertain: directCheckResult?.handleStateUncertain === true,
  };
}

function main() {
  // Finding 1a: Successful-looking acquisition with handleStateUncertain: true
  const f1a = runBatchScenario('f1a', {
    acquireReply: base => ({ ...base, handleStateUncertain: true }),
  });
  f1a.reproduced = f1a.status === 'VERIFIED_COMPLETED' && f1a.rawExistsAfter === false && f1a.lockExists === false && f1a.forceKilled === false;

  // Finding 1b: Successful-looking acquisition with duplicatedIntoParent: false & duplicatesHandleIntoParent: true
  const f1b = runBatchScenario('f1b', {
    acquireReply: base => ({ ...base, duplicatedIntoParent: false, duplicatesHandleIntoParent: true }),
  });
  f1b.reproduced = f1b.status === 'VERIFIED_COMPLETED' && f1b.rawExistsAfter === false && f1b.lockExists === false && f1b.forceKilled === false;

  // Finding 2a: Integrity check at IMMEDIATELY_BEFORE_UNLINK with handleStateUncertain: true
  const f2a = runBatchScenario('f2a', {
    acquireReply: base => base,
    checkReply: (base, n) => (n === 2 ? { ...base, handleStateUncertain: true } : base),
  });
  f2a.reproduced = f2a.status === 'VERIFIED_COMPLETED' && f2a.rawExistsAfter === false && f2a.lockExists === false && f2a.directCheckResultSawUncertain === true;

  // Finding 2b: Integrity check at IMMEDIATELY_BEFORE_UNLINK with duplicatedIntoParent: false & duplicatesHandleIntoParent: true
  const f2b = runBatchScenario('f2b', {
    acquireReply: base => base,
    checkReply: (base, n) => (n === 2 ? { ...base, duplicatedIntoParent: false, duplicatesHandleIntoParent: true } : base),
  });
  f2b.reproduced = f2b.status === 'VERIFIED_COMPLETED' && f2b.rawExistsAfter === false && f2b.lockExists === false;

  // Finding 3: Exact contradictory NEVER_DUPLICATED rejection
  const f3 = runBatchScenario('f3', {
    acquireReply: () => ({
      ok: false,
      duplicatedIntoParent: false,
      hParentPin: 0,
      parentHandleClosed: false,
      helperHandleClosed: true,
    }),
  });
  f3.reproduced =
    f3.cleanupOutcome === 'PIN_ACQUIRE_REJECTED_CLEAN_RECOVERY' &&
    f3.manualAuditRequired === false &&
    f3.forceKilled === false &&
    f3.studyLockRetained === false &&
    f3.lockExists === false;

  // Finding 4a: Normal release with handleStateUncertain: true despite both close flags
  const f4a = runBatchScenario('f4a', {
    acquireReply: base => base,
    releaseReply: base => ({ ...base, handleStateUncertain: true }),
  });
  f4a.reproduced =
    f4a.status === 'VERIFIED_COMPLETED' &&
    f4a.manualAuditRequired === false &&
    f4a.pinReleaseFailed === false &&
    f4a.studyLockRetained === false &&
    f4a.lockExists === false;

  // Finding 4b: Acquisition-recovery release with handleStateUncertain: true despite both close flags
  const f4b = runBatchScenario('f4b', {
    acquireReply: base => ({ ...base, dev: '999999999' }),
    releaseReply: base => ({ ...base, handleStateUncertain: true }),
  });
  f4b.reproduced =
    f4b.cleanupOutcome === 'PIN_ACQUIRE_REJECTED_CLEAN_RECOVERY' &&
    f4b.manualAuditRequired === false &&
    f4b.forceKilled === false &&
    f4b.studyLockRetained === false &&
    f4b.lockExists === false &&
    f4b.releaseCalls === 1;

  const findings = {
    F1a_acquire_success_handleStateUncertain: f1a,
    F1b_acquire_success_conflictingDupFlags: f1b,
    F2a_check_handleStateUncertain: f2a,
    F2b_check_conflictingDupFlags: f2b,
    F3_contradictory_never_duplicated_rejection: f3,
    F4a_normal_release_handleStateUncertain: f4a,
    F4b_recovery_release_handleStateUncertain: f4b,
  };
  const allReproduced = Object.values(findings).every(f => f.reproduced === true);
  const out = {
    format: 'RL_SV_CONFIRMATORY_WINDOWS_STAGE2A_REPRO_R1_3_3',
    executedAt: new Date().toISOString(),
    targetCandidate: 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.3',
    allReproduced,
    findings,
  };
  const outPath = path.join(HERE, 'repro-r1.3.3-findings.json');
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({
    allReproduced,
    sha256: crypto.createHash('sha256').update(fs.readFileSync(outPath)).digest('hex'),
    summary: Object.fromEntries(Object.entries(findings).map(([k, v]) => [k, { reproduced: v.reproduced, status: v.status, cleanupOutcome: v.cleanupOutcome, manualAuditRequired: v.manualAuditRequired, studyLockRetained: v.studyLockRetained, rawExistsAfter: v.rawExistsAfter, forceKilled: v.forceKilled }])),
  }, null, 2));
  if (!allReproduced) process.exit(1);
}

main();
