/**
 * V23 controlled-extension acceptance packet verification, one-shot permit/attempt authority,
 * and contained child authority. Built on V20 64 KiB streaming SHA-256 verification.
 * Enforces wakeupPolicyV23 (maxRegistrations: 250,000) and child production-engine independence.
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  hashV20 as hashV23,
  readPinnedBytesV20 as readPinnedV23,
  verifyPinnedFileV20,
  readBoundedBytesV20,
  integrityPolicyV20,
} from '../integrity-v20/pinned-file.mjs';
import {monitoringPolicyV19} from '../monitoring-v19/authority.mjs';
import {buildPrivateProfileV8} from '../stage9-qualification/windows-private-profile-v8.mjs';
import {validatePlan} from '../stage9-qualification/analysis.mjs';
import {
  acceptanceCellsV23,
  acceptanceRulesV23,
  acceptanceLimitsV23,
  acceptanceWakeupPolicyV23,
  acceptanceNativePolicyV23,
  acceptanceMonitoringPolicyV23,
  acceptanceIntegrityPolicyV23,
  acceptanceRevisionV23,
  pinnedShimSha256V23,
  shaPatternV23,
  parseAcceptanceArgsV23,
} from './contract.mjs';

export {hashV23, readPinnedV23, verifyPinnedFileV20, readBoundedBytesV20, integrityPolicyV20, monitoringPolicyV19};

const loaded = new WeakMap();
const consumed = new WeakMap();
const children = new WeakSet();

const freeze = x => {
  if (x && typeof x === 'object') {
    Object.values(x).forEach(freeze);
    Object.freeze(x);
  }
  return x;
};

const forbiddenChildPatterns = [
  /nest-boilerplate/i,
  /prediction-adapter/i,
  /shared-arrival-binding/i,
  /exact-family-mapping/i,
  /regional-engine/i,
  /scenario-v2/i,
  /typescript/i,
  /\bzod\b/i,
];

function walkLocalClosure(entryFile, pins, errPrefix) {
  const seen = new Set();
  function walk(file) {
    file = path.resolve(file);
    if (seen.has(file)) return;
    seen.add(file);
    const pin = pins.find(x => x.path === file);
    if (!pin) throw Error(errPrefix + '_UNPINNED_IMPORT:' + file);
    const text = readPinnedV23(pin).toString('utf8');
    if (/\bimport\s*\(/.test(text)) throw Error(errPrefix + '_DYNAMIC_IMPORT:' + file);
    for (const m of text.matchAll(/(?:import|export)\s+(?:[^;'"\n]*?\s+from\s*)?['"]([^'"]+)['"]/g)) {
      if (m[1].startsWith('node:')) continue;
      if (!m[1].startsWith('.')) throw Error(errPrefix + '_EXTERNAL_IMPORT:' + m[1]);
      walk(path.resolve(path.dirname(file), m[1]));
    }
  }
  walk(entryFile);
  return [...seen].sort();
}

function validateCellSpecEntry(spec, cell, modelSha256) {
  if (!spec || typeof spec !== 'object') throw Error('ACCEPTANCE_CELL_SPEC_SHAPE');
  if (spec.cellId !== cell.id || spec.family !== cell.family || spec.seed !== cell.seed || spec.repetition !== cell.repetition) {
    throw Error('ACCEPTANCE_CELL_SPEC_ID');
  }
  const expectedPlanSha = validatePlan(spec.plan);
  if (spec.planSha256 !== expectedPlanSha || !shaPatternV23.test(spec.mappingSha256 ?? '') || !shaPatternV23.test(spec.inputSha256 ?? '')) {
    throw Error('ACCEPTANCE_CELL_SPEC_HASH');
  }
  if (spec.modelSha256 !== modelSha256) throw Error('ACCEPTANCE_CELL_MODEL_HASH');
  if (
    spec.plan.family !== cell.family ||
    spec.plan.seed !== cell.seed ||
    spec.plan.warmupMs !== cell.warmupSeconds * 1000 ||
    spec.plan.measurementMs !== cell.durationSeconds * 1000 ||
    spec.plan.drainMs !== cell.drainSeconds * 1000
  ) {
    throw Error('ACCEPTANCE_CELL_PLAN_WINDOW');
  }
  if (!spec.reference || spec.reference.family !== cell.family) throw Error('ACCEPTANCE_CELL_REFERENCE');
  if (spec.reference.dns && (!spec.dnsContext?.routing || !spec.dnsContext?.operations || !spec.dnsContext?.dnsFailover)) {
    throw Error('ACCEPTANCE_CELL_DNS_CONTEXT');
  }
  const pred = spec.prediction;
  if (
    !pred ||
    pred.planSha256 !== expectedPlanSha ||
    pred.modelSha256 !== modelSha256 ||
    !pred.metrics ||
    !Number.isFinite(pred.metrics.throughputRps) ||
    !Number.isFinite(pred.metrics.errorRate)
  ) {
    throw Error('ACCEPTANCE_CELL_PREDICTION');
  }
  const ps = spec.predictedSummary;
  if (
    !ps ||
    !Number.isInteger(ps.offeredRequests) ||
    !Number.isInteger(ps.successfulRequests) ||
    !Number.isInteger(ps.failedRequests) ||
    ps.offeredRequests !== ps.successfulRequests + ps.failedRequests ||
    ps.unresolvedRequests !== 0
  ) {
    throw Error('ACCEPTANCE_CELL_PREDICTED_SUMMARY');
  }
  if (cell.metricTier === 'FULL_WITH_PERCENTILES') {
    if (ps.successfulRequests < acceptanceRulesV23.aggregate.minimumSuccessfulSamplesForPercentiles) {
      throw Error('ACCEPTANCE_FULL_TIER_INSUFFICIENT_PREDICTED_SAMPLES');
    }
    if (!Number.isFinite(pred.metrics.p50Ms) || !Number.isFinite(pred.metrics.p95Ms)) {
      throw Error('ACCEPTANCE_FULL_TIER_MISSING_PERCENTILES');
    }
  } else if (cell.metricTier === 'SATURATED_LOW_SUCCESS_RATES_AND_LIFECYCLE') {
    if (
      ps.offeredRequests < acceptanceRulesV23.aggregate.lowSuccessTierMinMeasured ||
      ps.successfulRequests < acceptanceRulesV23.aggregate.lowSuccessTierMinSuccessful
    ) {
      throw Error('ACCEPTANCE_LOW_SUCCESS_TIER_DEGENERATE');
    }
  } else {
    throw Error('ACCEPTANCE_UNKNOWN_METRIC_TIER');
  }
  if (!spec.predictedExtensions || !Array.isArray(spec.predictedExtensions.connectionPools) || spec.predictedExtensions.connectionPools.length !== 1) {
    throw Error('ACCEPTANCE_CELL_PREDICTED_EXTENSIONS');
  }
}

export function verifyAcceptancePacketV23(p) {
  if (
    !p ||
    p.format !== 'S9_M4_ACCEPTANCE_V23_PROPOSAL' ||
    p.revision !== acceptanceRevisionV23 ||
    p.status !== 'INACTIVE_REVIEW_ONLY' ||
    p.attemptsAuthorized !== 1 ||
    p.automaticRetry !== false ||
    p.rebuild !== false ||
    p.fittingPerformed !== false ||
    p.acceptance !== false ||
    p.controlledExtensionAccepted !== false ||
    p.productionCalibrated !== false ||
    !/^[a-z][a-z0-9-]{0,70}$/.test(p.runId ?? '')
  ) {
    throw Error('ACCEPTANCE_V23_PACKET_SCOPE');
  }
  if (
    JSON.stringify(p.policy) !== JSON.stringify(acceptanceNativePolicyV23) ||
    JSON.stringify(p.monitoringPolicy) !== JSON.stringify(acceptanceMonitoringPolicyV23) ||
    JSON.stringify(p.integrityPolicy) !== JSON.stringify(acceptanceIntegrityPolicyV23) ||
    JSON.stringify(p.wakeupPolicy) !== JSON.stringify(acceptanceWakeupPolicyV23)
  ) {
    throw Error('ACCEPTANCE_V23_POLICY');
  }
  for (const [key, expected] of [
    ['cells', acceptanceCellsV23],
    ['rules', acceptanceRulesV23],
    ['limits', acceptanceLimitsV23],
  ]) {
    if (JSON.stringify(p[key]) !== JSON.stringify(expected)) throw Error('ACCEPTANCE_V23_PACKET_' + key);
  }
  if (!shaPatternV23.test(p.modelSha256 ?? '') || !shaPatternV23.test(p.stage8ProtocolSha256 ?? '') || !shaPatternV23.test(p.v20QualifiedPacketSha256 ?? '') || !shaPatternV23.test(p.priorFailedV21PacketSha256 ?? '')) {
    throw Error('ACCEPTANCE_V23_PROVENANCE_HASHES');
  }
  if (
    !Array.isArray(p.pins) ||
    new Set(p.pins.map(x => x.path.toLowerCase())).size !== p.pins.length ||
    p.shim?.sha256 !== pinnedShimSha256V23 ||
    !Array.isArray(p.profiles) ||
    p.profiles.length !== 14 ||
    !Array.isArray(p.cellSpecs) ||
    p.cellSpecs.length !== 14
  ) {
    throw Error('ACCEPTANCE_V23_PACKET_PINS');
  }
  p.pins.forEach(pin => verifyPinnedFileV20(pin));
  const pinned = x => p.pins.some(y => y.path === x.path && y.sha256 === x.sha256);

  const childEntry = fileURLToPath(new URL('./child.mjs', import.meta.url));
  const cliEntry = fileURLToPath(new URL('./cli.mjs', import.meta.url));
  if (p.parentCli?.path !== cliEntry || !pinned(p.parentCli)) throw Error('ACCEPTANCE_V23_PARENT_ENTRY');
  if (!p.profiles.every(s => s.entry?.path === childEntry)) throw Error('ACCEPTANCE_V23_CHILD_ENTRY');
  if (!pinned(p.power) || !pinned(p.node) || !pinned(p.shim)) throw Error('ACCEPTANCE_V23_BINARY_PINS');

  if (
    !path.isAbsolute(p.packetPath ?? '') ||
    !path.isAbsolute(p.outputRoot ?? '') ||
    path.dirname(p.outputRoot) !== path.dirname(p.packetPath) ||
    p.attemptPath !== path.join(p.outputRoot, 'attempt.json') ||
    p.receiptPath !== path.join(path.dirname(p.packetPath), 'approval.active.json') ||
    !Array.isArray(p.caseAttemptPaths) ||
    p.caseAttemptPaths.length !== 14 ||
    p.caseAttemptPaths.some((x, i) => x !== path.join(p.outputRoot, `case-${i}-intent.json`)) ||
    !Array.isArray(p.rawEvidencePaths) ||
    p.rawEvidencePaths.length !== 14 ||
    p.rawEvidencePaths.some((x, i) => x !== path.join(p.outputRoot, `cell-${i}-raw.json`))
  ) {
    throw Error('ACCEPTANCE_V23_OUTPUT_PATHS');
  }

  for (const [i, s] of p.profiles.entries()) {
    const profile = buildPrivateProfileV8(s);
    const a = parseAcceptanceArgsV23(profile.arguments);
    if (
      !profile.exactBinding ||
      profile.runId !== `${p.runId}-${i}` ||
      a['run-id'] !== profile.runId ||
      a.nonce !== profile.nonce ||
      a.cell !== p.cells[i].id ||
      a.role !== 'root' ||
      a.packet !== p.packetPath ||
      a.receipt !== p.receiptPath ||
      a.attempt !== p.attemptPath ||
      a['case-attempt'] !== p.caseAttemptPaths[i] ||
      profile.shim.sha256 !== p.shim.sha256 ||
      profile.shim.path !== p.shim.path ||
      profile.node.path !== p.node.path ||
      ![profile.shim, profile.node, profile.entry, ...profile.dependencies].every(pinned)
    ) {
      throw Error('ACCEPTANCE_V23_PROFILE:' + i);
    }
    validateCellSpecEntry(p.cellSpecs[i], p.cells[i], p.modelSha256);
  }

  const childClosure = walkLocalClosure(childEntry, p.pins, 'ACCEPTANCE_V23_CHILD');
  const childDependencies = childClosure.filter(f => f !== childEntry);
  if (childDependencies.length > 32) throw Error('ACCEPTANCE_V23_CHILD_DEP_LIMIT');
  for (const f of childClosure) {
    if (forbiddenChildPatterns.some(rx => rx.test(f))) {
      throw Error('ACCEPTANCE_V23_CHILD_ENGINE_LEAK:' + f);
    }
  }
  for (const s of p.profiles) {
    if (JSON.stringify(s.dependencies.map(x => x.path).sort()) !== JSON.stringify(childDependencies)) {
      throw Error('ACCEPTANCE_V23_CHILD_CLOSURE');
    }
  }

  const parentClosure = walkLocalClosure(cliEntry, p.pins, 'ACCEPTANCE_V23_PARENT');
  if (JSON.stringify(parentClosure) !== JSON.stringify(p.parentRuntimeClosure)) {
    throw Error('ACCEPTANCE_V23_PARENT_CLOSURE');
  }

  return {
    verified: true,
    revision: acceptanceRevisionV23,
    pins: p.pins.length,
    cells: p.cells.length,
    parentRuntimeClosure: parentClosure.length,
    childRuntimeClosure: childClosure.length,
    childDependencies: childDependencies.length,
    childEngineIndependent: true,
    nativeExecuted: false,
    receiptActivated: false,
    controlledExtensionAccepted: false,
    productionCalibrated: false,
  };
}

export function loadAcceptancePermitV23({packetPath, packetSha256, receiptPath}) {
  const bytes = readPinnedV23({path: packetPath, sha256: packetSha256});
  const packet = JSON.parse(bytes);
  verifyAcceptancePacketV23(packet);
  if (packetPath !== packet.packetPath || receiptPath !== packet.receiptPath) {
    throw Error('ACCEPTANCE_V23_RECEIPT_PATH');
  }
  const receiptBytes = readBoundedBytesV20(receiptPath);
  const receipt = JSON.parse(receiptBytes);
  if (
    receipt.format !== 'S9_M4_ACCEPTANCE_V23_OWNER_RECEIPT' ||
    receipt.status !== 'ACTIVE' ||
    receipt.mode !== 'PHYSICAL' ||
    receipt.packetSha256 !== packetSha256 ||
    receipt.runId !== packet.runId ||
    receipt.attemptsAuthorized !== 1 ||
    receipt.automaticRetry !== false ||
    receipt.rebuild !== false ||
    receipt.acceptanceRulesApproved !== true ||
    receipt.rulesSha256 !== hashV23(JSON.stringify(packet.rules)) ||
    typeof receipt.ownerAuthorization !== 'string' ||
    receipt.ownerAuthorization.length < 20
  ) {
    throw Error('ACCEPTANCE_V23_OWNER_AUTHORITY');
  }
  const permit = Object.freeze({scope: 'LOADED_ACCEPTANCE_V23'});
  loaded.set(permit, {packet: freeze(packet), packetSha256, receiptBytes, receiptSha256: hashV23(receiptBytes)});
  return permit;
}

export function consumeAcceptancePermitV23(permit) {
  const x = loaded.get(permit);
  if (!x) throw Error('ACCEPTANCE_V23_PERMIT');
  x.packet.pins.forEach(pin => verifyPinnedFileV20(pin));
  readPinnedV23({path: x.packet.packetPath, sha256: x.packetSha256});
  if (hashV23(readBoundedBytesV20(x.packet.receiptPath)) !== x.receiptSha256) {
    throw Error('ACCEPTANCE_V23_RECEIPT_CHANGED');
  }
  fs.mkdirSync(x.packet.outputRoot);
  fs.writeFileSync(
    x.packet.attemptPath,
    JSON.stringify(
      {
        format: 'S9_M4_ACCEPTANCE_V23_ATTEMPT',
        runId: x.packet.runId,
        packetSha256: x.packetSha256,
        receiptSha256: x.receiptSha256,
        attempt: 1,
        attemptConsumed: true,
        mode: 'PHYSICAL',
        startedUtc: new Date().toISOString(),
      },
      null,
      2
    ) + '\n',
    {flag: 'wx'}
  );
  loaded.delete(permit);
  const token = Object.freeze({scope: 'CONSUMED_ACCEPTANCE_V23'});
  consumed.set(token, {...x, claims: new Set()});
  return token;
}

export function assertAcceptancePermitV23(token) {
  const x = consumed.get(token);
  if (!x) throw Error('CONSUMED_ACCEPTANCE_V23_AUTHORITY_REQUIRED');
  return Object.freeze({
    packet: x.packet,
    packetSha256: x.packetSha256,
    receiptBytes: x.receiptBytes.toString('base64'),
    receiptSha256: x.receiptSha256,
  });
}

export function claimAcceptanceCellV23(token, index) {
  assertAcceptancePermitV23(token);
  const x = consumed.get(token);
  if (index !== x.claims.size || index >= 14) throw Error('ACCEPTANCE_V23_CELL_SPENT_OR_ORDER');
  x.packet.pins.forEach(pin => verifyPinnedFileV20(pin));
  x.claims.add(index);
  const profile = buildPrivateProfileV8(x.packet.profiles[index]);
  fs.writeFileSync(
    x.packet.caseAttemptPaths[index],
    JSON.stringify({
      format: 'S9_M4_ACCEPTANCE_V23_CASE_INTENT',
      index,
      runId: profile.runId,
      nonce: profile.nonce,
      cellId: x.packet.cells[index].id,
      profileSha256: profile.profileSha256,
      packetSha256: x.packetSha256,
      caseConsumed: true,
    }) + '\n',
    {flag: 'wx'}
  );
  return profile;
}

export function assertParentRuntimeV23(packet, runtime) {
  if (
    runtime.platform !== 'win32' ||
    runtime.arch !== 'x64' ||
    runtime.version !== 'v24.14.1' ||
    runtime.execPath !== packet.node.path ||
    !runtime.entry ||
    path.resolve(runtime.entry) !== packet.parentCli.path
  ) {
    throw Error('ACCEPTANCE_V23_PARENT_RUNTIME');
  }
  return true;
}

export function assertChildAuthorityV23(x) {
  if (!children.has(x)) throw Error('PRIVATE_ACCEPTANCE_V23_CHILD_AUTHORITY');
  return x;
}

export function loadChildAuthorityV23({argv, nodePath, entryPath}) {
  const a = parseAcceptanceArgsV23(argv);
  for (const key of ['packet', 'receipt', 'attempt', 'case-attempt']) {
    if (!path.isAbsolute(a[key]) || path.extname(a[key]) !== '.json' || /\.env(?:\.|$)/i.test(path.basename(a[key]))) {
      throw Error('CHILD_AUTHORITY_PATH');
    }
  }
  const receiptRaw = readBoundedBytesV20(a.receipt);
  const receipt = JSON.parse(receiptRaw);
  const packetBytes = readPinnedV23({path: a.packet, sha256: receipt.packetSha256});
  const p = JSON.parse(packetBytes);
  const attempt = JSON.parse(readBoundedBytesV20(a.attempt));
  const intent = JSON.parse(readBoundedBytesV20(a['case-attempt']));

  if (
    receipt.format !== 'S9_M4_ACCEPTANCE_V23_OWNER_RECEIPT' ||
    receipt.status !== 'ACTIVE' ||
    receipt.mode !== 'PHYSICAL' ||
    receipt.acceptanceRulesApproved !== true ||
    receipt.rulesSha256 !== hashV23(JSON.stringify(p.rules)) ||
    receipt.runId !== p.runId ||
    receipt.attemptsAuthorized !== 1 ||
    receipt.automaticRetry !== false ||
    receipt.rebuild !== false ||
    typeof receipt.ownerAuthorization !== 'string' ||
    receipt.ownerAuthorization.length < 20 ||
    attempt.format !== 'S9_M4_ACCEPTANCE_V23_ATTEMPT' ||
    attempt.packetSha256 !== receipt.packetSha256 ||
    attempt.receiptSha256 !== hashV23(receiptRaw) ||
    attempt.runId !== p.runId ||
    attempt.attemptConsumed !== true ||
    attempt.attempt !== 1 ||
    attempt.mode !== 'PHYSICAL' ||
    a.attempt !== p.attemptPath ||
    a.receipt !== p.receiptPath ||
    a.packet !== p.packetPath ||
    intent.format !== 'S9_M4_ACCEPTANCE_V23_CASE_INTENT' ||
    intent.packetSha256 !== receipt.packetSha256 ||
    intent.caseConsumed !== true
  ) {
    throw Error('CHILD_PARENT_AUTHORITY');
  }
  if (
    p.format !== 'S9_M4_ACCEPTANCE_V23_PROPOSAL' ||
    JSON.stringify(p.integrityPolicy) !== JSON.stringify(integrityPolicyV20) ||
    JSON.stringify(p.wakeupPolicy) !== JSON.stringify(acceptanceWakeupPolicyV23) ||
    JSON.stringify(p.cells) !== JSON.stringify(acceptanceCellsV23) ||
    !Number.isInteger(intent.index) ||
    intent.index < 0 ||
    intent.index >= 14
  ) {
    throw Error('CHILD_PACKET_OR_INDEX');
  }
  const spec = p.profiles[intent.index];
  const cell = p.cells[intent.index];
  const cellSpec = p.cellSpecs[intent.index];
  const rawEvidencePath = p.rawEvidencePaths[intent.index];
  if (
    !spec ||
    !cell ||
    !cellSpec ||
    !rawEvidencePath ||
    p.caseAttemptPaths[intent.index] !== a['case-attempt'] ||
    spec.runId !== a['run-id'] ||
    spec.nonce !== a.nonce ||
    cell.id !== a.cell ||
    spec.node.path !== nodePath ||
    spec.entry.path !== entryPath ||
    JSON.stringify(spec.arguments) !== JSON.stringify(argv)
  ) {
    throw Error('CHILD_PROFILE_CONTEXT');
  }
  [spec.node, spec.entry, ...spec.dependencies].forEach(pin => verifyPinnedFileV20(pin));
  const profile = buildPrivateProfileV8(spec);
  if (profile.profileSha256 !== intent.profileSha256 || intent.runId !== spec.runId || intent.nonce !== spec.nonce) {
    throw Error('CHILD_INTENT_PROFILE');
  }
  const result = freeze({
    scope: 'PRIVATE_ACCEPTANCE_CHILD_V23',
    index: intent.index,
    args: a,
    cell,
    cellSpec,
    rawEvidencePath,
    profile: spec,
  });
  children.add(result);
  return result;
}
