/** Offline packet verification & 42-mutation rejection tests for V22. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  verifyAcceptancePacketV22,
  loadAcceptancePermitV22,
  assertParentRuntimeV22,
  hashV22,
  verifyPinnedFileV20,
  integrityPolicyV20,
  monitoringPolicyV19,
} from '../../../calibration/region-lab/acceptance-v22/authority.mjs';
import {acceptanceRevisionV22, acceptanceWakeupPolicyV22} from '../../../calibration/region-lab/acceptance-v22/contract.mjs';
import {buildPrivateProfileV8} from '../../../calibration/region-lab/stage9-qualification/windows-private-profile-v8.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const read = n => fs.readFileSync(path.join(dir, n));
const p = JSON.parse(read('acceptance-campaign.proposed.json'));
const meta = JSON.parse(read('package-verification.json'));
const plan = JSON.parse(read('activation-plan.proposed.json'));
const v21 = JSON.parse(fs.readFileSync(path.resolve(dir, '../s9-m4-controlled-acceptance-20261213/acceptance-campaign.proposed.json')));

test('exact fresh V22 packet verifies closures, wakeup policy, and child engine independence', () => {
  const v = verifyAcceptancePacketV22(p);
  assert.equal(v.verified, true);
  assert.equal(v.revision, acceptanceRevisionV22);
  assert.equal(v.pins, meta.pins);
  assert.equal(v.cells, 14);
  assert.equal(v.childEngineIndependent, true);
  assert.equal(hashV22(read('acceptance-campaign.proposed.json')), meta.packetSha256);
  assert.deepEqual(p.wakeupPolicy, acceptanceWakeupPolicyV22);
  assert.deepEqual(p.integrityPolicy, integrityPolicyV20);
  assert.deepEqual(p.monitoringPolicy, monitoringPolicyV19);
  assert.ok(meta.childDependencies <= 32);
});

test('all V20/V21 binaries and safety floors are preserved unchanged, with fresh V22 nonces and profiles', () => {
  assert.deepEqual(p.node, v21.node);
  assert.deepEqual(p.shim, v21.shim);
  assert.deepEqual(p.power, v21.power);
  assert.deepEqual(p.policy, v21.policy);
  assert.equal(p.limits.availableMiB, 2048);
  assert.equal(p.limits.cpus, 4);
  assert.equal(p.limits.maximumSerialCellBudgetMs, 490000);
  assert.equal(p.limits.campaignMs, 520000);
  const nonces = new Set();
  for (let i = 0; i < 14; i++) {
    const s = p.profiles[i];
    assert.notEqual(s.nonce, v21.profiles[i].nonce);
    nonces.add(s.nonce);
    assert.ok(s.entry.path.endsWith(path.join('acceptance-v22', 'child.mjs')));
    verifyPinnedFileV20(s.entry);
    assert.equal(buildPrivateProfileV8(s).exactBinding, true);
  }
  assert.equal(nonces.size, 14);
});

for (const [name, mutate] of [
  ['RAM lowered', x => { x.limits.availableMiB = 1536; }],
  ['CPU lowered', x => { x.limits.cpus = 3; }],
  ['generator p99 relaxed', x => { x.rules.generator.p99Ms = 6; }],
  ['generator max relaxed', x => { x.rules.generator.maxMs = 51; }],
  ['sample floor relaxed', x => { x.rules.aggregate.minimumSuccessfulSamplesForPercentiles = 500; }],
  ['wakeup maxRegistrations regressed to 4096', x => { x.wakeupPolicy.maxRegistrations = 4096; }],
  ['wakeupPolicy deleted', x => { delete x.wakeupPolicy; }],
  ['boundary tolerance relaxed', x => { x.rules.lifecycle.physicalBoundaryToleranceMs = 500; }],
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
  ['old V21 child entry', x => { x.profiles[0].entry = v21.profiles[0].entry; }],
  ['old V21 parent CLI', x => { x.parentCli = v21.parentCli; }],
  ['parent CLI hash tampered', x => { x.parentCli.sha256 = '0'.repeat(64); }],
  ['parent closure omission', x => { x.parentRuntimeClosure.pop(); }],
  ['parent closure extra', x => { x.parentRuntimeClosure.push('C:\\unregistered.mjs'); }],
  ['child dependency omission', x => { x.profiles[0].dependencies.pop(); }],
  ['cell omission', x => { x.cells.pop(); }],
  ['cellSpec omission', x => { x.cellSpecs.pop(); }],
  ['cellSpec prediction tampered', x => { x.cellSpecs[0].prediction.modelSha256 = '0'.repeat(64); }],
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
    assert.throws(() => verifyAcceptancePacketV22(x));
  });
}

test('consumed V21 registration is not V22 authority and fresh V22 inactive receipt cannot consume', () => {
  assert.throws(() => verifyAcceptancePacketV22(v21), /ACCEPTANCE_V22_PACKET_SCOPE/);
  const r = JSON.parse(read('approval.inactive.json'));
  assert.equal(r.status, 'INACTIVE');
  assert.equal(r.acceptanceRulesApproved, false);
  assert.equal(r.ownerAuthorization, null);
  assert.equal(plan.status, 'REVIEW_ONLY_NOT_AUTHORIZED');
  for (const file of [p.receiptPath, p.outputRoot, p.attemptPath, path.join(dir, 'manual-invocation.json')]) {
    assert.equal(fs.existsSync(file), false);
  }
  assert.throws(() => loadAcceptancePermitV22({packetPath: p.packetPath, packetSha256: meta.packetSha256, receiptPath: p.receiptPath}), /ENOENT/);
  assert.throws(() => loadAcceptancePermitV22({packetPath: p.packetPath, packetSha256: meta.packetSha256, receiptPath: path.join(dir, 'approval.inactive.json')}), /ACCEPTANCE_V22_RECEIPT_PATH/);
});

test('exact parent runtime and V22 review-only launcher invariants hold', () => {
  const runtime = {platform: 'win32', arch: 'x64', version: 'v24.14.1', execPath: p.node.path, entry: p.parentCli.path};
  assert.equal(assertParentRuntimeV22(p, runtime), true);
  assert.throws(() => assertParentRuntimeV22(p, {...runtime, entry: v21.parentCli.path}));
  const s = read('Run-ControlledAcceptanceV22.ps1').toString('utf8');
  assert.ok(s.includes('acceptance-v22\\cli.mjs'));
  assert.equal((s.match(/& \$node \$cli --measure/g) ?? []).length, 1);
  assert.ok(s.includes('CreateNew'));
  assert.ok(s.indexOf('if (-not $Execute)') < s.indexOf('Get-CimInstance'));
  assert.equal(s.includes('--max-old-space-size'), false);
});
