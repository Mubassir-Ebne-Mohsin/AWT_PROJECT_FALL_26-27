/** V23 controlled-extension numerical acceptance campaign runner. */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {performance} from 'node:perf_hooks';
import {hashFileV20, readBoundedBytesV20, verifyPinnedFileV20} from '../integrity-v20/pinned-file.mjs';
import {createArtifactStoreV19, yieldToEventLoopV19} from '../monitoring-v19/artifact-store.mjs';
import {replayWorkloadCaptureV19} from '../monitoring-v19/replay.mjs';
import {
  loadAcceptancePermitV23,
  consumeAcceptancePermitV23,
  assertAcceptancePermitV23,
  assertParentRuntimeV23,
  hashV23,
  readPinnedV23,
  monitoringPolicyV19,
} from './authority.mjs';
import {createPhysicalSpawnerV23} from './spawner.mjs';
import {runAcceptanceCellV23} from './session.mjs';
import {createAcceptanceHostGateV23, validateAcceptanceHostCoverageV23} from './host-gate.mjs';
import {queryAcceptanceHostPowerV23} from './power.mjs';
import {evaluateAcceptanceCellV23, evaluateAcceptanceSuiteV23} from './evaluation.mjs';
import {acceptanceLimitsV23} from './contract.mjs';

const parentClock = Object.freeze({
  now: () => performance.now(),
  at(t, f) {
    const timer = setTimeout(f, Math.max(0, t - performance.now()));
    return () => clearTimeout(timer);
  },
});

async function execute({
  packet: p,
  packetSha256,
  receiptBytes,
  receiptSha256,
  clock,
  store,
  spawnerFactory,
  powerQuery,
  rawReader,
  intervals,
  yieldControl,
  snapshot,
  physical,
}) {
  const rows = [], windows = [], replays = [], rawReads = [];
  let failure = null, pendingPower = null, activeAbort = null, index = -1;
  const save = (name, value) => store.writeJSON(name, value);

  await store.writeBytes('receipt.json', receiptBytes);
  await save('registration.json', {
    format: 'S9_M4_ACCEPTANCE_V23_REGISTRATION',
    packet: p,
    packetSha256,
    receiptSha256,
    mode: physical ? 'PHYSICAL' : 'INJECTED_TEST_NOT_PHYSICAL',
    monitoringRevision: monitoringPolicyV19.revision,
  });

  const gate = createAcceptanceHostGateV23({clock, snapshot, onFailure: () => activeAbort?.abort()});
  async function power(phase, caseIndex) {
    while (pendingPower) await pendingPower;
    gate.assertResources();
    const operation = Promise.resolve().then(() => {
      gate.assertResources();
      return powerQuery(() => gate.assertResources());
    });
    pendingPower = operation;
    try {
      gate.observePower({...(await operation), phase, caseIndex});
      gate.assertResources();
    } catch (e) {
      gate.fail('POWER:' + e.message);
      throw e;
    } finally {
      if (pendingPower === operation) pendingPower = null;
    }
  }

  const memoryTimer = intervals.setInterval(() => gate.resource(), 100);
  const powerTimer = intervals.setInterval(() => { if (!pendingPower) void power('poll', index).catch(() => {}); }, 1000);

  try {
    for (index = 0; index < p.cells.length; index++) {
      gate.assertResources();
      await power('pre', index);
      gate.assertLaunch();
      activeAbort = new AbortController();
      const spawner = spawnerFactory({index, clock, assertLaunch: () => gate.assertLaunch()});
      const result = await runAcceptanceCellV23({
        spawner, clock, cell: p.cells[index], assertLaunch: () => gate.assertLaunch(), signal: activeAbort.signal,
        persist: async (phase, value) => {
          const receipt = await save(`cell-${index}-${phase}.json`, value);
          const cutoff = phase === 'intent' ? value.setupDeadline : value.cleanupDeadline;
          if (!Number.isFinite(cutoff) || clock.now() >= cutoff) {
            throw Error(phase === 'intent' ? 'INTENT_PERSIST_CUTOFF' : 'TERMINAL_PERSIST_CUTOFF');
          }
          return {durable: receipt.durable};
        },
      });
      windows.push({startParentMs: result.startParentMs, endParentMs: result.endParentMs});
      activeAbort = null;

      let rawObj = null, rawSha256 = null, rawBytesLen = null, rawError = null;
      try {
        const readOut = await rawReader({index, rawPath: p.rawEvidencePaths[index], result});
        rawObj = readOut.raw; rawSha256 = readOut.sha256; rawBytesLen = readOut.bytes;
        rawReads.push({index, name: `cell-${index}-raw.json`, bytes: rawBytesLen, sha256: rawSha256});
      } catch (e) {
        rawError = 'RAW_READ:' + e.message;
      }

      let evaluation = evaluateAcceptanceCellV23(
        p.cells[index], p.cellSpecs[index], result, spawner.profile, rawObj, rawSha256, rawBytesLen
      );
      if (rawError) evaluation = {...evaluation, sourceChecksPass: false, failures: [...evaluation.failures, rawError]};

      const replayStart = clock.now();
      try {
        const proof = await replayWorkloadCaptureV19(
          result, spawner.profile, physical ? 'PHYSICAL_CAPTURE_NOT_QUALIFIED' : 'INJECTED_TEST_NOT_PHYSICAL', {yieldControl}
        );
        replays.push({caseIndex: index, startParentMs: replayStart, endParentMs: clock.now(), ...proof});
      } catch (e) {
        evaluation = {...evaluation, sourceChecksPass: false, failures: [...evaluation.failures, 'RAW_REPLAY:' + e.message]};
      }

      await save(`cell-${index}.json`, {
        format: 'S9_M4_ACCEPTANCE_V23_CELL_ARTIFACT', packetSha256, index, case: p.cells[index], evaluation, result,
      });
      rows.push(evaluation);
      await power('post', index);
      gate.assertLaunch();
      if (!evaluation.sourceChecksPass) throw Error('CELL_FAILED:' + p.cells[index].id);
    }
  } catch (e) {
    failure = e.message;
    gate.fail(failure);
  } finally {
    intervals.clearInterval(memoryTimer);
    intervals.clearInterval(powerTimer);
    if (pendingPower) { try { await pendingPower; } catch (e) { failure ??= e.message; } }
    gate.resource();
  }

  const host = gate.evidence();
  failure ??= host.failure;
  const analysis = evaluateAcceptanceSuiteV23(rows);
  if (!failure && rows.length === p.cells.length) {
    try { validateAcceptanceHostCoverageV23(host, windows); } catch (e) { failure = e.message; }
  }
  if (failure) {
    analysis.controlledExtensionAccepted = false;
    analysis.acceptance = false;
    analysis.failures.push(failure);
  }
  const sourcePass = analysis.controlledExtensionAccepted;
  analysis.status = sourcePass ? 'CONTROLLED_EXTENSION_ACCEPTED_NOT_PRODUCTION_CALIBRATED' : 'FAILED_OR_INCOMPLETE';
  analysis.casesExecuted = rows.length;
  analysis.rows = rows;
  analysis.windows = windows;
  analysis.rawFiles = rawReads;
  analysis.productionCalibrated = false;

  if (!physical) {
    analysis.injectedSourceChecksPass = sourcePass;
    analysis.controlledExtensionAccepted = false;
    analysis.acceptance = false;
    analysis.status = sourcePass ? 'INJECTED_CHECKS_PASSED_NOT_ACCEPTED' : 'INJECTED_FAILED_NOT_ACCEPTED';
  }

  await save('host.json', host);
  await save('analysis.json', analysis);
  await save('monitoring.json', {
    format: 'S9_M4_MONITORING_JOURNAL_V19',
    policy: monitoringPolicyV19,
    scope: physical ? 'PHYSICAL_CAPTURE_NOT_QUALIFIED' : 'INJECTED_TEST_NOT_PHYSICAL',
    writes: store.evidence(),
    replays,
  });
  return {...analysis, host, monitoring: store.evidence(), replays};
}

export function runInjectedAcceptanceV23(config) {
  return execute({...config, physical: false});
}

export async function runPhysicalAcceptanceV23(config) {
  if (process.platform !== 'win32' || process.arch !== 'x64' || process.version !== 'v24.14.1') {
    throw Error('PINNED_WINDOWS_NODE_REQUIRED');
  }
  const permit = loadAcceptancePermitV23(config);
  const approved = JSON.parse(readPinnedV23({path: config.packetPath, sha256: config.packetSha256}));
  assertParentRuntimeV23(approved, {
    platform: process.platform, arch: process.arch, version: process.version, execPath: process.execPath, entry: process.argv[1],
  });
  const token = consumeAcceptancePermitV23(permit);
  const s = assertAcceptancePermitV23(token);
  const p = s.packet;
  const store = createArtifactStoreV19({directory: p.outputRoot, clock: parentClock});

  const result = await execute({
    packet: p,
    packetSha256: s.packetSha256,
    receiptBytes: Buffer.from(s.receiptBytes, 'base64'),
    receiptSha256: s.receiptSha256,
    clock: parentClock,
    store,
    spawnerFactory: ({index, clock, assertLaunch}) =>
      createPhysicalSpawnerV23({permit: token, index, clock, assertLaunch, publishOwned() {}}),
    powerQuery: guard => queryAcceptanceHostPowerV23(token, guard),
    rawReader: async ({rawPath, result: cellResult}) => {
      const summary = cellResult?.records?.find(x => x.message.kind === 'summary')?.message?.row;
      if (!summary?.rawFileSha256) throw Error('CHILD_RAW_SHA_MISSING');
      verifyPinnedFileV20({path: rawPath, sha256: summary.rawFileSha256});
      const bytes = readBoundedBytesV20(rawPath, acceptanceLimitsV23.maxRawFileBytes);
      if (hashV23(bytes) !== summary.rawFileSha256) throw Error('RAW_HASH_MISMATCH');
      return {raw: JSON.parse(bytes.toString('utf8')), sha256: summary.rawFileSha256, bytes: bytes.length};
    },
    snapshot: () => ({availableMiB: os.freemem() / 1048576, cpus: os.availableParallelism()}),
    intervals: {setInterval, clearInterval},
    yieldControl: yieldToEventLoopV19,
    physical: true,
  });

  const files = fs.readdirSync(p.outputRoot).filter(n => n.endsWith('.json')).sort().map(name => ({name, sha256: hashFileV20(path.join(p.outputRoot, name))}));
  await store.writeJSON('artifacts.json', {format: 'S9_M4_ACCEPTANCE_V23_ARTIFACTS', packetSha256: s.packetSha256, files});
  const {host, monitoring, replays, ...analysis} = result;
  return {directory: p.outputRoot, ...analysis};
}

export function validateAcceptanceMonitoringJournalV23({
  journal, registration, host, cells, readBytes, expectedScope = 'PHYSICAL_CAPTURE_NOT_QUALIFIED',
}) {
  if (
    registration.monitoringRevision !== monitoringPolicyV19.revision ||
    journal.format !== 'S9_M4_MONITORING_JOURNAL_V19' ||
    JSON.stringify(journal.policy) !== JSON.stringify(monitoringPolicyV19) ||
    !['PHYSICAL_CAPTURE_NOT_QUALIFIED', 'INJECTED_TEST_NOT_PHYSICAL'].includes(expectedScope) ||
    journal.scope !== expectedScope ||
    journal.writes?.fault !== null ||
    journal.writes.busy ||
    !Array.isArray(journal.writes.files) ||
    journal.writes.files.length > acceptanceLimitsV23.maxCampaignFiles ||
    journal.writes.totalBytes > acceptanceLimitsV23.maxCampaignBytes ||
    !Array.isArray(journal.replays) ||
    journal.replays.length !== 14
  ) {
    throw Error('MONITORING_V23_JOURNAL');
  }
  const seen = new Map();
  let total = 0, last = -Infinity;
  for (const x of journal.writes.files) {
    if (
      !/^[a-z0-9-]+\.json$/.test(x.name) || seen.has(x.name) || x.durable !== true ||
      ![x.startParentMs, x.endParentMs].every(Number.isFinite) || x.startParentMs < last || x.endParentMs < x.startParentMs ||
      !Number.isSafeInteger(x.bytes) || x.bytes < 0 || x.bytes > acceptanceLimitsV23.maxRawFileBytes ||
      !Number.isSafeInteger(x.yields) || x.yields < 0
    ) throw Error('MONITORING_V23_WRITE');
    const bytes = readBytes(x.name);
    if (bytes.length !== x.bytes || hashV23(bytes) !== x.sha256) throw Error('MONITORING_V23_WRITE_HASH');
    seen.set(x.name, x); last = x.endParentMs; total += x.bytes;
  }
  if (total !== journal.writes.totalBytes) throw Error('MONITORING_V23_TOTAL');
  for (const name of [
    'receipt.json', 'registration.json', 'host.json', 'analysis.json',
    ...Array.from({length: 14}, (_, i) => [`cell-${i}-intent.json`, `cell-${i}-terminal.json`, `cell-${i}.json`]).flat(),
  ]) if (!seen.has(name)) throw Error('MONITORING_V23_MISSING_WRITE');
  for (let i = 0; i < 14; i++) {
    const replay = journal.replays[i], cell = cells[i], post = host.power.filter(x => x.phase === 'post' && x.caseIndex === i);
    const terminal = seen.get(`cell-${i}-terminal.json`), artifact = seen.get(`cell-${i}.json`);
    if (
      replay.caseIndex !== i || replay.rawReplay !== true || ![replay.startParentMs, replay.endParentMs].every(Number.isFinite) ||
      replay.startParentMs < terminal.endParentMs || replay.endParentMs < replay.startParentMs ||
      artifact.startParentMs < replay.endParentMs || terminal.startParentMs < cell.endParentMs ||
      post.length !== 1 || post[0].startParentMs < artifact.endParentMs ||
      !Number.isSafeInteger(replay.steps) || replay.steps < 0 ||
      !Number.isSafeInteger(replay.yields) || replay.yields !== Math.floor(replay.steps / 8)
    ) throw Error('MONITORING_V23_ORDER');
  }
  return {verified: true, writes: seen.size, replays: 14};
}
