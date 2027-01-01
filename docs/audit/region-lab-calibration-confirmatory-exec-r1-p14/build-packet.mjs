// Builds the fresh INACTIVE Stage 4 confirmatory execution packet (rl-sv-confirmatory-r1-p14).
// Leaves frozen P12 (docs/audit/region-lab-calibration-confirmatory-exec-r1/) untouched and INACTIVE.
// NEVER authorizes execution, NEVER creates runs/, NEVER spawns any native binary.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AUTHORITATIVE_COMMIT_POINT,
  COLLECTION_PIN_CONTRACT_VERSION,
  CONFIRMATORY_DESIGN_SHA256,
  CONFIRMATORY_LIMITS,
  CONFIRMATORY_VERSION,
  OPTION_C_SCHEMA_BOUNDS,
  QUALIFIED_V6_DLL_SHA256,
  R2_RULES_SHA256,
  REGISTERED_DIAGNOSTIC_SEEDS,
  REGISTERED_PRIMARY_SEEDS,
  canonical,
  check,
  loadAndVerifyConfirmatoryDesign,
  sha256File,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/contract.mjs';
import {
  buildConfirmatoryOfflinePlan,
  buildConfirmatoryPhysicalPlan,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/planner.mjs';
import { assessConfirmatoryStorageFeasibility } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/storage-store.mjs';
import { estimateStandaloneWorkflow } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/runner.mjs';
import { STAGE4_QUALIFICATION_PINS } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/stage4-qualification-pins.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');

const { design, designSha256 } = loadAndVerifyConfirmatoryDesign(ROOT);
check(designSha256 === CONFIRMATORY_DESIGN_SHA256, 'DESIGN_SHA_MISMATCH');

// Verify Stage 2A R1.3.5, Stage 2B Attempt #3, and Stage 3 verification hashes on disk before freezing P14.
const s2aVerPath = path.resolve(ROOT, 'docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.5/verification.json');
const s2bVerPath = path.resolve(ROOT, 'docs/audit/region-lab-calibration-confirmatory-windows-stage2b-r1.3.5-attempt3/verification.json');
const s3VerPath = path.resolve(ROOT, 'docs/audit/region-lab-calibration-confirmatory-stage3-producer-smoke-r1.3.5/verification.json');
check(sha256File(s2aVerPath) === STAGE4_QUALIFICATION_PINS.stage2aR135VerificationSha256, 'STAGE2A_VERIFICATION_HASH_MISMATCH');
check(sha256File(s2bVerPath) === STAGE4_QUALIFICATION_PINS.stage2bVerificationSha256, 'STAGE2B_VERIFICATION_HASH_MISMATCH');
check(sha256File(s3VerPath) === STAGE4_QUALIFICATION_PINS.stage3VerificationSha256, 'STAGE3_VERIFICATION_HASH_MISMATCH');

const physicalPlan = buildConfirmatoryPhysicalPlan(design);
const offlinePlan = buildConfirmatoryOfflinePlan(design);
const storageFeasibility = assessConfirmatoryStorageFeasibility(design);
const workflowEstimate = estimateStandaloneWorkflow();

const PIN_PATHS = [
  // Confirmatory design & verifier
  'docs/audit/region-lab-calibration-confirmatory-design-r1/design.json',
  'docs/audit/region-lab-calibration-confirmatory-design-r1/verify-design.mjs',
  'docs/audit/region-lab-calibration-confirmatory-design-r1/design-checks.json',
  'docs/audit/region-lab-calibration-confirmatory-design-r1/mutations.json',
  // Windows Integration Design R10 & qualification evidence (Stage 2A R1.3.5, Stage 2B Attempt #3, Stage 3)
  'docs/audit/region-lab-calibration-windows-integration-design-r10/design.json',
  'docs/audit/region-lab-calibration-confirmatory-windows-stage2a-r1.3.5/verification.json',
  'docs/audit/region-lab-calibration-confirmatory-windows-stage2b-r1.3.5-attempt3/verification.json',
  'docs/audit/region-lab-calibration-confirmatory-windows-stage2b-r1.3.5-attempt3/pin-helper-qual-result.json',
  'docs/audit/region-lab-calibration-confirmatory-windows-stage2b-r1.3.5-attempt3/v6-broker-qual-result.json',
  'docs/audit/region-lab-calibration-confirmatory-stage3-producer-smoke-r1.3.5/verification.json',
  'docs/audit/region-lab-calibration-confirmatory-stage3-producer-smoke-r1.3.5/stage3-smoke-result.json',
  // Isolated R1.4 live-qualified candidate runtime & C# sources
  'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/contract.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/planner.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/storage-store.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/pooled-fit.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/evaluator.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/engine-adapter.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/v6-host-adapter.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/parent-watchdog.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/windows-v6-broker-port.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/windows-pin-provider.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/stage4-qualification-pins.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/pin-sync-worker.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/live-pin-sync-transport.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/live-broker-transport.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/runner.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/confirmatory.test.mjs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/native/V6WatchdogBroker.cs',
  'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/native/Win32CollectionPinHelper.cs',
  // P14 launcher & fault matrix
  'docs/audit/region-lab-calibration-confirmatory-exec-r1-p14/run-confirmatory-live.mjs',
  'docs/audit/region-lab-calibration-confirmatory-exec-r1-p14/fault-matrix.mjs',
  // Transitive runtime dependency closure
  'calibration/region-lab/pilots/service-variability-r2/contract.mjs',
  'calibration/region-lab/pilots/service-variability-r2/plan.mjs',
  'calibration/region-lab/pilots/service-variability-r2/collector.mjs',
  'calibration/region-lab/pilots/service-variability-r2/analysis.mjs',
  'calibration/region-lab/pilots/service-variability-r2/binding.mjs',
  'calibration/region-lab/pilots/service-variability-r2/baseline.json',
  'calibration/region-lab/pilots/service-variability-r3-eng/eng-contract.mjs',
  'calibration/region-lab/pilots/service-variability-followup-r1/contract.mjs',
  'calibration/region-lab/pilots/service-variability-followup-r1/analysis.mjs',
  'calibration/region-lab/pilots/service-variability-followup-exec-r1/fs-store.mjs',
  'calibration/region-lab/pilots/service-variability-diagnostics-r1/uncertainty.mjs',
  'calibration/region-lab/pilots/service-variability-diagnostics-r1/retention.mjs',
];

const seen = new Set();
const pinnedFiles = PIN_PATHS.map(rel => {
  check(!seen.has(rel), `DUPLICATE_PIN_PATH:${rel}`);
  seen.add(rel);
  const full = path.resolve(ROOT, rel);
  check(fs.existsSync(full), `PIN_FILE_MISSING:${rel}`);
  return { path: rel, sha256: sha256File(full) };
});

const packet = canonical({
  format: 'RL_SV_CONFIRMATORY_EXEC_PACKET_R1',
  version: CONFIRMATORY_VERSION,
  packetId: 'rl-sv-confirmatory-r1-p14',
  packetStatus: 'READY_FOR_INDEPENDENT_REVIEW_INACTIVE',
  liveOsEnforcement: STAGE4_QUALIFICATION_PINS.requiredLiveOsStatus,
  liveProducerCompatibility: STAGE4_QUALIFICATION_PINS.requiredLiveProducerStatus,
  supersedesBlockedPacket: {
    packetId: 'rl-sv-confirmatory-r1-p12',
    packetSha256: 'a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c',
    remainsFrozenAndInactive: true,
  },
  authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT,
  collectionPinContractRequired: COLLECTION_PIN_CONTRACT_VERSION,
  observerModeRequired: 'LIVE_PARENT_OBSERVER',
  createdAt: new Date().toISOString(),
  registered: false,
  designSha256,
  rulesSha256: R2_RULES_SHA256,
  qualifiedV6DllSha256: QUALIFIED_V6_DLL_SHA256,
  qualificationPins: STAGE4_QUALIFICATION_PINS,
  qualifiedNativeArtifacts: {
    v6BrokerExePath: 'C:\\Users\\mubas\\AppData\\Local\\Temp\\sf-s2b-a3-broker-build-38334c91991b683d\\V6WatchdogBroker.exe',
    v6BrokerExeSha256: STAGE4_QUALIFICATION_PINS.qualifiedV6BrokerExeSha256,
    pinHelperExePath: 'C:\\Users\\mubas\\AppData\\Local\\Temp\\sf-s2b-a3-pin-build-cf4b0de78ae878db\\Win32CollectionPinHelper.exe',
    pinHelperExeSha256: STAGE4_QUALIFICATION_PINS.qualifiedPinHelperExeSha256,
    v6DllPath: 'C:\\Users\\mubas\\AppData\\Local\\Temp\\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f\\stressforge-owned-host-v6.dll',
    v6DllSha256: STAGE4_QUALIFICATION_PINS.qualifiedV6DllSha256,
    nodeExePath: 'C:\\Program Files\\nodejs\\node.exe',
    nodeExeSha256: STAGE4_QUALIFICATION_PINS.pinnedNodeSha256,
    powerHelperExePath: path.win32.resolve(ROOT, 'calibration\\region-lab\\native\\timing-r2-win32-power-status-v2.exe'),
    powerHelperExeSha256: STAGE4_QUALIFICATION_PINS.pinnedPowerHelperSha256,
    deployedToNativeDir: false,
  },
  registeredPrimarySeeds: REGISTERED_PRIMARY_SEEDS,
  registeredDiagnosticSeedsCount: REGISTERED_DIAGNOSTIC_SEEDS.length,
  limits: CONFIRMATORY_LIMITS,
  optionCSchemaBounds: OPTION_C_SCHEMA_BOUNDS,
  physicalPlanSummary: {
    totalUnits: physicalPlan.totalUnits,
    fitUnits: physicalPlan.fitUnits.length,
    heldoutUnits: physicalPlan.heldoutUnits.length,
    totalPlannedWorkMs: physicalPlan.totalPlannedWorkMs,
    planHash: physicalPlan.planHash,
  },
  offlinePlanSummary: {
    totalUniqueRecords: offlinePlan.totalUniqueRecords,
    primaryConfirmatoryRecords: offlinePlan.primaryConfirmatoryRecords,
    panel15SeedRecords: offlinePlan.panel15SeedRecords,
    ablationExtraRecords: offlinePlan.ablationExtraRecords,
    logicalBatches: offlinePlan.batches.length,
    planHash: offlinePlan.planHash,
  },
  storageFeasibility,
  workflowEstimate,
  pinnedFiles,
  authorization: {
    authorized: false,
    attemptsAuthorized: 0,
    authorizedPhysicalCaptures: 0,
    authorizedProbes: 0,
    authorizedOfflinePredictions: 0,
    optionCStoragePolicyApproved: true,
    nativeCompilationAuthorized: false,
    nativeLoadingAuthorized: false,
    gateChangesAuthorized: false,
    releasePromotionAuthorized: false,
    productionPromotionAuthorized: false,
    automaticRetry: false,
  },
});

const packetPath = path.join(HERE, 'packet.json');
fs.writeFileSync(packetPath, JSON.stringify(packet, null, 2) + '\n', 'utf8');
const packetSha256 = sha256File(packetPath);

const approvalReceipt = canonical({
  format: 'RL_SV_CONFIRMATORY_APPROVAL_R1',
  packetId: packet.packetId,
  packetSha256,
  packetStatus: packet.packetStatus,
  authorized: false,
  authorizedBatches: [],
  attemptsAuthorized: 0,
  authorizedPhysicalCaptures: 0,
  authorizedProbes: 0,
  authorizedOfflinePredictions: 0,
  optionCStoragePolicyApproved: true,
  automaticRetry: false,
  gateChangesAuthorized: false,
  releasePromotionAuthorized: false,
  productionPromotionAuthorized: false,
  authorizedBy: null,
  authorizedAt: null,
  statement:
    'INACTIVE — Stage 4 P14 binds the live-qualified R1.4 candidate (Stage 2B Attempt #3: Pin Helper 10/10, V6 Broker 25/25; Stage 3: E-Q1..E-Q3 3/3 with 164.60 MiB <= 192 MiB peak job commit). Option C storage policy is approved. Zero batches or attempts are authorized; independent review and separate per-batch owner authorization are required before any execution. Frozen P12 remains untouched and inactive.',
});
fs.writeFileSync(path.join(HERE, 'approval.confirmatory.json'), JSON.stringify(approvalReceipt, null, 2) + '\n', 'utf8');

const TRANSITIONS = [
  ['fit-1', 'fit-2', 'continuation.fit-1-to-fit-2.json'],
  ['fit-2', 'heldout-1', 'continuation.fit-2-to-heldout-1.json'],
  ['heldout-1', 'heldout-2', 'continuation.heldout-1-to-heldout-2.json'],
  ['heldout-2', 'heldout-3', 'continuation.heldout-2-to-heldout-3.json'],
  ['heldout-3', 'offline-1', 'continuation.heldout-3-to-offline.json'],
  ['offline-1', 'offline-2', 'continuation.offline-1-to-offline-2.json'],
];

const templateHashes = [];
for (const [fromBatch, toBatch, filename] of TRANSITIONS) {
  const tmpl = canonical({
    format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1',
    templateOnly: true,
    packetId: packet.packetId,
    packetSha256,
    fromBatch,
    toBatch,
    priorAttemptSha256: null,
    priorTranscriptSha256: null,
    priorFinalizationSha256: null,
    priorObserverAckSha256: null,
    priorContinuationGrantSha256: null,
    priorObservedPostAckMs: null,
    authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT,
    collectionPinContractRequired: COLLECTION_PIN_CONTRACT_VERSION,
    observerModeRequired: 'LIVE_PARENT_OBSERVER',
    authorized: false,
    ownerApproved: false,
    approvedBy: null,
    approvedAt: null,
    approvalStatement: null,
  });
  const full = path.join(HERE, filename);
  fs.writeFileSync(full, JSON.stringify(tmpl, null, 2) + '\n', 'utf8');
  templateHashes.push({ filename, sha256: sha256File(full) });
}

console.log(JSON.stringify({
  packetId: packet.packetId,
  packetStatus: packet.packetStatus,
  packetSha256,
  pinnedFilesCount: pinnedFiles.length,
  approvalSha256: sha256File(path.join(HERE, 'approval.confirmatory.json')),
  continuationTemplates: templateHashes,
  runsDirExists: fs.existsSync(path.join(HERE, 'runs')),
}, null, 2));
