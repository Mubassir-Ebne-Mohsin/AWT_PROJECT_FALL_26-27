/**
 * Deliberate syntax-valid source-fault suite for acceptance-v21.
 * Copies acceptance-v21 into a disposable temp directory inside the repo-adjacent os.tmpdir(),
 * mutates one target source predicate at a time, and verifies the offline test suite FAILS on every mutant.
 * NEVER modifies any repository source file!
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {hashFileV20} from '../integrity-v20/pinned-file.mjs';
import {buildOfflineCellSpecsV21, precomputeAll14OfflineRawsV21} from './fixture.mjs';

const srcDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(srcDir, '../../..');

const mutations = [
  {
    id: 'FAULT-01_RELAX_RAM_LIMIT',
    file: 'contract.mjs',
    find: 'availableMiB: 2048,',
    replace: 'availableMiB: 1536,',
    pattern: 'V21 contract freezes 14 cells',
  },
  {
    id: 'FAULT-02_ENABLE_AUTO_RETRY',
    file: 'contract.mjs',
    find: 'retry: false,',
    replace: 'retry: true,',
    pattern: 'V21 contract freezes 14 cells',
  },
  {
    id: 'FAULT-03_CLAIM_PRODUCTION_CALIBRATED',
    file: 'evaluation.mjs',
    find: "productionCalibrated: false, // Controlled acceptance is NEVER production calibration.",
    replace: "productionCalibrated: true, // MUTATED FAULT",
    pattern: 'evaluator rejects broken aggregate',
  },
  {
    id: 'FAULT-04_SKIP_FULL_TIER_SAMPLE_FLOOR',
    file: 'evaluation.mjs',
    find: "if (!enough) failures.push('INSUFFICIENT_SUCCESSFUL_SAMPLES_FULL_TIER');",
    replace: "if (false && !enough) failures.push('INSUFFICIENT_SUCCESSFUL_SAMPLES_FULL_TIER');",
    pattern: 'evaluator rejects broken aggregate',
  },
  {
    id: 'FAULT-05_SKIP_DNS_FALLBACK_DOMINANCE',
    file: 'evaluation.mjs',
    find: "if (!pass) failures.push('DNS_FALLBACK_DOMINANCE:rep' + rep);",
    replace: "if (false && !pass) failures.push('DNS_FALLBACK_DOMINANCE:rep' + rep);",
    pattern: 'evaluator rejects broken aggregate',
  },
  {
    id: 'FAULT-06_SKIP_BREAKER_OPEN_CHECK',
    file: 'evaluation.mjs',
    find: "add('breaker.exercisedOpen', ob.transitionsToOpen, L.breaker.minTransitionsToOpen, 0, ob.transitionsToOpen >= L.breaker.minTransitionsToOpen, 'conservation');",
    replace: "add('breaker.exercisedOpen', ob.transitionsToOpen, L.breaker.minTransitionsToOpen, 0, true, 'conservation');",
    pattern: 'evaluator rejects broken aggregate',
  },
  {
    id: 'FAULT-07_SKIP_RAW_SHA_CHECK',
    file: 'evaluation.mjs',
    find: 'summary.rawFileSha256 !== expectedRawSha256 ||',
    replace: 'false ||',
    pattern: 'child raw file SHA-256 does not match',
  },
  {
    id: 'FAULT-08_SKIP_LOW_SUCCESS_FLOOR',
    file: 'evaluation.mjs',
    find: "if (observed.successfulSampleCount < r.lowSuccessTierMinSuccessful) failures.push('LOW_SUCCESS_TIER_SUCCESS_BELOW_FLOOR');",
    replace: "if (false) failures.push('LOW_SUCCESS_TIER_SUCCESS_BELOW_FLOOR');",
    pattern: 'evaluator rejects broken aggregate',
  },
  {
    id: 'FAULT-09_SKIP_CLOCK_REVERSAL_CHECK',
    file: 'loopback-driver.mjs',
    find: "if (!Number.isFinite(t) || t < previous) throw Error('LIVE_CLOCK_REVERSED');",
    replace: "if (!Number.isFinite(t)) throw Error('LIVE_CLOCK_REVERSED');",
    pattern: 'precision scheduler rejects reversed clock',
  },
  {
    id: 'FAULT-10_SKIP_RAM_GATE_LATCH',
    file: 'host-gate.mjs',
    find: "r.availableMiB < acceptanceLimitsV21.availableMiB ||",
    replace: "r.availableMiB < 512 ||",
    pattern: 'host gate enforces 2048 MiB',
  },
  {
    id: 'FAULT-11_CORRUPT_REFERENCE_BREAKER',
    file: 'reference-cell.mjs',
    find: "if (config.breaker) breaker = createReferenceBreaker(config.breaker, port('breaker', 2));",
    replace: "if (false && config.breaker) breaker = createReferenceBreaker(config.breaker, port('breaker', 2));",
    pattern: 'evaluator rejects broken aggregate',
  },
  {
    id: 'FAULT-12_SKIP_PARENT_NODE_VERSION_CHECK',
    file: 'authority.mjs',
    find: "runtime.version !== 'v24.14.1' ||",
    replace: "false ||",
    pattern: 'CLI arg parser and parent runtime guard',
  },
];

function snapshotRepoHashes() {
  const files = fs.readdirSync(srcDir).filter(n => n.endsWith('.mjs')).sort();
  return Object.fromEntries(files.map(n => [n, hashFileV20(path.join(srcDir, n))]));
}

const beforeHashes = snapshotRepoHashes();

// Baseline run directly against unmodified repo sources
const baseline = spawnSync(process.execPath, ['--test', path.join(srcDir, 'acceptance-v21.test.mjs')], {
  cwd: repoRoot,
  encoding: 'utf8',
});
if (baseline.status !== 0) {
  console.error(baseline.stdout, baseline.stderr);
  throw Error('FAULT_SUITE_BASELINE_FAILED');
}

const results = [];
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-v21-faults-'));
try {
  // Precompute deterministic unmodified offline specs/raws once in tempRoot for mutants that do NOT touch reference-cell.mjs or contract.mjs.
  const {modelSha256, specs} = buildOfflineCellSpecsV21(repoRoot);
  const raws = await precomputeAll14OfflineRawsV21();
  const cachePath = path.join(tempRoot, 'offline-cache.json');
  fs.writeFileSync(
    cachePath,
    JSON.stringify({
      modelSha256,
      specs,
      raws: raws.map(r => ({raw: r.raw, bytesB64: r.bytes.toString('base64'), sha256: r.sha256, peakInFlight: r.peakInFlight, clockPending: r.clockPending})),
    }),
    'utf8'
  );

  for (const m of mutations) {
    const caseDir = path.join(tempRoot, m.id);
    fs.mkdirSync(caseDir, {recursive: true});
    const siblings = {
      '../stage9-qualification/': 'file:///' + path.join(repoRoot, 'calibration/region-lab/stage9-qualification').replace(/\\/g, '/') + '/',
      '../integrity-v20/': 'file:///' + path.join(repoRoot, 'calibration/region-lab/integrity-v20').replace(/\\/g, '/') + '/',
      '../monitoring-v19/': 'file:///' + path.join(repoRoot, 'calibration/region-lab/monitoring-v19').replace(/\\/g, '/') + '/',
    };
    const canUseCache = !['reference-cell.mjs', 'contract.mjs', 'loopback-driver.mjs'].includes(m.file);
    for (const name of fs.readdirSync(srcDir).filter(n => n.endsWith('.mjs'))) {
      let text = fs.readFileSync(path.join(srcDir, name), 'utf8');
      for (const [rel, absUrl] of Object.entries(siblings)) {
        text = text.replaceAll(`'${rel}`, `'${absUrl}`).replaceAll(`"${rel}`, `"${absUrl}`);
      }
      text = text.replace(
        "const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');",
        `const repoRoot = ${JSON.stringify(repoRoot)};`
      );
      if (canUseCache && name === 'fixture.mjs') {
        text = `import fsCache from 'node:fs';\n` + text;
        text = text.replace(
          'export function buildOfflineCellSpecsV21(repository = repoRoot) {',
          `const __cache = JSON.parse(fsCache.readFileSync(${JSON.stringify(cachePath)}, 'utf8'));\nexport function buildOfflineCellSpecsV21(repository = repoRoot) { return {modelSha256: __cache.modelSha256, specs: __cache.specs}; }\nfunction __unusedBuild(repository = repoRoot) {`
        );
        text = text.replace(
          'export async function precomputeAll14OfflineRawsV21() {',
          `export async function precomputeAll14OfflineRawsV21() { return __cache.raws.map(r => ({raw: r.raw, bytes: Buffer.from(r.bytesB64, 'base64'), sha256: r.sha256, peakInFlight: r.peakInFlight, clockPending: r.clockPending})); }\nasync function __unusedRaws() {`
        );
      }
      if (name === m.file) {
        if (!text.includes(m.find)) throw Error('MUTATION_TARGET_NOT_FOUND:' + m.id);
        text = text.replace(m.find, m.replace);
      }
      fs.writeFileSync(path.join(caseDir, name), text, 'utf8');
    }
    const syntax = spawnSync(process.execPath, ['--check', path.join(caseDir, m.file)], {encoding: 'utf8'});
    if (syntax.status !== 0) throw Error('MUTATION_INVALID_SYNTAX:' + m.id + ':' + syntax.stderr);
    const run = spawnSync(
      process.execPath,
      ['--test', '--test-name-pattern', m.pattern, path.join(caseDir, 'acceptance-v21.test.mjs')],
      {
        cwd: repoRoot,
        encoding: 'utf8',
      }
    );
    const detected = run.status !== 0;
    results.push({
      id: m.id,
      file: m.file,
      syntaxValid: true,
      exitCode: run.status,
      detected,
    });
    if (!detected) throw Error('MUTATION_ESCAPED:' + m.id);
  }
} finally {
  fs.rmSync(tempRoot, {recursive: true, force: true});
}

const afterHashes = snapshotRepoHashes();
if (JSON.stringify(beforeHashes) !== JSON.stringify(afterHashes)) {
  throw Error('REPO_SOURCE_MODIFIED_DURING_FAULT_CHECK');
}

console.log(
  JSON.stringify(
    {
      scope: 'OFFLINE_SOURCE_FAULT_DETECTION_V21',
      baselinePassed: true,
      repoBytesUnchanged: true,
      totalFaults: results.length,
      detectedFaults: results.filter(r => r.detected).length,
      allDetected: results.every(r => r.detected),
      results,
    },
    null,
    2
  )
);
