// Stage 5 prep comprehensive offline test suite (S5-01..S5-11).
// Uses disposable os.tmpdir() directories, fake clocks, synthetic receipts, and test doubles.
// ZERO real native binary launches, ZERO edits outside disposable temp directories.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  STAGE4_QUALIFICATION_PINS,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/stage4-qualification-pins.mjs';
import {
  DEFAULT_P14_DIR,
  DEFAULT_REPO_ROOT,
  STAGE5_EXPECTED_P14,
  STAGE5_HOST_GATES,
  STAGE5_PINNED_V2_SOURCES,
  STAGE5_POWER_HELPER,
  STAGE5_TEMPLATE_FILES,
  evaluateDuringSamples,
  hashRegularFileSync,
  runStage5HostPreflight,
  verifyP14PacketIntegrity,
  verifyV2EngineSources,
} from './stage5-host-gate.mjs';
import {
  NATIVE_ARTIFACT_SPECS,
  STAGED_ARTIFACT_KEYS,
  isForbiddenNativeDest,
  stageNativeArtifacts,
  verifyNativeArtifacts,
  verifyStagedManifest,
} from './stage-native-artifacts.mjs';
import {
  STAGE5_BATCH_IDS,
  STAGE5_CONTINUATION_FILE_BY_BATCH,
  runStage5Batch,
  runStage5BatchForTestOnly,
  runStage5VerifyOnly,
} from './stage5-batch-harness.mjs';
import { runOfflineRoleSpec } from './stage5-offline-worker.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STAGE_NATIVE_CLI = path.join(HERE, 'stage-native-artifacts.mjs');
const BATCH_HARNESS_CLI = path.join(HERE, 'stage5-batch-harness.mjs');
const OFFLINE_WORKER_PATH = path.join(HERE, 'stage5-offline-worker.mjs');

const sha256File = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

function makeTmpDir(t, prefix = 'sf-s5-test-') {
  const dir = path.win32.resolve(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix))));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function copyP14ToTemp(destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const name of fs.readdirSync(DEFAULT_P14_DIR)) {
    if (name === 'runs') continue;
    const src = path.win32.join(DEFAULT_P14_DIR, name);
    const dst = path.win32.join(destDir, name);
    if (fs.statSync(src).isFile()) {
      fs.copyFileSync(src, dst);
    }
  }
}

function makeFakeClock(start = 1000) {
  let now = start;
  return {
    nowMs: () => now,
    isoNow: () => new Date(1767016000000 + now).toISOString(),
    advance: ms => { now += ms; },
  };
}

function makeActiveReceipt({
  packetSha256 = STAGE5_EXPECTED_P14.packetSha256,
  authorizedBatches = ['fit-1'],
  overrides = {},
} = {}) {
  return {
    format: 'RL_SV_CONFIRMATORY_APPROVAL_R1',
    packetId: STAGE5_EXPECTED_P14.packetId,
    packetStatus: STAGE5_EXPECTED_P14.packetStatus,
    packetSha256,
    authorized: true,
    attemptsAuthorized: 1,
    authorizedBatches,
    automaticRetry: false,
    releasePromotionAuthorized: false,
    productionPromotionAuthorized: false,
    gateChangesAuthorized: false,
    syntheticTestOnly: true,
    ...overrides,
  };
}

function makeValidPriorEvidence() {
  return {
    attemptSha256: 'a'.repeat(64),
    transcriptSha256: 'b'.repeat(64),
    finalizationSha256: 'c'.repeat(64),
    observerAckSha256: 'd'.repeat(64),
    continuationGrantSha256: 'e'.repeat(64),
    observedPostAckMs: 120,
  };
}

function makeActiveContinuationReceipt({
  packetSha256 = STAGE5_EXPECTED_P14.packetSha256,
  fromBatch,
  toBatch,
  prior = makeValidPriorEvidence(),
  overrides = {},
} = {}) {
  return {
    format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1',
    packetId: STAGE5_EXPECTED_P14.packetId,
    packetSha256,
    templateOnly: false,
    authorized: true,
    ownerApproved: true,
    fromBatch,
    toBatch,
    priorAttemptSha256: prior.attemptSha256,
    priorTranscriptSha256: prior.transcriptSha256,
    priorFinalizationSha256: prior.finalizationSha256,
    priorObserverAckSha256: prior.observerAckSha256,
    priorContinuationGrantSha256: prior.continuationGrantSha256,
    priorObservedPostAckMs: prior.observedPostAckMs,
    syntheticTestOnly: true,
    ...overrides,
  };
}

function makeArtifactHashLookup(overrides = {}) {
  const byBasename = {
    'v6watchdogbroker.exe': STAGE4_QUALIFICATION_PINS.qualifiedV6BrokerExeSha256,
    'win32collectionpinhelper.exe': STAGE4_QUALIFICATION_PINS.qualifiedPinHelperExeSha256,
    'stressforge-owned-host-v6.dll': STAGE4_QUALIFICATION_PINS.qualifiedV6DllSha256,
    'node.exe': STAGE4_QUALIFICATION_PINS.pinnedNodeSha256,
    'timing-r2-win32-power-status-v2.exe': STAGE4_QUALIFICATION_PINS.pinnedPowerHelperSha256,
    'scenario-v2.ts': STAGE5_PINNED_V2_SOURCES.scenarioV2Ts.sha256,
    'regional-engine-v2.ts': STAGE5_PINNED_V2_SOURCES.regionalEngineV2Ts.sha256,
  };
  return filePath => {
    if (Object.prototype.hasOwnProperty.call(overrides, filePath)) {
      return overrides[filePath];
    }
    const base = path.win32.basename(String(filePath)).toLowerCase();
    return byBasename[base] ?? '0'.repeat(64);
  };
}

function makeDummyPinTransportFactory() {
  return () => ({
    sendSync: () => ({ ok: true }),
    close: () => {},
  });
}

function makeDummyBrokerTransportFactory() {
  return () => ({
    send: () => {},
    isBrokerAlive: () => false,
    killBroker: () => true,
  });
}

function withPatchedFsMethod(methodName, impl, fn) {
  const orig = fs[methodName];
  fs[methodName] = impl;
  try {
    return fn();
  } finally {
    fs[methodName] = orig;
  }
}

function makeValidDuringSamples() {
  return [
    { tMs: 0, freeMiB: 2048, acStatus: 'Online' },
    { tMs: 500, freeMiB: 1600, acStatus: 'Online' },
    { tMs: 1000, freeMiB: 1536, acStatus: 'Online' },
  ];
}

// ---------------------------------------------------------------------------
// stage-native-artifacts.mjs
// ---------------------------------------------------------------------------

test('S5-01: stage-native-artifacts verify-only passes on real disk and never mutates', () => {
  const apiRes = stageNativeArtifacts();
  assert.equal(apiRes.ok, true);
  assert.equal(apiRes.mode, 'VERIFY_ONLY');
  assert.equal(apiRes.applied, false);
  assert.equal(apiRes.destDir, null);
  assert.equal(apiRes.manifestPath, null);
  assert.deepEqual(apiRes.stagedFiles, []);
  assert.equal(Object.values(apiRes.artifacts).filter(a => a.ok).length, 5);

  const raw = execFileSync(process.execPath, [STAGE_NATIVE_CLI, '--verify-only'], {
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  });
  const cliOut = JSON.parse(raw);
  assert.equal(cliOut.ok, true);
  assert.equal(cliOut.mode, 'VERIFY_ONLY');
  assert.equal(cliOut.applied, false);
  assert.equal(cliOut.artifacts.v6BrokerExe.actualSha256, STAGE4_QUALIFICATION_PINS.qualifiedV6BrokerExeSha256);
  assert.equal(cliOut.artifacts.pinHelperExe.actualSha256, STAGE4_QUALIFICATION_PINS.qualifiedPinHelperExeSha256);
  assert.equal(cliOut.artifacts.v6Dll.actualSha256, STAGE4_QUALIFICATION_PINS.qualifiedV6DllSha256);
  assert.equal(cliOut.artifacts.nodeExe.actualSha256, STAGE4_QUALIFICATION_PINS.pinnedNodeSha256);
  assert.equal(cliOut.artifacts.powerHelperExe.actualSha256, STAGE4_QUALIFICATION_PINS.pinnedPowerHelperSha256);
});

test('S5-02: stage-native-artifacts apply copies atomically into disposable temp dir with verified manifest and CLI flag checks', t => {
  const destDir = path.win32.join(makeTmpDir(t, 'sf-s5-stage-api-'), 'staged');
  const res = stageNativeArtifacts({ apply: true, destDir });
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'APPLIED');
  assert.equal(res.applied, true);
  assert.equal(res.stagedFiles.length, 3);
  assert.equal(res.externalPinnedFiles.length, 2);
  assert.equal(sha256File(res.manifestPath), res.manifestSha256);

  const manifest = JSON.parse(fs.readFileSync(res.manifestPath, 'utf8'));
  assert.equal(manifest.format, 'RL_SV_STAGE5_NATIVE_MANIFEST_R1');
  assert.equal(manifest.deployedToNativeDir, false);
  for (const key of STAGED_ARTIFACT_KEYS) {
    const spec = NATIVE_ARTIFACT_SPECS[key];
    const stagedPath = path.win32.join(destDir, spec.filename);
    assert.equal(fs.existsSync(stagedPath), true);
    assert.equal(sha256File(stagedPath), spec.expectedSha256);
  }
  const leftovers = fs.readdirSync(destDir).filter(n => n.includes('.tmp.'));
  assert.deepEqual(leftovers, []);

  const verified = verifyStagedManifest(res.manifestPath);
  assert.equal(verified.ok, true);
  assert.deepEqual(verified.failures, []);

  // CLI --apply --dest into disposable temp dir + --manifest verification
  const cliDest = path.win32.join(makeTmpDir(t, 'sf-s5-stage-cli-'), 'cli-staged');
  const cliOut = JSON.parse(execFileSync(
    process.execPath,
    [STAGE_NATIVE_CLI, '--apply', '--dest', cliDest],
    { encoding: 'utf8', timeout: 30000, windowsHide: true }
  ));
  assert.equal(cliOut.ok, true);
  assert.equal(cliOut.applied, true);
  const manOut = JSON.parse(execFileSync(
    process.execPath,
    [STAGE_NATIVE_CLI, '--manifest', cliOut.manifestPath],
    { encoding: 'utf8', timeout: 30000, windowsHide: true }
  ));
  assert.equal(manOut.ok, true);
  assert.equal(manOut.mode, 'VERIFY_MANIFEST');

  // Conflicting / invalid CLI flags fail closed
  for (const badArgs of [
    ['--verify-only', '--apply', '--dest', cliDest],
    ['--apply'],
    ['--dest', cliDest],
    ['--apply', '--dest', cliDest, '--manifest', cliOut.manifestPath],
    ['--bogus'],
  ]) {
    const p = spawnSync(process.execPath, [STAGE_NATIVE_CLI, ...badArgs], {
      encoding: 'utf8', timeout: 15000, windowsHide: true,
    });
    assert.notEqual(p.status, 0, `expected non-zero for args=${badArgs.join(' ')}`);
  }
});

test('S5-03: stage-native-artifacts hard-rejects calibration/region-lab/native/ variants and manifest tampering', t => {
  const nativeAbs = path.win32.join(DEFAULT_REPO_ROOT, 'calibration\\region-lab\\native');
  const linkParent = makeTmpDir(t, 'sf-s5-junc-');
  const fakeLinkPath = path.win32.join(linkParent, 'native-link');
  fs.mkdirSync(fakeLinkPath);

  const variants = [
    nativeAbs,
    nativeAbs + '\\',
    nativeAbs.toUpperCase(),
    nativeAbs.replace(/\\/g, '/'),
    path.win32.join(nativeAbs, 'subdir'),
    path.win32.join(nativeAbs, 'sub\\..\\nested'),
    'calibration/region-lab/native',
    'CALIBRATION\\REGION-LAB\\NATIVE\\',
    'calibration/region-lab/pilots/../native/sub',
  ];

  for (const v of variants) {
    assert.equal(isForbiddenNativeDest(v, DEFAULT_REPO_ROOT), true, `should forbid: ${v}`);
    assert.throws(
      () => stageNativeArtifacts({ apply: true, destDir: v }),
      /STAGING_DEST_FORBIDDEN_NATIVE_DIR/,
      `apply must reject: ${v}`
    );
  }

  // Simulate symlink/junction resolving into calibration/region-lab/native/ (works without elevated symlink privileges)
  const origRealpath = fs.realpathSync;
  withPatchedFsMethod(
    'realpathSync',
    (p, ...rest) => {
      const norm = path.win32.resolve(String(p)).toLowerCase();
      if (norm === path.win32.resolve(fakeLinkPath).toLowerCase()) return nativeAbs;
      return origRealpath(p, ...rest);
    },
    () => {
      assert.equal(isForbiddenNativeDest(fakeLinkPath, DEFAULT_REPO_ROOT), true);
      assert.equal(isForbiddenNativeDest(path.win32.join(fakeLinkPath, 'sub'), DEFAULT_REPO_ROOT), true);
      assert.throws(
        () => stageNativeArtifacts({ apply: true, destDir: fakeLinkPath }),
        /STAGING_DEST_FORBIDDEN_NATIVE_DIR/
      );
    }
  );

  // Manifest tampering checks
  const tmpDest = path.win32.join(makeTmpDir(t, 'sf-s5-man-'), 'staged');
  const applied = stageNativeArtifacts({ apply: true, destDir: tmpDest });
  const origMan = JSON.parse(fs.readFileSync(applied.manifestPath, 'utf8'));

  const deployedManPath = path.win32.join(tmpDest, 'bad-deployed.json');
  fs.writeFileSync(deployedManPath, JSON.stringify({ ...origMan, deployedToNativeDir: true }), 'utf8');
  assert.equal(verifyStagedManifest(deployedManPath).ok, false);

  const nativeEntryManPath = path.win32.join(tmpDest, 'bad-native.json');
  const badStaged = origMan.stagedFiles.map((row, idx) =>
    idx === 0 ? { ...row, stagedPath: path.win32.join(nativeAbs, row.filename) } : row
  );
  fs.writeFileSync(nativeEntryManPath, JSON.stringify({ ...origMan, stagedFiles: badStaged }), 'utf8');
  assert.equal(verifyStagedManifest(nativeEntryManPath).ok, false);

  // Tampered staged binary on disk
  fs.writeFileSync(path.win32.join(tmpDest, NATIVE_ARTIFACT_SPECS.v6BrokerExe.filename), Buffer.from('tampered'));
  const afterTamper = verifyStagedManifest(applied.manifestPath);
  assert.equal(afterTamper.ok, false);
  assert.ok(afterTamper.failures.some(f => f.includes('MANIFEST_STAGED_HASH_MISMATCH:v6BrokerExe')));
});

test('S5-04: stage-native-artifacts rejects symlink/directory sources and tampered binaries with zero files written to destDir', t => {
  const scratch = makeTmpDir(t, 'sf-s5-tamper-');
  const tamperedBroker = path.win32.join(scratch, 'V6WatchdogBroker.exe');
  fs.writeFileSync(tamperedBroker, Buffer.from('not-the-qualified-broker'));

  const destNeverCreated = path.win32.join(scratch, 'must-not-exist');
  assert.throws(
    () => stageNativeArtifacts({
      apply: true,
      destDir: destNeverCreated,
      sourcePaths: { v6BrokerExe: tamperedBroker },
    }),
    /NATIVE_ARTIFACTS_PREVERIFY_FAILED/
  );
  assert.equal(fs.existsSync(destNeverCreated), false, 'destDir must not be created when pre-verify fails');

  // Directory passed where regular file is required (rejected by lstatSync)
  const dirAsBinary = path.win32.join(scratch, 'fake-dir-exe');
  fs.mkdirSync(dirAsBinary);
  const dirRes = verifyNativeArtifacts({ sourcePaths: { v6BrokerExe: dirAsBinary } });
  assert.equal(dirRes.ok, false);
  assert.ok(dirRes.failures.some(f => f.includes('ARTIFACT_TARGET_UNSAFE:v6BrokerExe')));

  // Symlink passed as source (deterministically simulated via lstatSync without elevated symlink privileges)
  const fakeSymlinkPath = path.win32.join(scratch, 'symlink-pin-exe');
  fs.writeFileSync(fakeSymlinkPath, Buffer.from('x'));
  const origLstat = fs.lstatSync;
  withPatchedFsMethod(
    'lstatSync',
    (p, ...rest) => {
      if (path.win32.resolve(String(p)).toLowerCase() === path.win32.resolve(fakeSymlinkPath).toLowerCase()) {
        return { isSymbolicLink: () => true, isFile: () => true, isDirectory: () => false, size: 1 };
      }
      return origLstat(p, ...rest);
    },
    () => {
      const symRes = verifyNativeArtifacts({ sourcePaths: { pinHelperExe: fakeSymlinkPath } });
      assert.equal(symRes.ok, false);
      assert.ok(symRes.failures.some(f => f.includes('ARTIFACT_TARGET_UNSAFE:pinHelperExe')));
    }
  );

  // Destination path pointing to a regular file instead of directory is rejected
  const fileAsDest = path.win32.join(scratch, 'dest-is-file');
  fs.writeFileSync(fileAsDest, Buffer.from('x'));
  assert.throws(
    () => stageNativeArtifacts({ apply: true, destDir: fileAsDest }),
    /STAGING_DEST_NOT_REAL_DIRECTORY/
  );

  // Destination artifact slot replaced with a directory
  const badDestSlotDir = path.win32.join(scratch, 'dest-slot-is-dir');
  fs.mkdirSync(path.win32.join(badDestSlotDir, NATIVE_ARTIFACT_SPECS.v6BrokerExe.filename), { recursive: true });
  assert.throws(
    () => stageNativeArtifacts({ apply: true, destDir: badDestSlotDir }),
    /DEST_ARTIFACT_UNSAFE/
  );
});

// ---------------------------------------------------------------------------
// stage5-host-gate.mjs
// ---------------------------------------------------------------------------

test('S5-05: stage5-host-gate enforces platform, arch, CPU, RAM-before, AC-power, and power helper hash fail-closed checks', () => {
  const hashFile = makeArtifactHashLookup();
  const baseOpts = {
    includeP14: false,
    includeV2Sources: true,
    verifyPowerHelper: true,
    hashFile,
    platform: 'win32',
    arch: 'x64',
    logicalCpus: 4,
    freeMiB: 2048,
    readAcStatus: () => 'Online',
    duringSamples: makeValidDuringSamples(),
  };

  const okRes = runStage5HostPreflight(baseOpts);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.usesInjectedProbes, true);
  assert.equal(okRes.gates.monitorIntervalMs, 500);
  assert.equal(okRes.gates.monitorMaxGapMs, 1000);
  assert.equal(okRes.acStatus, 'Online');

  const cases = [
    ['platform', { platform: 'linux' }, /PLATFORM_INVALID:linux/],
    ['arch', { arch: 'arm64' }, /ARCH_INVALID:arm64/],
    ['lowCpu', { logicalCpus: 3 }, /LOGICAL_CPUS_BELOW_MIN:3<4/],
    ['lowRamBefore', { freeMiB: 2047.9 }, /FREE_RAM_BELOW_BEFORE_MIN/],
    ['acOffline', { readAcStatus: () => 'Offline' }, /AC_STATUS_NOT_ONLINE:Offline/],
    ['acThrows', { readAcStatus: () => { throw new Error('probe fail'); } }, /AC_STATUS_READ_FAILED/],
    [
      'powerHelperTamper',
      {
        hashFile: makeArtifactHashLookup({
          [path.win32.join(DEFAULT_REPO_ROOT, STAGE5_POWER_HELPER.relPath)]: 'f'.repeat(64),
        }),
      },
      /POWER_HELPER_HASH_MISMATCH/,
    ],
  ];

  for (const [label, override, re] of cases) {
    const r = runStage5HostPreflight({ ...baseOpts, ...override });
    assert.equal(r.ok, false, `expected failure for ${label}`);
    assert.ok(r.failures.some(f => re.test(f)), `${label} missing ${re}: ${r.failures.join(',')}`);
  }
});

test('S5-06: stage5-host-gate enforces RAM-during, monitor-gap, AC-during, and V2 source hash verification', () => {
  assert.equal(evaluateDuringSamples([]).ok, false);
  assert.equal(evaluateDuringSamples(makeValidDuringSamples()).ok, true);

  const lowDuring = evaluateDuringSamples([
    { tMs: 0, freeMiB: 2048, acStatus: 'Online' },
    { tMs: 500, freeMiB: 1535.9, acStatus: 'Online' },
  ]);
  assert.equal(lowDuring.ok, false);
  assert.ok(lowDuring.failures.some(f => f.includes('FREE_RAM_BELOW_DURING_MIN')));

  const gapExceeded = evaluateDuringSamples([
    { tMs: 0, freeMiB: 2048, acStatus: 'Online' },
    { tMs: 1001, freeMiB: 2048, acStatus: 'Online' },
  ]);
  assert.equal(gapExceeded.ok, false);
  assert.ok(gapExceeded.failures.some(f => f.includes('MONITOR_GAP_EXCEEDED')));

  const regression = evaluateDuringSamples([
    { tMs: 500, freeMiB: 2048, acStatus: 'Online' },
    { tMs: 400, freeMiB: 2048, acStatus: 'Online' },
  ]);
  assert.equal(regression.ok, false);
  assert.ok(regression.failures.some(f => f.includes('DURING_SAMPLE_TIME_REGRESSION')));

  const acDrop = evaluateDuringSamples([
    { tMs: 0, freeMiB: 2048, acStatus: 'Online' },
    { tMs: 500, freeMiB: 2048, acStatus: 'Offline' },
  ]);
  assert.equal(acDrop.ok, false);
  assert.ok(acDrop.failures.some(f => f.includes('AC_STATUS_NOT_ONLINE_DURING:Offline')));

  assert.equal(evaluateDuringSamples([null]).ok, false);

  // V2 engine sources on real disk + tampered hash
  const realV2 = verifyV2EngineSources();
  assert.equal(realV2.ok, true);
  assert.equal(realV2.results.scenarioV2Ts.actualSha256, STAGE5_PINNED_V2_SOURCES.scenarioV2Ts.sha256);
  assert.equal(realV2.results.regionalEngineV2Ts.actualSha256, STAGE5_PINNED_V2_SOURCES.regionalEngineV2Ts.sha256);

  const scenarioPath = path.win32.join(DEFAULT_REPO_ROOT, STAGE5_PINNED_V2_SOURCES.scenarioV2Ts.relPath);
  const badV2 = verifyV2EngineSources({
    hashFile: makeArtifactHashLookup({ [scenarioPath]: 'f'.repeat(64) }),
  });
  assert.equal(badV2.ok, false);
  assert.ok(badV2.failures.some(f => f.includes('V2_SOURCE_HASH_MISMATCH:scenarioV2Ts')));
});

test('S5-07: stage5-host-gate verifies real inactive P14 and rejects tampered pins, qualificationPins, paths, and templates', t => {
  const realP14 = verifyP14PacketIntegrity();
  assert.equal(realP14.ok, true);
  assert.equal(realP14.packetSha256, STAGE5_EXPECTED_P14.packetSha256);
  assert.equal(realP14.pinnedFilesVerified, 43);
  assert.equal(realP14.templatesCount, 6);
  assert.equal(realP14.templatesInactive, true);
  assert.equal(realP14.runsDirExists, false);
  assert.equal(realP14.qualificationPinsExact, true);
  assert.equal(realP14.receipt.authorized, false);
  assert.equal(realP14.receipt.attemptsAuthorized, 0);

  const origPacket = JSON.parse(fs.readFileSync(path.win32.join(DEFAULT_P14_DIR, 'packet.json'), 'utf8'));
  const origReceipt = JSON.parse(fs.readFileSync(path.win32.join(DEFAULT_P14_DIR, 'approval.confirmatory.json'), 'utf8'));

  function checkMutatedP14(mutator, receiptMutator, expectedRe) {
    const tmpP14 = makeTmpDir(t, 'sf-s5-p14-');
    copyP14ToTemp(tmpP14);
    const pkt = structuredClone(origPacket);
    mutator(pkt);
    const pktPath = path.win32.join(tmpP14, 'packet.json');
    fs.writeFileSync(pktPath, JSON.stringify(pkt, null, 2) + '\n', 'utf8');
    const pktSha = sha256File(pktPath);

    const rec = structuredClone(origReceipt);
    rec.packetSha256 = pktSha;
    if (receiptMutator) receiptMutator(rec);
    fs.writeFileSync(path.win32.join(tmpP14, 'approval.confirmatory.json'), JSON.stringify(rec, null, 2) + '\n', 'utf8');

    for (const tf of STAGE5_TEMPLATE_FILES) {
      const tfPath = path.win32.join(tmpP14, tf);
      const tfObj = JSON.parse(fs.readFileSync(tfPath, 'utf8'));
      tfObj.packetSha256 = pktSha;
      fs.writeFileSync(tfPath, JSON.stringify(tfObj, null, 2) + '\n', 'utf8');
    }

    const res = verifyP14PacketIntegrity({ p14Dir: tmpP14, expectedPacketSha256: pktSha });
    assert.equal(res.ok, false, `expected failure matching ${expectedRe}`);
    assert.ok(res.failures.some(f => expectedRe.test(f)), `expected ${expectedRe}, got: ${res.failures.join(',')}`);
  }

  // Wrong packet SHA against pinned STAGE5_EXPECTED_P14.packetSha256
  const wrongShaDir = makeTmpDir(t, 'sf-s5-p14-sha-');
  copyP14ToTemp(wrongShaDir);
  fs.appendFileSync(path.win32.join(wrongShaDir, 'packet.json'), ' ');
  assert.ok(verifyP14PacketIntegrity({ p14Dir: wrongShaDir }).failures.some(f => /PACKET_SHA_MISMATCH/.test(f)));

  checkMutatedP14(p => { p.packetStatus = 'ACTIVE'; }, null, /PACKET_STATUS_INVALID/);
  checkMutatedP14(p => { p.liveOsEnforcement = 'UNVERIFIED'; }, null, /QUALIFICATION_STATUS_INVALID/);
  checkMutatedP14(p => { p.qualificationPins.extraKey = 'abc'; }, null, /QUALIFICATION_PINS_KEY_COUNT_MISMATCH/);
  checkMutatedP14(p => { p.qualificationPins.qualifiedV6BrokerExeSha256 = 'f'.repeat(64); }, null, /QUALIFICATION_PINS_MISMATCH:qualifiedV6BrokerExeSha256/);
  checkMutatedP14(p => { p.pinnedFiles.pop(); }, null, /PINNED_FILES_COUNT_INVALID/);
  checkMutatedP14(p => { p.pinnedFiles[1] = { ...p.pinnedFiles[0], path: p.pinnedFiles[0].path.replace(/\//g, '\\').toUpperCase() }; }, null, /DUPLICATE_PIN_PATH/);
  checkMutatedP14(p => { p.pinnedFiles[0] = { path: '../outside.txt', sha256: 'a'.repeat(64) }; }, null, /PIN_PATH_ESCAPES_ROOT/);
  checkMutatedP14(p => { p.pinnedFiles[0] = { path: 'C:\\Windows\\win.ini', sha256: 'a'.repeat(64) }; }, null, /PIN_PATH_ABSOLUTE_OR_UNSAFE/);
  checkMutatedP14(p => { p.pinnedFiles[0] = { ...p.pinnedFiles[0], sha256: 'f'.repeat(64) }; }, null, /PIN_FILE_HASH_MISMATCH/);
  checkMutatedP14(() => {}, r => { r.packetSha256 = '0'.repeat(64); }, /RECEIPT_PACKET_SHA_MISMATCH/);

  // Tampered continuation template binding
  const badTplDir = makeTmpDir(t, 'sf-s5-p14-tpl-');
  copyP14ToTemp(badTplDir);
  const tplPath = path.win32.join(badTplDir, STAGE5_TEMPLATE_FILES[0]);
  const tplObj = JSON.parse(fs.readFileSync(tplPath, 'utf8'));
  tplObj.packetSha256 = '0'.repeat(64);
  fs.writeFileSync(tplPath, JSON.stringify(tplObj, null, 2) + '\n', 'utf8');
  const tplRes = verifyP14PacketIntegrity({ p14Dir: badTplDir });
  assert.equal(tplRes.ok, false);
  assert.ok(tplRes.failures.some(f => /CONTINUATION_TEMPLATE_BINDING_MISMATCH/.test(f)));
});

// ---------------------------------------------------------------------------
// stage5-batch-harness.mjs
// ---------------------------------------------------------------------------

test('S5-08: stage5-batch-harness verify-only passes and inactive --batch fit-1 fails closed with no runs/ dir', () => {
  const apiOut = runStage5VerifyOnly();
  assert.equal(apiOut.ok, true);
  assert.equal(apiOut.pinnedFilesVerified, 43);
  assert.equal(apiOut.qualificationPinsExact, true);
  assert.equal(apiOut.receiptAuthorized, false);
  assert.equal(apiOut.attemptsAuthorized, 0);
  assert.equal(apiOut.templatesCount, 6);
  assert.equal(apiOut.templatesInactive, true);
  assert.equal(apiOut.runsDirExists, false);
  assert.equal(apiOut.v2SourcesVerified, 2);
  assert.equal(apiOut.nativeArtifactsVerified, 5);
  assert.equal(apiOut.livePathExecutes, false);

  const cliVerify = JSON.parse(execFileSync(
    process.execPath,
    [BATCH_HARNESS_CLI, '--verify-only'],
    { encoding: 'utf8', timeout: 30000, windowsHide: true }
  ));
  assert.equal(cliVerify.ok, true);
  assert.equal(cliVerify.packetSha256, STAGE5_EXPECTED_P14.packetSha256);

  const fit1 = spawnSync(process.execPath, [BATCH_HARNESS_CLI, '--batch', 'fit-1'], {
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  });
  assert.notEqual(fit1.status, 0);
  assert.match(fit1.stderr, /RECEIPT_NOT_AUTHORIZED/);
  assert.equal(fs.existsSync(path.win32.join(DEFAULT_P14_DIR, 'runs')), false);

  for (const badArgs of [[], ['--verify-only', '--batch', 'fit-1'], ['--bogus']]) {
    const p = spawnSync(process.execPath, [BATCH_HARNESS_CLI, ...badArgs], {
      encoding: 'utf8', timeout: 15000, windowsHide: true,
    });
    assert.notEqual(p.status, 0);
  }
});

test('S5-09: runStage5Batch rejects live synthetic injection, invalid batches, wrong-batch receipts, and missing/forged continuations before host/port init', async t => {
  // Reject every forbidden synthetic/override key on the live path
  const forbiddenKeys = [
    'allowSyntheticForTestOnly',
    'allowInjectedDoublesForTestOnly',
    'isDryRunForTestOnly',
    'deps',
    'hostProbe',
    'hashFile',
    'transportFactory',
    'brokerTransportFactory',
    'pinTransportFactory',
    'receipt',
    'continuationReceipt',
    'syntheticTestOnly',
  ];
  for (const key of forbiddenKeys) {
    await assert.rejects(
      () => runStage5Batch({ batchId: 'fit-1', [key]: true }),
      new RegExp(`LIVE_PATH_SYNTHETIC_INJECTION_FORBIDDEN:${key}`),
      `live path must reject ${key}`
    );
  }

  // Tampered temp P14 fails Step 1 (packet integrity)
  const badP14 = makeTmpDir(t, 'sf-s5-live-badp14-');
  copyP14ToTemp(badP14);
  fs.appendFileSync(path.win32.join(badP14, 'packet.json'), ' ');
  await assert.rejects(
    () => runStage5Batch({ batchId: 'fit-1', p14Dir: badP14, studyDir: null }),
    /P14_INTEGRITY_FAILED/
  );

  // Temp P14 with valid untouched packet.json (8e755d51...) and modified approval.confirmatory.json.
  // Always pass studyDir: null so even under mutation, host preflight / power helper is NEVER reached!
  const actP14 = makeTmpDir(t, 'sf-s5-live-actp14-');
  copyP14ToTemp(actP14);
  const setApproval = obj => {
    fs.writeFileSync(
      path.win32.join(actP14, 'approval.confirmatory.json'),
      JSON.stringify(makeActiveReceipt({ ...obj, overrides: { syntheticTestOnly: false, ...(obj.overrides ?? {}) } }), null, 2) + '\n',
      'utf8'
    );
  };

  // Inactive approval fails Step 3
  await assert.rejects(
    () => runStage5Batch({ batchId: 'fit-1', p14Dir: DEFAULT_P14_DIR, studyDir: null }),
    /RECEIPT_NOT_AUTHORIZED/
  );

  // Invalid batch name fails Step 2
  setApproval({ authorizedBatches: ['fit-1'] });
  await assert.rejects(
    () => runStage5Batch({ batchId: 'fit-99', p14Dir: actP14, studyDir: null }),
    /STAGE5_BATCH_ID_INVALID:fit-99/
  );

  // Wrong-batch receipt fails Step 3
  await assert.rejects(
    () => runStage5Batch({ batchId: 'fit-2', p14Dir: actP14, studyDir: null }),
    /BATCH_NOT_AUTHORIZED:fit-2/
  );

  // Non-fit-1 with template-only continuation receipt fails Step 4 (BEFORE studyDir / host / port init)
  setApproval({ authorizedBatches: ['fit-2'] });
  await assert.rejects(
    () => runStage5Batch({
      batchId: 'fit-2',
      p14Dir: actP14,
      priorBatchEvidence: makeValidPriorEvidence(),
      studyDir: null,
    }),
    /CONTINUATION_IS_TEMPLATE/
  );

  // Non-fit-1 with forged wrong-transition continuation receipt fails Step 4
  const forgedPath = path.win32.join(actP14, STAGE5_CONTINUATION_FILE_BY_BATCH['offline-1']);
  fs.writeFileSync(
    forgedPath,
    JSON.stringify(makeActiveContinuationReceipt({
      fromBatch: 'fit-1',
      toBatch: 'offline-1',
      overrides: { syntheticTestOnly: false },
    }), null, 2) + '\n',
    'utf8'
  );
  setApproval({ authorizedBatches: ['offline-1'] });
  await assert.rejects(
    () => runStage5Batch({
      batchId: 'offline-1',
      p14Dir: actP14,
      continuationPath: forgedPath,
      priorBatchEvidence: makeValidPriorEvidence(),
      studyDir: null,
    }),
    /CONTINUATION_BATCH_MISMATCH/
  );

  // Missing continuation file fails Step 4
  const missingCont = path.win32.join(actP14, 'does-not-exist-cont.json');
  await assert.rejects(
    () => runStage5Batch({
      batchId: 'offline-1',
      p14Dir: actP14,
      continuationPath: missingCont,
      priorBatchEvidence: makeValidPriorEvidence(),
      studyDir: null,
    }),
    /ENOENT/
  );
});

test('S5-10: runStage5BatchForTestOnly enforces flag, exact 1->6 check order, continuation gating, and synthetic-only handles', async t => {
  const studyDir = path.win32.join(makeTmpDir(t, 'sf-s5-study-'), 'study');
  const hashFile = makeArtifactHashLookup();
  const baseDeps = () => ({
    verifyP14: () => ({
      ok: true,
      failures: [],
      packetSha256: STAGE5_EXPECTED_P14.packetSha256,
      receipt: makeActiveReceipt({ authorizedBatches: [...STAGE5_BATCH_IDS] }),
    }),
    hostPreflight: () => ({ ok: true, failures: [] }),
    verifyArtifacts: () => ({
      ok: true,
      failures: [],
      artifacts: {
        v6BrokerExe: { path: NATIVE_ARTIFACT_SPECS.v6BrokerExe.defaultPath },
        v6Dll: { path: NATIVE_ARTIFACT_SPECS.v6Dll.defaultPath },
        nodeExe: { path: NATIVE_ARTIFACT_SPECS.nodeExe.defaultPath },
        powerHelperExe: { path: path.win32.join(DEFAULT_REPO_ROOT, STAGE5_POWER_HELPER.relPath) },
        pinHelperExe: { path: NATIVE_ARTIFACT_SPECS.pinHelperExe.defaultPath },
      },
    }),
    hashFile,
    brokerTransportFactory: makeDummyBrokerTransportFactory(),
    pinTransportFactory: makeDummyPinTransportFactory(),
    clock: makeFakeClock(),
  });

  // Gate strictly requires allowSyntheticForTestOnly === true
  await assert.rejects(
    () => runStage5BatchForTestOnly({ batchId: 'fit-1', studyDir, deps: baseDeps() }),
    /SYNTHETIC_TEST_ONLY_REQUIRED/
  );

  // fit-1 full wiring trace (synthetic-only handles)
  const fit1Trace = [];
  const fit1Res = await runStage5BatchForTestOnly({
    allowSyntheticForTestOnly: true,
    batchId: 'fit-1',
    studyDir,
    deps: baseDeps(),
    trace: fit1Trace,
  });
  assert.equal(fit1Res.ok, true);
  assert.equal(fit1Res.syntheticTestOnly, true);
  assert.equal(fit1Res.liveQualified, false);
  assert.equal(fit1Res.priorBatchId, null);
  assert.equal(fit1Res.brokerPort.liveWin32Qualified, false);
  assert.equal(fit1Res.brokerPort.syntheticOnly, true);
  assert.equal(fit1Res.pinBridge.liveWin32Qualified, false);
  assert.equal(fit1Res.pinBridge.syntheticTestOnly, true);
  assert.deepEqual(fit1Trace, [
    'p14_integrity',
    'batch_allowlist',
    'receipt_check',
    'host_preflight',
    'artifact_check',
    'wire_factories',
  ]);

  // offline-1 missing continuation rejects BEFORE host_preflight / artifact_check / wire_factories
  const badOffTrace = [];
  await assert.rejects(
    () => runStage5BatchForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'offline-1',
      studyDir,
      deps: baseDeps(),
      trace: badOffTrace,
    }),
    /CONTINUATION_RECEIPT_MISSING/
  );
  assert.deepEqual(badOffTrace, [
    'p14_integrity',
    'batch_allowlist',
    'receipt_check',
    'continuation_check',
  ]);

  // offline-1 valid continuation wires end-to-end
  const prior = makeValidPriorEvidence();
  const offTrace = [];
  const offRes = await runStage5BatchForTestOnly({
    allowSyntheticForTestOnly: true,
    batchId: 'offline-1',
    studyDir,
    priorBatchEvidence: prior,
    continuationReceipt: makeActiveContinuationReceipt({
      fromBatch: 'heldout-3',
      toBatch: 'offline-1',
      prior,
    }),
    deps: baseDeps(),
    trace: offTrace,
  });
  assert.equal(offRes.ok, true);
  assert.equal(offRes.syntheticTestOnly, true);
  assert.equal(offRes.liveQualified, false);
  assert.equal(offRes.priorBatchId, 'heldout-3');
  assert.deepEqual(offTrace, [
    'p14_integrity',
    'batch_allowlist',
    'receipt_check',
    'continuation_check',
    'host_preflight',
    'artifact_check',
    'wire_factories',
  ]);

  // studyDir inside native/ or P14 is rejected before host_preflight
  const nativeStudy = path.win32.join(DEFAULT_REPO_ROOT, 'calibration\\region-lab\\native\\study');
  await assert.rejects(
    () => runStage5BatchForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'fit-1',
      studyDir: nativeStudy,
      deps: baseDeps(),
    }),
    /STUDY_DIR_FORBIDDEN_NATIVE_DIR/
  );
  const p14Study = path.win32.join(DEFAULT_P14_DIR, 'runs\\study');
  await assert.rejects(
    () => runStage5BatchForTestOnly({
      allowSyntheticForTestOnly: true,
      batchId: 'fit-1',
      studyDir: p14Study,
      deps: baseDeps(),
    }),
    /STUDY_DIR_FORBIDDEN_INSIDE_P14/
  );
});

// ---------------------------------------------------------------------------
// stage5-offline-worker.mjs
// ---------------------------------------------------------------------------

test('S5-11: stage5-offline-worker passes syntax and static ESM import resolution and validates roleSpec without spawning', () => {
  execFileSync(process.execPath, ['--check', OFFLINE_WORKER_PATH], {
    timeout: 30000,
    windowsHide: true,
  });
  assert.equal(typeof runOfflineRoleSpec, 'function');

  assert.throws(() => runOfflineRoleSpec(null), /ROLE_SPEC_INVALID/);
  assert.throws(() => runOfflineRoleSpec({}), /ROLE_SPEC_PACKET_SHA_INVALID/);
  assert.throws(
    () => runOfflineRoleSpec({ packetSha256: 'a'.repeat(64), slotId: 'fit-1' }),
    /ROLE_SPEC_SLOT_INVALID/
  );
  assert.throws(
    () => runOfflineRoleSpec({ packetSha256: 'a'.repeat(64), slotId: 'offline-1', invocationId: 'short' }),
    /ROLE_SPEC_INVOCATION_ID_INVALID/
  );
  assert.throws(
    () => runOfflineRoleSpec({
      packetSha256: 'a'.repeat(64),
      slotId: 'offline-1',
      invocationId: 'inv-12345678',
      entry: null,
      fitsByTierFamily: {},
    }),
    /ROLE_SPEC_ENTRY_MISSING/
  );
  assert.throws(
    () => runOfflineRoleSpec(
      {
        packetSha256: 'a'.repeat(64),
        slotId: 'offline-1',
        invocationId: 'inv-12345678',
        entry: { fitTier: 'fit-4x-pooled', family: 'C', roleKey: 'fit-4x-pooled|C|0.20|M|1' },
        fitsByTierFamily: {},
      },
      { bindingFactory: () => ({ verify: () => {}, load: () => {} }) }
    ),
    /ROLE_SPEC_FIT_MISSING/
  );
});
