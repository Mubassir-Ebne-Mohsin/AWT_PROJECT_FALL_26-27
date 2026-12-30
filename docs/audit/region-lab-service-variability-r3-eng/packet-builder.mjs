import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  VERSION, R2_RULES_SHA256, RULES, ENG_BOUNDS, MONITOR_PHASES, FAILURE_CODES, hash,
} from '../../../calibration/region-lab/pilots/service-variability-r3-eng/eng-contract.mjs';
import { ENG_CASES, ENG_CASE_ORDER, makeEngPlan } from '../../../calibration/region-lab/pilots/service-variability-r3-eng/eng-plan.mjs';
import { verifyProtectedBaseline } from '../../../calibration/region-lab/pilots/service-variability-r3-eng/verifier.mjs';

// Pure offline packet builder: zero child processes, network, live probes, or execution.
const auditDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = fs.realpathSync(path.resolve(auditDir, '../../..'));

const shaFile = file => {
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(65536);
  const h = createHash('sha256');
  try {
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null))) h.update(buf.subarray(0, n));
    return h.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
};

const baselineInfo = verifyProtectedBaseline();
const baseline = JSON.parse(
  fs.readFileSync(path.join(repoRoot, 'calibration/region-lab/pilots/service-variability-r3-eng/baseline.json'), 'utf8'),
);

const pinnedPaths = [
  'calibration/region-lab/pilots/service-variability-r3-eng/baseline.json',
  'calibration/region-lab/pilots/service-variability-r3-eng/eng-contract.mjs',
  'calibration/region-lab/pilots/service-variability-r3-eng/eng-plan.mjs',
  'calibration/region-lab/pilots/service-variability-r3-eng/fixture-worker.mjs',
  'calibration/region-lab/pilots/service-variability-r3-eng/collector.mjs',
  'calibration/region-lab/pilots/service-variability-r3-eng/driver.mjs',
  'calibration/region-lab/pilots/service-variability-r3-eng/verifier.mjs',
  'calibration/region-lab/pilots/service-variability-r3-eng/eng.test.mjs',
  'calibration/region-lab/pilots/service-variability-r3-eng/README.md',
  'docs/audit/region-lab-service-variability-r3-eng/Run-EngineeringQualification.ps1',
  'docs/REGION-LAB-CALIBRATION-PILOT-ENGINEERING-DESIGN-R3.md',
  ...baseline.nativeHelpers.map(h => h.path),
].sort();

const sourcePins = pinnedPaths.map(rel => {
  const abs = path.resolve(repoRoot, rel);
  if (!fs.existsSync(abs)) throw new Error('MISSING_PIN:' + rel);
  return { path: rel, sha256: shaFile(abs) };
});

const cases = ENG_CASES.map(spec => {
  const plan = makeEngPlan(spec.caseId);
  return {
    ...spec,
    streamSeed: plan.streamSeed,
    arrivalCount: plan.arrivals.length,
    planHash: plan.planHash,
  };
});

const packetId = 'rl-sv-p1-r3-eng-screen1';
const packet = {
  format: 'RL_SV_ENG_PACKET_R3',
  packetId,
  version: VERSION,
  status: 'INACTIVE_ENGINEERING_PACKET_PENDING_REVIEW_AND_AUTHORIZATION',
  authorized: false,
  physicalExecutionAuthorized: false,
  baselineHead: baseline.head,
  baselineHash: baselineInfo.baselineHash,
  protectedFilesVerified: baselineInfo.files,
  runtimePrerequisites: {
    nodeRequiredMajor: 24,
    platform: 'win32',
    dockerRequired: false,
    postgresRequired: false,
    redisRequired: false,
    browserRequired: false,
    networkRequired: false,
    aiCallsAllowed: false,
    nativeCompilationAllowed: false,
    frozenNativeHelpers: baseline.nativeHelpers,
    ownerPortsForbidden: [3000, 5001],
    ownerContainersForbidden: ['stressforge-dev-*', 'sf-qa-p1-*'],
  },
  rules: RULES,
  rulesSha256: R2_RULES_SHA256,
  engineeringBounds: ENG_BOUNDS,
  monitorPhases: MONITOR_PHASES,
  failureCodes: FAILURE_CODES,
  caseOrder: [...ENG_CASE_ORDER],
  cases,
  totalPlannedWindowSeconds: ENG_CASES.reduce((s, c) => s + (c.warmupMs + c.measurementMs + c.drainMs) / 1000, 0),
  attemptConsumption: {
    point: 'ATOMIC_WX_CREATION_OF_attempt.engineering.json_AFTER_PRELAUNCH_AND_BEFORE_FIRST_WORKER_SPAWN',
    prelaunchFailureLeavesAttemptUnused: true,
    postLedgerFailureConsumesAttempt: true,
    automaticRetry: false,
    retainEvidenceOnFailure: true,
  },
  statusSeparation: {
    engineeringValid: false,
    numericalAccepted: false,
    releaseAccepted: false,
    productionCalibrated: false,
  },
  sourcePins,
  sourcePinsSha256: hash(sourcePins),
  launcher: {
    path: 'docs/audit/region-lab-service-variability-r3-eng/Run-EngineeringQualification.ps1',
    sha256: shaFile(path.join(auditDir, 'Run-EngineeringQualification.ps1')),
    physicalRuntimeAdapterBound: false,
    note: 'Standalone launcher source prepared and AST-validated only; physical Win32 broker/worker runtime adapter must be wired and reviewed before activating -Execute.',
  },
  verifier: {
    path: 'calibration/region-lab/pilots/service-variability-r3-eng/verifier.mjs',
    sha256: shaFile(path.join(repoRoot, 'calibration/region-lab/pilots/service-variability-r3-eng/verifier.mjs')),
    linksVerified: 9,
  },
  storage: {
    runDirectory: `docs/audit/region-lab-service-variability-r3-eng/runs/${packetId}`,
    attemptLedgerPath: 'docs/audit/region-lab-service-variability-r3-eng/attempt.engineering.json',
    expectedArtifacts: [
      'attempt.engineering.json',
      'runs/<packetId>/cases/<caseId>/rows.ndjson',
      'runs/<packetId>/cases/<caseId>/monitor.ndjson',
      'runs/<packetId>/cases/<caseId>/handshake.json',
      'runs/<packetId>/cases/<caseId>/cleanup-proof.json',
      'runs/<packetId>/summary.json',
    ],
  },
};

const packetPath = path.join(auditDir, 'packet.json');
const receiptPath = path.join(auditDir, 'approval.engineering.json');
if (fs.existsSync(packetPath)) throw new Error('PACKET_ALREADY_EXISTS');
if (fs.existsSync(receiptPath)) throw new Error('RECEIPT_ALREADY_EXISTS');

fs.writeFileSync(packetPath, JSON.stringify(packet, null, 2) + '\n', { flag: 'wx' });
const packetSha256 = shaFile(packetPath);

const receipt = {
  format: 'RL_SV_ENG_RECEIPT_R3',
  version: VERSION,
  packetId,
  packetSha256,
  baselineHash: baselineInfo.baselineHash,
  rulesSha256: R2_RULES_SHA256,
  authorized: false,
  physicalExecutionAuthorized: false,
  attemptsAuthorized: 0,
  automaticRetry: false,
  authorizedAt: null,
  authorizedBy: null,
};
fs.writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
const receiptSha256 = shaFile(receiptPath);

console.log(JSON.stringify({
  packetId,
  packetSha256,
  receiptSha256,
  baselineHash: baselineInfo.baselineHash,
  protectedFilesVerified: baselineInfo.files,
  sourcePinsCount: sourcePins.length,
  sourcePinsSha256: packet.sourcePinsSha256,
  totalPlannedWindowSeconds: packet.totalPlannedWindowSeconds,
  authorized: receipt.authorized,
  physicalExecutionAuthorized: receipt.physicalExecutionAuthorized,
  attemptsAuthorized: receipt.attemptsAuthorized,
  physicalRuntimeAdapterBound: packet.launcher.physicalRuntimeAdapterBound,
}));
