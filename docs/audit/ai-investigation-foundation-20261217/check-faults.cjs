const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const Module = require('node:module');
const root = path.resolve(__dirname, '../../..');
const backend = path.join(root, 'nest-boilerplate/nest-boilerplate');
const src = path.join(backend, 'src');
const corePath = path.join(src, 'modules/ai/investigation/investigation-core.ts');
const faults = [
  ['baseline-hash', 'inputFingerprint(snapshot, binding.engineVersion) === binding.inputHash', 'true'],
  ['current-baseline', 'canonical(currentBinding) === canonical(this.packet.binding)', 'true'],
  ['plan-approval', 'approval.expectedPlanRevision === plan.revision && approval.planHash === plan.hash', 'true'],
  ['proposed-selection', 'proposed.has(id)', 'true'],
  ['known-evidence', 'new Set(h.evidenceIds).size === h.evidenceIds.length && h.evidenceIds.every(id => factIds.has(id))', 'true'],
  ['plan-provenance', 'this.#plans.has(plan)', 'true'],
];
const mode = process.argv[2];
if (!mode) {
  const run = id => spawnSync(process.execPath, ['--max-old-space-size=256', __filename, id], { encoding: 'utf8', timeout: 30000, cwd: backend });
  const baseline = run('baseline');
  assert.equal(baseline.status, 0, baseline.stderr);
  const results = faults.map(([id]) => {
    const result = run(id);
    assert.equal(result.signal, null, id + ' terminated');
    assert.equal(result.status, 1, id + ' escaped: ' + result.stderr);
    assert.match(result.stderr, /AssertionError/, id + ' failed for unrelated reason');
    return { id, syntaxValid: true, detected: true };
  });
  const report = { scope: 'OFFLINE_ONLY', baselinePassed: true, faults: results, implementationFilesModified: false };
  fs.writeFileSync(path.join(__dirname, 'fault-results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
} else {
  const ts = require(path.join(backend, 'node_modules/typescript'));
  const resolve = Module._resolveFilename;
  Module._resolveFilename = function(request, parent, ...rest) {
    if (request.startsWith('@/')) request = path.join(src, request.slice(2));
    return resolve.call(this, request, parent, ...rest);
  };
  require.extensions['.ts'] = (module, filename) => {
    let source = fs.readFileSync(filename, 'utf8');
    if (filename === corePath && mode !== 'baseline') {
      const fault = faults.find(f => f[0] === mode);
      assert.ok(fault && source.includes(fault[1]));
      source = source.replace(fault[1], fault[2]);
    }
    const compiled = ts.transpileModule(source, { reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } });
    assert.equal((compiled.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
    module._compile(compiled.outputText, filename);
  };
  const { InvestigationCore } = require(corePath);
  const { TRAFFIC_DEFAULTS } = require(path.join(src, 'common/contracts/phase2/graph.schema.ts'));
  const { inputFingerprint } = require(path.join(src, 'common/contracts/phase2/fingerprint.ts'));
  const snapshot = { schemaVersion: 1, traffic: { ...TRAFFIC_DEFAULTS }, graph: {
    nodes: [{ id: 'app', label: 'Application', type: 'app', x: 0, y: 0, props: { replicas: 2, capacity: 600 } }], edges: [] } };
  const binding = { domain: 'stressforge-v1', designId: '00000000-0000-4000-8000-000000000001', runId: '00000000-0000-4000-8000-000000000002', revision: 1, engineVersion: 'reference-port-v1', inputHash: inputFingerprint(snapshot) };
  const summary = { p95: 400, errorRate: 0, maxRho: 1, nodes: [{ id: 'app', rho: 1 }] };
  const core = new InvestigationCore(binding, snapshot, summary);
  const proposal = { status: 'proposed', reason: 'NONE', hypotheses: [{ id: 'h1', statement: 'Test replicas', evidenceIds: ['fact_p95'], candidateId: 'candidate_0', expectedSignal: 'latency_decreases' }] };
  const plan = core.preparePlan('Why?', proposal);
  const approval = { expectedPlanRevision: 1, planHash: plan.hash, requestId: '00000000-0000-4000-8000-000000000003', candidateIds: ['candidate_0'] };
  assert.equal(core.approve(plan, approval, binding).length, 1);
  assert.throws(() => new InvestigationCore({ ...binding, inputHash: 'a'.repeat(64) }, snapshot, summary), /BASELINE_HASH_MISMATCH/);
  assert.throws(() => core.approve(plan, approval, { ...binding, revision: 2 }), /STALE_BASELINE/);
  assert.throws(() => core.approve(plan, { ...approval, planHash: 'b'.repeat(64) }, binding), /STALE_PLAN/);
  assert.throws(() => core.approve(plan, { ...approval, candidateIds: ['candidate_1'] }, binding), /UNAPPROVED_TEST/);
  assert.throws(() => core.preparePlan('Why?', { ...proposal, hypotheses: [{ ...proposal.hypotheses[0], evidenceIds: ['invented'] }] }), /INVALID_EVIDENCE_REFERENCE/);
  assert.throws(() => core.approve(structuredClone(plan), approval, binding), /UNTRUSTED_PLAN/);
}
