import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import {
  VERSION, R2_VERSION, R2_RULES_SHA256, RULES,
  check, freeze, hash, receiptSchema, statusSeparationSchema,
} from './eng-contract.mjs';
import { ENG_CASE_ORDER, makeEngPlan } from './eng-plan.mjs';
import { collectEngCase } from './collector.mjs';
import { CELL_ORDER, PREDICTION_SEEDS, makePlan, heldoutDurationMs } from '../service-variability-r2/plan.mjs';
import { validateFit, validatePlan } from '../service-variability-r2/contract.mjs';
import { verifyCollection } from '../service-variability-r2/collector.mjs';
import { fitService, evaluateCampaign } from '../service-variability-r2/analysis.mjs';
import { buildScenario } from '../service-variability-r2/adapter.mjs';
import { createBinding } from '../service-variability-r2/binding.mjs';

const repoRoot = fs.realpathSync(fileURLToPath(new URL('../../../../', import.meta.url)));
const baseline = JSON.parse(fs.readFileSync(new URL('./baseline.json', import.meta.url), 'utf8'));

const shaFile = file => {
  const fd = fs.openSync(file, 'r');
  const buffer = Buffer.alloc(64 * 1024);
  const h = createHash('sha256');
  try {
    let count;
    while ((count = fs.readSync(fd, buffer, 0, buffer.length, null))) h.update(buffer.subarray(0, count));
    return h.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
};

export function verifyProtectedBaseline() {
  check(baseline.head === 'ba246e651c7b4adc1f2ebe364bd28dfeb5819f20', 'BASELINE_HEAD');
  check(baseline.files.length === 172, 'BASELINE_COUNT');
  for (const row of baseline.files) {
    check(typeof row.path === 'string' && !row.path.includes('..') && !row.path.includes('\\') && !path.isAbsolute(row.path) && !/(^|\/)\.env(?:\.|$)/.test(row.path), 'BASELINE_PATH');
    const resolved = path.resolve(repoRoot, row.path);
    check(fs.realpathSync(resolved) === resolved && shaFile(resolved) === row.sha256, 'PROTECTED_SOURCE_CHANGED:' + row.path);
  }
  for (const exe of baseline.nativeHelpers) {
    const resolved = path.resolve(repoRoot, exe.path);
    check(fs.realpathSync(resolved) === resolved && shaFile(resolved) === exe.sha256, 'NATIVE_HELPER_CHANGED:' + exe.path);
  }
  return freeze({ verified: true, files: baseline.files.length, nativeHelpers: baseline.nativeHelpers.length, baselineHash: hash(baseline) });
}

export function verifyPacketStructure(packet, packetSha256, { fileSha = shaFile } = {}) {
  check(packet && packet.format === 'RL_SV_ENG_PACKET_R3', 'PACKET_FORMAT');
  check(packet.version === VERSION, 'PACKET_VERSION');
  check(packet.rulesSha256 === R2_RULES_SHA256 && hash(packet.rules) === R2_RULES_SHA256, 'PACKET_RULES_DRIFT');
  check(JSON.stringify(packet.caseOrder) === JSON.stringify(ENG_CASE_ORDER), 'PACKET_CASE_ORDER_MISMATCH');
  check(Array.isArray(packet.cases) && packet.cases.length === ENG_CASE_ORDER.length, 'PACKET_CASE_COUNT');
  for (let i = 0; i < ENG_CASE_ORDER.length; i++) {
    const expected = makeEngPlan(ENG_CASE_ORDER[i]);
    const entry = packet.cases[i];
    check(entry.caseId === expected.caseId && entry.planHash === expected.planHash, 'PACKET_PLAN_HASH_MISMATCH:' + ENG_CASE_ORDER[i]);
  }
  check(Array.isArray(packet.sourcePins) && packet.sourcePins.length > 0, 'PACKET_SOURCE_PINS_MISSING');
  for (const pin of packet.sourcePins) {
    check(typeof pin.path === 'string' && !pin.path.includes('..') && !path.isAbsolute(pin.path), 'PACKET_PIN_PATH_INVALID');
    const abs = path.resolve(repoRoot, pin.path);
    check(fs.existsSync(abs) && fileSha(abs) === pin.sha256, 'PACKET_SOURCE_CHANGED:' + pin.path);
  }
  check(hash(packet.sourcePins) === packet.sourcePinsSha256, 'PACKET_SOURCE_PINS_DIGEST_MISMATCH');
  return freeze({ verified: true, packetSha256, sourcePins: packet.sourcePins.length, cases: packet.cases.length });
}

export function verifyPacketAndReceipt(packet, packetSha256, receipt, { attemptExists = false } = {}) {
  const struct = verifyPacketStructure(packet, packetSha256);
  const r = receiptSchema.parse(receipt);
  check(r.packetSha256 === packetSha256, 'RECEIPT_PACKET_MISMATCH');
  check(r.baselineHash === packet.baselineHash, 'RECEIPT_BASELINE_MISMATCH');
  check(r.rulesSha256 === R2_RULES_SHA256, 'RECEIPT_RULES_MISMATCH');
  check(r.authorized === true && r.physicalExecutionAuthorized === true && r.attemptsAuthorized === 1, 'RECEIPT_NOT_AUTHORIZED');
  check(!attemptExists, 'ATTEMPT_ALREADY_CONSUMED');
  return freeze({ ...struct, receiptAuthorized: true });
}

// Recomputes and binds an entire 4-case engineering evidence bundle (Links 1-4 + 9).
export function verifyEngineeringBundle(bundle, { expectedMode = 'SYNTHETIC' } = {}) {
  check(bundle && bundle.format === 'RL_SV_ENG_BUNDLE_R3', 'BUNDLE_FORMAT');
  check(bundle.version === VERSION, 'BUNDLE_VERSION');
  check(bundle.rulesSha256 === R2_RULES_SHA256, 'BUNDLE_RULES_DRIFT');
  check(bundle.runId && typeof bundle.runId === 'string', 'BUNDLE_RUN_ID');

  // Status separation strictly enforced.
  const status = statusSeparationSchema.parse(bundle.status);
  check(status.numericalAccepted === false && status.releaseAccepted === false && status.productionCalibrated === false, 'STATUS_SEPARATION_VIOLATION');

  // Case order & identity.
  check(Array.isArray(bundle.cases) && bundle.cases.length === ENG_CASE_ORDER.length, 'BUNDLE_CASE_COUNT');
  const seen = new Set();
  const replayed = [];
  for (let i = 0; i < ENG_CASE_ORDER.length; i++) {
    const expectedId = ENG_CASE_ORDER[i];
    const item = bundle.cases[i];
    check(item && item.caseId === expectedId && !seen.has(item.caseId), 'BUNDLE_CASE_ORDER_OR_DUPLICATE');
    seen.add(item.caseId);
    check(item.runId === bundle.runId, 'CROSS_RUN_ARTIFACT');
    check(item.packetSha256 === bundle.packetSha256, 'CROSS_PACKET_ARTIFACT');

    const expectedPlan = makeEngPlan(expectedId);
    check(item.capture && item.capture.planHash === expectedPlan.planHash, 'BUNDLE_PLAN_HASH_MISMATCH');
    check(item.capture.captureMode === expectedMode, 'SYNTHETIC_PHYSICAL_RELABEL_REJECTED');

    // Recompute capture hash and replay semantic validation from raw fields.
    const { captureHash, ...captureBody } = item.capture;
    check(hash(captureBody) === captureHash, 'CAPTURE_HASH_TAMPERED');

    const fresh = collectEngCase(
      expectedPlan,
      {
        captureMode: item.capture.captureMode,
        physicalExecuted: item.capture.physicalExecuted,
        physicalEvidenceToken: item.capture.physicalEvidenceToken,
        rows: item.capture.rows,
        remainingBusy: item.capture.closure.remainingBusy,
        remainingQueued: item.capture.closure.remainingQueued,
      },
      item.capture.monitoring,
      {
        handshake: item.capture.handshake,
        cleanupProof: item.capture.cleanup,
        allowedMode: expectedMode,
      },
    );
    check(fresh.captureHash === captureHash, 'CAPTURE_SEMANTIC_MISMATCH');
    replayed.push(fresh);
  }

  const allValid = replayed.every(c => c.engineeringValid);
  check(status.engineeringValid === allValid, 'ENGINEERING_VERDICT_MISMATCH');
  return freeze({
    verified: true,
    casesVerified: replayed.length,
    engineeringValid: allValid,
    numericalAccepted: false,
    releaseAccepted: false,
    productionCalibrated: false,
    bundleHash: hash(replayed.map(c => c.captureHash)),
  });
}

// Complete 9-link campaign evidence-binding verifier (R2 positive-stub numerical matrix).
// Semantically recomputes EVERY link from authoritative inputs — hash equality alone is never sufficient.
export function verifyCampaignBundle(bundle, { expectedProvenance = 'SYNTHETIC_OFFLINE' } = {}) {
  // Link 1: Protocol, version, rules, and baseline source identity.
  check(bundle && bundle.format === 'RL_SV_CAMPAIGN_BUNDLE_R3', 'CAMPAIGN_FORMAT');
  check(bundle.version === R2_VERSION, 'CAMPAIGN_VERSION_MISMATCH');
  check(bundle.rulesSha256 === R2_RULES_SHA256, 'CAMPAIGN_RULES_DRIFT');
  check(bundle.provenance === expectedProvenance, 'SYNTHETIC_PHYSICAL_RELABEL_REJECTED');
  check(bundle.productionCalibrated === false, 'PRODUCTION_CALIBRATED_FORBIDDEN');
  check(bundle.releaseAccepted === false, 'RELEASE_ACCEPTED_FORBIDDEN');

  const engineBinding = createBinding();
  check(bundle.baselineHash === engineBinding.identity.baselineHash, 'CAMPAIGN_BASELINE_MISMATCH');

  // Link 2-5: Separate app/stub fitting populations and frozen fit artifacts for C and V.
  const verifiedFits = {};
  for (const family of ['C', 'V']) {
    const fitPlanId = `fit/${family}`;
    const entry = bundle.fits?.[family];
    check(entry && entry.plan && entry.capture && entry.fit, 'FIT_BUNDLE_MISSING:' + family);
    const plan = validatePlan(entry.plan);
    check(plan.cellId === fitPlanId && plan.phase === 'fit' && plan.family === family, 'FIT_PLAN_IDENTITY');
    const regeneratedFitPlan = makePlan(fitPlanId, null);
    check(plan.planHash === regeneratedFitPlan.planHash, 'FIT_PLAN_STREAM_MISMATCH');
    check(entry.capture.captureMode === (expectedProvenance === 'SYNTHETIC_OFFLINE' ? 'SYNTHETIC' : 'PHYSICAL'), 'SYNTHETIC_PHYSICAL_RELABEL_REJECTED');
    if (expectedProvenance === 'SYNTHETIC_OFFLINE') {
      check(entry.capture.physicalExecuted === false && entry.capture.physicalProvenanceVerified === false, 'SYNTHETIC_CANNOT_CLAIM_PHYSICAL');
    }
    const verifiedCap = verifyCollection(plan, entry.capture);
    const recomputedFit = fitService(plan, verifiedCap);
    const claimedFit = validateFit(entry.fit);
    check(recomputedFit.fitHash === claimedFit.fitHash, 'FIT_RECOMPUTE_MISMATCH:' + family);
    check(recomputedFit.samplesHash === claimedFit.samplesHash && recomputedFit.stubSamplesHash === claimedFit.stubSamplesHash, 'FIT_SAMPLE_HASH_MISMATCH');
    verifiedFits[family] = recomputedFit;
  }

  // Link 6-8: Fixed held-out order, fitting-derived rate/duration, scenarios, profiles, inputHash, M/D & all 3 seeds.
  const expectedOrder = CELL_ORDER.slice(2);
  check(Array.isArray(bundle.cells) && bundle.cells.length === expectedOrder.length, 'CAMPAIGN_CELL_COUNT');
  const evaluatedRecords = [];
  const schemaMod = engineBinding.load('v2/scenario-v2.ts');

  for (let i = 0; i < expectedOrder.length; i++) {
    const cellId = expectedOrder[i];
    const family = cellId.split('/')[1];
    const fit = verifiedFits[family];
    const cell = bundle.cells[i];
    check(cell && cell.cellId === cellId, 'CAMPAIGN_CELL_ORDER_MISMATCH');
    check(cell.runId === bundle.runId, 'CROSS_RUN_ARTIFACT');

    const expectedPlan = makePlan(cellId, fit);
    const claimedPlan = validatePlan(cell.plan);
    check(claimedPlan.planHash === expectedPlan.planHash, 'HELDOUT_PLAN_MISMATCH:' + cellId);
    check(claimedPlan.fitHash === fit.fitHash, 'HELDOUT_FIT_BINDING_MISMATCH');
    check(Math.abs(claimedPlan.rateRps - claimedPlan.rho * 1000 / fit.totalMeanMs) <= 1e-12, 'APP_ONLY_OR_WRONG_LOAD_DENOMINATOR');
    check(claimedPlan.measurementMs === heldoutDurationMs(fit), 'HELDOUT_WINDOW_MISMATCH');

    const verifiedCap = verifyCollection(expectedPlan, cell.capture);
    check(verifiedCap.captureMode === (expectedProvenance === 'SYNTHETIC_OFFLINE' ? 'SYNTHETIC' : 'PHYSICAL'), 'SYNTHETIC_PHYSICAL_RELABEL_REJECTED');

    check(Array.isArray(cell.predictions?.M) && Array.isArray(cell.predictions?.D), 'PREDICTIONS_MISSING');
    check(cell.predictions.M.length === 3 && cell.predictions.D.length === 3, 'PREDICTION_SEED_COUNT');

    const mMetrics = [];
    const dMetrics = [];
    for (const candidate of ['M', 'D']) {
      for (let s = 0; s < PREDICTION_SEEDS.length; s++) {
        const seed = PREDICTION_SEEDS[s];
        const pred = cell.predictions[candidate][s];
        check(pred && pred.candidate === candidate && pred.seed === seed, 'PREDICTION_CANDIDATE_OR_SEED_MISMATCH');
        check(pred.planHash === expectedPlan.planHash && pred.fitHash === fit.fitHash, 'PREDICTION_PROVENANCE_MISMATCH');
        check(pred.acceptance === false && pred.productionCalibrated === false, 'PREDICTION_FLAG_VIOLATION');

        const rebuiltScenario = buildScenario(expectedPlan, fit, candidate, seed);
        check(rebuiltScenario.profiles.every(p => p.origin === 'custom'), 'TRUSTED_PROFILE_IMPERSONATION');
        check(hash(rebuiltScenario) === pred.scenarioHash, 'SCENARIO_HASH_MISMATCH');
        const { input } = schemaMod.adaptRegionalScenarioV2(rebuiltScenario);
        check(hash(input) === pred.inputHash, 'ADAPTED_INPUT_HASH_MISMATCH');

        // Link 9: Recompute metrics from raw prediction summary & verify conservation.
        const sum = pred.raw?.summary;
        check(sum && sum.offeredRequests === sum.successfulRequests + sum.failedRequests + sum.unresolvedRequests, 'PREDICTION_CONSERVATION_FAILED');
        check(sum.successfulRequests >= RULES.minSuccesses && Number.isFinite(sum.latency?.p95Ms), 'PREDICTION_SAMPLE_FLOOR');
        const expectedMetrics = {
          offered: sum.offeredRequests,
          successes: sum.successfulRequests,
          failures: sum.failedRequests,
          unresolved: sum.unresolvedRequests,
          throughputRps: sum.successfulRequests / (expectedPlan.measurementMs / 1000),
          errorRate: sum.errorRateRatio,
          p50Ms: sum.latency.p50Ms,
          p95Ms: sum.latency.p95Ms,
        };
        check(hash(expectedMetrics) === hash(pred.metrics), 'PREDICTION_METRICS_TAMPERED');
        if (candidate === 'M') mMetrics.push(expectedMetrics);
        else dMetrics.push(expectedMetrics);
      }
    }

    if (family === 'C') {
      check(hash(mMetrics) === hash(dMetrics), 'CONSTANT_FAMILY_PARITY_BROKEN');
    }

    evaluatedRecords.push({
      cellId,
      provenance: expectedProvenance,
      seeds: [...PREDICTION_SEEDS],
      measured: verifiedCap.metrics,
      M: mMetrics,
      D: dMetrics,
    });
  }

  const verdict = evaluateCampaign(evaluatedRecords);
  check(verdict.acceptance === false && verdict.productionCalibrated === false, 'VERDICT_STATUS_VIOLATION');
  return freeze({
    verified: true,
    linksVerified: 9,
    cellsVerified: evaluatedRecords.length,
    predictionsVerified: evaluatedRecords.length * 6,
    fitsVerified: Object.fromEntries(Object.entries(verifiedFits).map(([k, v]) => [k, v.fitHash])),
    verdict,
    engineeringValid: bundle.engineeringValid === true,
    numericalAccepted: false,
    releaseAccepted: false,
    productionCalibrated: false,
  });
}
