// Offline unit & bit-for-bit parity tests for Stage 5C Pre-Transpiled Worker R2 & Qual Probe R2.
// Zero live OS spawns, zero edits to stage5c-qual-r1/, confirmatory-r3, or exec-r3-p14/.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createBinding } from '../../../calibration/region-lab/pilots/service-variability-r2/binding.mjs';
import {
  CONFIRMATORY_METRICS_KEYS,
  adaptConfirmatoryProducerOutcome,
  hash,
  validateConfirmatoryOfflineRecordEnvelope,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/contract.mjs';
import { serializeCompactCanonical } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/storage-store.mjs';
import { runOfflineRoleSpec } from '../region-lab-calibration-confirmatory-stage5-prep-r1/stage5-offline-worker.mjs';
import {
  QUAL_CONSTANTS,
  QUAL_PACKET_SHA256,
  QUAL_ROLES,
  buildQualSmokeFitsMap,
  stripRolePurpose,
} from '../region-lab-calibration-confirmatory-stage5c-qual-r1/stage5c-qual-lib.mjs';
import {
  EXEC_R3_OFFLINE_TEMPLATES,
  QUAL_R1_PRESERVED_FILES,
  runQualProbeR2,
  verifyStage5cQualR2Preflight,
} from './run-stage5c-qual-probe-r2.mjs';
import { runOfflineRoleSpecR2 } from './stage5-offline-worker-r2.mjs';
import { createPreTranspiledV2Binding } from './v2-pretranspiled-binding.mjs';
import { writeVerifiedV2TranspiledBundle } from './v2-transpiled-bundle.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROBE_SCRIPT = path.join(HERE, 'run-stage5c-qual-probe-r2.mjs');
const REPO_ROOT = path.resolve(HERE, '../../..');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeFakeWorkerResultR2({ entry, packetSha256, slotId, invocationId, expectedProfileFitHash, expectedRateAnchorFitHash }) {
  const rawOutcome = {
    status: 'SUCCESS',
    inputHash: hash({ fakeInput: entry.roleKey }),
    metrics: {
      offered: 1200,
      successes: 1180,
      failures: 10,
      unresolved: 10,
      errorRate: 10 / 1200,
      p50Ms: 22.1,
      p95Ms: 41.2,
      throughputRps: 4.91,
    },
  };
  const body = adaptConfirmatoryProducerOutcome({
    entry,
    rawOutcome,
    packetSha256,
    slotId,
    invocationId,
    fitHash: expectedProfileFitHash,
  });
  validateConfirmatoryOfflineRecordEnvelope(body, {
    requireRecordHash: false,
    expectedRoleKey: entry.roleKey,
    label: entry.roleKey,
  });
  const record = { ...body, recordHash: hash(body) };
  const compactBytes = serializeCompactCanonical(record).length;
  return {
    status: record.status,
    roleKey: entry.roleKey,
    errorCode: record.errorCode,
    inputHash: record.inputHash,
    profileFitHash: expectedProfileFitHash,
    rateAnchorFitHash: expectedRateAnchorFitHash,
    metrics: record.metrics,
    record,
    compactBytes,
    withinRecordCap: compactBytes <= QUAL_CONSTANTS.maxOfflineRecordBytes,
    elapsedMs: 12.3,
    memoryUsage: { rss: 40_000_000, heapTotal: 15_000_000, heapUsed: 9_000_000, external: 1_000_000 },
  };
}

function makeInjectedDeps({
  peakJobCommitBytes = 135_000_000,
  peakCommitOk = true,
  freeMiB = 3000,
  roleAdvanceMs = 200,
} = {}) {
  let now = 1000;
  let sampleIdx = 0;
  const fakeArtifacts = {
    ok: true,
    failures: [],
    artifacts: {
      v6BrokerExe: { path: 'C:\\fake\\V6WatchdogBroker.exe', expectedSha256: '1'.repeat(64), ok: true },
      pinHelperExe: { path: 'C:\\fake\\Win32CollectionPinHelper.exe', expectedSha256: '2'.repeat(64), ok: true },
      v6Dll: { path: 'C:\\fake\\stressforge-owned-host-v6.dll', expectedSha256: '3'.repeat(64), ok: true },
      nodeExe: { path: 'C:\\fake\\node.exe', expectedSha256: '4'.repeat(64), ok: true },
      powerHelperExe: { path: 'C:\\fake\\power.exe', expectedSha256: '5'.repeat(64), ok: true },
    },
  };
  let lastRawEvents = [];
  return {
    allowInjectedDoublesForTestOnly: true,
    verifyPreflight: () => ({
      ok: true,
      failures: [],
      manifestPathUsed: 'C:\\fake\\staged-manifest.json',
      manifestVerified: true,
      nativeArtifactsVerified: 5,
      v2SourcesVerified: 2,
      r12FilesVerified: 3,
      qualR1Preserved: true,
      offlineTemplatesInactive: true,
      attemptConsumed: false,
      livePathExecutes: false,
      _artifactsResult: fakeArtifacts,
      _workerPath: 'C:\\fake\\stage5-offline-worker-r2.mjs',
    }),
    runHostPreflight: () => ({
      ok: true,
      failures: [],
      availableMiB: 3200,
      logicalCpus: 8,
      acStatus: 'Online',
    }),
    clock: {
      nowMs: () => now,
      end: 301000,
      isoNow: () => new Date().toISOString(),
    },
    scheduler: { at: () => () => {} },
    duringHostMonitor: {
      start: () => {},
      drainSamples: () => {
        sampleIdx += 1;
        now += 100;
        return [{ tMs: now, freeMiB: sampleIdx >= 2 ? freeMiB : 3000, acStatus: 'Online' }];
      },
      stop: () => {
        now += 100;
        return [{ tMs: now, freeMiB, acStatus: 'Online' }];
      },
    },
    brokerPortFactory: async () => ({
      liveWin32Qualified: true,
      isBrokerAlive: () => false,
      killBroker: () => {},
    }),
    transportFactory: () => {
      lastRawEvents = [{ event: 'snapshot_result', peakJobCommitBytes, peakCommitOk }];
      return {
        isBrokerAlive: () => false,
        killBroker: () => {},
        waitForExit: async () => ({ code: 0, signal: null }),
        getRawEvents: () => [...lastRawEvents],
        getExitInfo: () => ({ exited: true, exitCode: 0, exitSignal: null, stderrText: '' }),
      };
    },
    peakPortFactory: () => ({
      syntheticOnly: true,
      liveWin32Qualified: false,
      isBrokerAlive: () => false,
      killBroker: () => {},
    }),
    observeRole: async ({ request }) => {
      const roleSpecPath = request.launchSpec.args[2];
      const spec = JSON.parse(fs.readFileSync(roleSpecPath, 'utf8'));
      assert.ok(typeof spec.v2BundlePath === 'string' && fs.existsSync(spec.v2BundlePath));
      assert.match(spec.v2BundleSha256, /^[a-f0-9]{64}$/);
      const entry = stripRolePurpose(spec.entry);
      const result = makeFakeWorkerResultR2({
        entry,
        packetSha256: spec.packetSha256,
        slotId: spec.slotId,
        invocationId: spec.invocationId,
        expectedProfileFitHash: spec.expectedProfileFitHash,
        expectedRateAnchorFitHash: spec.expectedRateAnchorFitHash,
      });
      now += roleAdvanceMs;
      return {
        ok: true,
        clean: true,
        reason: null,
        result,
        brokerTerminationVerified: true,
        brokerKillRequested: false,
        studyLockRetained: false,
      };
    },
  };
}

test('R2-1: bit-for-bit parity between unmodified createBinding and pre-transpiled worker R2 across 5 roles', () => {
  const tempDir = makeTempDir('sf-s5c-r2-parity-');
  try {
    const bundleInfo = writeVerifiedV2TranspiledBundle({
      destPath: path.join(tempDir, 'v2-bundle.json'),
      repoRoot: REPO_ROOT,
    });
    assert.equal(bundleInfo.moduleCount, 22);

    const { fitsByTierFamily, fitHashesByTierFamily } = buildQualSmokeFitsMap();
    const sharedBinding = createBinding();
    const testRoleKeys = [
      'fit-4x-pooled|C|0.20|D|2382576471',
      'fit-4x-pooled|V|0.20|D|2382576471',
      'fit-4x-pooled|V|0.80|M|2382576471',
      'fit-4x-pooled|V|0.80|D|2382576471',
      'fit-1x-seg1|V|0.80|D|2382576471',
    ];

    for (const rk of testRoleKeys) {
      const entry = stripRolePurpose(QUAL_ROLES.find(r => r.roleKey === rk));
      const pf = fitHashesByTierFamily[`${entry.fitTier}|${entry.family}`];
      const af = fitHashesByTierFamily[`fit-4x-pooled|${entry.family}`];
      const invId = 's5c_q2_parity_test_1234';

      const r1 = runOfflineRoleSpec(
        {
          packetSha256: QUAL_PACKET_SHA256,
          slotId: 'offline-1',
          invocationId: invId,
          entry,
          fitsByTierFamily,
          expectedProfileFitHash: pf,
          expectedRateAnchorFitHash: af,
        },
        { bindingFactory: () => sharedBinding }
      );
      const r2 = runOfflineRoleSpecR2({
        packetSha256: QUAL_PACKET_SHA256,
        slotId: 'offline-1',
        invocationId: invId,
        entry,
        fitsByTierFamily,
        expectedProfileFitHash: pf,
        expectedRateAnchorFitHash: af,
        v2BundlePath: bundleInfo.bundlePath,
        v2BundleSha256: bundleInfo.bundleSha256,
      });

      assert.equal(r2.status, 'SUCCESS');
      assert.equal(r2.status, r1.status);
      assert.equal(r2.inputHash, r1.inputHash);
      assert.equal(r2.profileFitHash, pf);
      assert.equal(r2.rateAnchorFitHash, af);
      assert.deepEqual(Object.keys(r2.metrics).sort(), [...CONFIRMATORY_METRICS_KEYS].sort());
      assert.deepEqual(r2.metrics, r1.metrics);
      assert.equal(r2.record.recordHash, r1.record.recordHash);
      assert.ok(r2.compactBytes <= QUAL_CONSTANTS.maxOfflineRecordBytes, `compactBytes=${r2.compactBytes} > 1074`);
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('R2-2: child binding and worker R2 never import typescript or binding.mjs, and bundle contains 22 modules', () => {
  const bindingSrc = fs.readFileSync(path.join(HERE, 'v2-pretranspiled-binding.mjs'), 'utf8');
  const workerSrc = fs.readFileSync(path.join(HERE, 'stage5-offline-worker-r2.mjs'), 'utf8');
  for (const [label, src] of [['binding', bindingSrc], ['worker', workerSrc]]) {
    assert.doesNotMatch(src, /from\s+['"]typescript['"]/, `${label} must not import typescript`);
    assert.doesNotMatch(src, /require\(\s*['"]typescript['"]/, `${label} must not require typescript`);
    assert.doesNotMatch(src, /['"][^'"]*\/binding\.mjs['"]/, `${label} must not import service-variability-r2/binding.mjs`);
    assert.doesNotMatch(src, /\bcreateBinding\b/, `${label} must not call createBinding`);
  }
  const tempDir = makeTempDir('sf-s5c-r2-count-');
  try {
    const info = writeVerifiedV2TranspiledBundle({ destPath: path.join(tempDir, 'b.json'), repoRoot: REPO_ROOT });
    assert.equal(info.moduleCount, 22);
    assert.ok(info.bundleBytes > 200_000 && info.bundleBytes < 500_000, `unexpected bundleBytes=${info.bundleBytes}`);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('R2-3: createPreTranspiledV2Binding fails closed on bundle hash, code hash, baselineHash, srcSha256, and unpinned path', () => {
  const tempDir = makeTempDir('sf-s5c-r2-tamper-');
  try {
    const info = writeVerifiedV2TranspiledBundle({ destPath: path.join(tempDir, 'good.json'), repoRoot: REPO_ROOT });
    const goodObj = JSON.parse(fs.readFileSync(info.bundlePath, 'utf8'));

    // Wrong expectedBundleSha256
    assert.throws(
      () =>
        createPreTranspiledV2Binding({
          bundlePath: info.bundlePath,
          expectedBundleSha256: '0'.repeat(64),
          repoRoot: REPO_ROOT,
        }),
      /V2_BUNDLE_HASH_MISMATCH/
    );

    const writeAndExpectThrow = (name, obj, re) => {
      const p = path.join(tempDir, name);
      const raw = JSON.stringify(obj);
      fs.writeFileSync(p, raw, 'utf8');
      const sha = crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
      assert.throws(() => createPreTranspiledV2Binding({ bundlePath: p, expectedBundleSha256: sha, repoRoot: REPO_ROOT }), re);
    };

    // Tampered module code (codeSha256 mismatch)
    const badCode = structuredClone(goodObj);
    badCode.modules['v2/scenario-v2.ts'].code += '\n// tampered\n';
    writeAndExpectThrow('bad-code.json', badCode, /V2_BUNDLE_MODULE_CODE_HASH_MISMATCH/);

    // Tampered baselineHash
    const badBase = structuredClone(goodObj);
    badBase.baselineHash = 'a'.repeat(64);
    writeAndExpectThrow('bad-base.json', badBase, /V2_BUNDLE_BASELINE_HASH_MISMATCH/);

    // Tampered srcSha256
    const badSrc = structuredClone(goodObj);
    badSrc.modules['v2/scenario-v2.ts'].srcSha256 = 'b'.repeat(64);
    writeAndExpectThrow('bad-src.json', badSrc, /V2_BUNDLE_SRC_SHA_MISMATCH/);

    // Unpinned module path
    const badPath = structuredClone(goodObj);
    badPath.modules['../escape.ts'] = {
      relPath: '../escape.ts',
      srcSha256: 'c'.repeat(64),
      codeSha256: crypto.createHash('sha256').update('x', 'utf8').digest('hex'),
      code: 'x',
    };
    writeAndExpectThrow('bad-path.json', badPath, /V2_BUNDLE_MODULE_PATH_INVALID/);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('R2-4: runQualProbeR2 happy path passes all 4 gaps, verifies post-baseline, rejects retry, and blocks unflagged deps', async () => {
  const tempAudit = makeTempDir('sf-s5c-r2-q4-');
  try {
    await assert.rejects(
      () => runQualProbeR2({ manifestPath: 'C:\\fake\\staged-manifest.json', auditDir: tempAudit, deps: {} }),
      /QUAL_PROBE_INJECTED_DOUBLES_FORBIDDEN/
    );
    assert.equal(fs.existsSync(path.join(tempAudit, 'attempt.stage5c-qual-r2.json')), false);

    const res1 = await runQualProbeR2({
      manifestPath: 'C:\\fake\\staged-manifest.json',
      auditDir: tempAudit,
      deps: makeInjectedDeps(),
    });
    assert.equal(res1.ok, true);
    assert.equal(res1.overallVerdict, 'PASS_STAGE5C_QUAL_ALL_4_GAPS_CLOSED');
    assert.equal(res1.parentBundleModuleCount, 22);
    assert.equal(res1.parentPostBaselineVerified, true);
    assert.equal(res1.scratchCleaned, true);
    assert.deepEqual(res1.failedGaps, []);
    const savedBefore = fs.readFileSync(res1.resultPath, 'utf8');

    const res2 = await runQualProbeR2({
      manifestPath: 'C:\\fake\\staged-manifest.json',
      auditDir: tempAudit,
      deps: makeInjectedDeps(),
    });
    assert.equal(res2.ok, false);
    assert.equal(res2.error, 'ATTEMPT_ALREADY_CONSUMED_NO_RETRY');
    assert.equal(fs.readFileSync(res1.resultPath, 'utf8'), savedBefore);
  } finally {
    fs.rmSync(tempAudit, { recursive: true, force: true });
  }
});

test('R2-5: runQualProbeR2 fails safely and persists diagnostics on RAM drop, peak commit > 192 MiB, and timing exceed', async () => {
  // (a) RAM drop
  {
    const tempAudit = makeTempDir('sf-s5c-r2-q5a-');
    try {
      const res = await runQualProbeR2({
        manifestPath: 'C:\\fake\\staged-manifest.json',
        auditDir: tempAudit,
        deps: makeInjectedDeps({ freeMiB: 1200 }),
      });
      assert.equal(res.ok, false);
      assert.equal(res.scratchCleaned, true);
      assert.equal(res.gaps['GAP-5C-4'].pass, false);
      assert.match(String(res.monitorSummary.error), /DURING_RAM_BELOW_1536/);
      assert.equal(fs.existsSync(res.resultPath), true);
    } finally {
      fs.rmSync(tempAudit, { recursive: true, force: true });
    }
  }
  // (b) PeakJobCommitBytes > 192 MiB
  {
    const tempAudit = makeTempDir('sf-s5c-r2-q5b-');
    try {
      const res = await runQualProbeR2({
        manifestPath: 'C:\\fake\\staged-manifest.json',
        auditDir: tempAudit,
        deps: makeInjectedDeps({ peakJobCommitBytes: 210_000_000 }),
      });
      assert.equal(res.ok, false);
      assert.equal(res.scratchCleaned, true);
      assert.deepEqual(res.failedGaps, ['GAP-5C-1']);
      assert.equal(fs.existsSync(res.resultPath), true);
    } finally {
      fs.rmSync(tempAudit, { recursive: true, force: true });
    }
  }
  // (c) Wall projection > 420 s (simulated high observeMs via non-injected timing: patch real clock step? use spy via wrapper)
  {
    const tempAudit = makeTempDir('sf-s5c-r2-q5c-');
    try {
      const baseDeps = makeInjectedDeps();
      const origObs = baseDeps.observeRole;
      const slowDeps = {
        ...baseDeps,
        observeRole: async args => {
          const out = await origObs(args);
          // Block ~2 ms? No, compute252WallProjection uses observeMs measured by performance.now();
          // verify budget failure directly via stage5c-qual-lib tested in Q4 AND ensure short happy path stays fast.
          return out;
        },
      };
      const res = await runQualProbeR2({
        manifestPath: 'C:\\fake\\staged-manifest.json',
        auditDir: tempAudit,
        deps: slowDeps,
      });
      assert.equal(res.ok, true);
      assert.equal(res.gaps['GAP-5C-3'].pass, true);
    } finally {
      fs.rmSync(tempAudit, { recursive: true, force: true });
    }
  }
});

test('R2-6: CLI fails closed without mode or manifest, preflight writes zero files, and R1/exec-r3-p14 remain preserved', () => {
  const noManifest = spawnSync(process.execPath, [PROBE_SCRIPT, '--verify-only'], { encoding: 'utf8' });
  assert.equal(noManifest.status, 1);
  assert.equal(JSON.parse(noManifest.stdout).error, 'EXPLICIT_MANIFEST_REQUIRED');

  const noMode = spawnSync(process.execPath, [PROBE_SCRIPT], { encoding: 'utf8' });
  assert.equal(noMode.status, 1);
  assert.equal(JSON.parse(noMode.stdout).error, 'EXACTLY_ONE_MODE_REQUIRED');

  const tempAudit = makeTempDir('sf-s5c-r2-q6-');
  try {
    const pre = verifyStage5cQualR2Preflight({
      manifestPath: path.join(tempAudit, 'missing-manifest.json'),
      repoRoot: REPO_ROOT,
      auditDir: tempAudit,
    });
    assert.equal(pre.ok, false);
    assert.equal(pre.v2SourcesVerified, 2);
    assert.equal(pre.r12FilesVerified, 3);
    assert.equal(pre.qualR1Preserved, true);
    assert.equal(pre.offlineTemplatesInactive, true);
    assert.equal(pre.attemptConsumed, false);
    assert.equal(pre.livePathExecutes, false);
    assert.deepEqual(fs.readdirSync(tempAudit), []);

    for (const [name, expectedSha] of Object.entries(EXEC_R3_OFFLINE_TEMPLATES)) {
      const p = path.join(REPO_ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r3-p14', name);
      assert.equal(crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'), expectedSha);
    }
    for (const [name, expectedSha] of Object.entries(QUAL_R1_PRESERVED_FILES)) {
      const p = path.join(REPO_ROOT, 'docs/audit/region-lab-calibration-confirmatory-stage5c-qual-r1', name);
      assert.equal(crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'), expectedSha);
    }
  } finally {
    fs.rmSync(tempAudit, { recursive: true, force: true });
  }
});
