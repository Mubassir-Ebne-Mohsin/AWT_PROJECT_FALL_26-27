/**
 * Independent offline exact-packet review for the inactive V21 controlled-extension acceptance packet.
 * Verifies hashes, transitive parent/child closures, child engine independence, Stage 8 & V20 preservation,
 * offline tests, source-fault detection, retention, ESM syntax, and PowerShell review-only log.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {hashV20 as hash, verifyPinnedFileV20, readBoundedBytesV20} from '../../../calibration/region-lab/integrity-v20/pinned-file.mjs';
import {verifyAcceptancePacketV21, loadAcceptancePermitV21, integrityPolicyV20, monitoringPolicyV19} from '../../../calibration/region-lab/acceptance-v21/authority.mjs';
import {acceptanceRevisionV21} from '../../../calibration/region-lab/acceptance-v21/contract.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(dir, '../../..');
const read = n => readBoundedBytesV20(path.join(dir, n));
const p = JSON.parse(read('acceptance-campaign.proposed.json'));
const meta = JSON.parse(read('package-verification.json'));
const plan = JSON.parse(read('activation-plan.proposed.json'));
const inactive = JSON.parse(read('approval.inactive.json'));
const verified = verifyAcceptancePacketV21(p);

assert.equal(hash(read('acceptance-campaign.proposed.json')), meta.packetSha256);
assert.equal(hash(read('activation-plan.proposed.json')), meta.activationPlanSha256);
assert.equal(plan.packetSha256, meta.packetSha256);
assert.equal(plan.inactiveReceiptSha256, hash(read('approval.inactive.json')));
assert.equal(plan.revision, acceptanceRevisionV21);
assert.equal(plan.integrityRevision, integrityPolicyV20.revision);
assert.equal(plan.monitoringRevision, monitoringPolicyV19.revision);
assert.equal(plan.status, 'REVIEW_ONLY_NOT_AUTHORIZED');
assert.equal(plan.attemptsAuthorized, 1);
assert.equal(plan.attemptConsumedBeforeEmbeddedHostChecks, true);
assert.equal(plan.requiredRulesApproval, true);
assert.equal(plan.physicalExecutionPerformed, false);
assert.equal(plan.automaticRetry, false);
assert.equal(plan.rebuild, false);
assert.equal(plan.fittingPerformed, false);
assert.equal(inactive.status, 'INACTIVE');
assert.equal(inactive.acceptanceRulesApproved, false);
assert.equal(inactive.ownerAuthorization, null);
assert.equal(inactive.runId, p.runId);
assert.equal(inactive.packetSha256, meta.packetSha256);
assert.equal(inactive.rulesSha256, hash(JSON.stringify(p.rules)));
assert.equal(plan.rulesSha256, inactive.rulesSha256);

for (const f of [p.receiptPath, p.outputRoot, p.attemptPath, path.join(dir, 'manual-invocation.json')]) {
  assert.equal(fs.existsSync(f), false);
}
assert.throws(() => loadAcceptancePermitV21({packetPath: p.packetPath, packetSha256: meta.packetSha256, receiptPath: p.receiptPath}), /ENOENT/);
assert.throws(() => loadAcceptancePermitV21({packetPath: p.packetPath, packetSha256: meta.packetSha256, receiptPath: path.join(dir, 'approval.inactive.json')}), /ACCEPTANCE_V21_RECEIPT_PATH/);

// Separate traversal verifying actual import graph membership, hashes, and child engine independence
function enumerate(entry) {
  const graph = new Map();
  function walk(file) {
    file = path.resolve(file);
    if (graph.has(file)) return;
    const pin = p.pins.find(x => x.path === file);
    assert.ok(pin, 'missing pin:' + file);
    verifyPinnedFileV20(pin);
    graph.set(file, pin);
    const source = readBoundedBytesV20(file).toString('utf8');
    assert.equal(/\bimport\s*\(/.test(source), false, 'dynamic import forbidden:' + file);
    for (const m of source.matchAll(/(?:import|export)\s+(?:[^;'"\n]*?\s+from\s*)?['"]([^'"]+)['"]/g)) {
      if (m[1].startsWith('node:')) continue;
      assert.ok(m[1].startsWith('.'));
      walk(path.resolve(path.dirname(file), m[1]));
    }
  }
  walk(entry);
  return graph;
}

const parent = enumerate(p.parentCli.path);
const child = enumerate(p.profiles[0].entry.path);
assert.deepEqual([...parent.keys()].sort(), p.parentRuntimeClosure);
const dependencies = [...child.keys()].filter(x => x !== p.profiles[0].entry.path).sort();
assert.ok(dependencies.length <= 32);
for (const f of child.keys()) {
  assert.equal(/nest-boilerplate|prediction-adapter|shared-arrival-binding|exact-family-mapping|regional-engine|typescript|\bzod\b/i.test(f), false, 'engine leak in child:' + f);
}
for (const s of p.profiles) {
  assert.equal(s.entry.path, path.join(root, 'calibration/region-lab/acceptance-v21/child.mjs'));
  assert.deepEqual(s.dependencies.map(x => x.path).sort(), dependencies);
  for (const pin of s.dependencies) verifyPinnedFileV20(pin);
}

const sourceTestLog = read('source-tests.log').toString('utf8');
const packetTestLog = read('packet-tests.log').toString('utf8');
const parseCounts = log => Object.fromEntries([...log.matchAll(/^# (tests|pass|fail|skipped) (\d+)\s*$/gm)].map(x => [x[1], Number(x[2])]));
const sourceCounts = parseCounts(sourceTestLog);
const packetCounts = parseCounts(packetTestLog);
assert.ok(sourceCounts.tests >= 10 && sourceCounts.fail === 0 && sourceCounts.tests === sourceCounts.pass);
assert.ok(packetCounts.tests >= 45 && packetCounts.fail === 0 && packetCounts.tests === packetCounts.pass);

const faults = JSON.parse(read('faults.json'));
assert.equal(faults.baselinePassed, true);
assert.equal(faults.repoBytesUnchanged, true);
assert.equal(faults.allDetected, true);
assert.ok(faults.detectedFaults >= 12);

const retention = JSON.parse(read('retention.json'));
assert.equal(retention.cells, 14);
assert.equal(retention.sourceChecksPass, true);
assert.equal(retention.maximumResourceGapMs, 100);
assert.equal(retention.maximumPowerGapMs, 1000);
assert.ok(meta.modeledOutputEnvelopeBytes < 268435456);

const launcher = read('standalone-review-only.log').toString('utf8');
assert.ok(launcher.includes('Review only. No host query, activation, native execution or attempt.'));
assert.ok(launcher.includes('"verified":true'));

const result = {
  verdict: 'ACCEPTED_FOR_SEPARATE_EXECUTION_AUTHORIZATION',
  scope: 'SOLO_EXACT_INACTIVE_V21_PACKET_REVIEW',
  ...verified,
  packetSha256: meta.packetSha256,
  activationPlanSha256: meta.activationPlanSha256,
  inactiveReceiptSha256: meta.inactiveReceiptSha256,
  modelSha256: meta.modelSha256,
  stage8ProtocolSha256: meta.stage8ProtocolSha256,
  v20QualifiedPacketSha256: meta.v20QualifiedPacketSha256,
  runId: p.runId,
  parentClosureVerified: parent.size,
  childClosureVerified: child.size,
  childDependencies: dependencies.length,
  childEngineIndependent: true,
  sourceTests: sourceCounts,
  packetTests: packetCounts,
  sourceFaultsDetected: faults.detectedFaults,
  retention: {
    files: retention.fileCount,
    parentBytes: retention.parentBytes,
    childRawBytes: retention.childRawBytes,
    totalBytes: retention.totalBytes,
    maximumFileBytes: retention.maximumFileBytes,
    journalBytes: retention.journalBytes,
    modeledOutputEnvelopeBytes: meta.modeledOutputEnvelopeBytes,
    physicalPeakKnown: false,
  },
  launcherReviewOnlyPassed: true,
  activeReceiptAbsent: true,
  manualInvocationAbsent: true,
  runAbsent: true,
  attemptAbsent: true,
  receiptActivated: false,
  attemptsConsumed: 0,
  nativeExecuted: false,
  hostSampled: false,
  physicalRunAuthorized: false,
  controlledExtensionAccepted: false,
  acceptance: false,
  productionCalibrated: false,
  stage9Complete: false,
};
fs.writeFileSync(path.join(dir, 'exact-review.json'), JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify(result, null, 2));
