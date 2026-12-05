import assert from 'node:assert/strict';
import cp from 'node:child_process';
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

const packageFilename = 'timing-r1-v4-final-package-20261201.json';
const packagePath = path.join(__dirname, packageFilename);
const verificationFilename = process.argv[2] || 'package-verification.json';
const verificationPath = path.join(__dirname, verificationFilename);

assert.equal(fs.existsSync(packagePath), false, `Exclusive package file already exists: ${packagePath}`);
assert.equal(fs.existsSync(verificationPath), false, `Exclusive verification file already exists: ${verificationPath}`);

const PROPOSED_RUN_ID = 'timing-r1-20261201-screen1';
assert.match(PROPOSED_RUN_ID, /^timing-r1-[a-z0-9-]{1,50}$/);

const spec = packet();
const plans = makePlans();
const finalSourcePins = timingSourcesV4(root);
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
  packageVersion: '2026-12-01-checkpoint2',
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
  supersedesHistoricalDraft: {
    guide: 'docs/REGION-LAB-TIMING-R1-MEASUREMENT-DRAFT-2026-12-01.md',
    guideSha256: shaFile('docs/REGION-LAB-TIMING-R1-MEASUREMENT-DRAFT-2026-12-01.md'),
    json: 'docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-measurement-draft-20261201.json',
    jsonSha256: shaFile('docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-measurement-draft-20261201.json'),
    historicalDraftPreservedUnchanged: true,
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
      scope: 'OS containment and frozen binary verification only (18 synthetic + 8 isolated native + 7 faults)',
    },
    positiveBudgetNativeShutdown: {
      audit: 'docs/audit/region-lab-calibration-2026-11-28/positive-budget-native-20261130/verification.json',
      sha256: shaFile('docs/audit/region-lab-calibration-2026-11-28/positive-budget-native-20261130/verification.json'),
      evidence: 'docs/audit/region-lab-calibration-2026-11-28/positive-budget-native-20261130/native-evidence.json',
      evidenceSha256: shaFile('docs/audit/region-lab-calibration-2026-11-28/positive-budget-native-20261130/native-evidence.json'),
    },
    antigravityV4IndependentReview: {
      report: 'docs/ANTIGRAVITY-V4-INTEGRATION-INDEPENDENT-REVIEW.md',
      sha256: shaFile('docs/ANTIGRAVITY-V4-INTEGRATION-INDEPENDENT-REVIEW.md'),
      evidence: 'docs/audit/antigravity-v4-integration-independent-review-20261201/review-evidence.json',
      evidenceSha256: shaFile('docs/audit/antigravity-v4-integration-independent-review-20261201/review-evidence.json'),
    },
    codexV4CorrectionPass: {
      audit: 'docs/audit/region-lab-calibration-2026-11-28/v4-integration-correction-20261201/verification-v3.json',
      sha256: shaFile('docs/audit/region-lab-calibration-2026-11-28/v4-integration-correction-20261201/verification-v3.json'),
    },
    antigravityV4CorrectionReReview: {
      report: 'docs/ANTIGRAVITY-V4-CORRECTION-REREVIEW.md',
      sha256: shaFile('docs/ANTIGRAVITY-V4-CORRECTION-REREVIEW.md'),
      evidence: 'docs/audit/antigravity-v4-correction-rereview-20261201/rereview-evidence.json',
      evidenceSha256: shaFile('docs/audit/antigravity-v4-correction-rereview-20261201/rereview-evidence.json'),
    },
    checkpoint1R1FixAudit: {
      handoff: 'docs/audit/stage8-antigravity-takeover/v4-integration-r1-fix-20261201/HANDOFF.md',
      handoffSha256: shaFile('docs/audit/stage8-antigravity-takeover/v4-integration-r1-fix-20261201/HANDOFF.md'),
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
    workerTransport: 'Resource worker (timing-r1-resource-worker-v4.mjs) requests fixed POWER_COMMAND queries via real MessageChannel -> parent TimingBrokerSessionV4; echo worker (timing-r1-echo-worker-v3.mjs) unchanged.',
    containmentAndIdentity: 'Two-phase CREATE_SUSPENDED launch -> parent onPreResume registration -> explicit resume; identity-bound rollback unregistration matching existing & registered containerId/pid/identityToken + verified exit proof; pre-launch worker duplicate coordinator scope rejection.',
    deadlineAndCleanupAccounting: 'Per-query conservative deadline capping (boundedResourceDeadlineV4) separated from immutable single cell cleanup cutoff (5000 ms); broker exit verified inside the same 5000 ms window; lock refusal still closes/terminates workers & parent sampler while marking cell invalid; outputBudgetExceeded invalidates host samples.',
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
  attemptAndReceiptContract: {
    currentReceiptFile: currentReceiptPath,
    currentReceiptSha256: shaFile(currentReceiptPath),
    currentReceipt,
    authoritativeLedgerState: ledgerState,
    requiredActivationSequenceAfterSeparateOwnerApproval: [
      '1. Codex completes Checkpoint 2 review of this package and finds zero blocking discrepancies.',
      '2. Owner explicitly authorizes physical host preflight and exactly ONE nine-cell timing-feasibility-r1 campaign pinned to this exact package SHA-256 and 39-file source inventory.',
      '3. Archive the current deferred approval.timing-feasibility-r1.json (c43189f5...) before writing the owner-authorized receipt with measurementExecution="explicitly_authorized", attemptsAuthorized=1, attemptConsumed=false, and exact package/source inventory SHA-256 references.',
      '4. Run standalone preflight: node --max-old-space-size=192 calibration/region-lab/timing-feasibility-v4.mjs --preflight (stop immediately if unchanged >=2048 MiB RAM / >=4 CPUs / AC power / cleanup gates fail; preflight failure consumes 0 attempts).',
      `5. If preflight passes, execute once: node --max-old-space-size=192 calibration/region-lab/timing-feasibility-v4.mjs --measure ${PROPOSED_RUN_ID} (attempt is consumed via exclusive ledger after preflight + registration, before cell 1).`,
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
    'Any source/binary/proposal/plan/provenance hash drift across the 39 pinned files or 9 deterministic plans',
    'Existing, unreadable, or conflicting authoritative attempt ledger or existing run directory',
    'Preflight or per-cell resource/power gate failure (<2048 MiB pre-cell, <1536 MiB during, <4 CPUs, battery/AC loss, or incomplete preflight cleanup)',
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
const savedPkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
const savedPackageSha256 = shaFile(`docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201/${packageFilename}`);

function validateTimingScreenPackage(candidate) {
  assert.equal(candidate.format, 'stressforge-timing-r1-v4-final-measurement-package');
  assert.equal(candidate.executable, false, 'package must remain non-executable');
  assert.equal(candidate.isApprovalReceipt, false, 'package is not an approval receipt');
  assert.equal(candidate.authorizesPhysicalPreflight, false, 'package cannot self-authorize preflight');
  assert.equal(candidate.authorizesMeasurement, false, 'package cannot self-authorize measurement');
  assert.equal(candidate.attemptsAuthorized, 0, 'package must carry 0 authorized attempts');
  assert.equal(candidate.physicalExecutionPerformed, false, 'no physical execution performed');
  assert.equal(candidate.stage8Complete, false, 'stage8 must remain incomplete');

  // Protocol & broker binary pins
  assert.equal(candidate.protocolAndContainmentPins.timingProtocol.sha256, TIMING_SHA);
  assert.equal(
    candidate.protocolAndContainmentPins.containmentAddendumV4.sha256,
    '4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3',
  );
  assert.equal(
    candidate.frozenBrokerAndRuntimeProvenance.brokerBinary.sha256,
    '3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f',
  );

  // Exact 39 source pins matching live timingSourcesV4()
  assert.equal(candidate.finalSourcePinCount, TIMING_SOURCE_ALLOWLIST_V4.length);
  assert.equal(Object.keys(candidate.finalSourcePins).length, TIMING_SOURCE_ALLOWLIST_V4.length);
  assert.deepEqual(candidate.finalSourcePins, finalSourcePins);
  assert.equal(candidate.finalSourceInventorySha256, hash(finalSourcePins));

  // Unchanged 9 deterministic plans, limits, and analysis
  assert.equal(candidate.unchangedSchedule.scheduledTotalMs, 151000);
  assert.equal(candidate.unchangedSchedule.plans.length, 9);
  for (let i = 0; i < plans.length; i++) {
    assert.equal(candidate.unchangedSchedule.plans[i].cellId, plans[i].cell.cellId);
    assert.equal(candidate.unchangedSchedule.plans[i].planSha256, plans[i].sha256);
    assert.equal(candidate.unchangedSchedule.plans[i].scheduledRoots, plans[i].roots.length);
  }
  assert.deepEqual(candidate.unchangedLimits, spec.limits);
  assert.deepEqual(candidate.unchangedAnalysis, spec.analysis);

  // Deferred receipt & unconsumed authoritative ledger
  assert.equal(
    candidate.attemptAndReceiptContract.currentReceipt.measurementExecution,
    'deferred_pending_separate_authorization',
  );
  assert.equal(candidate.attemptAndReceiptContract.currentReceipt.attemptsAuthorized, 0);
  assert.equal(candidate.attemptAndReceiptContract.currentReceipt.attemptConsumed, false);
  assert.equal(candidate.attemptAndReceiptContract.authoritativeLedgerState.ledgerExists, false);
  assert.equal(candidate.attemptAndReceiptContract.authoritativeLedgerState.attemptConsumed, false);
  assert.equal(candidate.attemptAndReceiptContract.authoritativeLedgerState.runDirectory, null);
}

// 1. Validate freshly generated package
validateTimingScreenPackage(savedPkg);

// 2. Deliberate faulty-package mutation checks (6 in-memory AssertionError faults)
const faultSpecs = [
  {
    name: 'self-authorizing package (executable/authorizesMeasurement/attemptsAuthorized)',
    mutate: (c) => {
      c.executable = true;
      c.authorizesMeasurement = true;
      c.attemptsAuthorized = 1;
    },
  },
  {
    name: 'tampered source pin hash in 39-file inventory',
    mutate: (c) => {
      c.finalSourcePins['calibration/region-lab/lib/timing-r1-integration-v4.mjs'] = '0'.repeat(64);
    },
  },
  {
    name: 'missing file in 39-file source inventory',
    mutate: (c) => {
      delete c.finalSourcePins['calibration/region-lab/test/timing-r1-integration-v4-r1-fix.test.mjs'];
    },
  },
  {
    name: 'relaxed timing/memory threshold (maxSendLatenessP99Ms=6, minFreeMemoryMiB=1024)',
    mutate: (c) => {
      c.unchangedLimits.maxSendLatenessP99Ms = 6;
      c.unchangedLimits.minFreeMemoryMiB = 1024;
    },
  },
  {
    name: 'tampered frozen broker binary hash',
    mutate: (c) => {
      c.frozenBrokerAndRuntimeProvenance.brokerBinary.sha256 = 'f'.repeat(64);
    },
  },
  {
    name: 'premature stage8Complete or physicalExecutionPerformed claim',
    mutate: (c) => {
      c.stage8Complete = true;
      c.physicalExecutionPerformed = true;
    },
  },
];

const faults = [];
for (const f of faultSpecs) {
  const clone = structuredClone(savedPkg);
  f.mutate(clone);
  let caught = false;
  let errorName = null;
  let errorMessage = null;
  try {
    validateTimingScreenPackage(clone);
  } catch (error) {
    caught = error?.name === 'AssertionError' || error?.code === 'ERR_ASSERTION';
    errorName = error?.name ?? null;
    errorMessage = error?.message ?? null;
  }
  assert.equal(caught, true, `Fault escaped: ${f.name}`);
  faults.push({ name: f.name, caught, errorName, errorMessage });
}

// 3. Verify live CLI refuses --preflight and --measure on current deferred receipt (zero native activity/consumption)
const runCli = (args) => {
  const r = cp.spawnSync(
    process.execPath,
    ['--max-old-space-size=192', 'calibration/region-lab/timing-feasibility-v4.mjs', ...args],
    { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 15000 },
  );
  return { status: r.status, stdout: r.stdout.trim(), stderr: r.stderr.trim() };
};

const cliPreflight = runCli(['--preflight']);
const cliPreflightParsed = JSON.parse(cliPreflight.stdout);
assert.equal(cliPreflight.status, 2);
assert.match(cliPreflightParsed.error, /PHYSICAL_NOT_AUTHORIZED/);
assert.equal(cliPreflightParsed.allowed, false);
assert.equal(cliPreflightParsed.ledgerExists, false);
assert.equal(cliPreflightParsed.attemptConsumed, false);

const cliMeasure = runCli(['--measure', PROPOSED_RUN_ID]);
const cliMeasureParsed = JSON.parse(cliMeasure.stdout);
assert.equal(cliMeasure.status, 2);
assert.match(cliMeasureParsed.error, /PHYSICAL_NOT_AUTHORIZED/);
assert.equal(cliMeasureParsed.allowed, false);
assert.equal(cliMeasureParsed.ledgerExists, false);
assert.equal(cliMeasureParsed.attemptConsumed, false);
assert.equal(cliMeasureParsed.runDirectory, null);

// 4. Verify all 64 prior frozen preservation hashes + Checkpoint 1 audit + historical draft + deferred receipt unchanged
const priorBaseline = readJson(
  'docs/audit/region-lab-calibration-2026-11-28/v4-integration-correction-20261201/baseline.json',
);
for (const [f, expected] of Object.entries(priorBaseline.preservation)) {
  assert.equal(shaFile(f), expected, `Prior preservation hash drifted: ${f}`);
}
assert.equal(
  shaFile('docs/audit/stage8-antigravity-takeover/v4-integration-r1-fix-20261201/verification-v2.json'),
  'f04751aff0dee2919e81b8b768da0290143952e5e221e9e862ed1344eb536468',
);
assert.equal(
  shaFile('docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-measurement-draft-20261201.json'),
  '020c8430d6af2fa58d2e10de8e46e9d2654e4c372f17627a2c4d0f0ee582b298',
);
assert.equal(
  shaFile(currentReceiptPath),
  'c43189f532c8d8d50891c1f12052f392989befbf7faca1800985f5f80e64d635',
);

// Confirm ledger and run directory still absent after CLI checks
const postLedgerState = readAuthoritativeRunState({ outputRoot, runId: PROPOSED_RUN_ID });
assert.equal(postLedgerState.ledgerExists, false);
assert.equal(postLedgerState.attemptConsumed, false);
assert.equal(postLedgerState.runDirectory, null);

// 5. Syntax check on this script itself
const syntax = cp.spawnSync(
  process.execPath,
  ['--check', 'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201/build-and-verify-package.mjs'],
  { cwd: root, encoding: 'utf8', windowsHide: true },
);
assert.equal(syntax.status, 0, syntax.stderr);

const verification = {
  date: '2026-12-01',
  kind: 'timing-r1-v4-final-package-verification',
  status: 'passed',
  packageFile: `docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201/${packageFilename}`,
  packageSha256: savedPackageSha256,
  finalSourcePinCount: Object.keys(finalSourcePins).length,
  finalSourceInventorySha256: hash(finalSourcePins),
  planCount: plans.length,
  priorFrozenHashesVerified: Object.keys(priorBaseline.preservation).length,
  faultsCaught: faults.filter((f) => f.caught).length,
  faultsTotal: faults.length,
  faults,
  cliFailClosedChecks: {
    preflight: { status: cliPreflight.status, parsed: cliPreflightParsed },
    measure: { status: cliMeasure.status, parsed: cliMeasureParsed },
  },
  postCheckLedgerState: postLedgerState,
  scriptSha256: shaFile('docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201/build-and-verify-package.mjs'),
  nativeWorkloadsExecuted: false,
  physicalPreflightExecuted: false,
  physicalTimingScreenExecuted: false,
  stage8Complete: false,
};

fs.writeFileSync(verificationPath, `${JSON.stringify(verification, null, 2)}\n`, { flag: 'wx' });
console.log(
  JSON.stringify(
    {
      status: verification.status,
      packageSha256: verification.packageSha256,
      finalSourcePinCount: verification.finalSourcePinCount,
      finalSourceInventorySha256: verification.finalSourceInventorySha256,
      faultsCaught: verification.faultsCaught,
      faultsTotal: verification.faultsTotal,
      priorFrozenHashesVerified: verification.priorFrozenHashesVerified,
      cliPreflightStatus: cliPreflight.status,
      cliMeasureStatus: cliMeasure.status,
      postLedgerExists: postLedgerState.ledgerExists,
    },
    null,
    2,
  ),
);
