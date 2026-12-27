import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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

async function loadAndSyntaxCheckModule(src, tmpDir, tag) {
  const filePath = path.join(tmpDir, `${tag}.mjs`);
  fs.writeFileSync(filePath, adaptSource(src), 'utf8');
  const syntaxRes = spawnSync(process.execPath, ['--check', filePath], { encoding: 'utf8' });
  if (syntaxRes.status !== 0) {
    return { syntaxOk: false, moduleLoaded: false, mod: null, loadError: syntaxRes.stderr || 'SYNTAX_FAILED' };
  }
  try {
    const mod = await import(`${pathToFileURL(filePath).href}?t=${Date.now()}-${Math.random()}`);
    return { syntaxOk: true, moduleLoaded: true, mod, loadError: null };
  } catch (err) {
    return { syntaxOk: true, moduleLoaded: false, mod: null, loadError: String(err?.message ?? err) };
  }
}

const baseDesign = JSON.parse(fs.readFileSync(DESIGN_PATH, 'utf8'));
const followupDesign = JSON.parse(fs.readFileSync(FOLLOWUP_DESIGN_PATH, 'utf8'));

function runDirectUnitTests(mod) {
  // 1. Aggregate family imbalance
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
  assert.ok(err1?.startsWith('HELDOUT_AGGREGATE_WINDOW_FAMILY_IMBALANCE'), `DIRECT_FAMILY:${err1}`);

  // 2. Aggregate load imbalance
  const badLoad = structuredClone(badFam);
  badLoad.aggregateFamilyByWindow.early = { C: 3, V: 3 };
  badLoad.aggregateFamilyByWindow.late = { C: 3, V: 3 };
  badLoad.aggregateLoadByWindow.middle = { '0.20': 3, '0.50': 3, '0.80': 0 };
  let err2 = null;
  try { mod.checkAggregateWindowCounts(badLoad); } catch (e) { err2 = e.message; }
  assert.ok(err2?.startsWith('HELDOUT_AGGREGATE_WINDOW_LOAD_IMBALANCE'), `DIRECT_LOAD:${err2}`);

  // 3. Pair coverage
  const badPair = structuredClone(badLoad);
  badPair.aggregateLoadByWindow.middle = { '0.20': 2, '0.50': 2, '0.80': 2 };
  badPair.aggregateFamilyLoadByWindow.early = { 'C/0.20': 2, 'C/0.50': 1, 'C/0.80': 0, 'V/0.20': 1, 'V/0.50': 1, 'V/0.80': 1 };
  let err3 = null;
  try { mod.checkAggregateWindowCounts(badPair); } catch (e) { err3 = e.message; }
  assert.ok(err3?.startsWith('HELDOUT_WINDOW_FAMILY_LOAD_PAIR_COVERAGE'), `DIRECT_PAIR:${err3}`);

  // 4. Prior seed reuse
  let err4 = null;
  try { mod.checkSeedsUniqueAndDisjoint([followupDesign.seeds.legacy[0]], followupDesign); } catch (e) { err4 = e.message; }
  assert.ok(err4?.startsWith('SEED_UNIQUE_AND_DISJOINT_FROM_PRIOR:PRIOR_REUSED'), `DIRECT_PRIOR_SEED:${err4}`);

  // 5. Direct seed-mapping missing-ID check (unmasked by SEED_COUNTS)
  const spMissing = structuredClone(baseDesign.seedPolicy);
  spMissing.heldoutStreamSeeds.pop();
  let err5 = null;
  try { mod.validateSeedMappings(spMissing, followupDesign); } catch (e) { err5 = e.message; }
  assert.ok(err5?.startsWith('SEED_MAPPING_MISSING_ID'), `DIRECT_MISSING_SEED:${err5}`);

  // 6. Direct declared-max exact check
  const ppMax = structuredClone(baseDesign.physicalPlan);
  ppMax.maxSingleCaptureWorkMs = 215000;
  let err6 = null;
  try { mod.validateDeclaredMaxWork(ppMax, 265000); } catch (e) { err6 = e.message; }
  assert.ok(err6?.startsWith('DECLARED_MAX_CAPTURE_WORK_MISMATCH'), `DIRECT_DECLARED_MAX:${err6}`);

  // 7. Direct fit warmup-only check (unmasked by measurementMs)
  const ppFitW = structuredClone(baseDesign.physicalPlan);
  ppFitW.fitBatches[0].warmupMs = 21000;
  let err7 = null;
  try { mod.validatePhaseDurations(ppFitW); } catch (e) { err7 = e.message; }
  assert.ok(err7?.startsWith('PHASE_DURATION_INVALID:FIT_VALUE'), `DIRECT_FIT_WARMUP:${err7}`);

  // 8. Direct heldout warmup-only check (unmasked by measurementMs)
  const ppHoW = structuredClone(baseDesign.physicalPlan);
  ppHoW.heldoutBatches[0].warmupMs = 21000;
  let err8 = null;
  try { mod.validatePhaseDurations(ppHoW); } catch (e) { err8 = e.message; }
  assert.ok(err8?.startsWith('PHASE_DURATION_INVALID:HELDOUT_COMMON'), `DIRECT_HELDOUT_WARMUP:${err8}`);
}

const MUTATIONS = [
  // Original 8
  { id: 'CM_01_RELAX_AGGREGATE_FAMILY_TO_GE2', find: 'f.C === 3 && f.V === 3,', replace: 'f.C >= 2 && f.V >= 2,' },
  { id: 'CM_02_BYPASS_WITHIN_BATCH_WINDOW_FAMILY', find: 'win.C === 1 && win.V === 1,', replace: 'true,' },
  { id: 'CM_03_BYPASS_AGGREGATE_LOAD_BALANCE', find: 'l[rho] === 2,', replace: 'true,' },
  { id: 'CM_04_BYPASS_FAMILY_LOAD_PAIR_COVERAGE', find: 'p[fl] === 1,', replace: 'true,' },
  { id: 'CM_05_BYPASS_REPLICATE_MATCH', find: 'parsed.rep === expectedRep,', replace: 'true,' },
  { id: 'CM_06_BYPASS_RECOMPUTED_WORK_TOTALS', find: 'physicalPlan.totalPlannedWorkMs === totalPlannedWorkMs,', replace: 'true,' },
  { id: 'CM_07_ALLOW_AUTHORIZATION_ACTIVE', find: 'auth.physicalExecution === false &&', replace: 'true &&' },
  { id: 'CM_08_ALLOW_PRIOR_SEED_REUSE', find: "check(newSeeds.every(s => !priorSeeds.has(s)), 'SEED_UNIQUE_AND_DISJOINT_FROM_PRIOR:PRIOR_REUSED');", replace: '// bypassed' },

  // New 6 covering the 3 reproduced V2 gaps
  { id: 'CM_09_BYPASS_SEED_DUPLICATE_ID', find: "check(!seenIds.has(e.cellId), `SEED_MAPPING_DUPLICATE_ID:${groupName}:${e.cellId}`);", replace: '// bypassed' },
  { id: 'CM_10_BYPASS_SEED_METADATA_CHECK', find: "check(e[f] === exp[f], `SEED_MAPPING_METADATA_MISMATCH:${groupName}:${e.cellId}:${f}:expected=${exp[f]}:actual=${e[f]}`);", replace: '// bypassed' },
  { id: 'CM_11_BYPASS_SEED_KEY_BINDING', find: "check(e.key === exp.key, `SEED_MAPPING_KEY_MISMATCH:${groupName}:${e.cellId}:expected=${exp.key}:actual=${e.key}`);", replace: '// bypassed' },
  { id: 'CM_12_BYPASS_DECLARED_MAX_EXACT_MATCH', find: 'physicalPlan.maxSingleCaptureWorkMs === actualMaxCaptureWorkMs,', replace: 'true,' },
  { id: 'CM_13_BYPASS_FIT_PHASE_CONSTANTS', find: 'fb.warmupMs === fitExp.warmupMs &&', replace: 'true &&' },
  { id: 'CM_14_BYPASS_HELDOUT_PHASE_CONSTANTS', find: 'hb.warmupMs === REGISTERED_PHASE_DURATIONS.heldoutC.warmupMs &&', replace: 'true &&' },
];

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-conf-mut-v3-'));
const results = [];
try {
  const baseLoaded = await loadAndSyntaxCheckModule(baseSrc, tmpDir, 'baseline');
  assert.ok(baseLoaded.syntaxOk && baseLoaded.moduleLoaded, `Baseline load failed: ${baseLoaded.loadError}`);
  baseLoaded.mod.validateDesign(structuredClone(baseDesign), followupDesign);
  const baseRejected = baseLoaded.mod.runInvalidDesignTests(structuredClone(baseDesign), followupDesign);
  runDirectUnitTests(baseLoaded.mod);
  assert.equal(baseRejected.length, 45, `Expected 45 invalid-design regressions, got ${baseRejected.length}`);

  for (const m of MUTATIONS) {
    assert.ok(baseSrc.includes(m.find), `Mutation target not found for ${m.id}: ${m.find}`);
    const mutatedSrc = baseSrc.replace(m.find, m.replace);
    assert.notEqual(mutatedSrc, baseSrc, `Mutation produced no diff for ${m.id}`);
    const loaded = await loadAndSyntaxCheckModule(mutatedSrc, tmpDir, m.id);
    if (!loaded.syntaxOk || !loaded.moduleLoaded) {
      results.push({ id: m.id, syntaxOk: loaded.syntaxOk, moduleLoaded: loaded.moduleLoaded, detected: false, detectionKind: 'INVALID_MUTATION_LOAD_ERROR', detectedBy: loaded.loadError });
      continue;
    }
    let detected = false;
    let detectedBy = null;
    try {
      loaded.mod.runInvalidDesignTests(structuredClone(baseDesign), followupDesign);
      runDirectUnitTests(loaded.mod);
    } catch (err) {
      detected = true;
      detectedBy = String(err?.message ?? err).slice(0, 180);
    }
    results.push({
      id: m.id,
      syntaxOk: true,
      moduleLoaded: true,
      detected,
      detectionKind: detected ? 'BEHAVIORAL' : 'ESCAPED',
      detectedBy,
    });
  }
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

const behavioralCount = results.filter(r => r.detected && r.detectionKind === 'BEHAVIORAL').length;
const report = {
  format: 'RL_SV_CONFIRMATORY_DESIGN_MUTATIONS_R1',
  revision: 'R1-VERIFIER-HARDENING-V3',
  runAt: new Date().toISOString(),
  baselinePassed: true,
  baselineInvalidDesignCases: 45,
  mutationsTotal: results.length,
  mutationsDetectedBehavioral: behavioralCount,
  allDetectedBehavioral: behavioralCount === results.length,
  results,
};
fs.writeFileSync(OUT_PATH, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report, null, 2));
if (!report.allDetectedBehavioral) process.exit(1);
