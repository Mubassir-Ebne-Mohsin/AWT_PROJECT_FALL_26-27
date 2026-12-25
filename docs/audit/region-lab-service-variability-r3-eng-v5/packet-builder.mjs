import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { VERSION, RULES, ENG_BOUNDS, R2_RULES_SHA256, hash } from '../../../calibration/region-lab/pilots/service-variability-r3-eng/eng-contract.mjs';
import { ENG_CASE_ORDER } from '../../../calibration/region-lab/pilots/service-variability-r3-eng/eng-plan.mjs';
import {
  QUALIFIED_V6_DLL_SHA256,
  QUALIFIED_V6_PACKET_SHA256,
  PINNED_NODE_SHA256,
  PINNED_POWER_HELPER_SHA256,
  EXPECTED_V6_JOB_LIMITS,
} from '../../../calibration/region-lab/pilots/service-variability-r3-eng-v3/v6-host-adapter.mjs';
import { DEFAULT_PHYSICAL_SPIN_WINDOW_MS } from '../../../calibration/region-lab/pilots/service-variability-r3-eng-v5/v5-worker-entry.mjs';

const ROOT = 'C:\\ADVANCED WEB TECH\\AWT_PROJECT_FALL_26-27\\STRESSFORGE';
const AUDIT_DIR = path.join(ROOT, 'docs', 'audit', 'region-lab-service-variability-r3-eng-v5');
const HARNESS_PATH = path.join(AUDIT_DIR, 'Run-EngineeringQualification-v5.ps1');
const V6_QUAL_DIR = path.join(ROOT, 'docs', 'audit', 'region-lab-owned-host-v6-qual');
const SCREEN5_TEMP_DIR = 'C:\\Users\\mubas\\AppData\\Local\\Temp\\stressforge-rl-r3-screen5-89ca2a31623f3ca222966fe238d632de';

const shaFile = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');

const qualPacket = JSON.parse(fs.readFileSync(path.join(V6_QUAL_DIR, 'packet.json'), 'utf8'));
const workerRel = 'calibration/region-lab/pilots/service-variability-r3-eng-v5/v5-worker-entry.mjs';

const packet = {
  format: 'RL_SV_ENG_PACKET_R3_V5',
  id: 'rl-sv-p1-r3-eng-screen5',
  version: VERSION,
  adapterVersion: 'RL-SV-P1-R3-ENG-5',
  supersedes: {
    packetPath: 'docs/audit/region-lab-service-variability-r3-eng-v4/packet.json',
    packetSha256: shaFile(path.join(ROOT, 'docs/audit/region-lab-service-variability-r3-eng-v4/packet.json')),
    attemptPath: 'docs/audit/region-lab-service-variability-r3-eng-v4/attempt.engineering.json',
    attemptSha256: shaFile(path.join(ROOT, 'docs/audit/region-lab-service-variability-r3-eng-v4/attempt.engineering.json')),
    runResultPath: 'docs/audit/region-lab-service-variability-r3-eng-v4/runs/screen4-20261225T082414Z/run-result.json',
    runResultSha256: shaFile(path.join(ROOT, 'docs/audit/region-lab-service-variability-r3-eng-v4/runs/screen4-20261225T082414Z/run-result.json')),
    reason: 'SCREEN4_COLLECT_ENG_CASE_FAIL_GENERATOR_LAG_AND_HARNESS_ACCOUNTING',
  },
  rulesSha256: R2_RULES_SHA256,
  caseOrder: [...ENG_CASE_ORDER],
  nodeWorkerOsJobContainmentBound: true,
  physicalRuntimeAdapterBound: true,
  timingStrategy: {
    mode: 'hybrid-setTimeout-plus-monotonic-hrtime-spin',
    spinWindowMs: DEFAULT_PHYSICAL_SPIN_WINDOW_MS,
  },
  v6Host: {
    dllPath: qualPacket.candidateDll.path,
    dllSha256: QUALIFIED_V6_DLL_SHA256,
    qualPacketSha256: QUALIFIED_V6_PACKET_SHA256,
    qualResultSha256: shaFile(path.join(V6_QUAL_DIR, 'qual-result.json')),
    jobLimits: EXPECTED_V6_JOB_LIMITS,
    ioContract: 'exclusive-stdout-stderr-files-nul-stdin',
  },
  runtime: {
    nodeExe: qualPacket.runtime.nodeExe,
    nodeVersion: process.version,
    nodeSha256: PINNED_NODE_SHA256,
  },
  powerHelper: {
    path: qualPacket.powerHelper.path,
    sha256: PINNED_POWER_HELPER_SHA256,
  },
  sources: {
    workerEntry: workerRel,
    workerEntrySha256: shaFile(path.join(ROOT, workerRel)),
  },
  harness: {
    path: 'docs/audit/region-lab-service-variability-r3-eng-v5/Run-EngineeringQualification-v5.ps1',
    sha256: shaFile(HARNESS_PATH),
  },
  workingDirectory: SCREEN5_TEMP_DIR,
  workingDirectoryExistsAtReview: fs.existsSync(SCREEN5_TEMP_DIR),
  limits: {
    minAvailableBeforeMiB: RULES.minAvailableBeforeMiB,
    minAvailableDuringMiB: RULES.minAvailableDuringMiB,
    minCpus: RULES.minCpus,
    acRequired: ENG_BOUNDS.acRequired,
    monitorIntervalMs: RULES.monitorIntervalMs,
    monitorMaxGapMs: RULES.monitorMaxGapMs,
    totalWorkTimeoutMs: ENG_BOUNDS.totalWorkTimeoutMs,
    caseWallTimeoutMs: ENG_BOUNDS.caseWallTimeoutMs,
    cleanupTimeoutMs: ENG_BOUNDS.cleanupTimeoutMs,
    maxTotalArtifactBytes: ENG_BOUNDS.maxTotalArtifactBytes,
    automaticRetry: false,
  },
  authorization: {
    authorized: false,
    physicalExecutionAuthorized: false,
    attemptsAuthorized: 0,
  },
  productionCalibrated: false,
  protectedInventorySha256: qualPacket.protectedInventorySha256,
  protectedFilesCount: qualPacket.protectedFiles.length,
};

const packetPath = path.join(AUDIT_DIR, 'packet.json');
fs.writeFileSync(packetPath, JSON.stringify(packet, null, 2) + '\n', { flag: 'wx', encoding: 'utf8' });
const packetSha256 = shaFile(packetPath);

const approval = {
  format: 'RL_SV_ENG_RECEIPT_R3',
  version: VERSION,
  packetId: 'rl-sv-p1-r3-eng-screen5',
  packetSha256,
  rulesSha256: hash(RULES),
  v6DllSha256: QUALIFIED_V6_DLL_SHA256,
  authorized: false,
  physicalExecutionAuthorized: false,
  attemptsAuthorized: 0,
  automaticRetry: false,
  note: 'INACTIVE screen5 engineering qualification receipt. Requires separate explicit owner authorization before activation.',
};
const approvalPath = path.join(AUDIT_DIR, 'approval.engineering.json');
fs.writeFileSync(approvalPath, JSON.stringify(approval, null, 2) + '\n', { flag: 'wx', encoding: 'utf8' });

console.log(JSON.stringify({
  packetPath,
  packetSha256,
  inactiveReceiptPath: approvalPath,
  inactiveReceiptSha256: shaFile(approvalPath),
  harnessSha256: packet.harness.sha256,
  workingDirectory: SCREEN5_TEMP_DIR,
}, null, 2));
