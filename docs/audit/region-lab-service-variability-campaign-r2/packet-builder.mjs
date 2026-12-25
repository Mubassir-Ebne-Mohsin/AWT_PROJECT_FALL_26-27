import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { RULES, VERSION } from '../../../calibration/region-lab/pilots/service-variability-r2/contract.mjs';
import { CELL_ORDER, PREDICTION_SEEDS } from '../../../calibration/region-lab/pilots/service-variability-r2/plan.mjs';
import {
  QUALIFIED_V6_DLL_SHA256,
  QUALIFIED_V6_PACKET_SHA256,
  PINNED_NODE_SHA256,
  PINNED_POWER_HELPER_SHA256,
  EXPECTED_V6_JOB_LIMITS,
} from '../../../calibration/region-lab/pilots/service-variability-r3-eng-v3/v6-host-adapter.mjs';
import { DEFAULT_PHYSICAL_SPIN_WINDOW_MS } from '../../../calibration/region-lab/pilots/service-variability-campaign-r2/campaign-worker.mjs';
import {
  CAMPAIGN_VERSION,
  R2_RULES_SHA256,
  BATCH_SCHEDULE,
  CELL_WALL_BUDGET_MS,
  CLEANUP_BUDGET_MS,
  MAX_ARTIFACT_BYTES,
  MAX_HANDSHAKE_RTT_MS,
} from '../../../calibration/region-lab/pilots/service-variability-campaign-r2/campaign-evaluator.mjs';

const ROOT = 'C:\\ADVANCED WEB TECH\\AWT_PROJECT_FALL_26-27\\STRESSFORGE';
const AUDIT_DIR = path.join(ROOT, 'docs', 'audit', 'region-lab-service-variability-campaign-r2');
const HARNESS_PATH = path.join(AUDIT_DIR, 'Run-CalibrationCampaign-r2.ps1');
const R1_DIR = path.join(ROOT, 'docs', 'audit', 'region-lab-service-variability-campaign-r1');
const V6_QUAL_DIR = path.join(ROOT, 'docs', 'audit', 'region-lab-owned-host-v6-qual');
const SCREEN5_DIR = path.join(ROOT, 'docs', 'audit', 'region-lab-service-variability-r3-eng-v5');
const SCREEN5_RESULT_PATH = path.join(SCREEN5_DIR, 'runs', 'screen5-20261225T083225Z', 'run-result.json');
const TEMP_ROOT = 'C:\\Users\\mubas\\AppData\\Local\\Temp\\stressforge-rl-campaign-r2-9c41a7e38b524d0fa6e1c3b72f89d014';

const shaFile = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');

const qualPacket = JSON.parse(fs.readFileSync(path.join(V6_QUAL_DIR, 'packet.json'), 'utf8'));
const workerRel = 'calibration/region-lab/pilots/service-variability-campaign-r2/campaign-worker.mjs';
const evaluatorRel = 'calibration/region-lab/pilots/service-variability-campaign-r2/campaign-evaluator.mjs';
const cliRel = 'calibration/region-lab/pilots/service-variability-campaign-r2/campaign-cli.mjs';

const packet = {
  format: 'RL_SV_CAMPAIGN_PACKET_R2',
  id: 'rl-sv-p1-campaign-r2',
  status: 'INACTIVE_PREPARED',
  version: VERSION,
  campaignVersion: CAMPAIGN_VERSION,
  supersedes: {
    packetPath: 'docs/audit/region-lab-service-variability-campaign-r1/packet.json',
    packetSha256: shaFile(path.join(R1_DIR, 'packet.json')),
    attemptPath: 'docs/audit/region-lab-service-variability-campaign-r1/attempt.fit.json',
    attemptSha256: shaFile(path.join(R1_DIR, 'attempt.fit.json')),
    resultPath: 'docs/audit/region-lab-service-variability-campaign-r1/runs/campaign-r1-20261225T084637Z/batch-fit-result.json',
    resultSha256: shaFile(path.join(R1_DIR, 'runs', 'campaign-r1-20261225T084637Z', 'batch-fit-result.json')),
    reason: 'CELL_WALL_TIMEOUT_360000_EXCEEDED_V6_MAXIMUM_WORK_MS_300000_AND_STRICT_MONITOR_SCHEMA_FIX',
  },
  rulesSha256: R2_RULES_SHA256,
  prerequisite: {
    screen5PacketPath: 'docs/audit/region-lab-service-variability-r3-eng-v5/packet.json',
    screen5PacketSha256: shaFile(path.join(SCREEN5_DIR, 'packet.json')),
    screen5ResultPath: 'docs/audit/region-lab-service-variability-r3-eng-v5/runs/screen5-20261225T083225Z/run-result.json',
    screen5ResultSha256: shaFile(SCREEN5_RESULT_PATH),
    screen5Status: 'PASS',
  },
  cellOrder: [...CELL_ORDER],
  batchSchedule: BATCH_SCHEDULE,
  predictionSeeds: [...PREDICTION_SEEDS],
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
    campaignWorker: workerRel,
    campaignWorkerSha256: shaFile(path.join(ROOT, workerRel)),
    campaignEvaluator: evaluatorRel,
    campaignEvaluatorSha256: shaFile(path.join(ROOT, evaluatorRel)),
    campaignCli: cliRel,
    campaignCliSha256: shaFile(path.join(ROOT, cliRel)),
  },
  harness: {
    path: 'docs/audit/region-lab-service-variability-campaign-r2/Run-CalibrationCampaign-r2.ps1',
    sha256: shaFile(HARNESS_PATH),
  },
  workingDirectoryRoot: TEMP_ROOT,
  workingDirectoryExistsAtReview: fs.existsSync(TEMP_ROOT),
  limits: {
    minAvailableBeforeMiB: RULES.minAvailableBeforeMiB,
    minAvailableDuringMiB: RULES.minAvailableDuringMiB,
    minCpus: RULES.minCpus,
    acRequired: true,
    monitorIntervalMs: RULES.monitorIntervalMs,
    monitorMaxGapMs: RULES.monitorMaxGapMs,
    handshakeMaxRttMs: MAX_HANDSHAKE_RTT_MS,
    cellWallTimeoutMs: CELL_WALL_BUDGET_MS,
    cleanupTimeoutMs: CLEANUP_BUDGET_MS,
    maxTotalArtifactBytes: MAX_ARTIFACT_BYTES,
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
  format: 'RL_SV_CAMPAIGN_RECEIPT_R2',
  version: VERSION,
  campaignVersion: CAMPAIGN_VERSION,
  packetId: 'rl-sv-p1-campaign-r2',
  packetSha256,
  rulesSha256: R2_RULES_SHA256,
  v6DllSha256: QUALIFIED_V6_DLL_SHA256,
  authorized: false,
  physicalExecutionAuthorized: false,
  attemptsAuthorized: 0,
  authorizedBatches: [],
  automaticRetry: false,
  note: 'INACTIVE campaign-r2 receipt (fixes V6 MaximumWorkMs=300000 & strict monitorSchema). Requires separate explicit owner authorization before activation.',
};
const approvalPath = path.join(AUDIT_DIR, 'approval.campaign.json');
fs.writeFileSync(approvalPath, JSON.stringify(approval, null, 2) + '\n', { flag: 'wx', encoding: 'utf8' });

console.log(JSON.stringify({
  packetPath,
  packetSha256,
  inactiveReceiptPath: approvalPath,
  inactiveReceiptSha256: shaFile(approvalPath),
  harnessSha256: packet.harness.sha256,
  rulesSha256: R2_RULES_SHA256,
  cellWallTimeoutMs: packet.limits.cellWallTimeoutMs,
  cleanupTimeoutMs: packet.limits.cleanupTimeoutMs,
  workingDirectoryRoot: TEMP_ROOT,
  attemptFilesExist: ['fit', 'heldout-1', 'heldout-2', 'heldout-3'].some(b => fs.existsSync(path.join(AUDIT_DIR, `attempt.${b}.json`))),
  runsExists: fs.existsSync(path.join(AUDIT_DIR, 'runs')),
}, null, 2));
