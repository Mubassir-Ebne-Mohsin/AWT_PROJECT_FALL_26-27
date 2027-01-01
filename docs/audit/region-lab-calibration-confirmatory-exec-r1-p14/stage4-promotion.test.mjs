// Stage 4 offline promotion tests (S4-01..S4-08).
// Zero real processes or native binaries spawned; uses injected hashFile / transportFactory doubles
// (strictly marked syntheticOnly / liveWin32Qualified: false) and disposable temp dirs only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  STAGE4_QUALIFICATION_PINS,
  assertWindowsBackslashPath,
  buildCanonicalQualificationProofObject,
  validateLiveBrokerQualificationProof,
  validateLiveObserverQualificationProof,
  validateLivePinQualificationProof,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/stage4-qualification-pins.mjs';
import {
  isWatchdogPortLiveQualified,
  observeWindowsBrokerRole,
  registerWindowsBrokerPort,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/parent-watchdog.mjs';
import {
  createLiveQualifiedWindowsV6BrokerPort,
  createLiveStandaloneCompletionObserver,
  createWindowsV6BrokerPort,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/windows-v6-broker-port.mjs';
import {
  createLiveQualifiedWindowsPinBridge,
  createWindowsPinBridge,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/windows-pin-provider.mjs';
import {
  createConfirmatoryStore,
  createSyntheticProtectedPinFixture,
  registerWindowsPinBridgeProvider,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/storage-store.mjs';
import {
  EXPECTED_V6_JOB_LIMITS,
  PINNED_NODE_SHA256,
  PINNED_POWER_HELPER_SHA256,
  QUALIFIED_V6_DLL_SHA256,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/v6-host-adapter.mjs';
import { makeRow } from './fixtures.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LAUNCHER = path.join(HERE, 'run-confirmatory-live.mjs');

const FAKE_BROKER_PATH = 'C:\\fake\\V6WatchdogBroker.exe';
const FAKE_HELPER_PATH = 'C:\\fake\\Win32CollectionPinHelper.exe';
const FAKE_DLL_PATH = 'C:\\fake\\stressforge-owned-host-v6.dll';
const FAKE_NODE_PATH = 'C:\\fake\\node.exe';
const FAKE_POWER_PATH = 'C:\\fake\\power.exe';
const FAKE_V2_PATH = 'C:\\fake\\engine.ts';

function makeHashLookup(overrides = {}) {
  const table = {
    [FAKE_BROKER_PATH]: STAGE4_QUALIFICATION_PINS.qualifiedV6BrokerExeSha256,
    [FAKE_HELPER_PATH]: STAGE4_QUALIFICATION_PINS.qualifiedPinHelperExeSha256,
    [FAKE_DLL_PATH]: QUALIFIED_V6_DLL_SHA256,
    [FAKE_NODE_PATH]: PINNED_NODE_SHA256,
    [FAKE_POWER_PATH]: PINNED_POWER_HELPER_SHA256,
    [FAKE_V2_PATH]: '2'.repeat(64),
    ...overrides,
  };
  return p => table[p] ?? '0'.repeat(64);
}

function makeBindingTargets() {
  return {
    qualifiedV6Dll: { path: FAKE_DLL_PATH, sha256: QUALIFIED_V6_DLL_SHA256 },
    pinnedNodeExe: { path: FAKE_NODE_PATH, sha256: PINNED_NODE_SHA256 },
    brokerExecutable: { path: FAKE_BROKER_PATH, sha256: STAGE4_QUALIFICATION_PINS.qualifiedV6BrokerExeSha256 },
    pinnedPowerHelper: { path: FAKE_POWER_PATH, sha256: PINNED_POWER_HELPER_SHA256 },
    protectedV2EngineSources: { files: [{ path: FAKE_V2_PATH, sha256: '2'.repeat(64) }] },
  };
}

function makeFakeClock(start = 1000) {
  let now = start;
  return { nowMs: () => now, set: v => { now = v; }, end: start + 300000 };
}

function makeFakeScheduler() {
  const items = [];
  return {
    at(deadline, cb) {
      const e = { deadline, cb, cancelled: false };
      items.push(e);
      return () => { e.cancelled = true; };
    },
  };
}

function makeCompleteBrokerTransportFactory({ onShutdown = null, includeWaitForExit = true, stateRef = null } = {}) {
  return () => {
    const state = stateRef ?? { alive: true };
    let recvCb = null;
    const t = {
      send: () => {},
      verifyBindings: async ({ token }) => ({
        event: 'verify_bindings_result', token, verified: true,
        dllSha256: QUALIFIED_V6_DLL_SHA256,
        nodeSha256: PINNED_NODE_SHA256,
        powerHelperSha256: PINNED_POWER_HELPER_SHA256,
      }),
      openSuspended: async ({ token }) => ({
        event: 'suspended_ready', token,
        assignedBeforeResume: true, killOnClose: true,
        dllSha256: QUALIFIED_V6_DLL_SHA256,
        limits: { ...EXPECTED_V6_JOB_LIMITS, killOnJobClose: true },
      }),
      resume: async (token, recv) => {
        recvCb = recv;
        setImmediate(() => recvCb({
          event: 'exit', token, exitCode: 0, signal: null,
          timedOut: false, terminationError: 0, frame: JSON.stringify({ status: 'SUCCESS' }),
        }));
        return { event: 'resume_ack', token, resumed: true };
      },
      snapshot: async token => ({
        event: 'snapshot_result', token, hasExited: true, stdioClosed: true,
        nativeHandlesClosed: true, active: 0, pids: [], jobEmptyVerified: true,
        peakJobCommitBytes: 40 * 1024 * 1024, peakCommitOk: true, tempRemoved: true,
      }),
      release: async token => ({
        event: 'release_ack', token, released: true, closedNativeHandles: false, deletedTempDir: false,
      }),
      shutdown: async token => {
        if (typeof onShutdown === 'function') onShutdown(state);
        else state.alive = false;
        return { event: 'shutdown_ack', token, exiting: true };
      },
      isBrokerAlive: () => state.alive,
      killBroker: () => { state.alive = false; return true; },
    };
    if (includeWaitForExit) {
      t.waitForExit = async () => { state.alive = false; return true; };
    }
    return t;
  };
}

test('S4-01: Qualification proof validators enforce own-data-property pins and WeakMap prevents synthetic-to-live promotion', () => {
  const valid = buildCanonicalQualificationProofObject();
  assert.doesNotThrow(() => validateLiveBrokerQualificationProof(valid));
  assert.doesNotThrow(() => validateLivePinQualificationProof(valid));
  assert.doesNotThrow(() => validateLiveObserverQualificationProof(valid));

  for (const bad of [null, undefined, [], 'proof', 42]) {
    assert.throws(() => validateLiveBrokerQualificationProof(bad), /LIVE_BROKER_QUALIFICATION_PROOF_INVALID/);
    assert.throws(() => validateLivePinQualificationProof(bad), /LIVE_PIN_QUALIFICATION_PROOF_INVALID/);
    assert.throws(() => validateLiveObserverQualificationProof(bad), /LIVE_BROKER_QUALIFICATION_PROOF_INVALID/);
  }
  assert.throws(
    () => validateLiveBrokerQualificationProof({ ...valid, qualifiedV6BrokerExeSha256: 'f'.repeat(64) }),
    /LIVE_BROKER_QUALIFICATION_PROOF_INVALID/
  );
  assert.throws(
    () => validateLiveBrokerQualificationProof({ ...valid, qualifiedV6BrokerCsSha256: 'f'.repeat(64) }),
    /LIVE_BROKER_QUALIFICATION_PROOF_INVALID/
  );
  assert.throws(
    () => validateLiveBrokerQualificationProof({ ...valid, stage2aR135VerificationSha256: 'f'.repeat(64) }),
    /LIVE_BROKER_QUALIFICATION_PROOF_INVALID/
  );
  assert.throws(
    () => validateLiveBrokerQualificationProof({ ...valid, liveOsEnforcement: 'UNVERIFIED' }),
    /LIVE_BROKER_QUALIFICATION_PROOF_INVALID/
  );
  assert.throws(
    () => validateLivePinQualificationProof({ ...valid, qualifiedPinHelperExeSha256: 'f'.repeat(64) }),
    /LIVE_PIN_QUALIFICATION_PROOF_INVALID/
  );
  assert.throws(
    () => validateLivePinQualificationProof({ ...valid, qualifiedPinHelperCsSha256: 'f'.repeat(64) }),
    /LIVE_PIN_QUALIFICATION_PROOF_INVALID/
  );
  assert.throws(
    () => validateLivePinQualificationProof({ ...valid, stage2aR135VerificationSha256: 'f'.repeat(64) }),
    /LIVE_PIN_QUALIFICATION_PROOF_INVALID/
  );
  assert.throws(
    () => validateLiveObserverQualificationProof({ ...valid, stage3VerificationSha256: 'f'.repeat(64) }),
    /LIVE_OBSERVER_QUALIFICATION_PROOF_INVALID/
  );
  assert.throws(
    () => validateLiveObserverQualificationProof({ ...valid, liveProducerCompatibility: 'UNVERIFIED' }),
    /LIVE_OBSERVER_QUALIFICATION_PROOF_INVALID/
  );

  // Reject prototype-inherited proof objects
  const protoProof = Object.create(valid);
  assert.throws(() => validateLiveBrokerQualificationProof(protoProof), /LIVE_BROKER_QUALIFICATION_PROOF_INVALID/);
  assert.throws(() => validateLivePinQualificationProof(protoProof), /LIVE_PIN_QUALIFICATION_PROOF_INVALID/);
  assert.throws(() => validateLiveObserverQualificationProof(protoProof), /LIVE_BROKER_QUALIFICATION_PROOF_INVALID/);

  // Reject getter-backed / stateful-getter proof objects
  let reads = 0;
  const getterBrokerProof = { ...valid };
  Object.defineProperty(getterBrokerProof, 'qualifiedV6BrokerExeSha256', {
    enumerable: true,
    get() {
      reads += 1;
      return reads === 1 ? STAGE4_QUALIFICATION_PINS.qualifiedV6BrokerExeSha256 : 'f'.repeat(64);
    },
  });
  assert.throws(() => validateLiveBrokerQualificationProof(getterBrokerProof), /LIVE_BROKER_QUALIFICATION_PROOF_INVALID/);
  assert.equal(reads, 0, 'getter must never even be invoked');

  const getterPinProof = { ...valid };
  Object.defineProperty(getterPinProof, 'qualifiedPinHelperExeSha256', {
    enumerable: true,
    get() { return STAGE4_QUALIFICATION_PINS.qualifiedPinHelperExeSha256; },
  });
  assert.throws(() => validateLivePinQualificationProof(getterPinProof), /LIVE_PIN_QUALIFICATION_PROOF_INVALID/);

  const getterObsProof = { ...valid };
  Object.defineProperty(getterObsProof, 'stage3VerificationSha256', {
    enumerable: true,
    get() { return STAGE4_QUALIFICATION_PINS.stage3VerificationSha256; },
  });
  assert.throws(() => validateLiveObserverQualificationProof(getterObsProof), /LIVE_OBSERVER_QUALIFICATION_PROOF_INVALID/);

  // WeakMap registration guards
  assert.throws(
    () => registerWindowsBrokerPort({}, { syntheticTestOnly: 'yes' }),
    /LIVE_WATCHDOG_PORT_MODE_INVALID/
  );
  assert.throws(
    () => registerWindowsPinBridgeProvider({}, { studyDir: os.tmpdir(), syntheticTestOnly: 'yes' }),
    /LIVE_PIN_PROVIDER_MODE_INVALID/
  );
  assert.throws(
    () => registerWindowsBrokerPort({}, { syntheticTestOnly: false, liveQualificationProof: valid }),
    /SYNTHETIC_WATCHDOG_PORT_CANNOT_REGISTER_LIVE/
  );
  assert.throws(
    () => registerWindowsPinBridgeProvider({}, { studyDir: os.tmpdir(), syntheticTestOnly: false, liveQualificationProof: valid }),
    /SYNTHETIC_PIN_PROVIDER_CANNOT_REGISTER_LIVE/
  );
  assert.throws(
    () => registerWindowsBrokerPort({ syntheticOnly: false }, { syntheticTestOnly: false, liveQualificationProof: null }),
    /LIVE_WATCHDOG_QUALIFICATION_PROOF_INVALID/
  );
  assert.throws(
    () => registerWindowsPinBridgeProvider({ syntheticTestOnly: false }, { studyDir: os.tmpdir(), syntheticTestOnly: false, liveQualificationProof: null }),
    /LIVE_PIN_PROVIDER_QUALIFICATION_PROOF_INVALID/
  );

  // Already-registered synthetic object cannot be upgraded to live
  const wasSynthPort = { syntheticOnly: false };
  registerWindowsBrokerPort(wasSynthPort, { syntheticTestOnly: true });
  assert.throws(
    () => registerWindowsBrokerPort(wasSynthPort, { syntheticTestOnly: false, liveQualificationProof: valid }),
    /WATCHDOG_PORT_ALREADY_REGISTERED_SYNTHETIC/
  );
  assert.equal(isWatchdogPortLiveQualified(wasSynthPort), false);

  const wasSynthPin = { syntheticTestOnly: false };
  registerWindowsPinBridgeProvider(wasSynthPin, { studyDir: os.tmpdir(), syntheticTestOnly: true });
  assert.throws(
    () => registerWindowsPinBridgeProvider(wasSynthPin, { studyDir: os.tmpdir(), syntheticTestOnly: false, liveQualificationProof: valid }),
    /PIN_PROVIDER_ALREADY_REGISTERED_SYNTHETIC/
  );

  // Mutating syntheticOnly to true after live registration invalidates isWatchdogPortLiveQualified()
  const mutablePort = { syntheticOnly: false };
  registerWindowsBrokerPort(mutablePort, { syntheticTestOnly: false, liveQualificationProof: valid });
  assert.equal(isWatchdogPortLiveQualified(mutablePort), true);
  mutablePort.syntheticOnly = true;
  assert.equal(isWatchdogPortLiveQualified(mutablePort), false);
});

test('S4-02: createLiveQualifiedWindowsV6BrokerPort enforces real hash/DI guard, lstatSync safety, and marks injected doubles synthetic', async () => {
  const proof = buildCanonicalQualificationProofObject();
  let spawnCount = 0;
  const fakeTransportFactory = () => {
    spawnCount += 1;
    return { send: () => {}, isBrokerAlive: () => false, killBroker: () => false };
  };

  // Injected doubles rejected unless allowInjectedDoublesForTestOnly === true
  await assert.rejects(
    () => createLiveQualifiedWindowsV6BrokerPort({
      brokerExePath: FAKE_BROKER_PATH,
      v6DllPath: FAKE_DLL_PATH,
      nodeExePath: FAKE_NODE_PATH,
      powerHelperPath: FAKE_POWER_PATH,
      bindingTargets: makeBindingTargets(),
      qualificationProof: proof,
      hashFile: makeHashLookup(),
      transportFactory: fakeTransportFactory,
    }),
    /LIVE_BROKER_INJECTED_DOUBLE_FORBIDDEN/
  );

  // Default hashFile rejects directories without spawning
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-s4-brk-hash-'));
  try {
    await assert.rejects(
      () => createLiveQualifiedWindowsV6BrokerPort({
        brokerExePath: path.win32.resolve(tmpDir),
        v6DllPath: path.win32.resolve(tmpDir),
        nodeExePath: path.win32.resolve(tmpDir),
        powerHelperPath: path.win32.resolve(tmpDir),
        bindingTargets: makeBindingTargets(),
        qualificationProof: proof,
      }),
      /HASH_TARGET_UNSAFE/
    );

    // Bad proof with explicit test double opt-in
    await assert.rejects(
      () => createLiveQualifiedWindowsV6BrokerPort({
        brokerExePath: FAKE_BROKER_PATH,
        v6DllPath: FAKE_DLL_PATH,
        nodeExePath: FAKE_NODE_PATH,
        powerHelperPath: FAKE_POWER_PATH,
        bindingTargets: makeBindingTargets(),
        qualificationProof: { ...proof, stage2bBrokerResultSha256: '0'.repeat(64) },
        hashFile: makeHashLookup(),
        transportFactory: fakeTransportFactory,
        allowInjectedDoublesForTestOnly: true,
      }),
      /LIVE_BROKER_QUALIFICATION_PROOF_INVALID/
    );

    // Each of the 4 pinned binaries tampered (checked with fake transport before default-hash file test)
    for (const [label, key] of [
      ['brokerExePath', FAKE_BROKER_PATH],
      ['v6DllPath', FAKE_DLL_PATH],
      ['nodeExePath', FAKE_NODE_PATH],
      ['powerHelperPath', FAKE_POWER_PATH],
    ]) {
      await assert.rejects(
        () => createLiveQualifiedWindowsV6BrokerPort({
          brokerExePath: FAKE_BROKER_PATH,
          v6DllPath: FAKE_DLL_PATH,
          nodeExePath: FAKE_NODE_PATH,
          powerHelperPath: FAKE_POWER_PATH,
          bindingTargets: makeBindingTargets(),
          qualificationProof: proof,
          hashFile: makeHashLookup({ [key]: 'd'.repeat(64) }),
          transportFactory: fakeTransportFactory,
          allowInjectedDoublesForTestOnly: true,
        }),
        new RegExp(`LIVE_BROKER_ARTIFACT_HASH_MISMATCH:${label}`)
      );
    }

    // Default hashFile rejects mismatched regular file without spawning
    const badFile = path.join(tmpDir, 'bad-broker.exe');
    fs.writeFileSync(badFile, 'not-the-qualified-broker', 'utf8');
    await assert.rejects(
      () => createLiveQualifiedWindowsV6BrokerPort({
        brokerExePath: path.win32.resolve(badFile),
        v6DllPath: path.win32.resolve(badFile),
        nodeExePath: path.win32.resolve(badFile),
        powerHelperPath: path.win32.resolve(badFile),
        bindingTargets: makeBindingTargets(),
        qualificationProof: proof,
      }),
      /LIVE_BROKER_ARTIFACT_HASH_MISMATCH:brokerExePath/
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // Forward-slash path rejected
  await assert.rejects(
    () => createLiveQualifiedWindowsV6BrokerPort({
      brokerExePath: 'C:/fake/V6WatchdogBroker.exe',
      v6DllPath: FAKE_DLL_PATH,
      nodeExePath: FAKE_NODE_PATH,
      powerHelperPath: FAKE_POWER_PATH,
      bindingTargets: makeBindingTargets(),
      qualificationProof: proof,
      hashFile: makeHashLookup(),
      transportFactory: fakeTransportFactory,
      allowInjectedDoublesForTestOnly: true,
    }),
    /WINDOWS_BACKSLASH_PATH_REQUIRED/
  );
  assert.equal(spawnCount, 0, 'transportFactory must NEVER be called on invalid proof/hash/path');

  // With allowInjectedDoublesForTestOnly: true, port passes validation checks but MUST stay synthetic
  const testPort = await createLiveQualifiedWindowsV6BrokerPort({
    brokerExePath: FAKE_BROKER_PATH,
    v6DllPath: FAKE_DLL_PATH,
    nodeExePath: FAKE_NODE_PATH,
    powerHelperPath: FAKE_POWER_PATH,
    bindingTargets: makeBindingTargets(),
    qualificationProof: proof,
    hashFile: makeHashLookup(),
    transportFactory: fakeTransportFactory,
    allowInjectedDoublesForTestOnly: true,
  });
  assert.equal(spawnCount, 1);
  assert.equal(testPort.syntheticOnly, true);
  assert.equal(testPort.liveWin32Qualified, false);
  assert.equal(testPort.injectedTestDoublesUsed, true);
  assert.equal(isWatchdogPortLiveQualified(testPort), false);
});

test('S4-03: createLiveQualifiedWindowsPinBridge enforces real hash/DI guard, lstatSync safety, and live WeakMap disposal', () => {
  const proof = buildCanonicalQualificationProofObject();
  const studyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-s4-pin-'));
  try {
    let spawnCount = 0;
    const makeFakeTransport = () => {
      spawnCount += 1;
      let held = null;
      return {
        sendSync(msg) {
          if (msg.cmd === 'acquire') {
            const st = fs.statSync(msg.path, { bigint: true });
            held = { pinId: 'live-pin-1', canonicalPath: msg.path, dev: st.dev.toString(), ino: st.ino.toString(), size: st.size.toString() };
            return {
              ok: true, intact: true, status: 'PIN_INTACT_CONFIRMED',
              contractVersion: 'RL_SV_CONFIRMATORY_COLLECTION_PIN_V1',
              pinId: held.pinId, canonicalPath: held.canonicalPath, hParentPin: 777,
              dev: held.dev, ino: held.ino, size: held.size,
              released: false, nonDeletable: true, nonWritable: true,
              duplicatesHandleIntoParent: true, duplicatedIntoParent: true, handleStateUncertain: false,
            };
          }
          if (msg.cmd === 'check') {
            return {
              ok: true, intact: true, status: 'PIN_INTACT_CONFIRMED',
              pinId: held.pinId, canonicalPath: held.canonicalPath,
              dev: held.dev, ino: held.ino, size: held.size,
              released: false, nonDeletable: true, nonWritable: true,
              duplicatesHandleIntoParent: true, duplicatedIntoParent: true, handleStateUncertain: false,
            };
          }
          if (msg.cmd === 'release') {
            return { ok: true, released: true, pinId: msg.pinId, parentHandleClosed: true, helperHandleClosed: true, handleStateUncertain: false };
          }
          return { ok: false, error: 'UNKNOWN' };
        },
        forceKill: () => true,
      };
    };

    // Injected doubles rejected unless allowInjectedDoublesForTestOnly === true
    assert.throws(
      () => createLiveQualifiedWindowsPinBridge({
        studyDir,
        helperExePath: FAKE_HELPER_PATH,
        qualificationProof: proof,
        hashFile: makeHashLookup(),
        transportFactory: makeFakeTransport,
      }),
      /LIVE_PIN_INJECTED_DOUBLE_FORBIDDEN/
    );

    // Default hashFile rejects directory without spawning
    assert.throws(
      () => createLiveQualifiedWindowsPinBridge({
        studyDir,
        helperExePath: path.win32.resolve(studyDir),
        qualificationProof: proof,
      }),
      /PIN_HASH_TARGET_UNSAFE/
    );

    // Wrong hash, bad proof, relative studyDir rejected with 0 spawns (checked with fake transport BEFORE default-hash file test)
    assert.throws(
      () => createLiveQualifiedWindowsPinBridge({
        studyDir,
        helperExePath: FAKE_HELPER_PATH,
        qualificationProof: proof,
        hashFile: makeHashLookup({ [FAKE_HELPER_PATH]: 'e'.repeat(64) }),
        transportFactory: makeFakeTransport,
        allowInjectedDoublesForTestOnly: true,
      }),
      /LIVE_PIN_HELPER_ARTIFACT_HASH_MISMATCH/
    );
    assert.throws(
      () => createLiveQualifiedWindowsPinBridge({
        studyDir,
        helperExePath: FAKE_HELPER_PATH,
        qualificationProof: { ...proof, qualifiedPinHelperExeSha256: 'e'.repeat(64) },
        hashFile: makeHashLookup(),
        transportFactory: makeFakeTransport,
        allowInjectedDoublesForTestOnly: true,
      }),
      /LIVE_PIN_QUALIFICATION_PROOF_INVALID/
    );
    assert.throws(
      () => createLiveQualifiedWindowsPinBridge({
        studyDir: 'relative/study',
        helperExePath: FAKE_HELPER_PATH,
        qualificationProof: proof,
        hashFile: makeHashLookup(),
        transportFactory: makeFakeTransport,
        allowInjectedDoublesForTestOnly: true,
      }),
      /PIN_BRIDGE_STUDY_DIR_ABSOLUTE_REQUIRED/
    );
    assert.equal(spawnCount, 0);

    // Default hashFile rejects mismatched regular file without spawning
    const badHelper = path.join(studyDir, 'bad-helper.exe');
    fs.writeFileSync(badHelper, 'not-the-qualified-helper', 'utf8');
    assert.throws(
      () => createLiveQualifiedWindowsPinBridge({
        studyDir,
        helperExePath: path.win32.resolve(badHelper),
        qualificationProof: proof,
      }),
      /LIVE_PIN_HELPER_ARTIFACT_HASH_MISMATCH/
    );

    // Injected test double bridge MUST stay marked synthetic and be rejected on live disposal
    const injectedBridge = createLiveQualifiedWindowsPinBridge({
      studyDir,
      helperExePath: FAKE_HELPER_PATH,
      qualificationProof: proof,
      hashFile: makeHashLookup(),
      transportFactory: makeFakeTransport,
      allowInjectedDoublesForTestOnly: true,
    });
    assert.equal(spawnCount, 1);
    assert.equal(injectedBridge.syntheticTestOnly, true);
    assert.equal(injectedBridge.liveWin32Qualified, false);
    assert.equal(injectedBridge.injectedTestDoublesUsed, true);

    const row = makeRow(0);
    const injStore = createConfirmatoryStore({ studyDir, allowCreate: true, collectionPinProvider: injectedBridge });
    const colInj = injStore.writePhysicalCollection('fit/C/0', { unitId: 'fit/C/0', packetSha256: 'a'.repeat(64), rows: [row] }, { expectedRootCount: 1 });
    const wInj = injStore.createBoundedStdoutWriter('fit/C/0', { expectedRootCount: 1 });
    wInj.writeRow(row);
    wInj.close();
    assert.throws(
      () => wInj.disposeAfterVerifiedCommit({
        collectionPath: colInj.absPath,
        expectedCollectionSha256: colInj.sha256,
        expectedPacketSha256: 'a'.repeat(64),
        allowSyntheticPinForTestOnly: false,
      }),
      /COLLECTION_NON_DELETABLE_PIN_REQUIRED_IN_LIVE_MODE/
    );

    // Live WeakMap path accepts a separately registered syntheticTestOnly: false provider with valid proof
    const liveProvider = Object.freeze({
      contractVersion: injectedBridge.contractVersion,
      guaranteesNonDeletableReadLock: true,
      guaranteesNonWritableReadLock: true,
      duplicatesHandleIntoParent: true,
      syntheticTestOnly: false,
      liveWin32Qualified: true,
      acquireReadPin: injectedBridge.acquireReadPin,
    });
    registerWindowsPinBridgeProvider(liveProvider, {
      studyDir,
      syntheticTestOnly: false,
      liveQualificationProof: proof,
    });
    const store = createConfirmatoryStore({ studyDir, allowCreate: true, collectionPinProvider: liveProvider });
    const col = store.writePhysicalCollection('fit/C/1', { unitId: 'fit/C/1', packetSha256: 'a'.repeat(64), rows: [row] }, { expectedRootCount: 1 });
    const w = store.createBoundedStdoutWriter('fit/C/1', { expectedRootCount: 1 });
    w.writeRow(row);
    w.close();
    const disp = w.disposeAfterVerifiedCommit({
      collectionPath: col.absPath,
      expectedCollectionSha256: col.sha256,
      expectedPacketSha256: 'a'.repeat(64),
      allowSyntheticPinForTestOnly: false,
    });
    assert.equal(disp.disposed, true);
    assert.equal(disp.pinMode, 'VERIFIED_NON_DELETABLE_PIN');

    // Synthetic providers MUST still fail closed on live path (allowSyntheticPinForTestOnly: false)
    const synthFix = createSyntheticProtectedPinFixture({ studyDir });
    const synthStore = createConfirmatoryStore({ studyDir, allowCreate: true, collectionPinProvider: synthFix.collectionPinProvider });
    const col2 = synthStore.writePhysicalCollection('fit/C/2', { unitId: 'fit/C/2', packetSha256: 'a'.repeat(64), rows: [row] }, { expectedRootCount: 1 });
    const w2 = synthStore.createBoundedStdoutWriter('fit/C/2', { expectedRootCount: 1 });
    w2.writeRow(row);
    w2.close();
    assert.throws(
      () => w2.disposeAfterVerifiedCommit({
        collectionPath: col2.absPath,
        expectedCollectionSha256: col2.sha256,
        allowSyntheticPinForTestOnly: false,
      }),
      /COLLECTION_NON_DELETABLE_PIN_REQUIRED_IN_LIVE_MODE/
    );

    const synthBridge = createWindowsPinBridge({ studyDir, transport: { sendSync: () => ({}) }, syntheticTestOnly: true });
    const synthBridgeStore = createConfirmatoryStore({ studyDir, allowCreate: true, collectionPinProvider: synthBridge });
    const col3 = synthBridgeStore.writePhysicalCollection('fit/C/3', { unitId: 'fit/C/3', packetSha256: 'a'.repeat(64), rows: [row] }, { expectedRootCount: 1 });
    const w3 = synthBridgeStore.createBoundedStdoutWriter('fit/C/3', { expectedRootCount: 1 });
    w3.writeRow(row);
    w3.close();
    assert.throws(
      () => w3.disposeAfterVerifiedCommit({
        collectionPath: col3.absPath,
        expectedCollectionSha256: col3.sha256,
        allowSyntheticPinForTestOnly: false,
      }),
      /COLLECTION_NON_DELETABLE_PIN_REQUIRED_IN_LIVE_MODE/
    );
  } finally {
    fs.rmSync(studyDir, { recursive: true, force: true });
  }
});

test('S4-04: createLiveStandaloneCompletionObserver validates Stage 2B+3 proof and enforces <= 5,000 ms allowance', () => {
  const proof = buildCanonicalQualificationProofObject();
  const clock = makeFakeClock(100);
  assert.throws(
    () => createLiveStandaloneCompletionObserver({ clock, qualificationProof: { ...proof, stage3SmokeResultSha256: '0'.repeat(64) } }),
    /LIVE_OBSERVER_QUALIFICATION_PROOF_INVALID/
  );
  assert.throws(
    () => createLiveStandaloneCompletionObserver({ clock, qualificationProof: { ...proof, stage2aR135VerificationSha256: '0'.repeat(64) } }),
    /LIVE_BROKER_QUALIFICATION_PROOF_INVALID/
  );
  assert.throws(
    () => createLiveStandaloneCompletionObserver({ clock, supervisorAckAllowanceMs: 5001, qualificationProof: proof }),
    /OBSERVER_ACK_ALLOWANCE_INVALID/
  );
  const obs = createLiveStandaloneCompletionObserver({
    clock,
    onAck: () => clock.set(125),
    qualificationProof: proof,
  });
  assert.equal(obs.isSyntheticTestOnly, false);
  assert.equal(obs.liveQualified, true);
  const res = obs({ unitId: 'fit/C/1' });
  assert.equal(res.observerMode, 'LIVE_PARENT_OBSERVER');
  assert.equal(res.syntheticTestOnly, false);
  assert.equal(res.eligibleForContinuation, false);
  assert.equal(res.observedPostAckMs, 25);

  const slowClock = makeFakeClock(100);
  const slowObs = createLiveStandaloneCompletionObserver({
    clock: slowClock,
    onAck: () => slowClock.set(5101),
    qualificationProof: proof,
  });
  assert.throws(() => slowObs({ unitId: 'fit/C/1' }), /SUPERVISOR_ACK_ALLOWANCE_EXCEEDED:5001/);
});

test('S4-05: observeWindowsBrokerRole live mode accepts live-registered port and rejects injected-double and synthetic ports', async () => {
  const proof = buildCanonicalQualificationProofObject();
  const injectedPort = await createLiveQualifiedWindowsV6BrokerPort({
    brokerExePath: FAKE_BROKER_PATH,
    v6DllPath: FAKE_DLL_PATH,
    nodeExePath: FAKE_NODE_PATH,
    powerHelperPath: FAKE_POWER_PATH,
    bindingTargets: makeBindingTargets(),
    qualificationProof: proof,
    hashFile: makeHashLookup(),
    transportFactory: makeCompleteBrokerTransportFactory(),
    allowInjectedDoublesForTestOnly: true,
  });
  assert.throws(
    () => observeWindowsBrokerRole({
      port: injectedPort,
      scheduler: makeFakeScheduler(),
      clock: makeFakeClock(1000),
      request: { token: 's4-injected-rejected' },
      allowSyntheticForTestOnly: false,
    }),
    /LIVE_WIN32_BROKER_UNQUALIFIED/
  );

  const livePort = Object.freeze({
    syntheticOnly: false,
    verify: injectedPort.verify,
    openSuspended: injectedPort.openSuspended,
    shutdownBroker: injectedPort.shutdownBroker,
    isBrokerAlive: injectedPort.isBrokerAlive,
    killBroker: injectedPort.killBroker,
  });
  registerWindowsBrokerPort(livePort, { syntheticTestOnly: false, liveQualificationProof: proof });

  const outcome = await observeWindowsBrokerRole({
    port: livePort,
    scheduler: makeFakeScheduler(),
    clock: makeFakeClock(1000),
    request: { token: 's4-live-test-tok' },
    allowSyntheticForTestOnly: false,
  });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.clean, true);
  assert.equal(outcome.studyLockRetained, false);
  assert.equal(outcome.brokerKillRequested, false);

  const synthPort = createWindowsV6BrokerPort({
    transport: { send: () => {}, isBrokerAlive: () => false, killBroker: () => false },
    bindingTargets: makeBindingTargets(),
    hashFile: makeHashLookup(),
    syntheticTestOnly: true,
  });
  assert.throws(
    () => observeWindowsBrokerRole({
      port: synthPort,
      scheduler: makeFakeScheduler(),
      clock: makeFakeClock(1000),
      request: { token: 's4-synth-rejected' },
      allowSyntheticForTestOnly: false,
    }),
    /LIVE_WIN32_BROKER_UNQUALIFIED/
  );
});

test('S4-06: P14 launcher --verify-only passes, rejects tampered qualificationPins, and --batch fit-1 fails closed', () => {
  const out = execFileSync(process.execPath, ['--max-old-space-size=256', LAUNCHER, '--verify-only'], {
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  });
  const parsed = JSON.parse(out);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.packetId, 'rl-sv-confirmatory-r1-p14');
  assert.equal(parsed.receiptAuthorized, false);
  assert.equal(parsed.attemptsAuthorized, 0);
  assert.equal(parsed.templatesCount, 6);
  assert.equal(parsed.templatesInactive, true);
  assert.equal(parsed.runsDirExists, false);
  assert.equal(parsed.pinnedFilesVerified >= 40, true);

  // Tampered qualificationPins in a disposable copy must fail closed with QUALIFICATION_PINS_MISMATCH
  const rootDir = path.resolve(HERE, '../../..');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-s4-launcher-'));
  try {
    const p14Rel = 'docs/audit/region-lab-calibration-confirmatory-exec-r1-p14';
    const tmpP14 = path.join(tmpRoot, p14Rel);
    fs.mkdirSync(tmpP14, { recursive: true });
    for (const ent of fs.readdirSync(HERE, { withFileTypes: true })) {
      if (ent.isFile()) fs.copyFileSync(path.join(HERE, ent.name), path.join(tmpP14, ent.name));
    }
    const packetPath = path.join(tmpP14, 'packet.json');
    const packet = JSON.parse(fs.readFileSync(packetPath, 'utf8'));
    packet.qualificationPins.qualifiedV6BrokerExeSha256 = '0'.repeat(64);
    fs.writeFileSync(packetPath, JSON.stringify(packet, null, 2) + '\n', 'utf8');

    // Copy minimal imported modules so launcher executes from tmpRoot
    for (const rel of [
      'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4',
      'calibration/region-lab/pilots/service-variability-r2',
      'calibration/region-lab/pilots/service-variability-r3-eng',
      'calibration/region-lab/pilots/service-variability-r3-eng-v3',
      'calibration/region-lab/pilots/service-variability-followup-r1',
      'calibration/region-lab/pilots/service-variability-followup-exec-r1',
      'calibration/region-lab/pilots/service-variability-diagnostics-r1',
    ]) {
      fs.cpSync(path.join(rootDir, rel), path.join(tmpRoot, rel), { recursive: true });
    }
    let errText = '';
    let exitCode = 0;
    try {
      execFileSync(process.execPath, ['--max-old-space-size=256', path.join(tmpP14, 'run-confirmatory-live.mjs'), '--verify-only'], {
        cwd: tmpRoot,
        env: { ...process.env, NODE_PATH: process.env.NODE_PATH || path.join(rootDir, 'nest-boilerplate', 'nest-boilerplate', 'node_modules') },
        encoding: 'utf8',
        timeout: 30000,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      exitCode = err?.status ?? -1;
      errText = `${err?.stdout ?? ''}\n${err?.stderr ?? ''}`;
    }
    assert.notEqual(exitCode, 0);
    assert.match(errText, /QUALIFICATION_PINS_MISMATCH:qualifiedV6BrokerExeSha256/);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }

  let errText = '';
  let exitCode = 0;
  try {
    execFileSync(process.execPath, ['--max-old-space-size=256', LAUNCHER, '--batch', 'fit-1'], {
      encoding: 'utf8',
      timeout: 30000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    exitCode = err?.status ?? -1;
    errText = `${err?.stdout ?? ''}\n${err?.stderr ?? ''}`;
  }
  assert.notEqual(exitCode, 0);
  assert.match(errText, /CONFIRMATORY_RECEIPT_NOT_AUTHORIZED|RECEIPT_NOT_AUTHORIZED|NOT_AUTHORIZED/);
  assert.equal(fs.existsSync(path.join(HERE, 'runs')), false);
});

test('S4-07: Shared buildBrokerPortHandlers shutdownBroker polling fallback works without waitForExit and supports cancellation', async () => {
  const proof = buildCanonicalQualificationProofObject();
  const state1 = { alive: true };
  let polls = 0;
  const pollingFactory = () => {
    const t = makeCompleteBrokerTransportFactory({
      includeWaitForExit: false,
      stateRef: state1,
      onShutdown: () => { /* stays alive across 2 polling turns */ },
    })();
    t.isBrokerAlive = () => {
      polls += 1;
      if (polls >= 3) state1.alive = false;
      return state1.alive;
    };
    return t;
  };
  const port1 = await createLiveQualifiedWindowsV6BrokerPort({
    brokerExePath: FAKE_BROKER_PATH,
    v6DllPath: FAKE_DLL_PATH,
    nodeExePath: FAKE_NODE_PATH,
    powerHelperPath: FAKE_POWER_PATH,
    bindingTargets: makeBindingTargets(),
    qualificationProof: proof,
    hashFile: makeHashLookup(),
    transportFactory: pollingFactory,
    allowInjectedDoublesForTestOnly: true,
  });
  const res1 = await port1.shutdownBroker({ token: 'poll-exit-tok' });
  assert.equal(res1.ok, true);
  assert.equal(res1.exited, true);
  assert.equal(res1.liveness, 'EXITED');
  assert.ok(polls >= 3, 'expected multi-turn polling fallback');

  // Stuck alive broker without waitForExit stops promptly when cancelled via registerCancel
  const state2 = { alive: true };
  const stuckPort = await createLiveQualifiedWindowsV6BrokerPort({
    brokerExePath: FAKE_BROKER_PATH,
    v6DllPath: FAKE_DLL_PATH,
    nodeExePath: FAKE_NODE_PATH,
    powerHelperPath: FAKE_POWER_PATH,
    bindingTargets: makeBindingTargets(),
    qualificationProof: proof,
    hashFile: makeHashLookup(),
    transportFactory: makeCompleteBrokerTransportFactory({
      includeWaitForExit: false,
      stateRef: state2,
      onShutdown: () => { /* never exits */ },
    }),
    allowInjectedDoublesForTestOnly: true,
  });
  let cancelFn = null;
  let cancelled = false;
  const pending = stuckPort.shutdownBroker({
    token: 'poll-cancel-tok',
    isCancelled: () => cancelled,
    registerCancel: fn => { cancelFn = fn; },
  });
  setImmediate(() => {
    cancelled = true;
    if (cancelFn) cancelFn();
  });
  const res2 = await pending;
  assert.equal(res2.ok, false);
  assert.equal(res2.exited, false);
  assert.equal(res2.cancelled, true);
  assert.equal(res2.liveness, 'ALIVE');
});

test('S4-08: assertWindowsBackslashPath accepts drive-letter backslash paths and rejects invalid forms', () => {
  assert.equal(assertWindowsBackslashPath('C:\\a\\b.exe', 'test'), 'C:\\a\\b.exe');
  for (const bad of ['C:/a/b.exe', 'relative\\b.exe', '\\\\server\\share\\b.exe', '/abs/b.exe', '', null, 123]) {
    assert.throws(() => assertWindowsBackslashPath(bad, 'test'), /WINDOWS_BACKSLASH_PATH_REQUIRED/);
  }
});
