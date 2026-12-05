/**
 * Strictly read-only offline verifier for saved postgres-stability-r2 runs.
 * Replays every raw cell through summarizePgCellR2 (r1 validity + V3 highResPacer + hostBroker proofs)
 * and replays analyze() across all 18 cells, verifying manifest hashes and physical receipt/ledger lineage.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PG_STABILITY_SHA, analyze, ensure, hash, loadPacket, plans } from './pg-stability-core.mjs';
import {
  FROZEN_PG_R2_BINARIES,
  PG_R2_NAMESPACE,
  ROOT,
  safePgR2Path,
  validatePgR2Proposal,
} from './pg-stability-r2v2-binding.mjs';
import { fileHash } from './pg-stability-native.mjs';
import { summarizePgCellR2 } from './pg-stability-r2v2-runtime.mjs';
import { assertPgR2Preflight } from './pg-stability-r2v2-guards.mjs';

export function verifyPgSavedRunR2(directory) {
  ensure(!fs.lstatSync(directory).isSymbolicLink(), 'R2_VERIFY_SYMLINK');
  const packet = loadPacket();
  const allPlans = plans(packet);
  const manifestPath = safePgR2Path(directory, 'manifest.json');
  ensure(fs.statSync(manifestPath).size <= packet.transport.maxResultBytes, 'R2_MANIFEST_CAP');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  ensure(manifest?.files && typeof manifest.files === 'object', 'R2_MANIFEST_SCHEMA');

  const allowed = new Set([
    'registration.json',
    'summaries.json',
    'report.json',
    'preflight.json',
    'native-runtime.json',
    ...allPlans.flatMap((p) => ['plans/' + p.cell.cellId + '.json', 'raw/' + p.cell.cellId + '.json']),
  ]);
  for (const [f, h] of Object.entries(manifest.files)) {
    ensure(allowed.has(f), 'R2_MANIFEST_FOREIGN_FILE');
    const full = safePgR2Path(directory, f);
    ensure(fs.statSync(full).size <= (f.startsWith('raw/') ? packet.transport.maxRawBytesPerCell : packet.transport.maxResultBytes), 'R2_FILE_CAP');
    ensure(fileHash(full) === h, 'R2_ARTIFACT_HASH');
  }
  for (const req of ['registration.json', 'summaries.json', 'report.json']) {
    ensure(manifest.files[req], 'R2_REQUIRED_ARTIFACT');
  }

  const read = (f) => JSON.parse(fs.readFileSync(safePgR2Path(directory, f), 'utf8'));
  const reg = read('registration.json');
  const report = read('report.json');
  const summaries = read('summaries.json');

  ensure(reg.format === 'stressforge-pg-stability-r2-run-registration-v1' && typeof report.testOnly === 'boolean' && reg.testOnly === report.testOnly, 'R2_KIND_PROVENANCE');
  ensure(report.format === 'stressforge-pg-stability-r2-report-v1' && report.parentProposalSha256 === PG_STABILITY_SHA, 'R2_REPORT_FORMAT');
  ensure(reg.runId === manifest.runId && report.runId === manifest.runId && reg.packageSha256 === manifest.packageSha256 && report.packageSha256 === manifest.packageSha256, 'R2_LINEAGE');
  ensure(report.acceptance === false && report.productionCalibrated === false && report.stage8Complete === false, 'R2_NO_ACCEPTANCE');
  ensure(manifest.files['registration.json'] === report.registrationSha256, 'R2_REGISTRATION_HASH');

  if (report.preflight !== null) {
    ensure(manifest.files['preflight.json'] && hash(read('preflight.json')) === hash(report.preflight), 'R2_PREFLIGHT_COPY');
  } else {
    ensure(!manifest.files['preflight.json'], 'R2_PREFLIGHT_COPY');
  }

  const expectedPacerSha = report.testOnly ? null : Object.values(FROZEN_PG_R2_BINARIES)[2];
  const recomputedSummaries = [];

  for (const p of allPlans) {
    ensure(manifest.files['plans/' + p.cell.cellId + '.json'] && hash(read('plans/' + p.cell.cellId + '.json')) === hash(p), 'R2_SAVED_PLAN');
    const entries = report.artifacts.filter((a) => a.cellId === p.cell.cellId);
    ensure(entries.length === 1, 'R2_ARTIFACT_IDENTITY');
    const a = entries[0];
    if(a.rawUnavailable) {
      ensure(a.executed===true&&!a.file&&report.classification==='inconclusive','R2_RAW_UNAVAILABLE_STATE');
      continue;
    }
    if (a.notExecuted) {
      ensure(!a.file && a.executed !== true, 'R2_NOT_EXECUTED_CONTRADICTION');
      continue;
    }
    ensure(a.file === 'raw/' + p.cell.cellId + '.json' && manifest.files[a.file] === a.sha256, 'R2_RAW_MANIFEST');
    const raw = read(a.file);

    const lineage=raw.runId===report.runId&&raw.cellId===p.cell.cellId&&raw.kind===(report.testOnly?'synthetic-pg-stability-r1':'physical-pg-stability-r1');
    if(!lineage) {ensure(a.invalidEvidence===true&&report.classification==='inconclusive','R2_RAW_LINEAGE');continue;}
    const summary = summarizePgCellR2(raw, p, packet, { expectedPacerBinarySha256: expectedPacerSha });
    recomputedSummaries.push(summary);
    const savedSummary = summaries.find((s) => s.cell?.cellId === p.cell.cellId);
    ensure(savedSummary && hash(savedSummary) === hash(summary), 'R2_SAVED_SUMMARY_DISAGREEMENT');
  }

  ensure(summaries.length === recomputedSummaries.length, 'R2_SUMMARY_COUNT');
  const recomputedAnalysis = analyze(recomputedSummaries, packet);
  ensure(hash(recomputedAnalysis.contrasts) === hash(report.contrasts), 'R2_CONTRASTS_DISAGREEMENT');
  ensure(hash(recomputedAnalysis.flags) === hash(report.flags), 'R2_FLAGS_DISAGREEMENT');

  if (report.classification !== 'inconclusive') {
    assertPgR2Preflight(report.preflight,{physical:!report.testOnly,packet});
    ensure(!report.abortProof||report.abortProof.cleanupComplete===true,'R2_ABORT_CLEANUP_FAILED');
    ensure(
      report.clusterCleanup?.stopped === true &&
        report.clusterCleanup?.listenerAbsent === true &&
        report.sourceStable === true &&
        !report.reason &&
        report.issues.length === 0,
      'R2_CLASSIFICATION_CONTRADICTION',
    );
    const expectedClass =
      report.testOnly && recomputedAnalysis.classification === 'stationary_candidate_only'
        ? 'synthetic_stationary_candidate_only'
        : recomputedAnalysis.classification;
    ensure(report.classification === expectedClass, 'R2_CLASSIFICATION_DISAGREEMENT');
  }

  if (!report.testOnly) {
    const pkgPath = safePgR2Path(ROOT, PG_R2_NAMESPACE.packet);
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    validatePgR2Proposal(pkg, { root: ROOT });
    ensure(pkg.runId===report.runId&&pkg.inventorySha256===reg.inventorySha256,'R2_SAVED_PACKAGE_IDENTITY');
    const receiptPath = safePgR2Path(ROOT, PG_R2_NAMESPACE.receipt);
    const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
    const registration = JSON.parse(fs.readFileSync(safePgR2Path(ROOT, PG_R2_NAMESPACE.registration), 'utf8'));
    const ledger = JSON.parse(fs.readFileSync(safePgR2Path(ROOT, PG_R2_NAMESPACE.output + '/' + PG_R2_NAMESPACE.ledger), 'utf8'));
    ensure(path.resolve(directory) === safePgR2Path(ROOT, PG_R2_NAMESPACE.output + '/' + report.runId), 'R2_PHYSICAL_RUN_DIR');
    const [helperSha, brokerSha, pacerSha] = Object.values(FROZEN_PG_R2_BINARIES);
    ensure(
      receipt.pgStabilityR2 === true &&
        receipt.m3V3FrozenRuntimeAuthorized === true &&
        receipt.noGlobalTimerMutation === true &&
        receipt.powerHelperV2Sha256 === helperSha &&
        receipt.brokerV5Sha256 === brokerSha &&
        receipt.highResPacerV1Sha256 === pacerSha &&
        receipt.approvedRunId === report.runId &&
        receipt.packageSha256 === reg.packageSha256 &&
        receipt.finalSourceInventorySha256 === reg.inventorySha256 &&
        fileHash(receiptPath) === reg.receiptSha256,
      'R2_OWNER_AUTHORIZATION_CHAIN',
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
      'R2_LEDGER_REGISTRATION_CHAIN',
    );
    ensure(
      fileHash(pkgPath) === reg.packageSha256 &&
        hash(reg.sourcePins) === hash(pkg.sourcePins) &&
        hash(reg.runtime) === hash(pkg.runtime),
      'R2_SAVED_PACKAGE_PROVENANCE',
    );
  }

  return {
    verified: true,
    classification: report.classification,
    testOnly: report.testOnly,
    files: Object.keys(manifest.files).length,
    cellsVerified: recomputedSummaries.length,
    nativeExecuted: false,
    stage8Complete: false,
  };
}
