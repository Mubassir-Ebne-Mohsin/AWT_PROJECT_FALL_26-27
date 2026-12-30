/**
 * Source-only packet prep, assertion-mutation audit, and offline binding verification for postgres-stability-r2.
 * ZERO native execution, ZERO PostgreSQL cluster launch, ZERO compilation, ZERO receipt activation.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PG_STABILITY_SHA, gate, hash, loadPacket, plans } from '../../../../calibration/region-lab/lib/pg-stability-core.mjs';
import { PG_BIN, fileHash } from '../../../../calibration/region-lab/lib/pg-stability-native.mjs';
import {
  FROZEN_PG_R2_BINARIES,
  PG_R2_NAMESPACE,
  PRESERVED_PG_R2_ARTIFACTS,
  ROOT,
  pgBinaryHashes,
  pgStabilityR2ExpectedInventory,
  preparePgR2PhysicalBinding,
  validatePgR2Proposal,
} from '../../../../calibration/region-lab/lib/pg-stability-r2-binding.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUN_ID = 'pg-stability-r2-20261203-screen1';
const PKG_REL = PG_R2_NAMESPACE.packet;

// 1. Build non-executable R2 proposal packet & inactive activation draft
const basePacket = loadPacket();
const pins = pgStabilityR2ExpectedInventory(ROOT);
const inventorySha256 = hash(pins);
const pgBins = pgBinaryHashes(PG_BIN);

const pkg = {
  format: 'stressforge-pg-stability-r2-measurement-v1',
  createdAtUtc: new Date().toISOString(),
  executable: false,
  nativeExecutionAuthorized: false,
  attemptsAuthorized: 0,
  noGlobalTimerMutation: true,
  automaticRetry: false,
  runId: RUN_ID,
  parentProposalSha256: PG_STABILITY_SHA,
  validity: basePacket.validity,
  workload: basePacket.workload,
  plans: plans(basePacket),
  namespace: PG_R2_NAMESPACE,
  frozenNativeBinaries: FROZEN_PG_R2_BINARIES,
  preservedArtifacts: PRESERVED_PG_R2_ARTIFACTS,
  postgresBinaries: { directory: PG_BIN, sha256: pgBins },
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

const [helperSha, brokerSha, pacerSha] = Object.values(FROZEN_PG_R2_BINARIES);
const activationPlan = {
  format: 'stressforge-pg-stability-r2-activation-plan-draft',
  active: false,
  ownerAuthorized: false,
  note: 'NOT ACTIVE. Do NOT copy to live receipt/registration until independent review ACCEPTS and owner explicitly authorizes.',
  packageFile: PKG_REL,
  packageSha256: pkgSha,
  inventorySha256,
  sourceCount: Object.keys(pins).length,
  approvedRunId: RUN_ID,
  prospectiveRegistrationBody: {
    format: 'stressforge-pg-stability-r2-registration-v1',
    state: 'independently-reviewed',
    measurementAuthorized: true,
    attemptsAuthorized: 1,
    packageSha256: pkgSha,
    approvedRunId: RUN_ID,
    sourceInventorySha256: inventorySha256,
  },
  prospectiveReceiptBody: {
    format: 'stressforge-pg-stability-r2-approval-v1',
    proposalSha256: PG_STABILITY_SHA,
    measurementExecution: 'explicitly_authorized',
    attemptsAuthorized: 1,
    attemptConsumed: false,
    automaticRetry: false,
    pgStabilityR2: true,
    m3V3FrozenRuntimeAuthorized: true,
    noGlobalTimerMutation: true,
    powerHelperV2Sha256: helperSha,
    brokerV5Sha256: brokerSha,
    highResPacerV1Sha256: pacerSha,
    packageSha256: pkgSha,
    approvedRunId: RUN_ID,
    finalSourceInventorySha256: inventorySha256,
  },
};
// Verify prospective receipt satisfies frozen r1 gate() on an eligible host.
const gateCheck = gate(activationPlan.prospectiveReceiptBody, { availableMiB: 4096, logicalCpus: 12, acPower: true }, { packet: basePacket });
if (!gateCheck.allowed) throw new Error('PROSPECTIVE_RECEIPT_FAILED_GATE:' + JSON.stringify(gateCheck.reasons));

const planPath = path.join(HERE, 'activation-plan.NOT-ACTIVE.json');
fs.writeFileSync(planPath, JSON.stringify(activationPlan, null, 2) + '\n');
const planSha = fileHash(planPath);

// 2. Targeted assertion/code mutations (exact byte restore after every mutation)
const runTestPattern = (pattern) => {
  const r = spawnSync(
    process.execPath,
    ['--test', '--test-name-pattern', pattern, 'calibration/region-lab/test/pg-stability-r2.test.mjs'],
    { cwd: ROOT, encoding: 'utf8', timeout: 30000 },
  );
  return { exitCode: r.status };
};

const mutations = [
  {
    id: 'PGR2-M1',
    file: 'calibration/region-lab/lib/pg-stability-r2-runtime.mjs',
    find: 'if (remaining > 0 && entry.rearms < MAX_REARMS) {',
    replace: 'if (false && remaining > 0 && entry.rearms < MAX_REARMS) {',
    testPattern: 'PGR2-01',
    description: 'Disable non-early rearm guard in PgR2NonEarlyTimerAdapter',
  },
  {
    id: 'PGR2-M2',
    file: 'calibration/region-lab/lib/pg-stability-r2-runtime.mjs',
    find: 'const parsedPower = parsePowerStatusOutputV2({ exitCode: completion?.exitCode, stdout: stdoutText, stderr: stderrText });',
    replace: 'const parsedPower = { ok: false, acPower: null };',
    testPattern: 'PGR2-02',
    description: 'Break power status parsing in PgR2BrokerHostSampler',
  },
  {
    id: 'PGR2-M3',
    file: 'calibration/region-lab/lib/pg-stability-r2-runtime.mjs',
    find: 'this.unverifiedQueries === 0 &&',
    replace: 'false && this.unverifiedQueries === 0 &&',
    testPattern: 'PGR2-02',
    description: 'Break cleanupComplete evaluation in PgR2BrokerHostSampler',
  },
  {
    id: 'PGR2-M4',
    file: 'calibration/region-lab/lib/pg-stability-r2-runtime.mjs',
    find: "p.globalTimerResUnchanged !== true",
    replace: 'false',
    testPattern: 'PGR2-03',
    description: 'Ignore globalTimerResUnchanged in pgR2RuntimeProofReasons',
  },
  {
    id: 'PGR2-M5',
    file: 'calibration/region-lab/lib/pg-stability-r2-runtime.mjs',
    find: "if (b.unresolvedContainers !== 0) fail('r2 hostBroker unresolved containers');",
    replace: "if (false) fail('r2 hostBroker unresolved containers');",
    testPattern: 'PGR2-03',
    description: 'Ignore hostBroker unresolvedContainers in pgR2RuntimeProofReasons',
  },
  {
    id: 'PGR2-M6',
    file: 'calibration/region-lab/lib/pg-stability-r2-campaign.mjs',
    find: 'if (!(await d.portFree())) {',
    replace: 'if (false && !(await d.portFree())) {',
    testPattern: 'PGR2-04',
    description: 'Skip pre-consumption portFree() check in runPgDiagnosticR2',
  },
  {
    id: 'PGR2-M7',
    file: 'calibration/region-lab/lib/pg-stability-r2-verifier.mjs',
    find: "ensure(fileHash(full) === h, 'R2_ARTIFACT_HASH');",
    replace: "ensure(true, 'R2_ARTIFACT_HASH');",
    testPattern: 'PGR2-05',
    description: 'Disable manifest artifact hash check in verifyPgSavedRunR2',
  },
  {
    id: 'PGR2-M8',
    file: 'calibration/region-lab/lib/pg-stability-r2-binding.mjs',
    find: "ensure(reg.format === 'stressforge-pg-stability-r2-registration-v1' && reg.state === 'independently-reviewed', 'R2_PHYSICAL_REGISTRATION_PENDING');",
    replace: "ensure(true, 'R2_PHYSICAL_REGISTRATION_PENDING');",
    testPattern: 'PGR2-06',
    description: 'Bypass pending registration check in preparePgR2PhysicalBinding',
  },
];

const mutationResults = [];
for (const m of mutations) {
  const full = path.join(ROOT, m.file);
  const origBuf = fs.readFileSync(full);
  const origText = origBuf.toString('utf8');
  if (!origText.includes(m.find)) throw new Error('MUTATION_TARGET_NOT_FOUND:' + m.id);
  let res;
  try {
    fs.writeFileSync(full, origText.replace(m.find, m.replace), 'utf8');
    res = runTestPattern(m.testPattern);
  } finally {
    fs.writeFileSync(full, origBuf);
  }
  mutationResults.push({
    id: m.id,
    file: m.file,
    description: m.description,
    testPattern: m.testPattern,
    caught: res.exitCode !== 0,
    exitCode: res.exitCode,
    restoredExactBytes: hash(fs.readFileSync(full)) === hash(origBuf),
  });
}

// 3. Offline CLI, PS launcher, negative binding checks, full test suite, preservation & absence checks
const cli = (args, extra = []) => {
  const r = spawnSync(process.execPath, [...extra, 'calibration/region-lab/postgres-stability-r2.mjs', ...args], {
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

const psPkg = spawnSync(
  'powershell',
  ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'calibration/region-lab/run-authorized-pg-stability-r2.ps1', '-VerifyPacket'],
  { cwd: ROOT, encoding: 'utf8', timeout: 30000 },
);
let psPkgParsed = null;
try {
  psPkgParsed = JSON.parse((psPkg.stdout ?? '').trim());
} catch {}

const posCliPkg = cli(['--verify-packet', PKG_REL], ['--max-old-space-size=192']);
const negCliNoFlag = cli(['--measure']);
const negCliWithFlag = cli(['--measure'], ['--max-old-space-size=192']);

const negatives = [];
const expectReject = (name, fn, rx) => {
  let rejected = false;
  let error = null;
  try {
    fn();
  } catch (e) {
    rejected = true;
    error = e.message;
  }
  negatives.push({ name, rejected: rejected && rx.test(String(error)), error });
};

expectReject('executable_true', () => {
  const p = structuredClone(pkg);
  p.executable = true;
  validatePgR2Proposal(p);
}, /R2_PROPOSAL_ONLY/);

expectReject('attempts_nonzero', () => {
  const p = structuredClone(pkg);
  p.attemptsAuthorized = 1;
  validatePgR2Proposal(p);
}, /R2_PROPOSAL_ONLY/);

expectReject('global_timer_mutation_allowed', () => {
  const p = structuredClone(pkg);
  p.noGlobalTimerMutation = false;
  validatePgR2Proposal(p);
}, /R2_PROPOSAL_ONLY/);

expectReject('relaxed_p99_gate', () => {
  const p = structuredClone(pkg);
  p.validity.maxSendLatenessP99Ms = 6;
  validatePgR2Proposal(p);
}, /R2_METHOD_CHANGED/);

expectReject('tampered_frozen_pacer_hash', () => {
  const p = structuredClone(pkg);
  p.frozenNativeBinaries['calibration/region-lab/native/timing-r2-win32-highres-pacer-v1.exe'] = '0'.repeat(64);
  validatePgR2Proposal(p);
}, /R2_FROZEN_BINARIES/);

expectReject('tampered_pg_binary_hash', () => {
  const p = structuredClone(pkg);
  p.postgresBinaries.sha256['postgres.exe'] = '0'.repeat(64);
  validatePgR2Proposal(p);
}, /R2_POSTGRES_BINARIES/);

expectReject('missing_closure_pin', () => {
  const p = structuredClone(pkg);
  delete p.sourcePins['calibration/region-lab/lib/pg-stability-r2-runtime.mjs'];
  p.inventorySha256 = hash(p.sourcePins);
  validatePgR2Proposal(p);
}, /R2_COMPLETE_CLOSURE/);

expectReject('tampered_preserved_v3_screen', () => {
  const p = structuredClone(pkg);
  p.preservedArtifacts['calibration/region-lab/timing-feasibility-runs/timing-r2-m3-20261203-v3-pacer-screen1/manifest.json'] = '0'.repeat(64);
  validatePgR2Proposal(p);
}, /R2_PRESERVED_ARTIFACTS/);

expectReject('pending_registration_blocks_binding', () => {
  preparePgR2PhysicalBinding({ root: ROOT });
}, /R2_PHYSICAL_REGISTRATION_PENDING/);

const fullTests = spawnSync(process.execPath, ['--test', 'calibration/region-lab/test/pg-stability-r2.test.mjs'], {
  cwd: ROOT,
  encoding: 'utf8',
  timeout: 60000,
});

const preservedChecks = Object.fromEntries(
  Object.entries({ ...FROZEN_PG_R2_BINARIES, ...PRESERVED_PG_R2_ARTIFACTS }).map(([rel, expected]) => {
    const actual = fileHash(path.join(ROOT, rel));
    return [rel, { expected, actual, intact: actual === expected }];
  }),
);

const absentChecks = {
  liveR2ReceiptAbsent: !fs.existsSync(path.join(ROOT, PG_R2_NAMESPACE.receipt)),
  r2LedgerAbsent: !fs.existsSync(path.join(ROOT, PG_R2_NAMESPACE.output, PG_R2_NAMESPACE.ledger)),
  r2RunDirAbsent: !fs.existsSync(path.join(ROOT, PG_R2_NAMESPACE.output, RUN_ID)),
};

const mutationAudit = {
  format: 'stressforge-pg-stability-r2-mutation-audit-v1',
  generatedAtUtc: new Date().toISOString(),
  total: mutationResults.length,
  caught: mutationResults.filter((x) => x.caught).length,
  allRestoredExactBytes: mutationResults.every((x) => x.restoredExactBytes),
  results: mutationResults,
};
fs.writeFileSync(path.join(HERE, 'mutation-results.json'), JSON.stringify(mutationAudit, null, 2) + '\n');

const offlineAudit = {
  format: 'stressforge-pg-stability-r2-offline-verification-v1',
  generatedAtUtc: new Date().toISOString(),
  compiledBinaries: false,
  nativeExecuted: false,
  postgresLaunched: false,
  receiptActivated: false,
  physicalPacket: { file: PKG_REL, sha256: pkgSha, runId: RUN_ID },
  activationPlanDraft: { file: 'docs/audit/region-lab-calibration-2026-11-28/pg-stability-r2-20261203/activation-plan.NOT-ACTIVE.json', sha256: planSha },
  sourceCount: Object.keys(pins).length,
  inventorySha256,
  positiveChecks: {
    cliVerifyPacket: { exitCode: posCliPkg.exitCode, verified: posCliPkg.parsed?.verified === true, sourceCount: posCliPkg.parsed?.sourceCount },
    psVerifyPacket: { exitCode: psPkg.status, verified: psPkgParsed?.verified === true, sourceCount: psPkgParsed?.sourceCount },
  },
  failClosedCliChecks: {
    measureNoHeapFlag: { exitCode: negCliNoFlag.exitCode, error: negCliNoFlag.parsed?.error },
    measurePendingRegistration: { exitCode: negCliWithFlag.exitCode, error: negCliWithFlag.parsed?.error },
  },
  negativeChecks: {
    total: negatives.length,
    allRejected: negatives.every((x) => x.rejected),
    results: negatives,
  },
  fullTestSuite: { exitCode: fullTests.status, passed: fullTests.status === 0 },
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
  offlineAudit.positiveChecks.cliVerifyPacket.verified &&
  offlineAudit.positiveChecks.psVerifyPacket.verified &&
  offlineAudit.failClosedCliChecks.measureNoHeapFlag.exitCode === 2 &&
  offlineAudit.failClosedCliChecks.measurePendingRegistration.exitCode === 2 &&
  offlineAudit.negativeChecks.allRejected &&
  offlineAudit.fullTestSuite.passed &&
  offlineAudit.preservedChecks.allIntact &&
  Object.values(absentChecks).every(Boolean);

console.log(
  JSON.stringify(
    {
      ok,
      pkgSha,
      planSha,
      inventorySha256,
      sourceCount: Object.keys(pins).length,
      mutations: `${mutationAudit.caught}/${mutationAudit.total}`,
      negatives: `${negatives.filter((x) => x.rejected).length}/${negatives.length}`,
      testsPassed: offlineAudit.fullTestSuite.passed,
      preservedIntact: offlineAudit.preservedChecks.allIntact,
      absentChecks,
    },
    null,
    2,
  ),
);
if (!ok) process.exitCode = 1;
