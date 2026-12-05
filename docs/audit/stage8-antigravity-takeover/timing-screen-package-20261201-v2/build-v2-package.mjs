import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { workspace } from '../../../../calibration/region-lab/lib/protocol.mjs';
import { TIMING_SHA, hash, makePlans, packet } from '../../../../calibration/region-lab/lib/timing-r1-core.mjs';
import { timingRuntimeMetadata } from '../../../../calibration/region-lab/lib/timing-r1-native-v3.mjs';
import { readAuthoritativeRunState } from '../../../../calibration/region-lab/lib/timing-r1-campaign-v3.mjs';
import { TIMING_SOURCE_ALLOWLIST_V4, timingSourcesV4 } from '../../../../calibration/region-lab/lib/timing-r1-harness-v4.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../../..');
const p = (rel) => path.join(root, rel);
const shaFile = (rel) => crypto.createHash('sha256').update(fs.readFileSync(p(rel))).digest('hex');
const readJson = (rel) => JSON.parse(fs.readFileSync(p(rel), 'utf8'));

const packageFilename = 'timing-r1-v4-final-package-20261201-v2.json';
const packagePath = path.join(__dirname, packageFilename);
assert.equal(fs.existsSync(packagePath), false, `Exclusive v2 package already exists: ${packagePath}`);

const PROPOSED_RUN_ID = 'timing-r1-20261201-screen1';
assert.match(PROPOSED_RUN_ID, /^timing-r1-[a-z0-9-]{1,50}$/);

const spec = packet();
const plans = makePlans();
const finalSourcePins = timingSourcesV4(root);
assert.equal(Object.keys(finalSourcePins).length, TIMING_SOURCE_ALLOWLIST_V4.length);
const runtime = timingRuntimeMetadata();

const currentReceiptPath = 'calibration/region-lab/approval.timing-feasibility-r1.json';
const containmentReceiptPath = 'calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json';
const provenancePath = 'docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/broker-v2-build-provenance.json';
const currentReceipt = readJson(currentReceiptPath);
const containmentReceipt = readJson(containmentReceiptPath);
const provenance = readJson(provenancePath);
const outputRoot = path.join(workspace, 'timing-feasibility-runs');
const ledgerState = readAuthoritativeRunState({ outputRoot, runId: PROPOSED_RUN_ID });

const pkg = {
  format: 'stressforge-timing-r1-v4-final-measurement-package',
  packageVersion: '2026-12-01-checkpoint2-v2',
  date: '2026-12-01',
  repositoryHead: 'f22701d',
  workingTreeState: 'uncommitted_local_stage8_engineering',
  status: 'proposed_for_codex_review_and_separate_owner_approval_not_executable',
  executable: false,
  isApprovalReceipt: false,
  authorizesPhysicalPreflight: false,
  authorizesMeasurement: false,
  attemptsAuthorized: 0,
  proposedRunId: PROPOSED_RUN_ID,
  proposedRunDirectory: `calibration/region-lab/timing-feasibility-runs/${PROPOSED_RUN_ID}`,
  proposedLedgerPath: 'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r1-attempt-consumed.json',
  supersedesPreservedHistory: {
    checkpoint2V1Package: {
      json: 'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201/timing-r1-v4-final-package-20261201.json',
      jsonSha256: shaFile('docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201/timing-r1-v4-final-package-20261201.json'),
      guide: 'docs/REGION-LAB-TIMING-R1-FINAL-PACKAGE-2026-12-01.md',
      guideSha256: shaFile('docs/REGION-LAB-TIMING-R1-FINAL-PACKAGE-2026-12-01.md'),
      audit: 'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201/package-verification.json',
      auditSha256: shaFile('docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201/package-verification.json'),
      preservedUnchanged: true,
    },
    codexCheckpoint2Review: {
      report: 'docs/CODEX-STAGE8-CHECKPOINT2-REVIEW-2026-12-01.md',
      reportSha256: shaFile('docs/CODEX-STAGE8-CHECKPOINT2-REVIEW-2026-12-01.md'),
      evidence: 'docs/audit/region-lab-calibration-2026-11-28/checkpoint2-codex-review-20261201/review-evidence.json',
      evidenceSha256: shaFile('docs/audit/region-lab-calibration-2026-11-28/checkpoint2-codex-review-20261201/review-evidence.json'),
    },
    historicalProvisionalDraft: {
      guide: 'docs/REGION-LAB-TIMING-R1-MEASUREMENT-DRAFT-2026-12-01.md',
      guideSha256: shaFile('docs/REGION-LAB-TIMING-R1-MEASUREMENT-DRAFT-2026-12-01.md'),
      json: 'docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-measurement-draft-20261201.json',
      jsonSha256: shaFile('docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-measurement-draft-20261201.json'),
      preservedUnchanged: true,
    },
  },
  protocolAndContainmentPins: {
    timingProtocol: {
      file: 'calibration/region-lab/timing-feasibility-r1.proposed.json',
      sha256: shaFile('calibration/region-lab/timing-feasibility-r1.proposed.json'),
      matchesCoreConstant: TIMING_SHA,
    },
    containmentAddendumV4: {
      file: 'calibration/region-lab/timing-feasibility-r1-win32-containment-v4.proposed.json',
      sha256: shaFile('calibration/region-lab/timing-feasibility-r1-win32-containment-v4.proposed.json'),
    },
    containmentV4ApprovalReceipt: {
      file: containmentReceiptPath,
      sha256: shaFile(containmentReceiptPath),
      proposalSha256: containmentReceipt.proposalSha256,
      scope: containmentReceipt.scope ?? 'win32-broker-v2-compilation-freeze-and-isolated-native-tests',
    },
  },
  frozenBrokerAndRuntimeProvenance: {
    brokerSource: {
      file: 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.cs',
      sha256: shaFile('calibration/region-lab/native/timing-r1-win32-job-broker-v2.cs'),
    },
    brokerBinary: {
      file: 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe',
      sha256: shaFile('calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe'),
      bytes: fs.statSync(p('calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe')).size,
      runtimeMode: '--mode=power-query',
    },
    buildProvenance: {
      file: provenancePath,
      sha256: shaFile(provenancePath),
      compilerSha256: provenance.compiler?.sha256 ?? provenance.compilerSha256 ?? null,
      compilerVersion: provenance.compiler?.version ?? provenance.compilerVersion ?? null,
    },
    brokerAdapter: {
      file: 'calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs',
      sha256: shaFile('calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs'),
    },
    nodeRuntimeSnapshot: runtime,
  },
  finalSourcePinCount: Object.keys(finalSourcePins).length,
  finalSourceInventorySha256: hash(finalSourcePins),
  finalSourcePins,
  verificationAndReviewChain: {
    nativeBrokerV2IsolatedTests: {
      audit: 'docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/win32-broker-v2-native-checks.json',
      sha256: shaFile('docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/win32-broker-v2-native-checks.json'),
    },
    positiveBudgetNativeShutdown: {
      audit: 'docs/audit/region-lab-calibration-2026-11-28/positive-budget-native-20261130/verification.json',
      sha256: shaFile('docs/audit/region-lab-calibration-2026-11-28/positive-budget-native-20261130/verification.json'),
      evidence: 'docs/audit/region-lab-calibration-2026-11-28/positive-budget-native-20261130/native-evidence.json',
      evidenceSha256: shaFile('docs/audit/region-lab-calibration-2026-11-28/positive-budget-native-20261130/native-evidence.json'),
    },
    checkpoint1R1FixAudit: {
      audit: 'docs/audit/stage8-antigravity-takeover/v4-integration-r1-fix-20261201/verification-v2.json',
      sha256: shaFile('docs/audit/stage8-antigravity-takeover/v4-integration-r1-fix-20261201/verification-v2.json'),
      syntheticTestsPassed: 107,
      deliberateFaultsCaught: 9,
    },
    codexCheckpoint1AcceptanceReview: {
      report: 'docs/CODEX-STAGE8-CHECKPOINT1-REVIEW-2026-12-01.md',
      sha256: shaFile('docs/CODEX-STAGE8-CHECKPOINT1-REVIEW-2026-12-01.md'),
      audit: 'docs/audit/region-lab-calibration-2026-11-28/checkpoint1-codex-review-20261201/review.json',
      auditSha256: shaFile('docs/audit/region-lab-calibration-2026-11-28/checkpoint1-codex-review-20261201/review.json'),
      verdict: 'ACCEPTED_NARROW_R1_SYNTHETIC_CORRECTION_ONLY',
    },
  },
  integratedMethodSummary: {
    processTopology: 'Exactly one parent-owned frozen Win32 Job Object broker (timing-r1-win32-job-broker-v2.exe --mode=power-query) per preflight or cell; zero worker-owned brokers.',
    workerTransport: 'Resource worker (timing-r1-resource-worker-v4.mjs) requests fixed POWER_COMMAND queries via real MessageChannel -> parent TimingBrokerSessionV4; echo worker unchanged.',
    containmentAndIdentity: 'Two-phase CREATE_SUSPENDED launch -> parent onPreResume registration -> explicit resume; identity-bound rollback unregistration matching existing & registered containerId/pid/identityToken + verified exit proof; pre-launch worker duplicate coordinator scope rejection.',
    preNativePackageBindingGuard: 'physicalPreflightV4 and runTimingCampaignV4 invoke verifyApprovedTimingPackageForHarnessV4 (calibration/region-lab/lib/timing-r1-package-binding-v4.mjs) BEFORE TimingBrokerSessionV4 construction or broker.start(): verifies activation receipt schema, exact package file SHA-256, complete 44-file live source inventory, frozen broker/provenance pins, all 9 plans, unchanged limits/analysis, exact approvedRunId, and pre-start ledger/run-directory absence (per-cell preflight permits only this exact runId ledger once registration.json is written).',
    powerGatePolicy: 'Unchanged timing-feasibility-r1 commonMonitoring.power & resourceGate policy: battery (acPower===false) fails immediately; AC loss after previously readable AC (preflightPower===true && acPower!==true) fails immediately; initially unknown power (acPower===null) is permitted and marked powerUnverified:true.',
    protocolThresholdsUnchanged: true,
    disclosedNonBlockingP3Notes: [
      'ResourceBrokerProxyV4.terminateContainer/verifyContainerExited filter NaN deadline inputs to null (normal GuardedHostSamplerV3 callers pass finite numbers or null).',
      'coordinator.closePorts() remains a no-op because TimingBrokerSessionV4 stores worker ports in session.ports and closes them in session.close().',
    ],
  },
  unchangedSchedule: {
    seed: spec.workload.seed,
    warmupMs: spec.workload.warmupMs,
    observationMs: spec.workload.observationMs,
    drainMs: spec.workload.drainMs,
    cooldownMs: spec.workload.cooldownMs,
    scheduledTotalMs:
      plans.length * (spec.workload.warmupMs + spec.workload.observationMs + spec.workload.drainMs) +
      (plans.length - 1) * spec.workload.cooldownMs,
    plans: plans.map((pl) => ({
      position: pl.cell.position,
      cellId: pl.cell.cellId,
      mode: pl.cell.mode,
      rps: pl.cell.rps,
      seed: pl.cell.seed,
      planSha256: pl.sha256,
      scheduledRoots: pl.roots.length,
    })),
  },
  unchangedLimits: spec.limits,
  unchangedAnalysis: spec.analysis,
  activationReceiptSchema: {
    description: 'Exact schema required by verifyApprovedTimingPackageV4 BEFORE any physical broker startup (only populated after explicit separate Owner measurement approval; current on-disk receipt remains deferred).',
    requiredFields: {
      proposalSha256: TIMING_SHA,
      engineering: true,
      measurementExecution: 'explicitly_authorized',
      attemptsAuthorized: 1,
      attemptConsumed: false,
      packageFile: `docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/${packageFilename}`,
      packageSha256: '<exact 64-hex SHA-256 of timing-r1-v4-final-package-20261201-v2.json>',
      finalSourceInventorySha256: hash(finalSourcePins),
      approvedRunId: PROPOSED_RUN_ID,
      containmentProposalSha256: containmentReceipt.proposalSha256,
    },
  },
  attemptAndReceiptContract: {
    currentReceiptFile: currentReceiptPath,
    currentReceiptSha256: shaFile(currentReceiptPath),
    currentReceipt,
    authoritativeLedgerState: ledgerState,
    requiredActivationSequenceAfterSeparateOwnerApproval: [
      '1. Codex completes Checkpoint 2 review of this v2 package and pre-native binding guard with zero blocking findings.',
      '2. Owner explicitly authorizes physical host preflight and exactly ONE 9-cell timing-feasibility-r1 campaign pinned to this exact v2 package SHA-256, 44-file source inventory SHA-256, and run ID timing-r1-20261201-screen1.',
      '3. Archive deferred calibration/region-lab/approval.timing-feasibility-r1.json (c43189f5...) before writing the owner-authorized activation receipt matching activationReceiptSchema.',
      '4. Run standalone preflight: node --max-old-space-size=192 calibration/region-lab/timing-feasibility-v4.mjs --preflight (enforces pre-native package/source/ledger binding before broker.start; stop if unchanged gates fail; 0 attempts consumed on preflight failure).',
      `5. If preflight passes, execute once: node --max-old-space-size=192 calibration/region-lab/timing-feasibility-v4.mjs --measure ${PROPOSED_RUN_ID} (enforces exact package/source/runId/ledger binding before broker.start; consumes single attempt via exclusive ledger after preflight + registration).`,
      `6. Verify saved artifact byte hashes: node --max-old-space-size=192 calibration/region-lab/timing-feasibility-v4.mjs --verify calibration/region-lab/timing-feasibility-runs/${PROPOSED_RUN_ID}.`,
      '7. Preserve all executed, failed, partial, and unexecuted cells verbatim; return Checkpoint 3 results to Codex for review without resetting the ledger or retrying automatically.',
    ],
    noAutomaticRetries: true,
    noLedgerResetOrReuse: true,
    preserveAllFailedAndPartialEvidence: true,
  },
  stopConditions: [
    'Codex Checkpoint 2 review not accepted or any blocking finding unresolved',
    'Missing explicit separate owner authorization for physical timing preflight and one 9-cell screen',
    'Any missing/mismatched receipt activation binding, package SHA-256, source pin/inventory SHA-256, broker/protocol/plan/limits pin, or run ID',
    'Existing, unreadable, or conflicting authoritative attempt ledger or existing run directory',
    'Preflight or per-cell resource/power gate failure (<2048 MiB pre-cell, <1536 MiB during, <4 CPUs, battery, AC loss after readable AC, or incomplete preflight cleanup)',
    'Operational, identity, clock, bounds, watchdog, cleanup, or single-root >50 ms dispatch lateness failure per unchanged timing-feasibility-r1 protocol',
  ],
  remainingUnverified: [
    'Integrated physical resource-worker, MessageChannel, and frozen Win32 broker execution during a live cell',
    'Current host physical RAM, CPU, and AC power eligibility',
    'Physical dispatch timing precision (<=5 ms p99 full & observation, <=50 ms max) on this host',
    'Corrected PostgreSQL diagnostic, model corrections, and Stage 8 final acceptance (latest full reported accuracy remains 29 passed, 9 failed, 4 inconclusive of 42)',
  ],
  physicalExecutionPerformed: false,
  stage8Complete: false,
};

fs.writeFileSync(packagePath, `${JSON.stringify(pkg, null, 2)}\n`, { flag: 'wx' });
const savedSha = shaFile(`docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/${packageFilename}`);
console.log(
  JSON.stringify(
    {
      packageFile: `docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/${packageFilename}`,
      packageSha256: savedSha,
      finalSourcePinCount: pkg.finalSourcePinCount,
      finalSourceInventorySha256: pkg.finalSourceInventorySha256,
      proposedRunId: pkg.proposedRunId,
    },
    null,
    2,
  ),
);
