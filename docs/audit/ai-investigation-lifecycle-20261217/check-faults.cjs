const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '../../..'), backend = path.join(root, 'nest-boilerplate/nest-boilerplate');
const source = path.join(backend, 'src/modules/ai/investigation');
const ts = require(path.join(backend, 'node_modules/typescript'));
const tests = ['investigation-core.spec.ts', 'investigation.service.spec.ts', 'investigation-boundary.spec.ts'].map(p => 'src/modules/ai/investigation/' + p);
const faults = [
  { id: 'owner-bound-read', file: 'investigation.store.ts', from: 'if (row.ownerId !== owner)', to: 'if (false)', test: 'checks stored ownership' },
  { id: 'stale-source', file: 'investigation.service.ts', from: 'if (!same(current.binding, b))', to: 'if (false)', test: 'refuses stale baselines' },
  { id: 'execution-budget', file: 'investigation.service.ts', from: 'if (counts.running || counts.executions >= INVESTIGATION_EXECUTION.dailyExecutions)', to: 'if (counts.running)', test: 'enforces daily draft and execution budgets' },
  { id: 'exact-result-identity', file: 'investigation.runner.ts', from: 'if (!parsed.success || parsed.data.engineVersion !== r.packet.binding.engineVersion || parsed.data.fingerprint !== candidate.snapshotHash)', to: 'if (!parsed.success)', test: 'rejects mismatched result' },
  { id: 'workload-comparability', file: 'investigation.runner.ts', from: 'if (candidate.comparison === "same_workload")', to: 'if (true)', test: 'retains failures and worse results' },
  { id: 'durable-approval', file: 'investigation.service.ts', from: 'r.approval = approval; r.status = "running";', to: 'r.approval = null; r.status = "running";', test: 'reopens a saved plan' },
];
const originals = new Map(faults.map(f => [f.file, fs.readFileSync(path.join(source, f.file))]));
function run(name, pattern) {
  const output = path.join(__dirname, name + '.json');
  const args = ['--max-old-space-size=640', path.join(backend, 'node_modules/jest/bin/jest.js'), '--runInBand', '--runTestsByPath', ...tests, '--json', '--outputFile=' + output];
  if (pattern) args.push('--testNamePattern=' + pattern);
  const result = spawnSync(process.execPath, args, { cwd: backend, encoding: 'utf8', timeout: 180000 });
  fs.writeFileSync(path.join(__dirname, name + '.log'), (result.stdout || '') + (result.stderr || ''));
  assert.equal(result.signal, null, name + ' terminated');
  assert.ok(fs.existsSync(output), name + ' produced no structured test result');
  return { result, report: JSON.parse(fs.readFileSync(output, 'utf8')) };
}
const baseline = run('baseline-tests');
assert.equal(baseline.result.status, 0, 'Baseline must pass before faults');
assert.equal(baseline.report.numPassedTests, 57);
const evidence = [];
try {
  for (const fault of faults) {
    const file = path.join(source, fault.file), original = originals.get(fault.file);
    assert.equal(fs.readFileSync(file).equals(original), true, 'Concurrent source edit: stop');
    const text = original.toString('utf8'); assert.ok(text.includes(fault.from), fault.id + ': missing target');
    const mutant = text.replace(fault.from, fault.to);
    const checked = ts.transpileModule(mutant, { reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, experimentalDecorators: true } });
    assert.equal((checked.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
    fs.writeFileSync(file, mutant);
    try {
      const runResult = run('fault-' + fault.id, fault.test);
      assert.equal(runResult.result.status, 1, fault.id + ' not detected');
      assert.ok(runResult.report.numFailedTests > 0, fault.id + ' failed to execute a regression');
      evidence.push({ id: fault.id, syntaxValid: true, detected: true, failingTests: runResult.report.numFailedTests });
      console.log(fault.id + ': detected');
    } finally {
      assert.equal(fs.readFileSync(file, 'utf8'), mutant, 'Concurrent edit during fault check: stop without overwriting');
      fs.writeFileSync(file, original);
    }
  }
} finally {
  for (const [file, bytes] of originals) assert.equal(fs.readFileSync(path.join(source, file)).equals(bytes), true, 'Source restoration failed');
}
const report = { scope: 'OFFLINE_LIFECYCLE_ONLY', baselineTests: baseline.report.numPassedTests, faults: evidence,
  sourceRestored: true, sourceHashes: [...originals].map(([file, bytes]) => ({ file, sha256: crypto.createHash('sha256').update(bytes).digest('hex') })) };
fs.writeFileSync(path.join(__dirname, 'fault-results.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ baselinePassed: true, tests: baseline.report.numPassedTests, faultsDetected: evidence.length, sourceRestored: true }));
