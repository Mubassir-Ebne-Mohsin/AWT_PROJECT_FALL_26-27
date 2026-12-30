// V3 (additive) derived from frozen lib/timing-r2-m3-verifier-v2.mjs.
// Read-only offline evidence verifier for M3 V3 runs (including pacer build provenance, PE header,
// V3 cleanup/pacer proofs, V3 receipt/registration/ledger chain, and preserved V2/V8 pins).
/** Read-only evidence verification. It never invokes a worker, broker, pacer, preflight or campaign. */
import fs from 'node:fs';
import path from 'node:path';
import { hashR2, ensureR2 as ensure, makePlansR2, classifyCellsR2, packetR2, authorizationR2 } from './timing-r2-core.mjs';
import { safeM3PathV3, ROOT, M3_V3_NAMESPACE, validateM3ProposalV3 } from './timing-r2-m3-binding-v3.mjs';
import { validateTimingCellV3CleanupV3 } from './timing-r2-m3-cleanup-proof-v3.mjs';
import { PACER_PROVENANCE_FILENAME, PACER_BUILD_FLAGS, verifyPeWinExeHeaderV3 } from './timing-r2-m3-highres-timer-v3.mjs';
import { PINNED_CSC_SHA256 } from './timing-r2-stage-b-runner.mjs';

export function assertM3SavedPackageIdentityV3(pkg, reg, report) {
  ensure(report.runId === pkg.runId && reg.inventorySha256 === pkg.inventorySha256, 'M3_V3_SAVED_IDENTITY');
  return true;
}

export function verifyM3SavedRunV3(directory) {
  ensure(!fs.lstatSync(directory).isSymbolicLink(), 'M3_V3_VERIFY_SYMLINK');
  const spec = packetR2();
  const manifestFile = safeM3PathV3(directory, 'manifest.json');
  ensure(fs.statSync(manifestFile).size <= spec.limits.maxSummaryBytes, 'M3_V3_MANIFEST_CAP');
  const m = JSON.parse(fs.readFileSync(manifestFile));
  ensure(m.files && typeof m.files === 'object', 'M3_V3_MANIFEST_SCHEMA');

  const allowed = new Set([
    'registration.json',
    'report.json',
    'summaries.json',
    'preflight.json',
    PACER_PROVENANCE_FILENAME,
    ...makePlansR2().flatMap((p) => ['plans/' + p.cell.cellId + '.json', 'raw/' + p.cell.cellId + '.json']),
  ]);
  for (const [f, h] of Object.entries(m.files)) {
    ensure(allowed.has(f), 'M3_V3_MANIFEST_FOREIGN_FILE');
    const file = safeM3PathV3(directory, f);
    ensure(fs.statSync(file).size <= (f.startsWith('raw/') ? spec.limits.maxRawBytesPerCell : spec.limits.maxSummaryBytes), 'M3_V3_VERIFIER_ARTIFACT_CAP');
    ensure(hashR2(fs.readFileSync(file)) === h, 'M3_V3_ARTIFACT_HASH');
  }
  for (const f of ['registration.json', 'report.json', 'summaries.json']) {
    ensure(m.files[f], 'M3_V3_REQUIRED_ARTIFACT');
  }

  const read = (f) => JSON.parse(fs.readFileSync(safeM3PathV3(directory, f)));
  const reg = read('registration.json');
  const report = read('report.json');
  ensure(reg.format === 'stressforge-r2-m3-run-registration-v3' && typeof report.testOnly === 'boolean' && reg.testOnly === report.testOnly, 'M3_V3_KIND_PROVENANCE');
  ensure(reg.runId === m.runId && report.runId === m.runId && reg.packageSha256 === m.packageSha256 && report.packageSha256 === m.packageSha256, 'M3_V3_SAVED_LINEAGE');
  ensure(report.stage8Complete === false && report.acceptance === false && report.productionCalibrated === false, 'M3_V3_NO_SIMULATOR_ACCEPTANCE');

  if (report.preflight !== null) {
    ensure(m.files['preflight.json'] && hashR2(read('preflight.json')) === hashR2(report.preflight), 'M3_V3_PREFLIGHT_COPY_DISAGREEMENT');
  } else {
    ensure(!m.files['preflight.json'], 'M3_V3_PREFLIGHT_COPY_DISAGREEMENT');
  }

  let expectedPacerBinarySha256 = null;
  if (report.pacerBuild !== null && report.pacerBuild !== undefined) {
    ensure(m.files[PACER_PROVENANCE_FILENAME], 'M3_V3_PACER_PROVENANCE_MISSING');
    const prov = read(PACER_PROVENANCE_FILENAME);
    ensure(
      prov.format === 'stressforge-m3-highres-pacer-build-provenance-v1' &&
        prov.runId === report.runId &&
        prov.packageSha256 === report.packageSha256 &&
        prov.binarySha256 === report.pacerBuild.binarySha256 &&
        m.files[PACER_PROVENANCE_FILENAME] === report.pacerBuild.provenanceSha256 &&
        prov.exitCode === 0 &&
        prov.noGlobalTimerMutation === true,
      'M3_V3_PACER_PROVENANCE_MISMATCH',
    );
    expectedPacerBinarySha256 = prov.binarySha256;
  } else {
    ensure(!m.files[PACER_PROVENANCE_FILENAME], 'M3_V3_UNEXPECTED_PACER_PROVENANCE');
  }

  const summaries = read('summaries.json');
  const values = [];
  for (const p of makePlansR2()) {
    const entries = report.artifacts.filter((a) => a.cellId === p.cell.cellId);
    ensure(entries.length === 1, 'M3_V3_ARTIFACT_IDENTITY');
    const a = entries[0];
    if (a.notExecuted) {
      ensure(!a.file && a.executed !== true, 'M3_V3_NOT_EXECUTED_CONTRADICTION');
      values.push({ dispatch: { cell: p.cell }, notExecuted: true });
      continue;
    }
    if (!a.file) {
      ensure(a.executed === true && a.rawUnavailable === true && report.classification === 'inconclusive', 'M3_V3_MISSING_RAW');
      values.push({ dispatch: { cell: p.cell }, notExecuted: true });
      continue;
    }
    ensure(a.file === 'raw/' + p.cell.cellId + '.json' && m.files[a.file] === a.sha256, 'M3_V3_RAW_MANIFEST');
    const raw = read(a.file);
    ensure(raw.kind === (report.testOnly ? 'synthetic-timing-feasibility-r2' : 'physical-timing-feasibility-r2'), 'M3_V3_RAW_KIND_PROVENANCE');
    ensure(raw.cellId === p.cell.cellId && raw.runId === report.runId, 'M3_V3_RAW_LINEAGE');
    const previous = summaries.find((s) => s.cell?.cellId === p.cell.cellId);
    const validation = validateTimingCellV3CleanupV3(p, raw, {
      sourceStable: previous?.sourceStable === true,
      expectedPacerBinarySha256,
    });
    values.push(validation);
    if (previous) ensure(hashR2(previous) === hashR2(validation), 'M3_V3_SAVED_VALIDATION_DISAGREEMENT');
    ensure(m.files['plans/' + p.cell.cellId + '.json'] && hashR2(read('plans/' + p.cell.cellId + '.json')) === hashR2(p), 'M3_V3_SAVED_PLAN');
  }

  const computed = classifyCellsR2(values);
  if (report.classification !== 'inconclusive') {
    ensure(
      (report.testOnly && computed.classification === 'timing_screen_passed_on_this_host_once' ? 'synthetic_timing_screen_passed' : computed.classification) ===
        report.classification,
      'M3_V3_REPORT_CLASSIFICATION',
    );
  }

  if (!report.testOnly) {
    const pkgPath = safeM3PathV3(ROOT, M3_V3_NAMESPACE.packet);
    const pkg = JSON.parse(fs.readFileSync(pkgPath));
    validateM3ProposalV3(pkg);
    const receiptPath = safeM3PathV3(ROOT, M3_V3_NAMESPACE.receipt);
    const receipt = JSON.parse(fs.readFileSync(receiptPath));
    const registration = JSON.parse(fs.readFileSync(safeM3PathV3(ROOT, M3_V3_NAMESPACE.registration)));
    const ledger = JSON.parse(fs.readFileSync(safeM3PathV3(ROOT, M3_V3_NAMESPACE.output + '/' + M3_V3_NAMESPACE.ledger)));
    assertM3SavedPackageIdentityV3(pkg, reg, report);
    authorizationR2(receipt, { stage: 'stageC' });
    ensure(path.resolve(directory) === safeM3PathV3(ROOT, M3_V3_NAMESPACE.output + '/' + report.runId), 'M3_V3_PHYSICAL_RUN_DIRECTORY');
    ensure(
      receipt.m3Integration === true &&
        receipt.m3HighResPacerV3 === true &&
        receipt.pacerBuildAuthorized === true &&
        receipt.noGlobalTimerMutation === true &&
        receipt.pacerSourceSha256 === pkg.pacerBuildSpec.sourceSha256 &&
        receipt.compilerSha256 === PINNED_CSC_SHA256 &&
        receipt.approvedRunId === report.runId &&
        receipt.packageSha256 === reg.packageSha256 &&
        receipt.finalSourceInventorySha256 === reg.inventorySha256 &&
        hashR2(fs.readFileSync(receiptPath)) === reg.receiptSha256,
      'M3_V3_OWNER_AUTHORIZATION_CHAIN',
    );
    ensure(
      registration.state === 'independently-reviewed' &&
        registration.packageSha256 === reg.packageSha256 &&
        registration.approvedRunId === report.runId &&
        registration.sourceInventorySha256 === reg.inventorySha256 &&
        ledger.testOnly === false &&
        ledger.runId === report.runId &&
        ledger.packageSha256 === reg.packageSha256 &&
        ledger.inventorySha256 === reg.inventorySha256,
      'M3_V3_LEDGER_REGISTRATION_CHAIN',
    );
    ensure(
      hashR2(fs.readFileSync(pkgPath)) === reg.packageSha256 &&
        hashR2(reg.sourcePins) === hashR2(pkg.sourcePins) &&
        hashR2(reg.runtime) === hashR2(pkg.runtime),
      'M3_V3_SAVED_PACKAGE_PROVENANCE',
    );
    const hasExecutedRaw = report.artifacts.some((a) => Boolean(a.file));
    if (hasExecutedRaw || report.classification !== 'inconclusive') {
      ensure(report.pacerBuild !== null && Boolean(m.files[PACER_PROVENANCE_FILENAME]), 'M3_V3_PHYSICAL_PACER_BUILD_REQUIRED');
    }
    if (m.files[PACER_PROVENANCE_FILENAME]) {
      const prov = read(PACER_PROVENANCE_FILENAME);
      ensure(
        prov.compilerSha256 === PINNED_CSC_SHA256 &&
          prov.sourceSha256 === pkg.pacerBuildSpec.sourceSha256 &&
          prov.binaryFile === M3_V3_NAMESPACE.pacerBinary &&
          Array.isArray(prov.flags) &&
          hashR2(prov.flags) === hashR2([...PACER_BUILD_FLAGS]) &&
          (prov.stdout ?? '') === '' &&
          (prov.stderr ?? '') === '' &&
          prov.peMachine === 0x8664 &&
          prov.peSubsystem === 2,
        'M3_V3_PHYSICAL_PACER_PROVENANCE',
      );
      const binPath = safeM3PathV3(ROOT, M3_V3_NAMESPACE.pacerBinary);
      const binBuf = fs.readFileSync(binPath);
      ensure(hashR2(binBuf) === prov.binarySha256, 'M3_V3_PHYSICAL_PACER_BINARY_SHA');
      verifyPeWinExeHeaderV3(binBuf);
    }
  }

  if (report.classification === 'timing_screen_passed_on_this_host_once') {
    ensure(
      !report.reason &&
        report.preflight?.valid === true &&
        report.preflight?.cleanupComplete === true &&
        report.preflight?.acPower === true &&
        report.pacerBuild !== null &&
        !report.testOnly,
      'M3_V3_PHYSICAL_EVIDENCE_REQUIRED',
    );
  }

  return {
    verified: true,
    classification: report.classification,
    testOnly: report.testOnly,
    files: Object.keys(m.files).length,
    pacerBinarySha256: expectedPacerBinarySha256,
    nativeExecuted: false,
    stage8Complete: false,
  };
}
