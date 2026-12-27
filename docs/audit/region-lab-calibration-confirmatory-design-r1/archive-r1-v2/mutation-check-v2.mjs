import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const VERIFIER_PATH = path.join(HERE, 'verify-design.mjs');
const DESIGN_PATH = path.join(HERE, 'design.json');
const FOLLOWUP_DESIGN_PATH = path.join(ROOT, 'docs/audit/region-lab-calibration-followup-design-r1/design.json');
const OUT_PATH = path.join(HERE, 'mutations.json');

const baseSrc = fs.readFileSync(VERIFIER_PATH, 'utf8');
const contractUrl = pathToFileURL(path.join(ROOT, 'calibration/region-lab/pilots/service-variability-followup-r1/contract.mjs')).href;
const receiptUrl = pathToFileURL(path.join(ROOT, 'calibration/region-lab/pilots/service-variability-followup-exec-r1/receipt-gate.mjs')).href;

function adaptSource(src) {
  return src
    .replace("const ROOT = path.resolve(HERE, '../../..');", `const ROOT = ${JSON.stringify(ROOT)};`)
    .replace("'../../../calibration/region-lab/pilots/service-variability-followup-r1/contract.mjs'", JSON.stringify(contractUrl))
    .replace("'../../../calibration/region-lab/pilots/service-variability-followup-exec-r1/receipt-gate.mjs'", JSON.stringify(receiptUrl));
}

async function loadVerifierModule(src, tmpDir, tag) {
  const filePath = path.join(tmpDir, `${tag}.mjs`);
  fs.writeFileSync(filePath, adaptSource(src), 'utf8');
  return import(`${pathToFileURL(filePath).href}?t=${Date.now()}-${Math.random()}`);
}

const baseDesign = JSON.parse(fs.readFileSync(DESIGN_PATH, 'utf8'));
const followupDesign = JSON.parse(fs.readFileSync(FOLLOWUP_DESIGN_PATH, 'utf8'));

function runDirectAggregateUnitTest(mod) {
  // 1. Direct unit test: 2C/4V aggregate imbalance must fail HELDOUT_AGGREGATE_WINDOW_FAMILY_IMBALANCE
  const badFam = {
    perBatchWindows: [
      { batchId: 'heldout-1', early: { C: 1, V: 1 }, middle: { C: 1, V: 1 }, late: { C: 1, V: 1 } },
      { batchId: 'heldout-2', early: { C: 1, V: 1 }, middle: { C: 1, V: 1 }, late: { C: 1, V: 1 } },
      { batchId: 'heldout-3', early: { C: 1, V: 1 }, middle: { C: 1, V: 1 }, late: { C: 1, V: 1 } },
    ],
    aggregateFamilyByWindow: { early: { C: 2, V: 4 }, middle: { C: 3, V: 3 }, late: { C: 4, V: 2 } },
    aggregateLoadByWindow: {
      early: { '0.20': 2, '0.50': 2, '0.80': 2 },
      middle: { '0.20': 2, '0.50': 2, '0.80': 2 },
      late: { '0.20': 2, '0.50': 2, '0.80': 2 },
    },
    aggregateFamilyLoadByWindow: {
      early: { 'C/0.20': 1, 'C/0.50': 1, 'C/0.80': 1, 'V/0.20': 1, 'V/0.50': 1, 'V/0.80': 1 },
      middle: { 'C/0.20': 1, 'C/0.50': 1, 'C/0.80': 1, 'V/0.20': 1, 'V/0.50': 1, 'V/0.80': 1 },
      late: { 'C/0.20': 1, 'C/0.50': 1, 'C/0.80': 1, 'V/0.20': 1, 'V/0.50': 1, 'V/0.80': 1 },
    },
  };
  let err1 = null;
  try { mod.checkAggregateWindowCounts(badFam); } catch (e) { err1 = e.message; }
  assert.ok(err1?.startsWith('HELDOUT_AGGREGATE_WINDOW_FAMILY_IMBALANCE'), `Expected family error, got ${err1}`);

  // 2. Direct unit test: load != 2 must fail HELDOUT_AGGREGATE_WINDOW_LOAD_IMBALANCE
  const badLoad = structuredClone(badFam);
  badLoad.aggregateFamilyByWindow.early = { C: 3, V: 3 };
  badLoad.aggregateFamilyByWindow.late = { C: 3, V: 3 };
  badLoad.aggregateLoadByWindow.middle = { '0.20': 3, '0.50': 3, '0.80': 0 };
  let err2 = null;
  try { mod.checkAggregateWindowCounts(badLoad); } catch (e) { err2 = e.message; }
  assert.ok(err2?.startsWith('HELDOUT_AGGREGATE_WINDOW_LOAD_IMBALANCE'), `Expected load error, got ${err2}`);

  // 3. Direct unit test: pair != 1 must fail HELDOUT_WINDOW_FAMILY_LOAD_PAIR_COVERAGE
  const badPair = structuredClone(badLoad);
  badPair.aggregateLoadByWindow.middle = { '0.20': 2, '0.50': 2, '0.80': 2 };
  badPair.aggregateFamilyLoadByWindow.early = { 'C/0.20': 2, 'C/0.50': 1, 'C/0.80': 0, 'V/0.20': 1, 'V/0.50': 1, 'V/0.80': 1 };
  let err3 = null;
  try { mod.checkAggregateWindowCounts(badPair); } catch (e) { err3 = e.message; }
  assert.ok(err3?.startsWith('HELDOUT_WINDOW_FAMILY_LOAD_PAIR_COVERAGE'), `Expected pair error, got ${err3}`);

  // 4. Direct unit test: prior seed reuse must fail checkSeedsUniqueAndDisjoint()
  let err4 = null;
  try { mod.checkSeedsUniqueAndDisjoint([followupDesign.seeds.legacy[0]], followupDesign); } catch (e) { err4 = e.message; }
  assert.ok(err4?.startsWith('SEED_UNIQUE_AND_DISJOINT_FROM_PRIOR:PRIOR_REUSED'), `Expected prior seed error, got ${err4}`);
}

const MUTATIONS = [
  {
    id: 'CM_01_RELAX_AGGREGATE_FAMILY_TO_GE2',
    find: 'f.C === 3 && f.V === 3,',
    replace: 'f.C >= 2 && f.V >= 2,',
  },
  {
    id: 'CM_02_BYPASS_WITHIN_BATCH_WINDOW_FAMILY',
    find: 'win.C === 1 && win.V === 1,',
    replace: 'true,',
  },
  {
    id: 'CM_03_BYPASS_AGGREGATE_LOAD_BALANCE',
    find: 'l[rho] === 2,',
    replace: 'true,',
  },
  {
    id: 'CM_04_BYPASS_FAMILY_LOAD_PAIR_COVERAGE',
    find: 'p[fl] === 1,',
    replace: 'true,',
  },
  {
    id: 'CM_05_BYPASS_REPLICATE_MATCH',
    find: 'parsed.rep === expectedRep,',
    replace: 'true,',
  },
  {
    id: 'CM_06_BYPASS_RECOMPUTED_WORK_TOTALS',
    find: 'physicalPlan.totalPlannedWorkMs === totalPlannedWorkMs,',
    replace: 'true,',
  },
  {
    id: 'CM_07_ALLOW_AUTHORIZATION_ACTIVE',
    find: 'auth.physicalExecution === false &&',
    replace: 'true &&',
  },
  {
    id: 'CM_08_ALLOW_PRIOR_SEED_REUSE',
    find: "check(newSeeds.every(s => !priorSeeds.has(s)), 'SEED_UNIQUE_AND_DISJOINT_FROM_PRIOR:PRIOR_REUSED');",
    replace: '// bypassed',
  },
];

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-mut-'));
const results = [];
try {
  // Baseline MUST pass both full regression suite and direct aggregate unit test.
  const baseMod = await loadVerifierModule(baseSrc, tmpDir, 'baseline');
  baseMod.validateDesign(structuredClone(baseDesign), followupDesign);
  const baseRejected = baseMod.runInvalidDesignTests(structuredClone(baseDesign), followupDesign);
  runDirectAggregateUnitTest(baseMod);
  const baselinePassed = baseRejected.length === 27;
  assert.ok(baselinePassed, `Expected 27 invalid-design rejections on baseline, got ${baseRejected.length}`);

  for (const m of MUTATIONS) {
    assert.ok(baseSrc.includes(m.find), `Mutation target not found for ${m.id}: ${m.find}`);
    const mutatedSrc = baseSrc.replace(m.find, m.replace);
    assert.notEqual(mutatedSrc, baseSrc, `Mutation produced no diff for ${m.id}`);
    const mod = await loadVerifierModule(mutatedSrc, tmpDir, m.id);
    let detected = false;
    let detectedBy = null;
    try {
      mod.runInvalidDesignTests(structuredClone(baseDesign), followupDesign);
      runDirectAggregateUnitTest(mod);
    } catch (err) {
      detected = true;
      detectedBy = String(err?.message ?? err).slice(0, 160);
    }
    results.push({ id: m.id, detected, detectedBy });
  }
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

const detectedCount = results.filter(r => r.detected).length;
const report = {
  format: 'RL_SV_CONFIRMATORY_DESIGN_MUTATIONS_R1',
  runAt: new Date().toISOString(),
  baselinePassed: true,
  baselineInvalidDesignCases: 27,
  mutationsTotal: results.length,
  mutationsDetected: detectedCount,
  allDetected: detectedCount === results.length,
  results,
};
fs.writeFileSync(OUT_PATH, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report, null, 2));
if (!report.allDetected) process.exit(1);
