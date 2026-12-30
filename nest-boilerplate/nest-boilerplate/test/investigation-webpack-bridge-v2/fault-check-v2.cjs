'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repoRoot = path.resolve(__dirname, '../../../..');
const auditDir = path.join(repoRoot, 'docs/audit/ai-investigation-webpack-bridge-v2-20261220');
const tests = [
  path.join(__dirname, 'css-bridge-v2.test.cjs'),
  path.join(__dirname, 'integration-v2.test.cjs'),
];

fs.mkdirSync(auditDir, { recursive: true });

function runNode(args, extraEnv = {}) {
  return spawnSync(process.execPath, args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 20000,
    maxBuffer: 2 * 1024 * 1024,
    env: { ...process.env, ...extraEnv },
  });
}

// 1. Syntax check every .cjs file in this directory.
const cjsFiles = fs
  .readdirSync(__dirname)
  .filter((name) => name.endsWith('.cjs'))
  .sort();
const syntaxResults = [];
for (const name of cjsFiles) {
  const fullPath = path.join(__dirname, name);
  const res = runNode(['--check', fullPath]);
  syntaxResults.push({
    file: name,
    ok: res.status === 0,
    status: res.status,
    stderr: (res.stderr || '').trim(),
  });
}
fs.writeFileSync(
  path.join(auditDir, 'syntax-verification.json'),
  JSON.stringify({ allPassed: syntaxResults.every((r) => r.ok), files: syntaxResults }, null, 2) + '\n',
);
if (syntaxResults.some((r) => !r.ok)) {
  console.error('SYNTAX_CHECK_FAILED', JSON.stringify(syntaxResults));
  process.exit(2);
}

// 2. Run passing baseline offline suite.
const baseline = runNode(['--max-old-space-size=192', '--test', ...tests]);
fs.writeFileSync(path.join(auditDir, 'offline-tests.tap'), (baseline.stdout || '') + (baseline.stderr || ''));
if (baseline.status !== 0) {
  console.error('BASELINE_FAILED');
  console.error(baseline.stdout);
  console.error(baseline.stderr);
  process.exit(2);
}

// 3. Run every syntax-valid deliberate fault mutation.
const { names } = require('./fault-preload-v2.cjs');
const preloadPath = path.join(__dirname, 'fault-preload-v2.cjs');
const results = [];

for (const name of names) {
  const res = runNode(
    ['--max-old-space-size=192', '--require', preloadPath, '--test', ...tests],
    { SF_CSS_BRIDGE_V2_FAULT: name },
  );
  const output = (res.stdout || '') + (res.stderr || '');
  fs.writeFileSync(path.join(auditDir, `fault-${name}.tap`), output);
  const applied = output.includes(`FAULT_APPLIED:${name}`);
  const assertionFailed = output.includes('AssertionError');
  results.push({
    name,
    status: res.status,
    applied,
    assertionFailed,
    detected: res.status === 1 && applied && assertionFailed,
  });
}

const summary = {
  baselinePassed: true,
  syntaxFilesPassed: syntaxResults.length,
  faultsTotal: results.length,
  faultsDetected: results.filter((r) => r.detected).length,
  results,
};
fs.writeFileSync(path.join(auditDir, 'fault-results.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 2));

if (results.some((r) => !r.detected)) {
  process.exitCode = 2;
}
