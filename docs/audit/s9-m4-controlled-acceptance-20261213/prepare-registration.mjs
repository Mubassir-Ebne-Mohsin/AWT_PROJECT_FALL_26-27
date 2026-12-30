/**
 * Prepares the fresh INACTIVE V21 controlled-extension acceptance packet, inactive receipt,
 * activation plan, and package verification metadata.
 * ZERO receipt activation, ZERO native execution, ZERO host sampling, ZERO physical run.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {hashV20 as hash, hashFileV20, readBoundedBytesV20, verifyPinnedFileV20} from '../../../calibration/region-lab/integrity-v20/pinned-file.mjs';
import {
  acceptanceCellsV21,
  acceptanceRulesV21,
  acceptanceLimitsV21,
  acceptanceNativePolicyV21,
  acceptanceMonitoringPolicyV21,
  acceptanceIntegrityPolicyV21,
  acceptanceRevisionV21,
} from '../../../calibration/region-lab/acceptance-v21/contract.mjs';
import {verifyAcceptancePacketV21, loadAcceptancePermitV21} from '../../../calibration/region-lab/acceptance-v21/authority.mjs';
import {buildOfflineCellSpecsV21} from '../../../calibration/region-lab/acceptance-v21/fixture.mjs';
import {buildPrivateProfileV8} from '../../../calibration/region-lab/stage9-qualification/windows-private-profile-v8.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(directory, '../../..');

// 1. Verify frozen Stage 8 protocol and consumed V20 runtime-load qualification baseline live from disk
const stage8Check = spawnSync(process.execPath, [path.join(root, 'calibration/region-lab/v6-cli.mjs'), '--verify-protocol'], {
  cwd: root,
  encoding: 'utf8',
});
assert.equal(stage8Check.status, 0, 'Stage 8 protocol verification failed');
const stage8 = JSON.parse(stage8Check.stdout);
assert.equal(stage8.verified, true);
assert.equal(stage8.protocolSha256, '1baef7141c80251dcfbb3cca6d9f6b4f877a0ccb99e4ec682d4fc5048fcfc0c0');

const v20PacketPath = path.join(root, 'docs/audit/s9-m4-workload-v20-20261213/runtime-qualification.proposed.json');
const v20Bytes = readBoundedBytesV20(v20PacketPath);
const v20PacketSha256 = hash(v20Bytes);
assert.equal(v20PacketSha256, '50643b7d7995e9fcf9b2d38360a94537dd61c7deb996bd3502b05d9350f651fb');
const v20 = JSON.parse(v20Bytes);

const v20ResultPath = path.join(root, 'docs/audit/s9-m4-v20-screen1-result-20261213/result-verification.json');
const v20ResultBytes = readBoundedBytesV20(v20ResultPath);
assert.equal(hash(v20ResultBytes), '97df05cf1c10b56a876d6691794734de1f4fdbee53ca018496f46ae95d42b04b');
const v20Result = JSON.parse(v20ResultBytes);
assert.equal(v20Result.status, 'RUNTIME_LOAD_QUALIFIED');
assert.equal(v20Result.runtimeQualified, true);

// 2. Verify fresh output paths do not yet exist
const runId = 's9-m4-controlled-acceptance-v21-20261213-run1';
const packetPath = path.join(directory, 'acceptance-campaign.proposed.json');
const receiptPath = path.join(directory, 'approval.active.json');
const outputRoot = path.join(directory, runId);
const attemptPath = path.join(outputRoot, 'attempt.json');
const caseAttemptPaths = acceptanceCellsV21.map((_, i) => path.join(outputRoot, `case-${i}-intent.json`));
const rawEvidencePaths = acceptanceCellsV21.map((_, i) => path.join(outputRoot, `cell-${i}-raw.json`));
for (const f of [packetPath, receiptPath, outputRoot, path.join(directory, 'manual-invocation.json')]) {
  assert.equal(fs.existsSync(f), false, 'fresh registration artifact already exists: ' + f);
}

// 3. Build deterministic pre-registered 14-cell specs & simulator predictions from live TS V2 engine
const {modelSha256, specs} = buildOfflineCellSpecsV21(root);

// 4. Pin all V21 sources, closures, binaries, retention & packaging artifacts
const pins = new Map();
const pin = file => ({path: path.resolve(file), sha256: hashFileV20(path.resolve(file))});
const add = file => {
  const x = pin(file);
  const key = x.path.toLowerCase();
  if (pins.has(key)) assert.equal(pins.get(key).sha256, x.sha256);
  pins.set(key, x);
  return x;
};

// Pin exact Node, native shim, and power helper reused unchanged from qualified V20
const nodePin = {path: v20.node.path, sha256: v20.node.sha256};
const shimPin = {path: v20.shim.path, sha256: v20.shim.sha256};
const powerPin = {path: v20.power.path, sha256: v20.power.sha256};
for (const bin of [nodePin, shimPin, powerPin]) {
  verifyPinnedFileV20(bin);
  pins.set(bin.path.toLowerCase(), bin);
}

const srcDir = path.join(root, 'calibration/region-lab/acceptance-v21');
for (const name of fs.readdirSync(srcDir).filter(n => n.endsWith('.mjs')).sort()) {
  add(path.join(srcDir, name));
}
for (const name of ['prepare-registration.mjs', 'registration.test.mjs', 'review.mjs', 'retention.mjs', 'retention.json', 'Run-ControlledAcceptance.ps1']) {
  const full = path.join(directory, name);
  if (fs.existsSync(full)) add(full);
}
add(v20PacketPath);
add(v20ResultPath);

function closure(entry) {
  const seen = new Set();
  function walk(file) {
    file = path.resolve(file);
    if (seen.has(file)) return;
    seen.add(file);
    add(file);
    const s = readBoundedBytesV20(file).toString('utf8');
    for (const m of s.matchAll(/(?:import|export)\s+(?:[^;'"\n]*?\s+from\s*)?['"]([^'"]+)['"]/g)) {
      if (m[1].startsWith('node:')) continue;
      assert.ok(m[1].startsWith('.'));
      walk(path.resolve(path.dirname(file), m[1]));
    }
  }
  walk(entry);
  return [...seen].sort();
}

const childEntry = path.join(srcDir, 'child.mjs');
const childClosure = closure(childEntry);
const childDependencies = childClosure.filter(x => x !== childEntry).map(x => pins.get(x.toLowerCase()));
assert.ok(childDependencies.length <= 32, 'childDependencies exceeds 32');

const parentCli = add(path.join(srcDir, 'cli.mjs'));
const parentRuntimeClosure = closure(parentCli.path);

// 5. Build 14 fresh exact V8 profiles reusing V20 nativeSources/build/environment/protocol verbatim
const v20Template = v20.profiles[0];
const profiles = acceptanceCellsV21.map((cell, i) => {
  const cellRunId = `${runId}-${i}`;
  const nonce = hash(`${cellRunId}:v21-controlled-acceptance-fresh`).slice(0, 32);
  const spec = {
    runId: cellRunId,
    nonce,
    shim: shimPin,
    node: nodePin,
    entry: pins.get(childEntry.toLowerCase()),
    arguments: [
      '--private-acceptance=v21',
      '--run-id=' + cellRunId,
      '--nonce=' + nonce,
      '--cell=' + cell.id,
      '--role=root',
      '--packet=' + packetPath,
      '--receipt=' + receiptPath,
      '--attempt=' + attemptPath,
      '--case-attempt=' + caseAttemptPaths[i],
    ],
    environment: structuredClone(v20Template.environment),
    nativeSources: structuredClone(v20Template.nativeSources),
    build: structuredClone(v20Template.build),
    dependencies: childDependencies.map(x => ({...x})),
    protocol: structuredClone(v20Template.protocol),
  };
  const built = buildPrivateProfileV8(spec);
  assert.equal(built.exactBinding, true);
  return spec;
});

const retention = JSON.parse(readBoundedBytesV20(path.join(directory, 'retention.json')));
assert.equal(retention.cells, 14);
assert.equal(retention.sourceChecksPass, true);

const packet = {
  format: 'S9_M4_ACCEPTANCE_V21_PROPOSAL',
  revision: acceptanceRevisionV21,
  status: 'INACTIVE_REVIEW_ONLY',
  runId,
  attemptsAuthorized: 1,
  automaticRetry: false,
  rebuild: false,
  fittingPerformed: false,
  acceptance: false,
  controlledExtensionAccepted: false,
  productionCalibrated: false,
  stage8ProtocolSha256: stage8.protocolSha256,
  v20QualifiedPacketSha256: v20PacketSha256,
  modelSha256,
  packetPath,
  receiptPath,
  outputRoot,
  attemptPath,
  caseAttemptPaths,
  rawEvidencePaths,
  node: nodePin,
  shim: shimPin,
  power: powerPin,
  parentCli,
  parentRuntimeClosure,
  cells: acceptanceCellsV21,
  rules: acceptanceRulesV21,
  limits: acceptanceLimitsV21,
  policy: acceptanceNativePolicyV21,
  monitoringPolicy: acceptanceMonitoringPolicyV21,
  integrityPolicy: acceptanceIntegrityPolicyV21,
  retentionReadiness: {
    scope: 'V21_INJECTED_AND_STATIC_NOT_PHYSICAL',
    audit: pin(path.join(directory, 'retention.json')),
    wholeJobPeakKnown: false,
    parentRssBoundProven: false,
    physicalRun: false,
  },
  profiles,
  cellSpecs: specs,
  pins: [...pins.values()].sort((a, b) => a.path.localeCompare(b.path)),
};

const verified = verifyAcceptancePacketV21(packet);
const packetBytes = JSON.stringify(packet, null, 2) + '\n';
const packetSha256 = hash(packetBytes);
const registrationBytes = Buffer.byteLength(
  JSON.stringify({
    format: 'S9_M4_ACCEPTANCE_V21_REGISTRATION',
    packet,
    packetSha256,
    receiptSha256: '0'.repeat(64),
    mode: 'PHYSICAL',
    monitoringRevision: acceptanceMonitoringPolicyV21.revision,
  }) + '\n'
);
const modeledOutputEnvelopeBytes = retention.totalBytes + registrationBytes + 14 * 4096 + 2097152 + 131072;
assert.ok(registrationBytes < acceptanceLimitsV21.maxRawFileBytes, 'registrationBytes exceeds 16 MiB: ' + registrationBytes);
assert.ok(modeledOutputEnvelopeBytes < acceptanceLimitsV21.maxCampaignBytes, 'modeledOutputEnvelopeBytes exceeds 256 MiB: ' + modeledOutputEnvelopeBytes);

fs.writeFileSync(packetPath, packetBytes, {flag: 'wx'});

const inactiveReceipt = {
  format: 'S9_M4_ACCEPTANCE_V21_OWNER_RECEIPT',
  status: 'INACTIVE',
  mode: 'PHYSICAL',
  runId,
  packetSha256,
  rulesSha256: hash(JSON.stringify(packet.rules)),
  attemptsAuthorized: 1,
  automaticRetry: false,
  rebuild: false,
  acceptanceRulesApproved: false,
  ownerAuthorization: null,
};
const inactiveReceiptBytes = JSON.stringify(inactiveReceipt, null, 2) + '\n';
fs.writeFileSync(path.join(directory, 'approval.inactive.json'), inactiveReceiptBytes, {flag: 'wx'});

const activationPlan = {
  format: 'S9_M4_ACCEPTANCE_V21_ACTIVATION_PLAN',
  status: 'REVIEW_ONLY_NOT_AUTHORIZED',
  revision: acceptanceRevisionV21,
  integrityRevision: acceptanceIntegrityPolicyV21.revision,
  monitoringRevision: acceptanceMonitoringPolicyV21.revision,
  runId,
  packetPath,
  packetSha256,
  receiptPath,
  inactiveReceiptSha256: hash(inactiveReceiptBytes),
  rulesSha256: inactiveReceipt.rulesSha256,
  attemptsAuthorized: 1,
  attemptConsumedBeforeEmbeddedHostChecks: true,
  requiredRulesApproval: true,
  automaticRetry: false,
  rebuild: false,
  fittingPerformed: false,
  physicalExecutionPerformed: false,
};
const activationPlanBytes = JSON.stringify(activationPlan, null, 2) + '\n';
fs.writeFileSync(path.join(directory, 'activation-plan.proposed.json'), activationPlanBytes, {flag: 'wx'});

assert.throws(() => loadAcceptancePermitV21({packetPath, packetSha256, receiptPath}), /ENOENT/);

const result = {
  scope: 'INACTIVE_V21_CONTROLLED_ACCEPTANCE_REGISTRATION',
  ...verified,
  packetSha256,
  activationPlanSha256: hash(activationPlanBytes),
  inactiveReceiptSha256: hash(inactiveReceiptBytes),
  modelSha256,
  stage8ProtocolSha256: stage8.protocolSha256,
  v20QualifiedPacketSha256: v20PacketSha256,
  runId,
  packetBytes: Buffer.byteLength(packetBytes),
  registrationBytes,
  modeledOutputEnvelopeBytes,
  retentionIsInjectedNotPhysical: true,
  receiptActivated: false,
  attemptsConsumed: 0,
  hostSampled: false,
  nativeExecuted: false,
  physicalRunAuthorized: false,
  controlledExtensionAccepted: false,
  acceptance: false,
  productionCalibrated: false,
  stage9Complete: false,
};
fs.writeFileSync(path.join(directory, 'package-verification.json'), JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify(result, null, 2));
