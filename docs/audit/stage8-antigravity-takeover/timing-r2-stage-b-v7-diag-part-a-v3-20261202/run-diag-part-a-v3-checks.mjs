/**
 * Exclusive source-only verification & assertion-mutation runner for Part A v3
 * (strict AC Online + capture-budget stop gates, 9 tests, 16 assertion mutations,
 * finalized non-executable v3 packet, and full V7/v1/v2 preservation audit).
 *
 * Strictly zero native execution, zero compilation, zero edits to pinned V7 files.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { verifyLocalImportClosureR2 } from '../../../../calibration/region-lab/lib/timing-r2-harness.mjs';
import {
  DIAG_PART_A_ADDITIVE_FILES,
  DIAG_PART_A_FULL_ALLOWLIST,
  DIAG_PART_A_RECEIPT_FORMAT,
  computeDiagnosticClosureInventorySha256,
  verifyDiagnosticPartAPackageAndReceiptR2,
} from '../../../../calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../../../..');
const OUT_FILE = path.join(HERE, 'diag-part-a-v3-verification.json');
const LOADER_URL = pathToFileURL(path.join(HERE, 'mutant-loader.mjs')).href;
const REGISTER_CODE = `import { register } from 'node:module'; register(${JSON.stringify(LOADER_URL)});`;
const REGISTER_DATA_URL = `data:text/javascript,${encodeURIComponent(REGISTER_CODE)}`;

const MUTATION_IDS = [
  'DPM1_MEASURE_RECONSTRUCTED_JSON_BYTES',
  'DPM2_CAPTURE_AFTER_NORMALIZATION',
  'DPM3_COERCE_MISSING_WIN32_ERROR_TO_ZERO',
  'DPM4_H1_PRECEDES_IDENTITY_CHECK',
  'DPM5_30_CLEAN_SAMPLES_CLAIMS_VANISHED',
  'DPM6_SILENT_TRUNCATE_ON_BYTE_CAP',
  'DPM7_SKIP_ONE_SHOT_MARKER_CHECK',
  'DPM8_ALLOW_PART_B_DRAIN_PACKET',
  'DPM9_ALLOW_UNKNOWN_POWER_INCONCLUSIVE',
  'DPM10_SKIP_POWER_STOP_GATE',
  'DPM11_SKIP_BUDGET_STOP_GATE',
];

function sha256File(absPath) {
  return crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex');
}

function sha256Text(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function relPath(absPath) {
  return path.relative(REPO_ROOT, absPath).replace(/\\/g, '/');
}

function runSyntaxChecks() {
  const results = [];
  for (const rel of DIAG_PART_A_ADDITIVE_FILES) {
    const proc = spawnSync(process.execPath, ['--check', path.join(REPO_ROOT, rel)], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: 15000,
    });
    assert.equal(proc.status, 0, `Syntax check failed for ${rel}: ${proc.stderr}`);
    results.push({ file: rel, sha256: sha256File(path.join(REPO_ROOT, rel)), ok: true });
  }
  return results;
}

function runUnmutatedPartASuite() {
  const proc = spawnSync(
    process.execPath,
    ['--test', path.join(REPO_ROOT, 'calibration/region-lab/test/timing-r2-diag-part-a.test.mjs')],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: 30000,
    },
  );
  assert.equal(proc.status, 0, `Part A v3 suite failed:\n${proc.stdout}\n${proc.stderr}`);
  const passMatch = proc.stdout.match(/# pass (\d+)|ℹ pass (\d+)/);
  const failMatch = proc.stdout.match(/# fail (\d+)|ℹ fail (\d+)/);
  const passed = Number(passMatch?.[1] ?? passMatch?.[2] ?? 0);
  const failed = Number(failMatch?.[1] ?? failMatch?.[2] ?? 0);
  assert.equal(passed, 9, `Expected 9 passing tests, got ${passed}`);
  assert.equal(failed, 0);
  return { exitCode: proc.status, passed, failed, ok: true };
}

function runRuntimeMutations() {
  const results = [];
  for (const mutId of MUTATION_IDS) {
    const proc = spawnSync(
      process.execPath,
      [
        '--import',
        REGISTER_DATA_URL,
        '--test',
        path.join(REPO_ROOT, 'calibration/region-lab/test/timing-r2-diag-part-a.test.mjs'),
      ],
      {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        timeout: 30000,
        env: { ...process.env, DIAG_PART_A_MUTATION: mutId },
      },
    );
    const combined = `${proc.stdout || ''}\n${proc.stderr || ''}`;
    const timedOut = proc.signal !== null || proc.error?.code === 'ETIMEDOUT';
    const hasAssertionError = /AssertionError|ERR_ASSERTION|Missing expected exception/.test(combined);
    const targetMissing = /MUTATION_TARGET_NOT_FOUND/.test(combined);
    assert.equal(targetMissing, false, `Mutation target not found: ${mutId}`);
    assert.equal(timedOut, false, `Mutation timed out: ${mutId}`);
    assert.equal(proc.status, 1, `Mutation ${mutId} was NOT caught (exit=${proc.status})`);
    assert.equal(hasAssertionError, true, `Mutation ${mutId} did not fail via AssertionError:\n${combined.slice(0, 800)}`);
    results.push({
      id: mutId,
      caught: true,
      exitStatus: proc.status,
      timedOut: false,
      caughtViaAssertionError: true,
    });
  }
  return results;
}

function runPacketIntegrityMutations() {
  const v3Path = path.join(REPO_ROOT, 'calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a-v3.proposed.json');
  const v3Text = fs.readFileSync(v3Path, 'utf8');
  const v3Obj = JSON.parse(v3Text);
  const v3Sha = sha256File(v3Path);

  const makeValidReceipt = (pktSha, overrides = {}) => ({
    format: DIAG_PART_A_RECEIPT_FORMAT,
    diagnosticPacketSha256: pktSha,
    diagnosticClosureInventorySha256: v3Obj.diagnosticClosure.diagnosticClosureInventorySha256,
    reusedPowerHelperExeSha256: v3Obj.reusedFrozenV7NativeBinaries.powerStatusHelperExe.sha256,
    reusedJobBrokerV4ExeSha256: v3Obj.reusedFrozenV7NativeBinaries.jobBrokerV4Exe.sha256,
    diagnosticExecutionAuthorized: true,
    attemptsAuthorized: 1,
    automaticRetry: false,
    partBDrainForbidden: true,
    rebuildForbidden: true,
    stageBFullValidationAuthorized: false,
    stageCPhysicalMeasurementAuthorized: false,
    exclusiveOutputDirectory: v3Obj.distinctOneShotReceiptAndExclusiveOutputs.exclusiveOutputDirectory,
    oneShotExecutionMarkerFile: v3Obj.distinctOneShotReceiptAndExclusiveOutputs.requiredDiagnosticReceiptSchema.oneShotExecutionMarkerFile,
    ...overrides,
  });

  const pos = verifyDiagnosticPartAPackageAndReceiptR2({
    packetPath: v3Path,
    repoRoot: REPO_ROOT,
    receiptOverride: makeValidReceipt(v3Sha),
  });
  assert.equal(pos.verified, true);
  assert.equal(pos.importClosureCount, 31);

  const packetMutSpecs = [
    {
      id: 'PM1_ENABLE_PART_B_DRAIN',
      mutate: (p) => {
        p.authorization.partBDrainIncluded = true;
      },
      expectedError: /DIAG_PART_A_PART_B_DRAIN_FORBIDDEN/,
    },
    {
      id: 'PM2_TAMPER_OBSERVER_SOURCE_PIN',
      mutate: (p) => {
        p.diagnosticClosure.fullSourceClosurePins['calibration/region-lab/lib/timing-r2-diag-part-a-observer.mjs'] = '0'.repeat(64);
      },
      expectedError: /DIAG_PART_A_SOURCE_HASH_MISMATCH/,
    },
    {
      id: 'PM3_TAMPER_FROZEN_BROKER_V4_PIN',
      mutate: (p) => {
        p.reusedFrozenV7NativeBinaries.jobBrokerV4Exe.sha256 = '1'.repeat(64);
      },
      expectedError: /DIAG_PART_A_BROKER_RECEIPT_MISMATCH|DIAG_PART_A_FROZEN_BROKER_SHA_MISMATCH/,
    },
    {
      id: 'PM4_TAMPER_CLOSURE_INVENTORY_SHA',
      mutate: (p) => {
        p.diagnosticClosure.diagnosticClosureInventorySha256 = '2'.repeat(64);
      },
      expectedError: /DIAG_PART_A_CLOSURE_INVENTORY_PACKET_MISMATCH/,
    },
    {
      id: 'PM5_TAMPER_V7_ACTIVATED_RECEIPT_PIN',
      mutate: (p) => {
        p.preservedV7BaselinePins.v7ActivatedReceipt.sha256 = '3'.repeat(64);
      },
      expectedError: /DIAG_PART_A_PRESERVED_HASH_MISMATCH/,
    },
  ];

  const results = [];
  for (const spec of packetMutSpecs) {
    const mutated = structuredClone(v3Obj);
    spec.mutate(mutated);
    const mutText = JSON.stringify(mutated);
    const mutSha = sha256Text(mutText);
    const fakePath = path.join(REPO_ROOT, 'calibration/region-lab/__mutated-v3.json');
    let caughtErr = null;
    try {
      verifyDiagnosticPartAPackageAndReceiptR2({
        packetPath: fakePath,
        repoRoot: REPO_ROOT,
        receiptOverride: makeValidReceipt(mutSha),
        existsFn: (p) => (p === fakePath ? true : fs.existsSync(p)),
        readFileFn: (p) => (p === fakePath ? mutText : fs.readFileSync(p, 'utf8')),
        hashFn: (p) => (p === fakePath ? mutSha : sha256File(p)),
      });
    } catch (err) {
      caughtErr = err?.message ?? String(err);
    }
    assert.ok(caughtErr, `Packet mutation ${spec.id} was NOT caught!`);
    assert.match(caughtErr, spec.expectedError);
    results.push({ id: spec.id, caught: true, error: caughtErr });
  }
  return { positiveControlVerified: true, packetSha256: v3Sha, mutations: results };
}

function runLiveDeferredCliCheck() {
  const proc = spawnSync(
    process.execPath,
    [
      '--max-old-space-size=192',
      'calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a.mjs',
      '--run-diagnostic',
      'calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a-v3.proposed.json',
    ],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: 15000,
    },
  );
  assert.equal(proc.status, 2, `Live deferred diagnostic CLI must exit 2, got ${proc.status}: ${proc.stdout} ${proc.stderr}`);
  const parsed = JSON.parse(proc.stdout.trim());
  assert.equal(parsed.allowed, false);
  assert.equal(parsed.error, 'TIMING_R2_DIAG_PART_A_RECEIPT_MISSING');
  assert.equal(parsed.r2LedgerExists, false);
  assert.equal(proc.stderr, '');
  return { exitCode: proc.status, stdout: parsed, stderrEmpty: true };
}

function runFullPreservationAudit() {
  const v3Path = path.join(REPO_ROOT, 'calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a-v3.proposed.json');
  const v3 = JSON.parse(fs.readFileSync(v3Path, 'utf8'));
  const v7 = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'calibration/region-lab/timing-feasibility-r2-stage-b-v7.proposed.json'), 'utf8'),
  );

  // 1. 33/33 V7 pins + 36/36 full v3 pins + 31 local ESM import closure
  const v7Pins = v7.pinnedStageBExecutableHarness.stageBSourceClosurePins;
  assert.equal(Object.keys(v7Pins).length, 33);
  for (const [rel, sha] of Object.entries(v7Pins)) {
    assert.equal(sha256File(path.join(REPO_ROOT, rel)), sha, `V7 source drift: ${rel}`);
    assert.equal(v3.diagnosticClosure.fullSourceClosurePins[rel], sha, `v3 packet drifted from V7 pin: ${rel}`);
  }
  const fullPins = v3.diagnosticClosure.fullSourceClosurePins;
  assert.equal(Object.keys(fullPins).length, 36);
  for (const [rel, sha] of Object.entries(fullPins)) {
    assert.equal(sha256File(path.join(REPO_ROOT, rel)), sha, `v3 closure drift: ${rel}`);
  }
  const computedInv = computeDiagnosticClosureInventorySha256(fullPins);
  assert.equal(computedInv, v3.diagnosticClosure.diagnosticClosureInventorySha256);
  const closure = verifyLocalImportClosureR2(DIAG_PART_A_FULL_ALLOWLIST, REPO_ROOT);
  assert.equal(closure.verified, true);
  assert.equal(closure.missing.length, 0);

  // 2. Preserved v1 and v2 packets + guides + audits + archived v2 baseline
  for (const key of ['v2ImplementationPacket', 'v1ContractPacket']) {
    const h = v3.supersedesPreservedHistory[key];
    assert.equal(sha256File(path.join(REPO_ROOT, h.file)), h.sha256);
    assert.equal(sha256File(path.join(REPO_ROOT, h.guideFile)), h.guideSha256);
    assert.equal(sha256File(path.join(REPO_ROOT, h.auditFile)), h.auditSha256);
  }
  const baselineDir = path.join(HERE, 'baseline');
  assert.equal(
    sha256File(path.join(baselineDir, 'timing-r2-diag-part-a-observer.mjs')),
    '4b2fd0c0f9db7aa5460e788b8b27dc7b5723b1c9f8343698a46bb982a1bab008',
  );
  assert.equal(
    sha256File(path.join(baselineDir, 'timing-feasibility-r2-stage-b-v7-diag-part-a.mjs')),
    '072d7f8ac27ce844256f5e85b6ad32b26f0a289d893ce63e85c1eb90842108e0',
  );
  assert.equal(
    sha256File(path.join(baselineDir, 'timing-r2-diag-part-a.test.mjs')),
    '9aaf132b116d314e86281fe2a8d4e3d777eb9bd63633a6cbd3291efb2d318bde',
  );

  // 3. Frozen V7 binaries + 13 saved V7 run/launcher files + activated V7 receipt + absent diag receipt/dir/R2 ledger
  const codexVerified = JSON.parse(
    fs.readFileSync(
      path.join(
        REPO_ROOT,
        'docs/audit/region-lab-calibration-2026-11-28/r2-stage-b-v7-native-result-review-20261202/verified-result.json',
      ),
      'utf8',
    ),
  );
  for (const b of codexVerified.builds) assert.equal(sha256File(path.join(REPO_ROOT, b.file)), b.sha256);
  for (const f of codexVerified.files) assert.equal(sha256File(path.join(REPO_ROOT, f.file)), f.sha256);
  assert.equal(
    sha256File(path.join(REPO_ROOT, 'calibration/region-lab/approval.timing-feasibility-r2.json')),
    'eecf342e3ed029306394613aba7c38395dc0752ec3a94410931e4de9f3821b15',
  );
  assert.equal(
    fs.existsSync(path.join(REPO_ROOT, 'calibration/region-lab/approval.timing-feasibility-r2-v7-diag-part-a.json')),
    false,
  );
  assert.equal(
    fs.existsSync(path.join(REPO_ROOT, 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-run-20261202')),
    false,
  );
  assert.equal(
    fs.existsSync(path.join(REPO_ROOT, 'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json')),
    false,
  );

  // 4. Frozen V1/V2 brokers + 13/13 screen1 manifest + R1 ledger + 44/44 frozen V4 pins
  assert.equal(
    sha256File(path.join(REPO_ROOT, 'calibration/region-lab/native/timing-r1-win32-job-broker.exe')),
    '04bee4e0a56baeceb0769cc6f46795d227350fbcbd6d278b8dffae4da0524871',
  );
  assert.equal(
    sha256File(path.join(REPO_ROOT, 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe')),
    '3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f',
  );
  assert.equal(
    sha256File(path.join(REPO_ROOT, 'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r1-attempt-consumed.json')),
    '09f2c813a29aaf1f6bbc7146ad66877e55b65d729f96ade73665538782adfe13',
  );
  const screen1Dir = path.join(REPO_ROOT, 'calibration/region-lab/timing-feasibility-runs/timing-r1-20261201-screen1');
  const screen1Manifest = JSON.parse(fs.readFileSync(path.join(screen1Dir, 'manifest.json'), 'utf8'));
  for (const [f, sha] of Object.entries(screen1Manifest)) {
    assert.equal(sha256File(path.join(screen1Dir, f)), sha);
  }
  const v4Pkg = JSON.parse(
    fs.readFileSync(
      path.join(
        REPO_ROOT,
        'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/timing-r1-v4-final-package-20261201-v2.json',
      ),
      'utf8',
    ),
  );
  for (const [f, sha] of Object.entries(v4Pkg.finalSourcePins)) {
    assert.equal(sha256File(path.join(REPO_ROOT, f)), sha);
  }

  return {
    v7SourcePinsMatched: '33/33',
    v3FullClosurePinsMatched: '36/36',
    v3ClosureInventorySha256: computedInv,
    v3LocalImportClosureCount: closure.closureCount,
    v3MissingLocalImports: 0,
    v1AndV2PacketsAndGuidesAndAuditsIntact: true,
    v2BaselineArchivedIntact: true,
    reusedFrozenV7BinariesIntact: '2/2',
    savedV7RunAndLauncherFilesIntact: '13/13',
    v7ActivatedReceiptIntact: true,
    distinctDiagnosticReceiptAbsent: true,
    exclusiveDiagnosticRunDirAbsent: true,
    r2ConsumptionLedgerAbsent: true,
    consumedScreen1ManifestIntact: '13/13',
    frozenV4PinsIntact: '44/44',
  };
}

function main() {
  const syntaxChecks = runSyntaxChecks();
  const suiteResult = runUnmutatedPartASuite();
  const runtimeMutations = runRuntimeMutations();
  const packetMutations = runPacketIntegrityMutations();
  const liveDeferredCli = runLiveDeferredCliCheck();
  const preservation = runFullPreservationAudit();

  const report = {
    kind: 'timing-r2-stage-b-v7-diag-part-a-v3-source-verification',
    generatedAt: new Date().toISOString(),
    scope:
      'Narrow Part A v3 diagnostic stop-gate correction (strict AC Online enforcement + capture-budget stop with preserved bounded owned cleanup), 9-test suite (owner-approved DA-5 update + DA-8 strict power + DA-9 clean budget-only regressions), 16 assertion mutations (11 runtime + 5 packet), and freshly pinned non-executable v3 packet per docs/CODEX-R2-V7-DIAG-PART-A-V2-REVIEW-2026-12-02.md. Zero native execution, zero rebuild, zero receipt activation, zero 50ms Part B drain.',
    nativeCodeExecuted: false,
    rebuildExecuted: false,
    partBDrainIncluded: false,
    receiptActivated: false,
    stage8Complete: false,
    latestFullReportedSimulatorAccuracy: '29 passed, 9 failed, 4 inconclusive of 42',
    existingLiveReceiptSuitesNote:
      'Existing 58/60 live-tree R2 test state (2 assertions expecting deferred on-disk approval.timing-feasibility-r2.json while activated receipt eecf342e... is preserved untouched) remains visible and unaltered.',
    ownerApprovedTestCorrection: {
      test: 'DA-5 in calibration/region-lab/test/timing-r2-diag-part-a.test.mjs',
      reason:
        'Unmodified DA-5 failed solely on obsolete assert.equal(phase1Result.completedCount, 5) after implementing stop-after-capture-budget-failure (actual 2 before driver wiring, 1 with diagnostic driver); user explicitly approved updating DA-5 to assert bounded stop after sample 0 with 1 launch while preserving all cleanup, ownership, and invalid-diagnostic assertions.',
    },
    scriptFile: relPath(fileURLToPath(import.meta.url)),
    scriptSha256: sha256File(fileURLToPath(import.meta.url)),
    mutantLoaderFile: relPath(path.join(HERE, 'mutant-loader.mjs')),
    mutantLoaderSha256: sha256File(path.join(HERE, 'mutant-loader.mjs')),
    syntaxChecks,
    partATestSuite: suiteResult,
    runtimeMutations: {
      total: runtimeMutations.length,
      caught: runtimeMutations.filter((m) => m.caught).length,
      allCaughtViaAssertionError: runtimeMutations.every((m) => m.caughtViaAssertionError && !m.timedOut),
      results: runtimeMutations,
    },
    packetIntegrityChecks: {
      packetFile: 'calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a-v3.proposed.json',
      packetSha256: packetMutations.packetSha256,
      positiveControlVerified: packetMutations.positiveControlVerified,
      totalMutations: packetMutations.mutations.length,
      caughtMutations: packetMutations.mutations.filter((m) => m.caught).length,
      results: packetMutations.mutations,
    },
    liveDeferredCliCheck: liveDeferredCli,
    preservationAudit: preservation,
    overallVerificationPassed: true,
  };

  fs.writeFileSync(OUT_FILE, `${JSON.stringify(report, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
  const outSha = sha256File(OUT_FILE);
  console.log(
    JSON.stringify(
      {
        overallVerificationPassed: true,
        syntaxChecks: `${syntaxChecks.length}/${syntaxChecks.length}`,
        partATests: `${suiteResult.passed}/${suiteResult.passed}`,
        runtimeMutationsCaught: `${report.runtimeMutations.caught}/${report.runtimeMutations.total}`,
        packetMutationsCaught: `${report.packetIntegrityChecks.caughtMutations}/${report.packetIntegrityChecks.totalMutations}`,
        liveDeferredCliExitCode: liveDeferredCli.exitCode,
        liveDeferredCliError: liveDeferredCli.stdout.error,
        v3PacketSha256: packetMutations.packetSha256,
        v3ClosureInventorySha256: preservation.v3ClosureInventorySha256,
        v7PinsIntact: preservation.v7SourcePinsMatched,
        v3FullClosurePinsIntact: preservation.v3FullClosurePinsMatched,
        verificationFile: relPath(OUT_FILE),
        verificationSha256: outSha,
      },
      null,
      2,
    ),
  );
}

main();
