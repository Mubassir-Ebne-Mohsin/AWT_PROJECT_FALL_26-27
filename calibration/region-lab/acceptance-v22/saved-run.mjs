/** Offline saved-run verifier for V22 controlled-extension numerical acceptance runs. */
import path from 'node:path';
import {verifyPinnedFileV20, readBoundedBytesV20} from '../integrity-v20/pinned-file.mjs';
import {buildPrivateProfileV8} from '../stage9-qualification/windows-private-profile-v8.mjs';
import {replayWorkloadCaptureV18} from '../stage9-qualification/workload-evaluation-v18.mjs';
import {verifyAcceptancePacketV22, hashV22, monitoringPolicyV19} from './authority.mjs';
import {validateAcceptanceHostCoverageV22} from './host-gate.mjs';
import {assertAcceptanceResultBindingV22, evaluateAcceptanceCellV22, evaluateAcceptanceSuiteV22} from './evaluation.mjs';
import {validateAcceptanceMonitoringJournalV22} from './campaign.mjs';
import {acceptanceLimitsV22} from './contract.mjs';

export function verifyPhysicalAcceptanceRunV22(directory) {
  const read = n => readBoundedBytesV20(path.join(directory, n), acceptanceLimitsV22.maxRawFileBytes);
  const manifest = JSON.parse(read('artifacts.json'));
  const names = new Set();
  if (manifest.format !== 'S9_M4_ACCEPTANCE_V22_ARTIFACTS') throw Error('ACCEPTANCE_MANIFEST');
  let totalManifestBytes = 0;
  for (const x of manifest.files) {
    if (!/^[a-z0-9-]+\.json$/.test(x.name) || names.has(x.name)) throw Error('ACCEPTANCE_ARTIFACT_PATH');
    names.add(x.name);
    const info = verifyPinnedFileV20({path: path.join(directory, x.name), sha256: x.sha256});
    totalManifestBytes += info.bytes;
  }
  if (totalManifestBytes > acceptanceLimitsV22.maxCampaignBytes) throw Error('ACCEPTANCE_TOTAL_BYTES');

  const required = [
    'receipt.json', 'attempt.json', 'registration.json', 'host.json', 'analysis.json', 'monitoring.json',
    ...Array.from({length: 14}, (_, i) => [
      `case-${i}-intent.json`, `cell-${i}-intent.json`, `cell-${i}-terminal.json`, `cell-${i}-raw.json`, `cell-${i}.json`,
    ]).flat(),
  ];
  for (const name of required) if (!names.has(name)) throw Error('ACCEPTANCE_MANIFEST_MISSING:' + name);

  const receiptRaw = read('receipt.json');
  const receipt = JSON.parse(receiptRaw);
  const attempt = JSON.parse(read('attempt.json'));
  const registration = JSON.parse(read('registration.json'));
  const packet = registration.packet;
  verifyAcceptancePacketV22(packet);
  const packetHash = hashV22(JSON.stringify(packet, null, 2) + '\n');
  const receiptHash = hashV22(receiptRaw);

  if (
    attempt.format !== 'S9_M4_ACCEPTANCE_V22_ATTEMPT' || attempt.mode !== 'PHYSICAL' || attempt.attempt !== 1 || attempt.attemptConsumed !== true ||
    attempt.runId !== packet.runId || receipt.runId !== packet.runId ||
    registration.format !== 'S9_M4_ACCEPTANCE_V22_REGISTRATION' || registration.mode !== 'PHYSICAL' ||
    [receipt, attempt, registration, manifest].some(x => x.packetSha256 !== packetHash) ||
    attempt.receiptSha256 !== receiptHash || registration.receiptSha256 !== receiptHash ||
    receipt.status !== 'ACTIVE' || receipt.mode !== 'PHYSICAL' || receipt.format !== 'S9_M4_ACCEPTANCE_V22_OWNER_RECEIPT' ||
    receipt.acceptanceRulesApproved !== true || receipt.rulesSha256 !== hashV22(JSON.stringify(packet.rules)) ||
    receipt.attemptsAuthorized !== 1 || receipt.automaticRetry !== false || receipt.rebuild !== false ||
    typeof receipt.ownerAuthorization !== 'string' || receipt.ownerAuthorization.length < 20
  ) throw Error('ACCEPTANCE_RUN_LINEAGE');

  const rows = [], windows = [], cells = [];
  for (let i = 0; i < 14; i++) {
    const artifact = JSON.parse(read(`cell-${i}.json`));
    const r = artifact.result;
    if (artifact.format !== 'S9_M4_ACCEPTANCE_V22_CELL_ARTIFACT' || artifact.packetSha256 !== packetHash || artifact.index !== i || JSON.stringify(artifact.case) !== JSON.stringify(packet.cells[i])) {
      throw Error('ACCEPTANCE_CELL_CONTEXT:' + i);
    }
    const intent = JSON.parse(read(path.basename(packet.caseAttemptPaths[i])));
    const profile = buildPrivateProfileV8(packet.profiles[i]);
    if (intent.format !== 'S9_M4_ACCEPTANCE_V22_CASE_INTENT' || intent.index !== i || intent.packetSha256 !== packetHash || intent.runId !== profile.runId || intent.nonce !== profile.nonce || intent.profileSha256 !== profile.profileSha256 || intent.cellId !== packet.cells[i].id || intent.caseConsumed !== true) {
      throw Error('ACCEPTANCE_CELL_INTENT:' + i);
    }
    assertAcceptanceResultBindingV22(r, profile);
    const terminal = JSON.parse(read(`cell-${i}-terminal.json`));
    const terminalCopy = {...r}; delete terminalCopy.terminalPersisted;
    if (JSON.stringify(terminal) !== JSON.stringify(terminalCopy)) throw Error('ACCEPTANCE_TERMINAL_JOURNAL:' + i);
    const intentJournal = JSON.parse(read(`cell-${i}-intent.json`));
    if (intentJournal.context.runId !== profile.runId || intentJournal.context.nonce !== profile.nonce || intentJournal.cellId !== r.cellId || intentJournal.start !== r.startParentMs || JSON.stringify(intentJournal.nativeCutoffs) !== JSON.stringify(r.nativeCutoffs)) {
      throw Error('ACCEPTANCE_INTENT_JOURNAL:' + i);
    }
    replayWorkloadCaptureV18(r, profile, 'PHYSICAL_CAPTURE_NOT_QUALIFIED');
    const rawBytes = read(`cell-${i}-raw.json`);
    const rawSha = hashV22(rawBytes);
    const rawObj = JSON.parse(rawBytes.toString('utf8'));
    const e = evaluateAcceptanceCellV22(packet.cells[i], packet.cellSpecs[i], r, profile, rawObj, rawSha, rawBytes.length);
    if (!e.sourceChecksPass || JSON.stringify(e) !== JSON.stringify(artifact.evaluation)) throw Error('ACCEPTANCE_CELL_ANALYSIS:' + i);
    rows.push(e);
    windows.push({startParentMs: r.startParentMs, endParentMs: r.endParentMs});
    cells.push(r);
  }

  const host = JSON.parse(read('host.json'));
  validateAcceptanceHostCoverageV22(host, windows);
  const monitoring = JSON.parse(read('monitoring.json'));
  validateAcceptanceMonitoringJournalV22({
    journal: monitoring, registration, host, cells, readBytes: read, expectedScope: 'PHYSICAL_CAPTURE_NOT_QUALIFIED',
  });
  const suite = evaluateAcceptanceSuiteV22(rows);
  const saved = JSON.parse(read('analysis.json'));
  if (
    !suite.controlledExtensionAccepted || saved.controlledExtensionAccepted !== true || saved.productionCalibrated !== false ||
    saved.casesExecuted !== 14 || JSON.stringify(saved.rows) !== JSON.stringify(rows) ||
    JSON.stringify(saved.dnsFallbackComparison) !== JSON.stringify(suite.dnsFallbackComparison)
  ) throw Error('ACCEPTANCE_SUITE_ANALYSIS');

  return {
    verified: true,
    status: 'CONTROLLED_EXTENSION_ACCEPTED_NOT_PRODUCTION_CALIBRATED',
    controlledExtensionAccepted: true,
    acceptance: true,
    productionCalibrated: false,
    cellsVerified: 14,
    totalManifestBytes,
    monitoringRevision: monitoringPolicyV19.revision,
  };
}
