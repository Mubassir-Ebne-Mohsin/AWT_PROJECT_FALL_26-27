// Offline synthetic unit tests for Stage 5C Disposable Qualification Probe R1 (GAP-5C-1..GAP-5C-4).
// Zero live OS spawns, zero edits to confirmatory-r3 or exec-r3-p14/.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  adaptConfirmatoryProducerOutcome,
  hash,
  validateConfirmatoryOfflineRecordEnvelope,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/contract.mjs';
import { serializeCompactCanonical } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/storage-store.mjs';
import {
  EXEC_R3_OFFLINE_TEMPLATES,
  runQualProbe,
  verifyStage5cQualPreflight,
} from './run-stage5c-qual-probe.mjs';
import {
  PEAK_COMMIT_TELEMETRY_ROLES,
  QUAL_CONSTANTS,
  QUAL_PACKET_SHA256,
  QUAL_ROLES,
  buildQualSmokeFitsMap,
  compute252WallProjection,
  evaluateStage5cQualGaps,
  stripRolePurpose,
} from './stage5c-qual-lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROBE_SCRIPT = path.join(HERE, 'run-stage5c-qual-probe.mjs');
const REPO_ROOT = path.resolve(HERE, '../../..');
const HEX64_RE = /^[a-f0-9]{64}$/;

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeFakeWorkerResult({ entry, packetSha256, slotId, invocationId, fitHash, status = 'SUCCESS', badCompactBytes = false }) {
  const rawOutcome =
    status === 'SUCCESS'
      ? {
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
        }
      : { status: 'ERROR', errorCode: 'PRODUCER_METRICS_INVALID' };
  const body = adaptConfirmatoryProducerOutcome({
    entry,
    rawOutcome,
    packetSha256,
    slotId,
    invocationId,
    fitHash,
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
    metrics: record.metrics,
    record,
    compactBytes: badCompactBytes ? compactBytes + 5 : compactBytes,
    withinRecordCap: compactBytes <= QUAL_CONSTANTS.maxOfflineRecordBytes,
    elapsedMs: 12.3,
    memoryUsage: { rss: 40_000_000, heapTotal: 15_000_000, heapUsed: 9_000_000, external: 1_000_000 },
  };
}

function makeHappyLiveRoles(fitHashesByTierFamily) {
  return QUAL_ROLES.map(role => {
    const profileKey = `${role.fitTier}|${role.family}`;
    const anchorKey = `fit-4x-pooled|${role.family}`;
    const pf = fitHashesByTierFamily[profileKey];
    const af = fitHashesByTierFamily[anchorKey];
    const obsMs = role.rho === '0.20' ? 400 : role.rho === '0.50' ? 600 : 800;
    return {
      roleKey: role.roleKey,
      purpose: role.purpose,
      fitTier: role.fitTier,
      family: role.family,
      rho: role.rho,
      candidate: role.candidate,
      isAblationExtra: role.isAblationExtra,
      expectedProfileFitHash: pf,
      expectedRateAnchorFitHash: af,
      profileDiffersFromAnchor: pf !== af,
      liveQualifiedPort: true,
      ok: true,
      clean: true,
      reason: null,
      brokerTerminationVerified: true,
      brokerKillRequested: false,
      studyLockRetained: false,
      brokerCreateMs: 500,
      observeMs: obsMs,
      totalRoleMs: 500 + obsMs,
      workerElapsedMs: 12.3,
      compactBytes: 896,
      withinRecordCap: true,
      workerStatus: 'SUCCESS',
      recordFitHash: pf,
      frameValidationOk: true,
      frameValidationError: null,
    };
  });
}

function makeHappyPeakTelemetry() {
  return PEAK_COMMIT_TELEMETRY_ROLES.map(role => ({
    roleKey: role.roleKey,
    purpose: role.purpose,
    ok: true,
    clean: true,
    reason: null,
    brokerTerminationVerified: true,
    brokerKillRequested: false,
    elapsedMs: 1200,
    peakJobCommitBytes: 175_000_000,
    peakJobCommitMiB: 166.89,
    ceilingBytes: QUAL_CONSTANTS.peakJobCommitCeilingBytes,
    headroomMiB: 25.11,
    peakCommitOk: true,
    compactBytes: 896,
    frameValidationOk: true,
    frameValidationError: null,
    ownedDirExistsAfter: false,
    brokerExitCode: 0,
  }));
}

function makeHappyMonitorSummary() {
  return {
    sampleCount: 12,
    minFreeMiB: 2800.5,
    maxGapMs: 460,
    allAcOnline: true,
    acStatuses: ['Online'],
    error: null,
  };
}

function makeInjectedDeps({
  peakJobCommitBytes = 172_000_000,
  peakCommitOk = true,
  freeMiB = 2900,
  badCompactBytes = false,
  brokerCreateDelayOk = true,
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
  let lastRunId = null;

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
      offlineTemplatesInactive: true,
      attemptConsumed: false,
      livePathExecutes: false,
      _artifactsResult: fakeArtifacts,
      _workerPath: 'C:\\fake\\stage5-offline-worker.mjs',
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
    scheduler: {
      at: () => () => {},
    },
    duringHostMonitor: {
      start: () => {},
      drainSamples: () => {
        sampleIdx += 1;
        now += 100;
        return [{ tMs: now, freeMiB: sampleIdx >= 2 ? freeMiB : 2900, acStatus: 'Online' }];
      },
      stop: () => {
        now += 100;
        return [{ tMs: now, freeMiB, acStatus: 'Online' }];
      },
    },
    brokerPortFactory: async () => ({
      liveWin32Qualified: brokerCreateDelayOk,
      isBrokerAlive: () => false,
      killBroker: () => {},
    }),
    transportFactory: () => {
      lastRawEvents = [
        {
          event: 'snapshot_result',
          peakJobCommitBytes,
          peakCommitOk,
        },
      ];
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
      lastRunId = spec.invocationId;
      const entry = stripRolePurpose(spec.entry);
      const fitHash = spec.expectedProfileFitHash;
      const result = makeFakeWorkerResult({
        entry,
        packetSha256: spec.packetSha256,
        slotId: spec.slotId,
        invocationId: spec.invocationId,
        fitHash,
        badCompactBytes,
      });
      now += 200;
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
    getLastRunId: () => lastRunId,
  };
}

test('Q1: buildQualSmokeFitsMap produces valid C and V ablation fits with distinct tier hashes and V CV >= 0.25', () => {
  const { fitsByTierFamily, fitHashesByTierFamily } = buildQualSmokeFitsMap();
  const expectedKeys = [
    'fit-1x-seg1|C',
    'fit-2x-seg1-2|C',
    'fit-4x-pooled|C',
    'fit-1x-seg1|V',
    'fit-2x-seg1-2|V',
    'fit-4x-pooled|V',
  ];
  assert.deepEqual(Object.keys(fitsByTierFamily).sort(), [...expectedKeys].sort());
  for (const k of expectedKeys) {
    assert.match(fitHashesByTierFamily[k], HEX64_RE, `invalid fitHash for ${k}`);
    assert.equal(fitsByTierFamily[k].fitHash, fitHashesByTierFamily[k]);
  }
  assert.ok(fitsByTierFamily['fit-4x-pooled|V'].cv >= 0.25, `expected V CV >= 0.25, got ${fitsByTierFamily['fit-4x-pooled|V'].cv}`);
  assert.ok(fitsByTierFamily['fit-4x-pooled|C'].cv < 0.05, `expected C CV < 0.05, got ${fitsByTierFamily['fit-4x-pooled|C'].cv}`);
  assert.notEqual(fitHashesByTierFamily['fit-1x-seg1|V'], fitHashesByTierFamily['fit-4x-pooled|V']);
  assert.notEqual(fitHashesByTierFamily['fit-2x-seg1-2|C'], fitHashesByTierFamily['fit-4x-pooled|C']);
  assert.notEqual(fitHashesByTierFamily['fit-1x-seg1|C'], fitHashesByTierFamily['fit-2x-seg1-2|C']);
});

test('Q2: QUAL_ROLES and PEAK_COMMIT_TELEMETRY_ROLES cover required rho, family, candidate, and ablation matrix', () => {
  assert.equal(QUAL_ROLES.length, 8);
  const rhos = new Set(QUAL_ROLES.map(r => r.rho));
  const families = new Set(QUAL_ROLES.map(r => r.family));
  const candidates = new Set(QUAL_ROLES.map(r => r.candidate));
  assert.deepEqual([...rhos].sort(), ['0.20', '0.50', '0.80']);
  assert.deepEqual([...families].sort(), ['C', 'V']);
  assert.deepEqual([...candidates].sort(), ['D', 'M']);
  const ablations = QUAL_ROLES.filter(r => r.isAblationExtra).map(r => `${r.fitTier}|${r.family}`).sort();
  assert.deepEqual(ablations, ['fit-1x-seg1|V', 'fit-2x-seg1-2|C']);

  assert.equal(PEAK_COMMIT_TELEMETRY_ROLES.length, 3);
  assert.deepEqual(
    PEAK_COMMIT_TELEMETRY_ROLES.map(r => `${r.fitTier}|${r.family}|${r.rho}|${r.candidate}`).sort(),
    [
      'fit-1x-seg1|V|0.80|D',
      'fit-4x-pooled|C|0.80|D',
      'fit-4x-pooled|V|0.80|D',
    ]
  );
  assert.equal(QUAL_PACKET_SHA256, 'c'.repeat(64));
});

test('Q3: compute252WallProjection weights 84 roles per rho and fails closed on missing bucket or non-finite values', () => {
  const { fitHashesByTierFamily } = buildQualSmokeFitsMap();
  const happy = makeHappyLiveRoles(fitHashesByTierFamily);
  const proj = compute252WallProjection(happy);
  assert.equal(proj.ok, true);
  // 0.20: 2 roles @ 900 ms; 0.50: 1 role @ 1100 ms; 0.80: 5 roles @ 1300 ms
  // 84 * (900 + 1100 + 1300) = 84 * 3300 = 277200 ms
  assert.equal(proj.weightedProjected252WallMs, 277200);
  assert.equal(proj.weightedBrokerCreate252Ms, 252 * 500);
  assert.equal(proj.weightedObserve252Ms, 84 * (400 + 600 + 800));
  assert.equal(proj.worstCase252WallMs, 252 * 1300);
  assert.equal(proj.fitsWithinConservativeBudget, true);
  assert.equal(proj.fitsWithinHardTwoSlotWindow, true);
  assert.equal(proj.estimatedSlotsNeeded, 2);

  // Missing rho=0.50 bucket fails closed
  const missingBucket = happy.filter(r => r.rho !== '0.50');
  const bad1 = compute252WallProjection(missingBucket);
  assert.equal(bad1.ok, false);
  assert.match(bad1.reason, /MISSING_RHO_BUCKET:0\.50/);

  // Non-finite timing fails closed
  const nonFinite = happy.map((r, i) => (i === 0 ? { ...r, observeMs: Number.NaN } : r));
  const bad2 = compute252WallProjection(nonFinite);
  assert.equal(bad2.ok, false);
  assert.match(bad2.reason, /NON_FINITE_ROLE_TIMING/);
});

test('Q4: evaluateStage5cQualGaps passes when all 4 gaps pass and fails each gap individually', () => {
  const { fitHashesByTierFamily } = buildQualSmokeFitsMap();
  const liveRoles = makeHappyLiveRoles(fitHashesByTierFamily);
  const peak = makeHappyPeakTelemetry();
  const wall = compute252WallProjection(liveRoles);
  const mon = makeHappyMonitorSummary();

  const pass = evaluateStage5cQualGaps({
    liveRoles,
    peakCommitTelemetry: peak,
    wallProjection: wall,
    monitorSummary: mon,
    monitorValidationOk: true,
  });
  assert.equal(pass.overallVerdict, 'PASS_STAGE5C_QUAL_ALL_4_GAPS_CLOSED');
  assert.deepEqual(pass.failedGaps, []);

  // GAP-5C-1: peakJobCommitBytes = 201326593 (> 192 MiB)
  const g1a = evaluateStage5cQualGaps({
    liveRoles,
    peakCommitTelemetry: peak.map((p, i) => (i === 0 ? { ...p, peakJobCommitBytes: 201326593 } : p)),
    wallProjection: wall,
    monitorSummary: mon,
    monitorValidationOk: true,
  });
  assert.deepEqual(g1a.failedGaps, ['GAP-5C-1']);

  // GAP-5C-1: peakCommitOk false
  const g1b = evaluateStage5cQualGaps({
    liveRoles,
    peakCommitTelemetry: peak.map((p, i) => (i === 1 ? { ...p, peakCommitOk: false } : p)),
    wallProjection: wall,
    monitorSummary: mon,
    monitorValidationOk: true,
  });
  assert.deepEqual(g1b.failedGaps, ['GAP-5C-1']);

  // GAP-5C-1: live rho=0.80 failure
  const g1c = evaluateStage5cQualGaps({
    liveRoles: liveRoles.map(r => (r.roleKey === 'fit-4x-pooled|V|0.80|D|2382576471' ? { ...r, ok: false, clean: false } : r)),
    peakCommitTelemetry: peak,
    wallProjection: wall,
    monitorSummary: mon,
    monitorValidationOk: true,
  });
  assert.equal(g1c.gaps['GAP-5C-1'].pass, false);

  // GAP-5C-2: invalid worker frame
  const g2a = evaluateStage5cQualGaps({
    liveRoles: liveRoles.map((r, i) => (i === 0 ? { ...r, frameValidationOk: false } : r)),
    peakCommitTelemetry: peak,
    wallProjection: wall,
    monitorSummary: mon,
    monitorValidationOk: true,
  });
  assert.deepEqual(g2a.failedGaps, ['GAP-5C-2']);

  // GAP-5C-2: compactBytes > 1074
  const g2b = evaluateStage5cQualGaps({
    liveRoles: liveRoles.map((r, i) => (i === 0 ? { ...r, compactBytes: 1075 } : r)),
    peakCommitTelemetry: peak,
    wallProjection: wall,
    monitorSummary: mon,
    monitorValidationOk: true,
  });
  assert.deepEqual(g2b.failedGaps, ['GAP-5C-2']);

  // GAP-5C-2: ablation profileDiffersFromAnchor false
  const g2c = evaluateStage5cQualGaps({
    liveRoles: liveRoles.map(r => (r.isAblationExtra ? { ...r, profileDiffersFromAnchor: false } : r)),
    peakCommitTelemetry: peak,
    wallProjection: wall,
    monitorSummary: mon,
    monitorValidationOk: true,
  });
  assert.deepEqual(g2c.failedGaps, ['GAP-5C-2']);

  // GAP-5C-3: weightedProjected252WallMs = 420001
  const g3 = evaluateStage5cQualGaps({
    liveRoles,
    peakCommitTelemetry: peak,
    wallProjection: { ...wall, weightedProjected252WallMs: 420001, fitsWithinConservativeBudget: false },
    monitorSummary: mon,
    monitorValidationOk: true,
  });
  assert.deepEqual(g3.failedGaps, ['GAP-5C-3']);
  assert.equal(g3.gaps['GAP-5C-3'].status, 'OPEN_TIMING_BUDGET_EXCEEDED');

  // GAP-5C-4: monitorValidationOk false / sampleCount 0 / minFreeMiB 1535.9 / maxGapMs 1000.1
  for (const [label, monOverride, monOk] of [
    ['validationFalse', mon, false],
    ['zeroSamples', { ...mon, sampleCount: 0 }, true],
    ['lowRam', { ...mon, minFreeMiB: 1535.9 }, true],
    ['highGap', { ...mon, maxGapMs: 1000.1 }, true],
  ]) {
    const g4 = evaluateStage5cQualGaps({
      liveRoles,
      peakCommitTelemetry: peak,
      wallProjection: wall,
      monitorSummary: monOverride,
      monitorValidationOk: monOk,
    });
    assert.deepEqual(g4.failedGaps, ['GAP-5C-4'], `expected GAP-5C-4 fail for ${label}`);
  }
});

test('Q5: runQualProbe happy path persists single-attempt result, rejects retry, and blocks unflagged injected deps', async () => {
  const tempAudit = makeTempDir('sf-s5c-qual-q5-');
  try {
    // Reject deps without allowInjectedDoublesForTestOnly === true
    await assert.rejects(
      () => runQualProbe({ manifestPath: 'C:\\fake\\staged-manifest.json', auditDir: tempAudit, deps: {} }),
      /QUAL_PROBE_INJECTED_DOUBLES_FORBIDDEN/
    );
    assert.equal(fs.existsSync(path.join(tempAudit, 'attempt.stage5c-qual.json')), false);

    // Happy path with explicitly flagged injected test doubles
    const res1 = await runQualProbe({
      manifestPath: 'C:\\fake\\staged-manifest.json',
      auditDir: tempAudit,
      deps: makeInjectedDeps(),
    });
    assert.equal(res1.ok, true);
    assert.equal(res1.overallVerdict, 'PASS_STAGE5C_QUAL_ALL_4_GAPS_CLOSED');
    assert.equal(res1.scratchCleaned, true);
    assert.equal(fs.existsSync(path.join(tempAudit, 'attempt.stage5c-qual.json')), true);
    assert.equal(fs.existsSync(res1.resultPath), true);
    const savedBefore = fs.readFileSync(res1.resultPath, 'utf8');
    const savedShaBefore = crypto.createHash('sha256').update(savedBefore).digest('hex');
    assert.equal(res1.resultSha256, savedShaBefore);

    // Second run fails closed with ATTEMPT_ALREADY_CONSUMED_NO_RETRY and leaves result untouched
    const res2 = await runQualProbe({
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

test('Q6: runQualProbe persists diagnostics and cleans scratch on monitor RAM drop, peak commit exceed, and bad frame', async () => {
  // (a) Monitor hits DURING_RAM_BELOW_1536
  {
    const tempAudit = makeTempDir('sf-s5c-qual-q6a-');
    try {
      const res = await runQualProbe({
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

  // (b) PeakJobCommitBytes exceeds 192 MiB
  {
    const tempAudit = makeTempDir('sf-s5c-qual-q6b-');
    try {
      const res = await runQualProbe({
        manifestPath: 'C:\\fake\\staged-manifest.json',
        auditDir: tempAudit,
        deps: makeInjectedDeps({ peakJobCommitBytes: 210_000_000 }),
      });
      assert.equal(res.ok, false);
      assert.equal(res.scratchCleaned, true);
      assert.deepEqual(res.failedGaps, ['GAP-5C-1']);
      assert.equal(res.gaps['GAP-5C-1'].maxPeakJobCommitBytes, 210_000_000);
      assert.equal(fs.existsSync(res.resultPath), true);
    } finally {
      fs.rmSync(tempAudit, { recursive: true, force: true });
    }
  }

  // (c) Worker frame validation fails (compactBytes mismatch)
  {
    const tempAudit = makeTempDir('sf-s5c-qual-q6c-');
    try {
      const res = await runQualProbe({
        manifestPath: 'C:\\fake\\staged-manifest.json',
        auditDir: tempAudit,
        deps: makeInjectedDeps({ badCompactBytes: true }),
      });
      assert.equal(res.ok, false);
      assert.equal(res.scratchCleaned, true);
      assert.equal(res.gaps['GAP-5C-2'].pass, false);
      assert.equal(fs.existsSync(res.resultPath), true);
    } finally {
      fs.rmSync(tempAudit, { recursive: true, force: true });
    }
  }
});

test('Q7: CLI fails closed without mode or manifest, and verifyStage5cQualPreflight writes zero files while confirming exec-r3-p14 inactive', () => {
  // Missing --manifest
  const noManifest = spawnSync(process.execPath, [PROBE_SCRIPT, '--verify-only'], { encoding: 'utf8' });
  assert.equal(noManifest.status, 1);
  assert.equal(JSON.parse(noManifest.stdout).error, 'EXPLICIT_MANIFEST_REQUIRED');

  // Neither --verify-only nor --execute
  const noMode = spawnSync(process.execPath, [PROBE_SCRIPT], { encoding: 'utf8' });
  assert.equal(noMode.status, 1);
  assert.equal(JSON.parse(noMode.stdout).error, 'EXACTLY_ONE_MODE_REQUIRED');

  // Read-only verifyStage5cQualPreflight against empty temp auditDir and fake missing manifest writes zero files
  const tempAudit = makeTempDir('sf-s5c-qual-q7-');
  try {
    const pre = verifyStage5cQualPreflight({
      manifestPath: path.join(tempAudit, 'missing-manifest.json'),
      repoRoot: REPO_ROOT,
      auditDir: tempAudit,
    });
    assert.equal(pre.ok, false);
    assert.equal(pre.manifestVerified, false);
    assert.equal(pre.v2SourcesVerified, 2);
    assert.equal(pre.r12FilesVerified, 3);
    assert.equal(pre.offlineTemplatesInactive, true);
    assert.equal(pre.attemptConsumed, false);
    assert.equal(pre.livePathExecutes, false);
    assert.deepEqual(fs.readdirSync(tempAudit), []);

    // Confirm real exec-r3-p14 offline templates remain untouched and inactive
    for (const [name, expectedSha] of Object.entries(EXEC_R3_OFFLINE_TEMPLATES)) {
      const p = path.join(REPO_ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r3-p14', name);
      const actualSha = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
      assert.equal(actualSha, expectedSha);
    }
  } finally {
    fs.rmSync(tempAudit, { recursive: true, force: true });
  }
});
