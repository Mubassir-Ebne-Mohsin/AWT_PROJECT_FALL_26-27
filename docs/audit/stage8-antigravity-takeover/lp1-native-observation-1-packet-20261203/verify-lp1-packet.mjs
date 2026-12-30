/**
 * Retained explicitly non-native source-only verification helper for
 * calibration/region-lab/lp1-native-observation-1.proposed.json.
 *
 * Guarantees:
 * - Zero native helper/broker execution (never calls --run or spawns native binaries).
 * - Zero receipt creation/activation, zero output directory or execution-started.json creation.
 * - Preserves all 49 frozen LP1 sources, 17 historical pins, 2 frozen binaries/provenance, and pending registration.
 * - Writes its verification audit exclusively (wx) under the dedicated Antigravity audit directory.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  ROOT,
  BASELINE,
  BASELINE_SHA,
  NEW_SOURCES,
  BOUNDS,
  NAMESPACE,
  REGISTRATION,
  RUN,
  sha,
  createLP1ProductionEngine,
  createLP1TestEngine,
} from '../../../../calibration/region-lab/lib/timing-r2-lp1-native-binding.mjs';

const AUDIT_DIR = path.join(
  ROOT,
  'docs/audit/stage8-antigravity-takeover/lp1-native-observation-1-packet-20261203',
);
const AUDIT_FILE = path.join(AUDIT_DIR, 'lp1-packet-verification.json');
const ENGINEERING_MANIFEST = 'calibration/region-lab/lp1-native-engineering.v3.proposed.json';
const EXPECTED_ENGINEERING_MANIFEST_SHA = 'a3342ac33c013ce86487193ff4fdfb5e86b93b557a79d5621ad64d0a7a1be168';
const EXPECTED_INVENTORY_SHA = 'aec963b1c87d6c02e6c4e8422b208b2de7ade85d63a4db06d25b5eec08ea07b2';
const EXPECTED_REGISTRATION_SHA = 'a8fe7dbc743acdc7b56b291cfe4d9e5ff8c6c426e5e71f17c9bff20f3dfb611c';
const EXPECTED_REVIEW_DECISION =
  'docs/audit/region-lab-calibration-2026-11-28/lp1-native-integration-20261203/independent-review-decision.json';
const EXPECTED_REVIEW_DECISION_SHA = '8d08beb32c14aa09d3703cee4342debf4da3a390f22b5d88d9d3b52960fa5a2e';

const readFile = (rel) => fs.readFileSync(path.join(ROOT, rel));
const fileSha = (rel) => sha(readFile(rel));

function checkReservedNamespaceState() {
  return {
    packetExists: fs.existsSync(path.join(ROOT, NAMESPACE.packet)),
    receiptExists: fs.existsSync(path.join(ROOT, NAMESPACE.receipt)),
    outputExists: fs.existsSync(path.join(ROOT, NAMESPACE.output)),
    markerExists: fs.existsSync(path.join(ROOT, NAMESPACE.output, NAMESPACE.marker)),
  };
}

function buildTempFixture(base, contract, livePacketBytes, liveRuntime) {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-lp1-packet-verify-'));
  const filesToCopy = new Set([
    BASELINE,
    base.contractFile,
    REGISTRATION,
    ...Object.keys(base.sourcePins),
    ...NEW_SOURCES,
    ...Object.keys(contract.baseline.preservedHistoryPins),
  ]);
  for (const key of ['powerStatusHelperExe', 'jobBrokerV4Exe']) {
    const b = contract.baseline.reusedFrozenBinaries[key];
    filesToCopy.add(b.file);
    filesToCopy.add(b.sourceFile);
    filesToCopy.add(b.buildProvenanceFile);
  }
  for (const rel of filesToCopy) {
    const dst = path.join(tmpRoot, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(path.join(ROOT, rel), dst);
  }
  const packetDst = path.join(tmpRoot, NAMESPACE.packet);
  fs.mkdirSync(path.dirname(packetDst), { recursive: true });
  fs.writeFileSync(packetDst, livePacketBytes);

  let transportSpawns = 0;
  let currentRuntime = { ...liveRuntime };
  const engine = createLP1TestEngine({
    root: tmpRoot,
    readMemory: () => ({ availableMiB: 4096, logicalCpus: 12 }),
    runtime: () => currentRuntime,
    transportFactory: () => {
      transportSpawns++;
      throw new Error('FORBIDDEN_NATIVE_SPAWN_IN_SOURCE_ONLY_VERIFY');
    },
    now: () => 0,
    timeOrigin: 0,
    setTimer: setTimeout,
    clearTimer: clearTimeout,
  });

  const writePacket = (pkt) => {
    fs.writeFileSync(path.join(tmpRoot, NAMESPACE.packet), `${JSON.stringify(pkt, null, 2)}\n`);
  };
  const recomputeInventory = (pkt) => {
    pkt.sourceInventorySha256 = sha(
      Buffer.from(JSON.stringify(Object.entries(pkt.sourcePins).sort(([a], [b]) => a.localeCompare(b)))),
    );
  };
  const cleanup = () => {
    assert(tmpRoot.startsWith(path.join(os.tmpdir(), 'sf-lp1-packet-verify-')));
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  };
  return {
    tmpRoot,
    engine,
    writePacket,
    recomputeInventory,
    setRuntime: (rt) => {
      currentRuntime = rt;
    },
    get transportSpawns() {
      return transportSpawns;
    },
    cleanup,
  };
}

function main() {
  const startedAtUtc = new Date().toISOString();
  const reservedBefore = checkReservedNamespaceState();
  assert.equal(reservedBefore.packetExists, true, 'Proposed packet must exist');
  assert.equal(reservedBefore.receiptExists, false, 'Owner receipt must remain absent');
  assert.equal(reservedBefore.outputExists, false, 'Run output directory must remain absent');
  assert.equal(reservedBefore.markerExists, false, 'Start marker must remain absent');

  const livePacketRaw = readFile(NAMESPACE.packet);
  const livePacketSha = sha(livePacketRaw);
  const livePacketText = livePacketRaw.toString('utf8');
  const livePacket = JSON.parse(livePacketText);

  // Placeholder hygiene check
  const placeholderMatches = livePacketText.match(/\b(TBD|TODO|PLACEHOLDER|FIXME|PENDING_HASH|0{16,})\b/gi) ?? [];
  assert.equal(placeholderMatches.length, 0, `Unexpected placeholders in packet: ${placeholderMatches.join(', ')}`);

  // 1. Verify production binding requireReceipt=false (explicitly non-native)
  const prodEngine = createLP1ProductionEngine();
  const positiveProd = prodEngine.verify({ packetFile: NAMESPACE.packet, requireReceipt: false });
  assert.equal(positiveProd.verified, true);
  assert.equal(positiveProd.nativeExecuted, false);
  assert.equal(positiveProd.packetHash, livePacketSha);
  assert.equal(positiveProd.inventory, EXPECTED_INVENTORY_SHA);
  assert.equal(positiveProd.sourceCount, 49);

  // 2. Verify production binding requireReceipt=true fails closed on pending registration (without --run)
  let requireReceiptError = null;
  try {
    prodEngine.verify({ packetFile: NAMESPACE.packet, requireReceipt: true });
  } catch (err) {
    requireReceiptError = err.message;
  }
  assert.equal(requireReceiptError, 'LP1_REGISTRATION_PENDING');

  // 3. Verify engineering freeze manifest, baseline, contract, history, binaries, registration
  const engManifestSha = fileSha(ENGINEERING_MANIFEST);
  assert.equal(engManifestSha, EXPECTED_ENGINEERING_MANIFEST_SHA);
  const engManifest = JSON.parse(readFile(ENGINEERING_MANIFEST).toString('utf8'));
  assert.equal(engManifest.sourceInventorySha256, EXPECTED_INVENTORY_SHA);
  assert.equal(Object.keys(engManifest.sourcePins).length, 49);
  for (const [rel, expectedHash] of Object.entries(engManifest.sourcePins)) {
    assert.equal(fileSha(rel), expectedHash, `49-source pin mismatch: ${rel}`);
  }
  const baseSha = fileSha(BASELINE);
  assert.equal(baseSha, BASELINE_SHA);
  const base = JSON.parse(readFile(BASELINE).toString('utf8'));
  const contractSha = fileSha(base.contractFile);
  assert.equal(contractSha, base.contractSha256);
  const contract = JSON.parse(readFile(base.contractFile).toString('utf8'));
  for (const [rel, expectedHash] of Object.entries(contract.baseline.preservedHistoryPins)) {
    assert.equal(fileSha(rel), expectedHash, `Preserved history mismatch: ${rel}`);
  }
  const binariesVerified = {};
  for (const key of ['powerStatusHelperExe', 'jobBrokerV4Exe']) {
    const b = contract.baseline.reusedFrozenBinaries[key];
    assert.equal(fileSha(b.file), b.sha256, `Frozen binary mismatch: ${b.file}`);
    assert.equal(fileSha(b.sourceFile), b.sourceSha256, `Frozen binary source mismatch: ${b.sourceFile}`);
    assert.equal(fileSha(b.buildProvenanceFile), b.buildProvenanceSha256, `Build provenance mismatch: ${b.buildProvenanceFile}`);
    binariesVerified[key] = {
      file: b.file,
      sha256: b.sha256,
      sourceFile: b.sourceFile,
      sourceSha256: b.sourceSha256,
      buildProvenanceFile: b.buildProvenanceFile,
      buildProvenanceSha256: b.buildProvenanceSha256,
    };
  }
  const regSha = fileSha(REGISTRATION);
  assert.equal(regSha, EXPECTED_REGISTRATION_SHA);
  const reg = JSON.parse(readFile(REGISTRATION).toString('utf8'));
  assert.equal(reg.state, 'pending-independent-packet-review-and-owner-authorization');
  assert.equal(reg.nativeExecutionAuthorized, false);
  assert.equal(reg.attemptsAuthorized, 0);
  const reviewDecisionSha = fileSha(EXPECTED_REVIEW_DECISION);
  assert.equal(reviewDecisionSha, EXPECTED_REVIEW_DECISION_SHA);

  const liveRuntime = {
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    nodeExecutableSha256: sha(fs.readFileSync(process.execPath)),
    osRelease: os.release(),
  };
  assert.deepEqual(livePacket.runtime, liveRuntime);

  // 4. Positive isolated temp-root verification + 30 targeted negative/mutation cases
  const positiveIsolatedFix = buildTempFixture(base, contract, livePacketRaw, liveRuntime);
  let positiveIsolated;
  try {
    positiveIsolated = positiveIsolatedFix.engine.verify({ packetFile: NAMESPACE.packet, requireReceipt: false });
    assert.equal(positiveIsolated.verified, true);
    assert.equal(positiveIsolated.nativeExecuted, false);
    assert.equal(positiveIsolated.packetHash, livePacketSha);
    assert.equal(positiveIsolated.inventory, EXPECTED_INVENTORY_SHA);
    assert.equal(positiveIsolated.sourceCount, 49);
    assert.equal(positiveIsolatedFix.transportSpawns, 0);
    assert.equal(fs.existsSync(path.join(positiveIsolatedFix.tmpRoot, NAMESPACE.output)), false);
  } finally {
    positiveIsolatedFix.cleanup();
  }

  const negativeCases = [
    {
      id: 'NM01_WRONG_PACKET_PATH',
      expectedError: /^LP1_PACKET_PATH$/,
      run: (f) => f.engine.verify({ packetFile: 'calibration/region-lab/other-packet.proposed.json', requireReceipt: false }),
    },
    {
      id: 'NM02_WRONG_FORMAT',
      expectedError: /^LP1_PACKET_IDENTITY$/,
      mutate: (f, pkt) => {
        pkt.format = 'stressforge-lp1-native-packet-v2';
        f.writePacket(pkt);
      },
    },
    {
      id: 'NM03_WRONG_RUN_ID',
      expectedError: /^LP1_PACKET_IDENTITY$/,
      mutate: (f, pkt) => {
        pkt.runId = 'lp1-native-observation-2';
        f.writePacket(pkt);
      },
    },
    {
      id: 'NM04_PACKET_EXECUTABLE_TRUE',
      expectedError: /^LP1_PACKET_IS_NOT_RECEIPT$/,
      mutate: (f, pkt) => {
        pkt.executable = true;
        f.writePacket(pkt);
      },
    },
    {
      id: 'NM05_PACKET_AUTHORIZED_TRUE',
      expectedError: /^LP1_PACKET_IS_NOT_RECEIPT$/,
      mutate: (f, pkt) => {
        pkt.nativeExecutionAuthorized = true;
        f.writePacket(pkt);
      },
    },
    {
      id: 'NM06_PACKET_ATTEMPTS_NONZERO',
      expectedError: /^LP1_PACKET_IS_NOT_RECEIPT$/,
      mutate: (f, pkt) => {
        pkt.attemptsAuthorized = 1;
        f.writePacket(pkt);
      },
    },
    {
      id: 'NM07_BOUNDS_MAX_SAMPLES',
      expectedError: /^LP1_PACKET_LIMITS$/,
      mutate: (f, pkt) => {
        pkt.bounds.maxSamples = 31;
        f.writePacket(pkt);
      },
    },
    {
      id: 'NM08_BOUNDS_CLEANUP_CUTOFF',
      expectedError: /^LP1_PACKET_LIMITS$/,
      mutate: (f, pkt) => {
        pkt.bounds.cleanupCutoffMs = 5050;
        f.writePacket(pkt);
      },
    },
    {
      id: 'NM09_BOUNDS_MIN_PREFLIGHT_MIB',
      expectedError: /^LP1_PACKET_LIMITS$/,
      mutate: (f, pkt) => {
        pkt.bounds.minPreflightMiB = 1024;
        f.writePacket(pkt);
      },
    },
    {
      id: 'NM10_BOUNDS_RAW_WIRE_BYTES',
      expectedError: /^LP1_PACKET_LIMITS$/,
      mutate: (f, pkt) => {
        pkt.bounds.rawWireBytes = 2097152;
        f.writePacket(pkt);
      },
    },
    {
      id: 'NM11_NAMESPACE_OUTPUT_CHANGED',
      expectedError: /^LP1_PACKET_LIMITS$/,
      mutate: (f, pkt) => {
        pkt.namespace.output = 'docs/audit/region-lab-calibration-2026-11-28/lp1-native-observation-2';
        f.writePacket(pkt);
      },
    },
    {
      id: 'NM12_NAMESPACE_RECEIPT_CHANGED',
      expectedError: /^LP1_PACKET_LIMITS$/,
      mutate: (f, pkt) => {
        pkt.namespace.receipt = 'calibration/region-lab/approval.other.json';
        f.writePacket(pkt);
      },
    },
    {
      id: 'NM13_SCOPE_EXTRA_NATIVE_QUERIES',
      expectedError: /^LP1_PACKET_SCOPE$/,
      mutate: (f, pkt) => {
        pkt.extraNativeQueries = true;
        f.writePacket(pkt);
      },
    },
    {
      id: 'NM14_SCOPE_PHASES_2_AND_3',
      expectedError: /^LP1_PACKET_SCOPE$/,
      mutate: (f, pkt) => {
        pkt.phases2And3 = true;
        f.writePacket(pkt);
      },
    },
    {
      id: 'NM15_SCOPE_REBUILD_TRUE',
      expectedError: /^LP1_PACKET_SCOPE$/,
      mutate: (f, pkt) => {
        pkt.rebuild = true;
        f.writePacket(pkt);
      },
    },
    {
      id: 'NM16_SCOPE_AUTOMATIC_RETRY',
      expectedError: /^LP1_PACKET_SCOPE$/,
      mutate: (f, pkt) => {
        pkt.automaticRetry = true;
        f.writePacket(pkt);
      },
    },
    {
      id: 'NM17_SOURCE_CLOSURE_MISSING_FILE',
      expectedError: /^LP1_SOURCE_CLOSURE$/,
      mutate: (f, pkt) => {
        delete pkt.sourcePins[NEW_SOURCES[0]];
        f.recomputeInventory(pkt);
        f.writePacket(pkt);
      },
    },
    {
      id: 'NM18_SOURCE_CLOSURE_EXTRA_FILE',
      expectedError: /^LP1_SOURCE_CLOSURE$/,
      mutate: (f, pkt) => {
        pkt.sourcePins['calibration/region-lab/lib/unexpected-extra.mjs'] = 'a'.repeat(64);
        f.recomputeInventory(pkt);
        f.writePacket(pkt);
      },
    },
    {
      id: 'NM19_SOURCE_INVENTORY_HASH_MISMATCH',
      expectedError: /^LP1_INVENTORY_HASH$/,
      mutate: (f, pkt) => {
        pkt.sourceInventorySha256 = '0'.repeat(64);
        f.writePacket(pkt);
      },
    },
    {
      id: 'NM20_SOURCE_PIN_DISK_TAMPER',
      expectedError: /^LP1_SOURCE_PIN:/,
      mutate: (f) => {
        fs.appendFileSync(path.join(f.tmpRoot, NEW_SOURCES[0]), '\n// tamper');
      },
    },
    {
      id: 'NM21_BINARY_DISK_TAMPER',
      expectedError: /^LP1_BINARY_OR_PROVENANCE:/,
      mutate: (f, pkt) => {
        fs.appendFileSync(path.join(f.tmpRoot, pkt.binaries.jobBrokerV4Exe.file), 'tamper');
      },
    },
    {
      id: 'NM22_BUILD_PROVENANCE_DISK_TAMPER',
      expectedError: /^LP1_BINARY_OR_PROVENANCE:/,
      mutate: (f, pkt) => {
        fs.appendFileSync(path.join(f.tmpRoot, pkt.binaries.jobBrokerV4Exe.buildProvenanceFile), ' ');
      },
    },
    {
      id: 'NM23_BINARY_BINDING_OBJECT_TAMPER',
      expectedError: /^LP1_BINARY_BINDING$/,
      mutate: (f, pkt) => {
        pkt.binaries.powerStatusHelperExe.sha256 = 'b'.repeat(64);
        f.writePacket(pkt);
      },
    },
    {
      id: 'NM24_RUNTIME_NODE_VERSION_MISMATCH',
      expectedError: /^LP1_RUNTIME_CHANGED$/,
      mutate: (f) => {
        f.setRuntime({ ...liveRuntime, node: 'v22.0.0' });
      },
    },
    {
      id: 'NM25_RUNTIME_NODE_EXE_SHA_MISMATCH',
      expectedError: /^LP1_RUNTIME_CHANGED$/,
      mutate: (f) => {
        f.setRuntime({ ...liveRuntime, nodeExecutableSha256: 'c'.repeat(64) });
      },
    },
    {
      id: 'NM26_RUNTIME_OS_RELEASE_MISMATCH',
      expectedError: /^LP1_RUNTIME_CHANGED$/,
      mutate: (f) => {
        f.setRuntime({ ...liveRuntime, osRelease: '10.0.19045' });
      },
    },
    {
      id: 'NM27_RUNTIME_NON_WINDOWS_X64',
      expectedError: /^LP1_WINDOWS_X64_REQUIRED$/,
      mutate: (f, pkt) => {
        const linuxRt = { ...liveRuntime, platform: 'linux', arch: 'x64' };
        pkt.runtime = linuxRt;
        f.setRuntime(linuxRt);
        f.writePacket(pkt);
      },
    },
    {
      id: 'NM28_PRESERVED_HISTORY_TAMPER',
      expectedError: /^LP1_HISTORY_PIN:/,
      mutate: (f) => {
        const firstHist = Object.keys(contract.baseline.preservedHistoryPins)[0];
        fs.appendFileSync(path.join(f.tmpRoot, firstHist), ' ');
      },
    },
    {
      id: 'NM29_BASELINE_MANIFEST_TAMPER',
      expectedError: /^LP1_BASELINE_CHANGED$/,
      mutate: (f) => {
        fs.appendFileSync(path.join(f.tmpRoot, BASELINE), ' ');
      },
    },
    {
      id: 'NM30_CONTRACT_FILE_TAMPER',
      expectedError: /^LP1_CONTRACT_CHANGED$/,
      mutate: (f) => {
        fs.appendFileSync(path.join(f.tmpRoot, base.contractFile), ' ');
      },
    },
  ];

  const negativeResults = [];
  for (const tc of negativeCases) {
    const f = buildTempFixture(base, contract, livePacketRaw, liveRuntime);
    try {
      const pkt = structuredClone(livePacket);
      if (tc.mutate) tc.mutate(f, pkt);
      let actualError = null;
      try {
        if (tc.run) tc.run(f);
        else f.engine.verify({ packetFile: NAMESPACE.packet, requireReceipt: false });
      } catch (err) {
        actualError = err.message;
      }
      assert(actualError !== null, `Negative case ${tc.id} unexpectedly passed`);
      assert.match(actualError, tc.expectedError, `Negative case ${tc.id} threw wrong error: ${actualError}`);
      assert.equal(f.transportSpawns, 0, `Negative case ${tc.id} spawned transport`);
      assert.equal(
        fs.existsSync(path.join(f.tmpRoot, NAMESPACE.output)),
        false,
        `Negative case ${tc.id} created output dir`,
      );
      negativeResults.push({ id: tc.id, passed: true, error: actualError, transportSpawns: 0 });
    } finally {
      f.cleanup();
    }
  }

  // 5. Run read-only CLI --verify-engineering (NOT --run)
  const verifyEngStdout = execFileSync(
    process.execPath,
    [
      '--max-old-space-size=192',
      'calibration/region-lab/timing-feasibility-r2-lp1-native.mjs',
      '--verify-engineering',
      ENGINEERING_MANIFEST,
    ],
    { cwd: ROOT, encoding: 'utf8' },
  ).trim();
  const verifyEngResult = JSON.parse(verifyEngStdout);
  assert.equal(verifyEngResult.exitCode, 0);
  assert.equal(verifyEngResult.verified, true);
  assert.equal(verifyEngResult.nativeExecuted, false);
  assert.equal(verifyEngResult.sourceCount, 49);

  // 6. Run existing 41 LP1 tests read-only (20 original + 21 integration)
  const testOut = execFileSync(
    process.execPath,
    [
      '--test',
      '--test-reporter=tap',
      path.join(ROOT, 'calibration/region-lab/test/timing-r2-low-perturbation-diag.test.mjs'),
      path.join(ROOT, 'calibration/region-lab/test/timing-r2-lp1-native-integration.test.mjs'),
    ],
    { cwd: ROOT, encoding: 'utf8' },
  );
  const passMatch = testOut.match(/# pass (\d+)/);
  const failMatch = testOut.match(/# fail (\d+)/);
  const testsPassed = passMatch ? Number(passMatch[1]) : 0;
  const testsFailed = failMatch ? Number(failMatch[1]) : -1;
  assert.equal(testsPassed, 41, `Expected 41 passing LP1 tests, got ${testsPassed}`);
  assert.equal(testsFailed, 0, `Expected 0 failing LP1 tests, got ${testsFailed}`);

  // 7. Re-verify reserved namespace state & pending registration unchanged after all checks
  const reservedAfter = checkReservedNamespaceState();
  assert.deepEqual(reservedAfter, reservedBefore);
  assert.equal(fileSha(REGISTRATION), EXPECTED_REGISTRATION_SHA);

  const report = {
    format: 'stressforge-lp1-packet-source-only-verification-v1',
    dateLocal: '2026-12-03',
    startedAtUtc,
    completedAtUtc: new Date().toISOString(),
    nativeExecuted: false,
    physicalExecutionAuthorized: false,
    stage8Complete: false,
    latestFullSimulatorAccuracy: '29 passed, 9 failed, 4 inconclusive of 42',
    packet: {
      file: NAMESPACE.packet,
      sha256: livePacketSha,
      bytes: livePacketRaw.length,
      format: livePacket.format,
      runId: livePacket.runId,
      executable: livePacket.executable,
      nativeExecutionAuthorized: livePacket.nativeExecutionAuthorized,
      attemptsAuthorized: livePacket.attemptsAuthorized,
      sourceInventorySha256: livePacket.sourceInventorySha256,
      sourcePinCount: Object.keys(livePacket.sourcePins).length,
      placeholderCount: placeholderMatches.length,
    },
    observedRuntime: {
      ...liveRuntime,
      execPath: process.execPath,
    },
    positiveVerification: {
      productionBindingRequireReceiptFalse: positiveProd,
      isolatedTempFixtureRequireReceiptFalse: positiveIsolated,
      productionBindingRequireReceiptTrueFailClosed: {
        threw: true,
        error: requireReceiptError,
      },
      verifyEngineeringCli: verifyEngResult,
    },
    negativeCases: {
      total: negativeResults.length,
      passed: negativeResults.filter((r) => r.passed).length,
      failed: negativeResults.filter((r) => !r.passed).length,
      results: negativeResults,
    },
    existingLp1Tests: {
      suites: [
        'calibration/region-lab/test/timing-r2-low-perturbation-diag.test.mjs',
        'calibration/region-lab/test/timing-r2-lp1-native-integration.test.mjs',
      ],
      passed: testsPassed,
      failed: testsFailed,
    },
    preservedPins: {
      engineeringFreezeManifest: { file: ENGINEERING_MANIFEST, sha256: engManifestSha, verified: true },
      independentReviewDecision: { file: EXPECTED_REVIEW_DECISION, sha256: reviewDecisionSha, verified: true },
      baselineEngineeringManifest: { file: BASELINE, sha256: baseSha, verified: true },
      observationContract: { file: base.contractFile, sha256: contractSha, verified: true },
      pendingRegistration: {
        file: REGISTRATION,
        sha256: regSha,
        state: reg.state,
        nativeExecutionAuthorized: reg.nativeExecutionAuthorized,
        attemptsAuthorized: reg.attemptsAuthorized,
        verified: true,
      },
      frozenSourceCountVerified: 49,
      preservedHistoryCountVerified: Object.keys(contract.baseline.preservedHistoryPins).length,
      binariesVerified,
    },
    reservedNamespaceState: {
      before: reservedBefore,
      after: reservedAfter,
    },
  };

  fs.mkdirSync(AUDIT_DIR, { recursive: true });
  fs.writeFileSync(AUDIT_FILE, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
  const auditSha = sha(fs.readFileSync(AUDIT_FILE));
  console.log(
    JSON.stringify(
      {
        status: 'VERIFIED_SOURCE_ONLY',
        nativeExecuted: false,
        physicalExecutionAuthorized: false,
        packetSha256: livePacketSha,
        sourceInventorySha256: EXPECTED_INVENTORY_SHA,
        negativeCasesPassed: `${negativeResults.length}/${negativeResults.length}`,
        existingLp1TestsPassed: `${testsPassed}/${testsPassed}`,
        auditFile: path.relative(ROOT, AUDIT_FILE).replaceAll('\\', '/'),
        auditSha256: auditSha,
      },
      null,
      2,
    ),
  );
}

main();
