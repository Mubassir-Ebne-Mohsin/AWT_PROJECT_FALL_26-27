// Reproduces both R1.2.2 TAP verifier defects strictly against UNTOUCHED
// docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.2/verifier-gate.mjs
// using in-memory mutations of both saved R1.2.2 TAP reports.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  VERDICT_PASS,
  VERIFIER_LIMITS,
  evaluateOverallVerdict,
  evaluateSuiteResult,
} from '../region-lab-calibration-confirmatory-observer-watchdog-r1.2.2/verifier-gate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const R122_AUD = path.resolve(HERE, '../region-lab-calibration-confirmatory-observer-watchdog-r1.2.2');

const candClean = fs.readFileSync(path.join(R122_AUD, 'candidate-r1.2.2.tap'), 'utf8').replace(/\r\n/g, '\n');
const wdClean = fs.readFileSync(path.join(R122_AUD, 'watchdog-r1.2.2.tap'), 'utf8').replace(/\r\n/g, '\n');

function duplicateTest1OverTest2(tap) {
  const m1 = tap.match(/^ok 1 - .+$/m);
  const m2 = tap.match(/^ok 2 - .+$/m);
  if (!m1 || !m2) throw new Error('TEST_1_OR_2_NOT_FOUND');
  return tap.replace(m2[0], m1[0]);
}

function evalPair(name, candTap, wdTap) {
  const candidateGate = evaluateSuiteResult({
    name: `${name}:candidate-47`,
    tapText: candTap,
    exitCode: 0,
    signal: null,
    timedOut: false,
    errorCode: null,
    parentElapsedMs: 115888.184,
    expectedTests: 47,
    maxTimeoutMs: VERIFIER_LIMITS.candidateSuiteTimeoutMs,
    policyLimitMs: VERIFIER_LIMITS.candidateSuiteTimeoutMs,
  });
  const watchdogGate = evaluateSuiteResult({
    name: `${name}:watchdog-23`,
    tapText: wdTap,
    exitCode: 0,
    signal: null,
    timedOut: false,
    errorCode: null,
    parentElapsedMs: 53049.637,
    expectedTests: 23,
    maxTimeoutMs: VERIFIER_LIMITS.watchdogSuiteTimeoutMs,
    policyLimitMs: VERIFIER_LIMITS.watchdogSuiteTimeoutMs,
  });
  const verdict = evaluateOverallVerdict({
    beforeBaselineOk: true,
    afterBaselineOk: true,
    isolationOk: true,
    syntaxOk: true,
    reproOk: true,
    candidateGate,
    watchdogGate,
    mutationGate: {
      baselinePassed: true,
      baselineDurationMs: 53131,
      allDetectedBehavioral: true,
      rules: {
        heapMiB: 256,
        concurrency: 1,
        baselineTimeoutMs: 180000,
        syntaxTimeoutMs: 30000,
        targetedTimeoutMs: 120000,
      },
    },
    preservationOk: true,
  });
  return { candidateOk: candidateGate.ok, watchdogOk: watchdogGate.ok, verdict };
}

const dupCand = evalPair('dup_cand', duplicateTest1OverTest2(candClean), wdClean);
const dupWd = evalPair('dup_wd', candClean, duplicateTest1OverTest2(wdClean));
const bailCand = evalPair('bail_cand', candClean + 'Bail out! synthetic failure\n', wdClean);
const bailWd = evalPair('bail_wd', candClean, wdClean + 'Bail out! synthetic failure\n');
const bareBailCand = evalPair('bare_bail_cand', candClean + 'Bail out!\n', wdClean);
const bareBailWd = evalPair('bare_bail_wd', candClean, wdClean + 'Bail out!\n');

const report = {
  format: 'RL_SV_CONFIRMATORY_R1_2_2_VERIFIER_DEFECTS_REPRO',
  runAt: new Date().toISOString(),
  baseline: 'docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.2/verifier-gate.mjs',
  cases: {
    duplicate_candidate_test2_as_test1: { ...dupCand, reproduced: dupCand.candidateOk === true && dupCand.verdict === VERDICT_PASS },
    duplicate_watchdog_test2_as_test1: { ...dupWd, reproduced: dupWd.watchdogOk === true && dupWd.verdict === VERDICT_PASS },
    bailout_candidate_appended: { ...bailCand, reproduced: bailCand.candidateOk === true && bailCand.verdict === VERDICT_PASS },
    bailout_watchdog_appended: { ...bailWd, reproduced: bailWd.watchdogOk === true && bailWd.verdict === VERDICT_PASS },
    bare_bailout_candidate_appended: { ...bareBailCand, reproduced: bareBailCand.candidateOk === true && bareBailCand.verdict === VERDICT_PASS },
    bare_bailout_watchdog_appended: { ...bareBailWd, reproduced: bareBailWd.watchdogOk === true && bareBailWd.verdict === VERDICT_PASS },
  },
};
report.allReproduced = Object.values(report.cases).every(c => c.reproduced);

fs.writeFileSync(path.join(HERE, 'repro-r1.2.2-verifier-defects.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report, null, 2));
if (!report.allReproduced) process.exit(1);
