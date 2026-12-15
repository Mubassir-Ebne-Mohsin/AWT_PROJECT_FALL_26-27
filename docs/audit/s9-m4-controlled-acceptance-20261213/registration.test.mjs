/**
 * Offline packet verification, mutated-packet rejection (38+ mutations), inactive receipt,
 * parent runtime, retention, and PowerShell review-only launcher tests for V21.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  verifyAcceptancePacketV21,
  loadAcceptancePermitV21,
  assertParentRuntimeV21,
  hashV21,
  verifyPinnedFileV20,
  integrityPolicyV20,
  monitoringPolicyV19,
} from '../../../calibration/region-lab/acceptance-v21/authority.mjs';
import {acceptanceRevisionV21} from '../../../calibration/region-lab/acceptance-v21/contract.mjs';
import {buildPrivateProfileV8} from '../../../calibration/region-lab/stage9-qualification/windows-private-profile-v8.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const read = n => fs.readFileSync(path.join(dir, n));
const p = JSON.parse(read('acceptance-campaign.proposed.json'));
const meta = JSON.parse(read('package-verification.json'));
const plan = JSON.parse(read('activation-plan.proposed.json'));
const v20 = JSON.parse(fs.readFileSync(path.resolve(dir, '../s9-m4-workload-v20-20261213/runtime-qualification.proposed.json')));

test('exact fresh V21 packet verifies parent/child closures and child engine independence', () => {
  const v = verifyAcceptancePacketV21(p);
  assert.equal(v.verified, true);
  assert.equal(v.revision, acceptanceRevisionV21);
  assert.equal(v.pins, meta.pins);
  assert.equal(v.cells, 14);
  assert.equal(v.childEngineIndependent, true);
  assert.equal(hashV21(read('acceptance-campaign.proposed.json')), meta.packetSha256);
  assert.deepEqual(p.integrityPolicy, integrityPolicyV20);
  assert.deepEqual(p.monitoringPolicy, monitoringPolicyV19);
  assert.equal(p.profiles[0].dependencies.length, meta.childDependencies);
  assert.ok(meta.childDependencies <= 32);
  assert.ok(p.parentRuntimeClosure.includes(p.parentCli.path));
});

test('all V20 native/binary/safety policies are preserved unchanged', () => {
  assert.deepEqual(p.node, v20.node);
  assert.deepEqual(p.shim, v20.shim);
  assert.deepEqual(p.power, v20.power);
  assert.deepEqual(p.policy, v20.policy);
  assert.deepEqual(p.monitoringPolicy, v20.monitoringPolicy);
  assert.deepEqual(p.integrityPolicy, v20.integrityPolicy);
  assert.equal(p.limits.availableMiB, 2048);
  assert.equal(p.limits.cpus, 4);
  assert.equal(p.limits.maximumSerialCellBudgetMs, 448000);
  assert.equal(p.limits.campaignMs, 480000);
  assert.equal(p.rules.generator.p99Ms, 5);
  assert.equal(p.rules.generator.maxMs, 50);
  assert.equal(p.rules.aggregate.minimumSuccessfulSamplesForPercentiles, 1000);
});

test('fourteen fresh exact profiles have unique nonces, fresh bindings, and exact V8 native invariants', () => {
  const nonces = new Set();
  for (let i = 0; i < 14; i++) {
    const s = p.profiles[i];
    assert.equal(s.runId, `${p.runId}-${i}`);
    nonces.add(s.nonce);
    assert.ok(s.entry.path.endsWith(path.join('acceptance-v21', 'child.mjs')));
    verifyPinnedFileV20(s.entry);
    assert.deepEqual(s.nativeSources, v20.profiles[0].nativeSources);
    assert.deepEqual(s.build, v20.profiles[0].build);
    assert.deepEqual(s.environment, v20.profiles[0].environment);
    assert.deepEqual(s.protocol, v20.profiles[0].protocol);
    assert.equal(buildPrivateProfileV8(s).exactBinding, true);
    for (const arg of [
      '--private-acceptance=v21',
      '--packet=' + p.packetPath,
      '--receipt=' + p.receiptPath,
      '--attempt=' + p.attemptPath,
      '--case-attempt=' + p.caseAttemptPaths[i],
    ]) {
      assert.ok(s.arguments.includes(arg));
    }
  }
  assert.equal(nonces.size, 14);
});

for (const [name, mutate] of [
  ['RAM lowered', x => { x.limits.availableMiB = 1536; }],
  ['CPU lowered', x => { x.limits.cpus = 3; }],
  ['generator p99 relaxed', x => { x.rules.generator.p99Ms = 6; }],
  ['generator max relaxed', x => { x.rules.generator.maxMs = 51; }],
  ['sample floor relaxed', x => { x.rules.aggregate.minimumSuccessfulSamplesForPercentiles = 500; }],
  ['campaign cutoff extended', x => { x.limits.campaignMs++; }],
  ['setup cutoff extended', x => { x.cells[0].setupMs++; }],
  ['cleanup cutoff extended', x => { x.cells[0].cleanupMs++; }],
  ['native memory relaxed', x => { x.policy.memoryBytes++; }],
  ['process cap relaxed', x => { x.policy.activeProcessLimit++; }],
  ['killOnClose disabled', x => { x.policy.killOnClose = false; }],
  ['resource gap relaxed', x => { x.monitoringPolicy.resourceGapMs++; }],
  ['power gap relaxed', x => { x.monitoringPolicy.powerGapMs++; }],
  ['post proof order weakened', x => { x.monitoringPolicy.postProof = 'BEFORE_PERSISTENCE'; }],
  ['integrity policy missing', x => { delete x.integrityPolicy; }],
  ['chunk growth', x => { x.integrityPolicy.chunkBytes *= 2; }],
  ['parse bound growth', x => { x.integrityPolicy.maximumParsedBytes++; }],
  ['whole-image buffering', x => { x.integrityPolicy.wholeFileBinaryBuffers = true; }],
  ['skip per-launch validation', x => { x.integrityPolicy.perLaunchValidation = false; }],
  ['old V20 child entry', x => { x.profiles[0].entry = v20.profiles[0].entry; }],
  ['old V20 parent CLI', x => { x.parentCli = v20.parentCli; }],
  ['parent CLI hash tampered', x => { x.parentCli.sha256 = '0'.repeat(64); }],
  ['parent closure omission', x => { x.parentRuntimeClosure.pop(); }],
  ['parent closure extra', x => { x.parentRuntimeClosure.push('C:\\unregistered.mjs'); }],
  ['child dependency omission', x => { x.profiles[0].dependencies.pop(); }],
  ['cell omission', x => { x.cells.pop(); }],
  ['cellSpec omission', x => { x.cellSpecs.pop(); }],
  ['cellSpec prediction tampered', x => { x.cellSpecs[0].prediction.modelSha256 = '0'.repeat(64); }],
  ['cellSpec full-tier low samples', x => { x.cellSpecs[0].predictedSummary.successfulRequests = 500; x.cellSpecs[0].predictedSummary.failedRequests += 1500; }],
  ['nonce tampered', x => { x.profiles[0].nonce = '0'.repeat(32); }],
  ['duplicate pin', x => { x.pins.push(x.pins[0]); }],
  ['case attempt path collision', x => { x.caseAttemptPaths[0] = x.attemptPath; }],
  ['raw evidence path tampered', x => { x.rawEvidencePaths[0] = x.attemptPath; }],
  ['attempt count > 1', x => { x.attemptsAuthorized = 2; }],
  ['automaticRetry enabled', x => { x.automaticRetry = true; }],
  ['rebuild enabled', x => { x.rebuild = true; }],
  ['fittingPerformed enabled', x => { x.fittingPerformed = true; }],
  ['premature acceptance', x => { x.acceptance = true; }],
  ['premature controlledExtensionAccepted', x => { x.controlledExtensionAccepted = true; }],
  ['premature productionCalibrated', x => { x.productionCalibrated = true; }],
]) {
  test('reject packet mutation: ' + name, () => {
    const x = structuredClone(p);
    mutate(x);
    assert.throws(() => verifyAcceptancePacketV21(x));
  });
}

test('fresh inactive receipt cannot load and cannot consume any attempt', () => {
  const r = JSON.parse(read('approval.inactive.json'));
  assert.equal(r.status, 'INACTIVE');
  assert.equal(r.acceptanceRulesApproved, false);
  assert.equal(r.ownerAuthorization, null);
  assert.equal(r.packetSha256, meta.packetSha256);
  assert.equal(plan.status, 'REVIEW_ONLY_NOT_AUTHORIZED');
  assert.equal(plan.physicalExecutionPerformed, false);
  for (const file of [p.receiptPath, p.outputRoot, p.attemptPath, path.join(dir, 'manual-invocation.json')]) {
    assert.equal(fs.existsSync(file), false);
  }
  assert.throws(() => loadAcceptancePermitV21({packetPath: p.packetPath, packetSha256: meta.packetSha256, receiptPath: p.receiptPath}), /ENOENT/);
  assert.throws(() => loadAcceptancePermitV21({packetPath: p.packetPath, packetSha256: meta.packetSha256, receiptPath: path.join(dir, 'approval.inactive.json')}), /ACCEPTANCE_V21_RECEIPT_PATH/);
  assert.equal(fs.existsSync(p.outputRoot), false);
});

test('exact parent runtime required before physical consumption', () => {
  const runtime = {platform: 'win32', arch: 'x64', version: 'v24.14.1', execPath: p.node.path, entry: p.parentCli.path};
  assert.equal(assertParentRuntimeV21(p, runtime), true);
  for (const delta of [{entry: v20.parentCli.path}, {execPath: 'C:\\other.exe'}, {version: 'v24.14.2'}, {arch: 'arm64'}]) {
    assert.throws(() => assertParentRuntimeV21(p, {...runtime, ...delta}));
  }
});

test('retention accounts for all 14 slow-I/O cells and raw evidence below 16 MiB / 256 MiB caps', () => {
  const r = JSON.parse(read('retention.json'));
  assert.equal(r.cells, 14);
  assert.equal(r.sourceChecksPass, true);
  assert.equal(r.replayCount, 14);
  assert.equal(r.maximumResourceGapMs, 100);
  assert.equal(r.maximumPowerGapMs, 1000);
  assert.ok(r.maximumFileBytes < 16777216);
  assert.ok(meta.modeledOutputEnvelopeBytes < 268435456);
  assert.equal(meta.controlledExtensionAccepted, false);
  assert.equal(meta.productionCalibrated, false);
});

test('standalone PowerShell launcher pins V21 paths and enforces review-only default + single measure invocation', () => {
  const s = read('Run-ControlledAcceptance.ps1').toString('utf8');
  assert.ok(s.includes('acceptance-v21\\cli.mjs'));
  assert.ok(s.includes('& $node $cli --verify-packet'));
  assert.equal((s.match(/& \$node \$cli --measure/g) ?? []).length, 1);
  assert.ok(s.includes('& $node $cli --verify-run'));
  assert.ok(s.includes('CreateNew'));
  assert.ok(s.indexOf('if (-not $Execute)') < s.indexOf('Get-CimInstance'));
  assert.ok(s.includes('$available -lt 2048'));
  assert.ok(s.includes('NumberOfLogicalProcessors -lt 4'));
  assert.equal(s.includes('--max-old-space-size'), false);
});
