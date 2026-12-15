/**
 * Pure offline injected fixture for V21 controlled-extension acceptance campaigns.
 * Drives all 14 real independent reference cells under a fake clock + fake V8 wire shim + fake async artifact store.
 * NEVER launches any child process, socket, helper, or native binary.
 */
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {bindSharedArrivalEngine} from '../stage9-qualification/shared-arrival-binding.mjs';
import {createExactFamilyMapping} from '../stage9-qualification/exact-family-mapping-v3.mjs';
import {createManualRuntime} from '../stage9-qualification/manual-runtime.mjs';
import {createWorld, makeProfile} from '../stage9-qualification/wire-fixture-v8.mjs';
import {createArtifactStoreV19} from '../monitoring-v19/artifact-store.mjs';
import {acceptanceCellsV21, acceptanceLimitsV21} from './contract.mjs';
import {createIndependentReferenceCellV21} from './reference-cell.mjs';
import {collectRootsV21} from './loopback-driver.mjs';
import {createInjectedSpawnerV21} from './spawner.mjs';
import {runInjectedAcceptanceV21} from './campaign.mjs';
import {hashV21} from './authority.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

let cachedSpecs = null;
export function buildOfflineCellSpecsV21(repository = repoRoot) {
  if (cachedSpecs && repository === repoRoot) return cachedSpecs;
  const engine = bindSharedArrivalEngine(repository);
  const specs = acceptanceCellsV21.map(cell => {
    const mapping = createExactFamilyMapping(engine, {
      family: cell.family,
      seed: cell.seed,
      rps: cell.rps,
      warmupSeconds: cell.warmupSeconds,
      durationSeconds: cell.durationSeconds,
      drainSeconds: cell.drainSeconds,
      deadlineMs: cell.deadlineMs,
    });
    const pred = engine.predict(mapping.input, mapping.plan);
    const dnsContext = mapping.reference.dns
      ? {
          routing: structuredClone(mapping.draft.routing),
          operations: structuredClone(mapping.draft.workload.operations),
          dnsFailover: structuredClone(mapping.draft.extensions.dnsFailover),
        }
      : null;
    return Object.freeze({
      cellId: cell.id,
      family: cell.family,
      repetition: cell.repetition,
      seed: cell.seed,
      mappingSha256: mapping.mappingSha256,
      planSha256: pred.prediction.planSha256,
      modelSha256: engine.modelSha256,
      inputSha256: pred.inputSha256,
      plan: structuredClone(mapping.plan),
      reference: structuredClone(mapping.reference),
      dnsContext,
      prediction: structuredClone(pred.prediction),
      predictedSummary: structuredClone(pred.raw.summary),
      predictedExtensions: structuredClone(pred.raw.extensions),
    });
  });
  const result = {engine, modelSha256: engine.modelSha256, specs};
  if (repository === repoRoot) cachedSpecs = result;
  return result;
}

/**
 * Runs one independent reference cell deterministically on a fake clock (zero sockets/processes).
 */
export async function runOfflineReferenceCellV21(spec, {runId, nonce, cell, lagMs = 0} = {}) {
  const clock = createManualRuntime();
  const makeWorkload = createIndependentReferenceCellV21({spec, runtime: clock, scope: 'OFFLINE_REFERENCE_V21'});
  let logical = null;
  let closed = false;
  let inFlight = 0;
  let peakInFlight = 0;
  const session = {
    send(root, cb) {
      const sent = clock.now() + lagMs;
      inFlight++;
      if (inFlight > peakInFlight) peakInFlight = inFlight;
      logical.send(root, response => {
        inFlight--;
        cb({...response, transportPublishedMs: sent, transportObservedMs: Math.max(sent, clock.now())});
      });
    },
    stop() { closed = true; logical?.stop(); },
    force() { closed = true; logical?.force(); },
    accounting: () => ({...logical?.accounting(), acquisitionClosed: closed, peakInFlight}),
    faults: () => [],
  };
  logical = makeWorkload({publishOwned: v => { logical = v; }, now: clock.now});
  const pending = collectRootsV21(spec.plan, session, clock);
  clock.runUntil(spec.plan.warmupMs + spec.plan.measurementMs + spec.plan.drainMs);
  const captured = await pending;
  session.stop();
  if (session.accounting().requests + session.accounting().timers > 0) session.force();
  const accounting = session.accounting();
  const referenceEvidence = makeWorkload.evidence();
  const raw = {
    format: 'S9_M4_ACCEPTANCE_V21_RAW_CELL',
    scope: 'INJECTED_TEST_NOT_PHYSICAL',
    runId: runId ?? `offline-${spec.cellId}`,
    nonce: nonce ?? 'a'.repeat(32),
    cellId: cell?.id ?? spec.cellId,
    family: spec.family,
    repetition: spec.repetition,
    seed: spec.seed,
    mappingSha256: spec.mappingSha256,
    planSha256: spec.planSha256,
    cleanupComplete: true,
    roots: captured.roots,
    rawResponseCount: captured.rawResponses.length,
    captureProblems: captured.problems,
    captureStoppedMs: captured.captureStoppedMs,
    pendingCaptureTimers: captured.pendingCaptureTimers,
    referenceEvidence,
    accounting,
    schedulerDiagnostics: {pending: clock.pending(), closed: true, wakeups: null},
    providerFaults: session.faults(),
    acceptance: false,
    productionCalibrated: false,
  };
  const bytes = Buffer.from(JSON.stringify(raw) + '\n', 'utf8');
  return {raw, bytes, sha256: hashV21(bytes), peakInFlight, clockPending: clock.pending()};
}

export function testClockV21() {
  let now = 0;
  let id = 0;
  const tasks = new Map();
  return {
    now: () => now,
    at(t, f) {
      if (!Number.isFinite(t)) throw Error('TEST_CLOCK');
      const key = ++id;
      tasks.set(key, {t: Math.max(now, t), f});
      return () => tasks.delete(key);
    },
    step() {
      let next;
      for (const [key, item] of tasks) if (!next || item.t < next.item.t) next = {key, item};
      if (!next) return false;
      tasks.delete(next.key);
      now = Math.max(now, next.item.t);
      next.item.f();
      return true;
    },
    block(ms) { now += ms; },
    pending: () => tasks.size,
  };
}

export async function driveV21(p, clock, steps = 400000) {
  let value;
  let error;
  let done = false;
  p.then(x => { value = x; done = true; }, e => { error = e; done = true; });
  for (let i = 0; i < steps && !done; i++) {
    for (let j = 0; j < 100; j++) await Promise.resolve();
    if (!done && !clock.step()) throw Error('FIXTURE_NO_PROGRESS');
  }
  if (!done) throw Error('FIXTURE_STEP_LIMIT');
  if (error) throw error;
  return value;
}

export function acceptanceCellFixtureV21({cell, spec, rawPath, precomputedRaw, clock: injectedClock, mutateRawSha = false}) {
  const w = createWorld({profile: makeProfile(), options: {clock: injectedClock}});
  const clock = w.clock;
  let cs = 0;
  let ds = 0;
  const hash = createHash('sha256');
  const send = (stream, kind, fields = {}) => {
    const b = Buffer.from(JSON.stringify({
      v: 18,
      runId: w.profile.runId,
      nonce: w.profile.nonce,
      pid: 4242,
      stream,
      seq: stream === 'control' ? cs++ : ds++,
      kind,
      ...fields,
    }) + '\n');
    if (stream === 'data') hash.update(b);
    w.kernel.emit(b);
  };
  const boundRaw = {...precomputedRaw.raw, runId: w.profile.runId, nonce: w.profile.nonce};
  const boundBytes = Buffer.from(JSON.stringify(boundRaw) + '\n', 'utf8');
  const boundSha = hashV21(boundBytes);

  const resume = w.kernel.resume;
  w.kernel.resume = async () => {
    const result = await resume();
    const origin = clock.now();
    const at = (t, f) => clock.at(origin + t, f);
    at(10, () => send('control', 'hello'));
    at(20, () => send('control', 'acquiring'));
    at(30, () => send('control', 'acquired'));
    at(40, () => send('control', 'capturing'));
    const duration = cell.measurementMs + cell.drainMs;
    for (let t = 250; t < duration; t += 250) at(t, () => send('control', 'heartbeat'));
    at(duration + 40, () => {
      send('data', 'summary', {
        row: {
          cellId: cell.id,
          family: cell.family,
          rawFilePath: rawPath,
          rawFileBytes: boundBytes.length,
          rawFileSha256: mutateRawSha ? '0'.repeat(64) : boundSha,
          rootCount: boundRaw.roots.length,
          journalCount: boundRaw.referenceEvidence.journal.length,
          captureProblemsCount: 0,
          peakInFlight: boundRaw.accounting.peakInFlight,
          cleanupComplete: true,
          requests: 0,
          sockets: 0,
          timers: 0,
          wakeups: null,
        },
      });
      send('control', 'done', {digest: hash.digest('hex'), claimsCleanup: true});
    });
    return result;
  };
  const child = new EventEmitter();
  child.pid = 7001;
  for (const k of ['stdin', 'stdout', 'stderr']) child[k] = new EventEmitter();
  child.stdin.write = b => w.child.write(b);
  child.stdin.end = () => w.child.endInput();
  child.kill = () => { w.child.terminateHeld(); return true; };
  for (const [name, target, event] of [
    ['onStdout', 'stdout', 'data'], ['onStderr', 'stderr', 'data'],
    ['onStdoutEnd', 'stdout', 'end'], ['onStderrEnd', 'stderr', 'end'],
    ['onDrain', 'stdin', 'drain'],
  ]) {
    w.child[name](b => child[target].emit(event, b));
  }
  w.child.onExit(x => { child.emit('exit', x.code, x.signal); child.emit('close', x.code, x.signal); });
  const spawner = createInjectedSpawnerV21({
    profile: w.profile,
    clock,
    publishOwned() {},
    spawn() { w.spawner.spawn(); return child; },
  });
  return {w, clock, spawner, boundRaw, boundBytes, boundSha};
}

let cachedPrecomputedRaws = null;
export async function precomputeAll14OfflineRawsV21() {
  if (cachedPrecomputedRaws) return cachedPrecomputedRaws;
  const {specs} = buildOfflineCellSpecsV21();
  const raws = [];
  for (let i = 0; i < specs.length; i++) {
    raws.push(await runOfflineReferenceCellV21(specs[i], {cell: acceptanceCellsV21[i]}));
  }
  cachedPrecomputedRaws = raws;
  return raws;
}

export async function harnessAcceptanceV21({
  slowTerminalMs = 0,
  slowCaseMs = 0,
  slowReplay = false,
  pressureDuringSync = false,
  targetIndex = 12,
  mutateRawIndex = -1,
} = {}) {
  const {specs} = buildOfflineCellSpecsV21();
  const precomputed = await precomputeAll14OfflineRawsV21();
  const clock = testClockV21();
  const files = new Map();
  const openHandles = new Set();
  const intervals = new Set();
  const rawStore = new Map();
  let availableMiB = 2600;
  const delay = ms => new Promise(resolve => clock.at(clock.now() + ms, resolve));
  const timers = {
    setInterval(fn, ms) {
      const item = {closed: false, cancel: null};
      const schedule = () => {
        item.cancel = clock.at(clock.now() + ms, () => {
          if (item.closed) return;
          fn();
          schedule();
        });
      };
      schedule();
      intervals.add(item);
      return item;
    },
    clearInterval(item) {
      item.closed = true;
      item.cancel?.();
      intervals.delete(item);
    },
  };
  const api = {
    async open(file, flag) {
      if (flag !== 'wx' || files.has(file)) throw Error('EEXIST');
      const name = path.basename(file);
      const parts = [];
      files.set(file, parts);
      const target = name === `cell-${targetIndex}-terminal.json`;
      const handle = {
        async write(buffer, offset, length) {
          await delay(1);
          parts.push(Buffer.from(buffer.subarray(offset, offset + length)));
          return {bytesWritten: length};
        },
        async sync() {
          if (name === `cell-${targetIndex}.json` && slowCaseMs) await delay(slowCaseMs);
          if (target) {
            if (pressureDuringSync) availableMiB = 2047;
            if (slowTerminalMs) await delay(slowTerminalMs);
            if (pressureDuringSync) { await delay(500); availableMiB = 2600; }
          }
          await delay(1);
        },
        async close() {
          await delay(1);
          openHandles.delete(handle);
        },
      };
      openHandles.add(handle);
      await delay(1);
      return handle;
    },
  };
  const store = createArtifactStoreV19({directory: '/injected-v21', clock, api, yieldControl: () => delay(1)});
  let replayTicks = 0;
  const yieldControl = async () => { replayTicks++; await delay(slowReplay ? 5 : 1); };
  const rawEvidencePaths = acceptanceCellsV21.map((_, i) => `/injected-v21/cell-${i}-raw.json`);
  const run = () =>
    runInjectedAcceptanceV21({
      packet: {
        runId: 'injected-v21',
        cells: acceptanceCellsV21,
        cellSpecs: specs,
        rawEvidencePaths,
      },
      packetSha256: '1'.repeat(64),
      receiptBytes: Buffer.from('{"scope":"INJECTED_TEST_NOT_AUTHORITY"}\n'),
      receiptSha256: '2'.repeat(64),
      clock,
      store,
      spawnerFactory: ({index, clock: c, assertLaunch}) => {
        assertLaunch();
        const f = acceptanceCellFixtureV21({
          cell: acceptanceCellsV21[index],
          spec: specs[index],
          rawPath: rawEvidencePaths[index],
          precomputedRaw: precomputed[index],
          clock: c,
          mutateRawSha: index === mutateRawIndex,
        });
        rawStore.set(index, {raw: f.boundRaw, bytes: f.boundBytes.length, sha256: f.boundSha});
        return f.spawner;
      },
      rawReader: async ({index}) => {
        await delay(1);
        return rawStore.get(index);
      },
      powerQuery: async guard => {
        guard();
        const startParentMs = clock.now();
        await delay(1);
        const endParentMs = clock.now();
        return {online: true, startParentMs, endParentMs, observedParentMs: endParentMs, raw: 'Online\n', exit: {code: 0, signal: null}, streamsJoined: true};
      },
      snapshot: () => ({availableMiB, cpus: 12}),
      intervals: timers,
      yieldControl,
    });

  return {
    clock,
    store,
    files,
    rawStore,
    openHandles,
    run,
    drive: p => driveV21(p, clock, 500000),
    activeIntervals: () => intervals.size,
    bytes: name => Buffer.concat(files.get(path.join('/injected-v21', name)) ?? []),
    replayTicks: () => replayTicks,
  };
}
