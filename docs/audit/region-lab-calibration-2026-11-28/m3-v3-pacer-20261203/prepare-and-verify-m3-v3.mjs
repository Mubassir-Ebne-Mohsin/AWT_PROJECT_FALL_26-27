/**
 * Source-only preparation, assertion-mutation verification, and offline binding check for M3 V3.
 * ZERO C# compilation, ZERO native execution, ZERO live receipt/ledger activation.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { authorizationR2, hashR2, makePlansR2, packetR2, TIMING_R2_SHA } from '../../../../calibration/region-lab/lib/timing-r2-core.mjs';
import { PINNED_CSC_SHA256 } from '../../../../calibration/region-lab/lib/timing-r2-stage-b-runner.mjs';
import {
  PACER_SOURCE_REL,
  PACER_BINARY_REL,
  PACER_BUILD_FLAGS,
  PACER_COMPILER_DEFAULT,
} from '../../../../calibration/region-lab/lib/timing-r2-m3-highres-timer-v3.mjs';
import {
  ROOT,
  M3_V3_NAMESPACE,
  FROZEN_M3_BINARIES,
  M3_PROVENANCE,
  PRESERVED_V2_ARTIFACTS,
  m3V3ExpectedInventory,
  validateM3ProposalV3,
  verifyM3EngineeringV3,
  prepareM3PhysicalBindingV3,
} from '../../../../calibration/region-lab/lib/timing-r2-m3-binding-v3.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const fileHash = (p) => hashR2(fs.readFileSync(p));
const RUN_ID = 'timing-r2-m3-20261203-v3-pacer-screen1';

const ENG_REL = 'calibration/region-lab/timing-r2-m3-engineering.v3.proposed.json';
const PKG_REL = M3_V3_NAMESPACE.packet;

// 1. Compute exact V3 inventory & write non-executable V3 engineering manifest + physical packet
const pins = m3V3ExpectedInventory(ROOT);
const inventorySha256 = hashR2(pins);

const engineering = {
  format: 'stressforge-r2-m3-engineering-v3',
  createdAtUtc: new Date().toISOString(),
  nativeExecutionAuthorized: false,
  attemptsAuthorized: 0,
  noGlobalTimerMutation: true,
  proposalSha256: TIMING_R2_SHA,
  pacerSourceFile: PACER_SOURCE_REL,
  pacerSourceSha256: pins[PACER_SOURCE_REL],
  sourceCount: Object.keys(pins).length,
  sourcePins: pins,
  sourceInventorySha256: inventorySha256,
};
fs.writeFileSync(path.join(ROOT, ENG_REL), JSON.stringify(engineering, null, 2) + '\n');
const engSha = fileHash(path.join(ROOT, ENG_REL));

const pkg = {
  format: 'stressforge-timing-r2-m3-measurement-v3',
  createdAtUtc: new Date().toISOString(),
  executable: false,
  nativeExecutionAuthorized: false,
  attemptsAuthorized: 0,
  noGlobalTimerMutation: true,
  automaticRetry: false,
  runId: RUN_ID,
  proposalSha256: TIMING_R2_SHA,
  limits: packetR2().limits,
  plans: makePlansR2(),
  namespace: M3_V3_NAMESPACE,
  frozenBinaries: FROZEN_M3_BINARIES,
  frozenProvenance: M3_PROVENANCE,
  preservedV2Artifacts: PRESERVED_V2_ARTIFACTS,
  pacerBuildSpec: {
    compilerExecutable: PACER_COMPILER_DEFAULT,
    compilerSha256: PINNED_CSC_SHA256,
    sourceFile: PACER_SOURCE_REL,
    sourceSha256: pins[PACER_SOURCE_REL],
    outputBinary: PACER_BINARY_REL,
    flags: [...PACER_BUILD_FLAGS],
    oneBuildAndFreeze: true,
    noGlobalTimerMutation: true,
  },
  runtime: {
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    nodeExecutableSha256: fileHash(process.execPath),
    osRelease: os.release(),
  },
  sourceCount: Object.keys(pins).length,
  sourcePins: pins,
  inventorySha256,
};
fs.writeFileSync(path.join(ROOT, PKG_REL), JSON.stringify(pkg, null, 2) + '\n');
const pkgSha = fileHash(path.join(ROOT, PKG_REL));

// Write inactive activation plan draft (NOT active, NOT authorized)
const activationPlan = {
  format: 'stressforge-timing-r2-m3-v3-activation-plan-draft',
  active: false,
  ownerAuthorized: false,
  note: 'NOT ACTIVE. Do NOT copy to live receipt/registration until independent review ACCEPTS and owner explicitly authorizes.',
  packageFile: PKG_REL,
  packageSha256: pkgSha,
  engineeringManifestFile: ENG_REL,
  engineeringManifestSha256: engSha,
  inventorySha256,
  sourceCount: Object.keys(pins).length,
  approvedRunId: RUN_ID,
  prospectiveRegistrationBody: {
    format: 'stressforge-timing-r2-m3-registration-v3',
    state: 'independently-reviewed',
    stageCAuthorized: true,
    attemptsAuthorized: 1,
    packageSha256: pkgSha,
    approvedRunId: RUN_ID,
    sourceInventorySha256: inventorySha256,
  },
  prospectiveReceiptBody: {
    format: 'stressforge-timing-feasibility-r2-approval-v1',
    proposalSha256: TIMING_R2_SHA,
    measurementExecution: 'explicitly_authorized',
    attemptConsumed: false,
    stageAEngineeringAuthorized: true,
    stageBCompilationAndNativeAuthorized: true,
    stageCPhysicalMeasurementAuthorized: true,
    attemptsAuthorized: 1,
    automaticRetry: false,
    m3Integration: true,
    m3HighResPacerV3: true,
    pacerBuildAuthorized: true,
    noGlobalTimerMutation: true,
    packageSha256: pkgSha,
    approvedRunId: RUN_ID,
    finalSourceInventorySha256: inventorySha256,
    powerHelperV2Sha256: Object.values(FROZEN_M3_BINARIES)[0],
    brokerV5Sha256: Object.values(FROZEN_M3_BINARIES)[1],
    pacerSourceSha256: pins[PACER_SOURCE_REL],
    compilerSha256: PINNED_CSC_SHA256,
  },
};
// Verify the prospective receipt body satisfies Stage C authorizationR2 before writing the inactive draft.
authorizationR2(activationPlan.prospectiveReceiptBody, { stage: 'stageC' });
const planPath = path.join(HERE, 'activation-plan.NOT-ACTIVE.json');
fs.writeFileSync(planPath, JSON.stringify(activationPlan, null, 2) + '\n');
const planSha = fileHash(planPath);

// 2. Targeted assertion/code mutations (exact byte restore after every single mutation)
const runTestPattern = (pattern) => {
  const r = spawnSync(
    process.execPath,
    ['--test', '--test-name-pattern', pattern, 'calibration/region-lab/test/timing-r2-m3-v3.test.mjs'],
    { cwd: ROOT, encoding: 'utf8', timeout: 30000 },
  );
  return { exitCode: r.status, stdout: (r.stdout ?? '').slice(-400), stderr: (r.stderr ?? '').slice(-400) };
};

const mutations = [
  {
    id: 'M3V3-M1',
    file: 'calibration/region-lab/lib/timing-r2-m3-highres-timer-v3.mjs',
    find: '/\\btimeBeginPeriod\\b/,',
    replace: '/\\btimeBeginPeriod_MUTATED\\b/,',
    testPattern: 'M3V3-01',
    description: 'Disable timeBeginPeriod ban in C# static safety audit',
  },
  {
    id: 'M3V3-M2',
    file: 'calibration/region-lab/lib/timing-r2-m3-highres-timer-v3.mjs',
    find: "ensure(subsystem === 2, 'M3_PACER_PE_NOT_WINEXE_GUI');",
    replace: "ensure(subsystem === 2 || subsystem === 3, 'M3_PACER_PE_NOT_WINEXE_GUI');",
    testPattern: 'M3V3-02',
    description: 'Allow CUI subsystem 3 in PE winexe check',
  },
  {
    id: 'M3V3-M3',
    file: 'calibration/region-lab/lib/timing-r2-m3-highres-timer-v3.mjs',
    find: "ensure(!fs.existsSync(binaryFull), 'M3_PACER_BINARY_ALREADY_EXISTS');",
    replace: "ensure(true, 'M3_PACER_BINARY_ALREADY_EXISTS');",
    testPattern: 'M3V3-03',
    description: 'Disable one-build-and-freeze overwrite guard',
  },
  {
    id: 'M3V3-M4',
    file: 'calibration/region-lab/lib/timing-r2-m3-highres-timer-v3.mjs',
    find: "throw new Error('M3_PACER_UNAVAILABLE');",
    replace: 'return { __highResTimerId: 0 };',
    testPattern: 'M3V3-04',
    description: 'Swallow unavailable pacer instead of failing closed',
  },
  {
    id: 'M3V3-M5',
    file: 'calibration/region-lab/lib/timing-r2-m3-highres-timer-v3.mjs',
    find: 'const unchanged = unchangedFlag === 1 && before === after && before === this.beforeCurRes100ns;',
    replace: 'const unchanged = true;',
    testPattern: 'M3V3-05',
    description: 'Ignore global timer resolution drift in DONE handler',
  },
  {
    id: 'M3V3-M6',
    file: 'calibration/region-lab/lib/timing-r2-m3-cleanup-proof-v3.mjs',
    find: "if (p.exited !== true || p.exitCode !== 0 || p.signal !== null) fail('pacer did not exit cleanly');",
    replace: "if (p.exited !== true) fail('pacer did not exit cleanly');",
    testPattern: 'M3V3-07',
    description: 'Ignore non-zero pacer exitCode in cleanup proof V3',
  },
  {
    id: 'M3V3-M7',
    file: 'calibration/region-lab/lib/timing-r2-m3-cleanup-proof-v3.mjs',
    find: 'p.globalTimerResUnchanged !== true',
    replace: 'false',
    testPattern: 'M3V3-07',
    description: 'Ignore globalTimerResUnchanged in cleanup proof V3',
  },
  {
    id: 'M3V3-M8',
    file: 'calibration/region-lab/lib/timing-r2-m3-cleanup-proof-v3.mjs',
    find: "if (!finite(cutoff) || !finite(p.cutoffEpoch) || Math.abs(p.cutoffEpoch - cutoff) > EPS) {",
    replace: 'if (false) {',
    testPattern: 'M3V3-07',
    description: 'Ignore pacer cutoffEpoch mismatch in cleanup proof V3',
  },
  {
    id: 'M3V3-M9',
    file: 'calibration/region-lab/lib/timing-r2-m3-cleanup-proof-v3.mjs',
    find: "if (p.helperActiveRemaining !== 0) fail('pacer helper active timers remain');",
    replace: "if (false) fail('pacer helper active timers remain');",
    testPattern: 'M3V3-07',
    description: 'Ignore remaining helper active timers in cleanup proof V3',
  },
  {
    id: 'M3V3-M10',
    file: 'calibration/region-lab/lib/timing-r2-m3-verifier-v3.mjs',
    find: "ensure(hashR2(fs.readFileSync(file)) === h, 'M3_V3_ARTIFACT_HASH');",
    replace: "ensure(true, 'M3_V3_ARTIFACT_HASH');",
    testPattern: 'M3V3-08',
    description: 'Disable manifest artifact hash check in V3 verifier',
  },
];

const mutationResults = [];
for (const m of mutations) {
  const full = path.join(ROOT, m.file);
  const originalBuf = fs.readFileSync(full);
  const originalText = originalBuf.toString('utf8');
  if (!originalText.includes(m.find)) {
    throw new Error('MUTATION_TARGET_NOT_FOUND:' + m.id);
  }
  const mutatedText = originalText.replace(m.find, m.replace);
  let res;
  try {
    fs.writeFileSync(full, mutatedText, 'utf8');
    res = runTestPattern(m.testPattern);
  } finally {
    fs.writeFileSync(full, originalBuf);
  }
  const restoredExactBytes = hashR2(fs.readFileSync(full)) === hashR2(originalBuf);
  mutationResults.push({
    id: m.id,
    file: m.file,
    description: m.description,
    testPattern: m.testPattern,
    caught: res.exitCode !== 0,
    exitCode: res.exitCode,
    restoredExactBytes,
  });
}

// 3. Offline binding, CLI, PS launcher, preservation, and absence verification
const cli = (args, extraNodeArgs = []) => {
  const r = spawnSync(process.execPath, [...extraNodeArgs, 'calibration/region-lab/timing-feasibility-r2-m3-v3.mjs', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  let parsed = null;
  try {
    parsed = JSON.parse((r.stdout ?? '').trim());
  } catch {}
  return { exitCode: r.status, parsed, stderr: (r.stderr ?? '').trim() };
};

const ps = (args) => {
  const r = spawnSync(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'calibration/region-lab/run-authorized-m3-v3.ps1', ...args],
    { cwd: ROOT, encoding: 'utf8', timeout: 30000 },
  );
  let parsed = null;
  try {
    parsed = JSON.parse((r.stdout ?? '').trim());
  } catch {}
  return { exitCode: r.status, parsed, stderr: (r.stderr ?? '').trim() };
};

const posEng = cli(['--verify-engineering', ENG_REL], ['--max-old-space-size=192']);
const posPkg = cli(['--verify-packet', PKG_REL], ['--max-old-space-size=192']);
const posPsEng = ps(['-VerifyEngineering']);
const posPsPkg = ps(['-VerifyPacket']);
const negMeasureNoFlag = cli(['--build-and-measure']);
const negMeasureWithFlag = cli(['--build-and-measure'], ['--max-old-space-size=192']);

const negativeChecks = [];
const expectReject = (name, fn, rx) => {
  let rejected = false;
  let error = null;
  try {
    fn();
  } catch (e) {
    rejected = true;
    error = e.message;
  }
  negativeChecks.push({ name, rejected: rejected && rx.test(String(error)), error });
};

expectReject('executable_true', () => {
  const p = structuredClone(pkg);
  p.executable = true;
  validateM3ProposalV3(p);
}, /M3_V3_PROPOSAL_ONLY/);

expectReject('attempts_nonzero', () => {
  const p = structuredClone(pkg);
  p.attemptsAuthorized = 1;
  validateM3ProposalV3(p);
}, /M3_V3_PROPOSAL_ONLY/);

expectReject('global_timer_mutation_allowed', () => {
  const p = structuredClone(pkg);
  p.noGlobalTimerMutation = false;
  validateM3ProposalV3(p);
}, /M3_V3_PROPOSAL_ONLY/);

expectReject('relaxed_p99_gate', () => {
  const p = structuredClone(pkg);
  p.limits.maxSendLatenessP99Ms = 6;
  validateM3ProposalV3(p);
}, /M3_V3_METHOD_CHANGED/);

expectReject('pacer_cui_target_exe', () => {
  const p = structuredClone(pkg);
  p.pacerBuildSpec.flags = p.pacerBuildSpec.flags.map((f) => (f === '/target:winexe' ? '/target:exe' : f));
  validateM3ProposalV3(p);
}, /M3_V3_PACER_BUILD_SPEC/);

expectReject('pacer_deterministic_flag', () => {
  const p = structuredClone(pkg);
  p.pacerBuildSpec.flags = [...p.pacerBuildSpec.flags, '/deterministic'];
  validateM3ProposalV3(p);
}, /M3_V3_PACER_BUILD_SPEC/);

expectReject('missing_closure_pin', () => {
  const p = structuredClone(pkg);
  delete p.sourcePins['calibration/region-lab/lib/timing-r2-m3-highres-timer-v3.mjs'];
  p.inventorySha256 = hashR2(p.sourcePins);
  validateM3ProposalV3(p);
}, /M3_V3_COMPLETE_EXECUTION_CLOSURE/);

expectReject('tampered_pacer_source_pin', () => {
  const p = structuredClone(pkg);
  p.sourcePins[PACER_SOURCE_REL] = '0'.repeat(64);
  p.inventorySha256 = hashR2(p.sourcePins);
  validateM3ProposalV3(p);
}, /M3_V3_PIN:/);

expectReject('tampered_preserved_v2_ledger', () => {
  const p = structuredClone(pkg);
  p.preservedV2Artifacts['calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json'] = '0'.repeat(64);
  validateM3ProposalV3(p);
}, /M3_V3_PRESERVED_V2_ARTIFACTS/);

expectReject('pending_registration_blocks_binding', () => {
  prepareM3PhysicalBindingV3();
}, /M3_V3_PHYSICAL_REGISTRATION_PENDING/);

expectReject('engineering_wrong_inventory', () => {
  const e = structuredClone(engineering);
  e.sourceInventorySha256 = '0'.repeat(64);
  verifyM3EngineeringV3(e);
}, /M3_V3_ENGINEERING_INVENTORY/);

// Full test suite rerun after all mutations restored
const fullTests = spawnSync(process.execPath, ['--test', 'calibration/region-lab/test/timing-r2-m3-v3.test.mjs'], {
  cwd: ROOT,
  encoding: 'utf8',
  timeout: 60000,
});

const preservedChecks = Object.fromEntries(
  Object.entries({ ...FROZEN_M3_BINARIES, ...M3_PROVENANCE, ...PRESERVED_V2_ARTIFACTS }).map(([rel, expected]) => {
    const actual = fileHash(path.join(ROOT, rel));
    return [rel, { expected, actual, intact: actual === expected }];
  }),
);

const absentChecks = {
  liveV3ReceiptAbsent: !fs.existsSync(path.join(ROOT, M3_V3_NAMESPACE.receipt)),
  pacerBinaryAbsent: !fs.existsSync(path.join(ROOT, PACER_BINARY_REL)),
  v3LedgerAbsent: !fs.existsSync(path.join(ROOT, M3_V3_NAMESPACE.output, M3_V3_NAMESPACE.ledger)),
  v3RunDirAbsent: !fs.existsSync(path.join(ROOT, M3_V3_NAMESPACE.output, RUN_ID)),
};

const mutationAudit = {
  format: 'stressforge-m3-v3-mutation-audit-v1',
  generatedAtUtc: new Date().toISOString(),
  total: mutationResults.length,
  caught: mutationResults.filter((x) => x.caught).length,
  allRestoredExactBytes: mutationResults.every((x) => x.restoredExactBytes),
  results: mutationResults,
};
fs.writeFileSync(path.join(HERE, 'mutation-results.json'), JSON.stringify(mutationAudit, null, 2) + '\n');

const offlineAudit = {
  format: 'stressforge-m3-v3-offline-verification-v1',
  generatedAtUtc: new Date().toISOString(),
  compiledBinaries: false,
  nativeExecuted: false,
  receiptActivated: false,
  engineeringManifest: { file: ENG_REL, sha256: engSha },
  physicalPacket: { file: PKG_REL, sha256: pkgSha, runId: RUN_ID },
  activationPlanDraft: { file: 'docs/audit/region-lab-calibration-2026-11-28/m3-v3-pacer-20261203/activation-plan.NOT-ACTIVE.json', sha256: planSha },
  sourceCount: Object.keys(pins).length,
  inventorySha256,
  positiveChecks: {
    cliVerifyEngineering: { exitCode: posEng.exitCode, verified: posEng.parsed?.verified === true, sourceCount: posEng.parsed?.sourceCount },
    cliVerifyPacket: { exitCode: posPkg.exitCode, verified: posPkg.parsed?.verified === true, sourceCount: posPkg.parsed?.sourceCount },
    psVerifyEngineering: { exitCode: posPsEng.exitCode, verified: posPsEng.parsed?.verified === true },
    psVerifyPacket: { exitCode: posPsPkg.exitCode, verified: posPsPkg.parsed?.verified === true },
  },
  failClosedCliChecks: {
    buildAndMeasureNoHeapFlag: { exitCode: negMeasureNoFlag.exitCode, error: negMeasureNoFlag.parsed?.error },
    buildAndMeasurePendingRegistration: { exitCode: negMeasureWithFlag.exitCode, error: negMeasureWithFlag.parsed?.error },
  },
  negativeChecks: {
    total: negativeChecks.length,
    allRejected: negativeChecks.every((x) => x.rejected),
    results: negativeChecks,
  },
  fullV3TestSuite: {
    exitCode: fullTests.status,
    passed: fullTests.status === 0,
  },
  mutationSummary: {
    total: mutationAudit.total,
    caught: mutationAudit.caught,
    allRestoredExactBytes: mutationAudit.allRestoredExactBytes,
  },
  preservedChecks: {
    total: Object.keys(preservedChecks).length,
    allIntact: Object.values(preservedChecks).every((x) => x.intact),
    files: preservedChecks,
  },
  absentChecks,
};
fs.writeFileSync(path.join(HERE, 'offline-verification.json'), JSON.stringify(offlineAudit, null, 2) + '\n');

const ok =
  mutationAudit.caught === mutationAudit.total &&
  mutationAudit.allRestoredExactBytes &&
  offlineAudit.positiveChecks.cliVerifyEngineering.verified &&
  offlineAudit.positiveChecks.cliVerifyPacket.verified &&
  offlineAudit.positiveChecks.psVerifyEngineering.verified &&
  offlineAudit.positiveChecks.psVerifyPacket.verified &&
  offlineAudit.failClosedCliChecks.buildAndMeasureNoHeapFlag.exitCode === 2 &&
  offlineAudit.failClosedCliChecks.buildAndMeasurePendingRegistration.exitCode === 2 &&
  offlineAudit.negativeChecks.allRejected &&
  offlineAudit.fullV3TestSuite.passed &&
  offlineAudit.preservedChecks.allIntact &&
  Object.values(absentChecks).every(Boolean);

console.log(
  JSON.stringify(
    {
      ok,
      engSha,
      pkgSha,
      planSha,
      inventorySha256,
      sourceCount: Object.keys(pins).length,
      mutations: `${mutationAudit.caught}/${mutationAudit.total}`,
      negatives: `${negativeChecks.filter((x) => x.rejected).length}/${negativeChecks.length}`,
      testsPassed: offlineAudit.fullV3TestSuite.passed,
      preservedIntact: offlineAudit.preservedChecks.allIntact,
      absentChecks,
    },
    null,
    2,
  ),
);
if (!ok) process.exitCode = 1;
