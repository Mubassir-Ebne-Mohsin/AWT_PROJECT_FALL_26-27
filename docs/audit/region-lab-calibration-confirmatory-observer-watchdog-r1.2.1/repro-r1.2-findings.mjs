import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EXPECTED_V6_JOB_LIMITS,
  QUALIFIED_V6_DLL_SHA256,
  loadAndVerifyConfirmatoryDesign,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2/contract.mjs';
import { buildConfirmatoryPhysicalPlan } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2/planner.mjs';
import {
  createConfirmatoryStore,
  createSyntheticProtectedPinFixture,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2/storage-store.mjs';
import {
  createSyntheticTestObserver,
  runConfirmatoryOfflineSlot,
  runConfirmatoryPhysicalBatch,
  validateV6OutcomeAndCleanup,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2/runner.mjs';
import {
  PACKET_SHA,
  createTemplateFixture,
  makeCont,
  makeControllableClock,
  priorEv,
} from '../region-lab-calibration-confirmatory-observer-watchdog-r1.2/fixtures.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../../..');

export function runReproR12Findings() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-r121-repro-'));
  let tpl = null;
  try {
    const design = loadAndVerifyConfirmatoryDesign(REPO_ROOT).design;
    const phys = buildConfirmatoryPhysicalPlan(design);
    const receipt = {
      format: 'RL_SV_CONFIRMATORY_APPROVAL_R1',
      packetSha256: PACKET_SHA,
      authorized: true,
      authorizedBatches: ['fit-1', 'offline-1'],
      automaticRetry: false,
      releasePromotionAuthorized: false,
      productionPromotionAuthorized: false,
      gateChangesAuthorized: false,
      syntheticTestOnly: true,
    };
    const row = {
      id: 0, scheduledMs: 1, targetMs: 20, stubTargetMs: 5,
      dispatchMs: 1, serviceStartMs: 1, serviceEndMs: 21,
      stubStartMs: 21, stubEndMs: 26, appReleaseMs: 26, terminalMs: 26,
      outcome: 'SUCCESS',
    };

    // F1: runConfirmatoryPhysicalBatch accepts backward clock 5000 -> 1000
    const d1 = path.join(tmp, 'f1');
    const p1 = createSyntheticProtectedPinFixture({ studyDir: d1 });
    const s1 = createConfirmatoryStore({ studyDir: d1, allowCreate: true, fsOps: p1.fsOps, collectionPinProvider: p1.collectionPinProvider });
    let now = 5000;
    const clk1 = { nowMs: () => now, isoNow: () => new Date(1798329600000 + Math.max(0, now)).toISOString() };
    const r1 = runConfirmatoryPhysicalBatch({
      batchId: 'fit-1',
      units: phys.fitUnits.filter(u => u.batchId === 'fit-1'),
      design,
      packetSha256: PACKET_SHA,
      receipt,
      store: s1,
      hostProbe: () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' }),
      workerLauncher: u => {
        now = 1000;
        const w = s1.createBoundedStdoutWriter(u.unitId, { expectedRootCount: 1 });
        w.writeRow(row);
        w.close();
        return {
          v6DllSha256: QUALIFIED_V6_DLL_SHA256,
          limitsFlags: '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16),
          jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
          activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
          minDuringAvailableMiB: 3000, maxMonitorGapMs: 500, exitCode: 0, signal: null,
          workDurationMs: 1000, cleanupDurationMs: 100, timedOut: false, terminationError: 0,
          rootExited: true, jobEmptyVerified: true, activeAfter: 0, pidsAfter: 0, tempRemoved: true,
          collection: { unitId: u.unitId, cellId: u.unitId, phase: u.phase, family: u.family, packetSha256: PACKET_SHA, rows: [row] },
          stdoutWriter: w,
        };
      },
      clock: clk1,
      invocationId: 'inv-repro-f1-0001',
      completionObserver: createSyntheticTestObserver(clk1),
      isDryRunForTestOnly: true,
    });
    const tx1 = JSON.parse(fs.readFileSync(path.join(d1, 'process-evidence', 'fit-1.process-transcript.json'), 'utf8'));
    const grant1Exists = fs.existsSync(path.join(d1, 'process-evidence', 'fit-1.continuation-grant.json'));
    const f1Reproduced = r1.status === 'VERIFIED_COMPLETED' && r1.eligibleForContinuation === true && grant1Exists && tx1.workWallMs === -4000;

    // F2: validateV6OutcomeAndCleanup accepts minDuringAvailableMiB: Infinity
    let f2AcceptedInfinity = false;
    try {
      validateV6OutcomeAndCleanup({
        v6DllSha256: QUALIFIED_V6_DLL_SHA256,
        limitsFlags: '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16),
        jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
        activeProcessLimit: 2,
        minDuringAvailableMiB: Infinity,
        maxMonitorGapMs: 500, workDurationMs: 1000, cleanupDurationMs: 100,
        timedOut: false, terminationError: 0, rootExited: true, jobEmptyVerified: true,
        exitCode: 0, signal: null, activeAfter: 0, pidsAfter: 0, tempRemoved: true,
      });
      f2AcceptedInfinity = true;
    } catch {
      f2AcceptedInfinity = false;
    }

    // N1: SLOT_PREFLIGHT_RESERVE_EXHAUSTED omits rejected transcript
    tpl = createTemplateFixture(REPO_ROOT);
    const dN1 = tpl.clone('n1');
    const pN1 = createSyntheticProtectedPinFixture({ studyDir: dN1 });
    const sN1 = createConfirmatoryStore({ studyDir: dN1, allowCreate: false, fsOps: pN1.fsOps, collectionPinProvider: pN1.collectionPinProvider });
    const clkN1 = makeControllableClock(0);
    const wrappedN1 = {
      ...sN1,
      scanAndVerifyPersistedOfflineStore(...args) {
        const res = sN1.scanAndVerifyPersistedOfflineStore(...args);
        clkN1.setMs(225001); // leaves 74,999 < 75,000 ms right after preflight scan
        return res;
      },
    };
    const rN1 = runConfirmatoryOfflineSlot({
      slotId: 'offline-1',
      offlinePlan: tpl.offlinePlan,
      expectedOfflinePlan: tpl.offlinePlan,
      lockedFitC: tpl.ablC.fit4x,
      lockedFitV: tpl.ablV.fit4x,
      ablationFitHashes: tpl.ablationFitHashes,
      packetSha256: PACKET_SHA,
      receipt: tpl.receipt,
      continuationReceipt: makeCont('heldout-3', 'offline-1', tpl.h3),
      priorBatchEvidence: priorEv('heldout-3', tpl.h3),
      store: wrappedN1,
      enginePredict: () => { throw new Error('MUST_NOT_DISPATCH'); },
      clock: clkN1,
      invocationId: 'inv-repro-n1-0001',
      completionObserver: createSyntheticTestObserver(clkN1),
      isDryRunForTestOnly: true,
    });
    const rejDir = path.join(dN1, 'process-evidence', 'rejected');
    const rejFiles = fs.existsSync(rejDir) ? fs.readdirSync(rejDir) : [];
    const n1Reproduced =
      rN1.status === 'REJECTED_PREFLIGHT' &&
      rN1.error === 'SLOT_PREFLIGHT_RESERVE_EXHAUSTED' &&
      rN1.attemptConsumed === false &&
      rN1.rejectedTranscriptSha256 === undefined &&
      rejFiles.length === 0;

    const report = {
      format: 'RL_SV_CONFIRMATORY_R1_2_FINDINGS_REPRO',
      runAt: new Date().toISOString(),
      allReproduced: f1Reproduced && f2AcceptedInfinity && n1Reproduced,
      findings: {
        F1_physicalBackwardClock: {
          reproduced: f1Reproduced,
          status: r1.status,
          eligibleForContinuation: r1.eligibleForContinuation,
          grantExists: grant1Exists,
          persistedWorkWallMs: tx1.workWallMs,
          totalWallMs: r1.totalWallMs,
        },
        F2_infiniteMinDuringRam: {
          reproduced: f2AcceptedInfinity,
          acceptedInfinity: f2AcceptedInfinity,
        },
        N1_missingPreflightReserveTranscript: {
          reproduced: n1Reproduced,
          status: rN1.status,
          error: rN1.error,
          attemptConsumed: rN1.attemptConsumed,
          rejectedTranscriptSha256: rN1.rejectedTranscriptSha256 ?? null,
          rejectedDirFileCount: rejFiles.length,
        },
      },
    };
    fs.writeFileSync(path.join(HERE, 'repro-r1.2-findings.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
    return report;
  } finally {
    tpl?.dispose();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = runReproR12Findings();
  console.log(JSON.stringify({ allReproduced: report.allReproduced, findings: report.findings }, null, 2));
  if (!report.allReproduced) process.exit(1);
}
