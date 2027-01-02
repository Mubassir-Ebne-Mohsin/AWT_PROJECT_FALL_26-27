// Reproduces Finding A and Finding B strictly against UNTOUCHED R1.2.1 using
// disposable temporary stores, fake clocks, and sentinel worker callbacks only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EXPECTED_V6_JOB_LIMITS,
  QUALIFIED_V6_DLL_SHA256,
  loadAndVerifyConfirmatoryDesign,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.1/contract.mjs';
import { buildConfirmatoryPhysicalPlan } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.1/planner.mjs';
import {
  createConfirmatoryStore,
  createSyntheticProtectedPinFixture,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.1/storage-store.mjs';
import {
  createSyntheticTestObserver,
  runConfirmatoryPhysicalBatch,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.1/runner.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const R121_AUD = path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.1');
const PACKET_SHA = 'a'.repeat(64);

const r121Ver = JSON.parse(fs.readFileSync(path.join(R121_AUD, 'verification.json'), 'utf8'));
const r121VerifySrc = fs.readFileSync(path.join(R121_AUD, 'run-r1.2.1-verify.mjs'), 'utf8');
const findingA = {
  reproduced:
    r121Ver.candidateTests?.runnerTimeoutMs === 360000 &&
    r121Ver.candidateTests?.durationMs === 209311.0691 &&
    r121Ver.candidateTests?.within180s === false &&
    String(r121Ver.overallVerdict ?? '').startsWith('PASS') &&
    r121VerifySrc.includes('timeout: 360000'),
  runnerTimeoutMs: r121Ver.candidateTests?.runnerTimeoutMs ?? null,
  candidateDurationMs: r121Ver.candidateTests?.durationMs ?? null,
  within180s: r121Ver.candidateTests?.within180s ?? null,
  overallVerdict: r121Ver.overallVerdict ?? null,
  verifyScriptContainsTimeout360000: r121VerifySrc.includes('timeout: 360000'),
};

const design = loadAndVerifyConfirmatoryDesign(ROOT).design;
const phys = buildConfirmatoryPhysicalPlan(design);
const fit1Units = phys.fitUnits.filter(u => u.batchId === 'fit-1');
const receipt = {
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
const row = {
  id: 0, scheduledMs: 1, targetMs: 20, stubTargetMs: 5,
  dispatchMs: 1, serviceStartMs: 1, serviceEndMs: 21,
  stubStartMs: 21, stubEndMs: 26, appReleaseMs: 26, terminalMs: 26,
  outcome: 'SUCCESS',
};

const cases = [
  { name: 'backward_1000', mutate: st => { st.current = 1000; } },
  { name: 'negative_-1', mutate: st => { st.current = -1; } },
  { name: 'NaN', mutate: st => { st.current = NaN; } },
  { name: 'pos_Infinity', mutate: st => { st.current = Infinity; } },
  { name: 'neg_Infinity', mutate: st => { st.current = -Infinity; } },
  { name: 'thrown_nowMs', mutate: st => { st.throwRead = true; } },
];

const findingBCases = {};
for (const tc of cases) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `sf-r122-repro-${tc.name}-`));
  try {
    const pin = createSyntheticProtectedPinFixture({ studyDir: dir });
    const store = createConfirmatoryStore({
      studyDir: dir,
      allowCreate: true,
      fsOps: pin.fsOps,
      collectionPinProvider: pin.collectionPinProvider,
    });
    const st = { current: 5000, throwRead: false };
    const clock = {
      nowMs() {
        if (st.throwRead) throw new Error('SYNTHETIC_CLOCK_THROW');
        return st.current;
      },
      isoNow() {
        return new Date(1798329600000 + (Number.isFinite(st.current) ? Math.floor(st.current) : 0)).toISOString();
      },
    };
    let workerCalls = 0;
    const workerLauncher = u => {
      workerCalls++;
      const w = store.createBoundedStdoutWriter(u.unitId, { expectedRootCount: 1 });
      w.writeRow(row);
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
        collection: { unitId: u.unitId, cellId: u.unitId, phase: u.phase, family: u.family, packetSha256: PACKET_SHA, rows: [row] },
        stdoutWriter: w,
      };
    };
    const out = runConfirmatoryPhysicalBatch({
      batchId: 'fit-1',
      units: fit1Units,
      design,
      packetSha256: PACKET_SHA,
      receipt,
      store,
      hostProbe: () => {
        tc.mutate(st);
        return { availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' };
      },
      workerLauncher,
      clock,
      invocationId: 'inv-r122-repro-0001',
      completionObserver: createSyntheticTestObserver(clock),
      isDryRunForTestOnly: true,
    });
    const attemptFileExists = fs.existsSync(path.join(dir, 'attempts', 'attempt.fit-1.json'));
    const lockFileExists = fs.existsSync(path.join(dir, 'study.lock.json'));
    findingBCases[tc.name] = {
      reproduced: out.attemptConsumed === true && attemptFileExists === true && workerCalls === 1,
      status: out.status,
      eligibleForContinuation: out.eligibleForContinuation ?? false,
      error: out.error ?? null,
      attemptConsumed: out.attemptConsumed,
      attemptFileExists,
      lockFileExists,
      workerCalls,
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const allFindingB = Object.values(findingBCases).every(c => c.reproduced);
const report = {
  format: 'RL_SV_CONFIRMATORY_R1_2_1_FINDINGS_REPRO',
  runAt: new Date().toISOString(),
  baseline: 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.1',
  allReproduced: findingA.reproduced && allFindingB,
  findings: {
    findingA_timeoutGate: findingA,
    findingB_postHostProbeClockFaults: findingBCases,
  },
};
const outPath = path.join(HERE, 'repro-r1.2.1-findings.json');
fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report, null, 2));
if (!report.allReproduced) process.exit(1);
