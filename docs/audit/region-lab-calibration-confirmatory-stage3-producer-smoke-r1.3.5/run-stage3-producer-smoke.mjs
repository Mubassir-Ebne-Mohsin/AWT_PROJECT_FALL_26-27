// Stage 3 — Live V2 producer smoke check (E-Q1..E-Q3) against frozen Stage 2A R1.3.5
// and Stage 2B compiled V6WatchdogBroker.exe. Disposable temp dirs only; no P12 activation.
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { createBinding } from '../../../calibration/region-lab/pilots/service-variability-r2/binding.mjs';
import {
  CONFIRMATORY_METRICS_KEYS,
  OPTION_C_SCHEMA_BOUNDS,
  REGISTERED_PRIMARY_SEEDS,
  adaptConfirmatoryProducerOutcome,
  hash,
  validateConfirmatoryOfflineRecordEnvelope,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/contract.mjs';
import {
  buildConfirmatoryScenario,
  computeCanonicalInputHash,
  createConfirmatoryEnginePredict,
  extractConfirmatoryMetricsFromRaw,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/engine-adapter.mjs';
import { serializeCompactCanonical } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/storage-store.mjs';
import {
  buildChildLaunchSpec,
  createWindowsV6BrokerPort,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/windows-v6-broker-port.mjs';
import { observeWindowsBrokerRole } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/parent-watchdog.mjs';
import {
  PINNED_INPUTS,
  SAFETY_GATES,
  createExclusiveTempDir,
  sha256File,
  tryRemoveDirSafe,
  verifyAllPinnedInputs,
} from '../region-lab-calibration-confirmatory-windows-stage2b-r1.3.5-attempt3/lib-host-gate.mjs';
import {
  createLiveBrokerTransport,
  createRealMonotonicClock,
  createRealScheduler,
} from '../region-lab-calibration-confirmatory-windows-stage2b-r1.3.5-attempt3/live-broker-transport.mjs';
import { buildSmokeFitsMap, makeSmokeRole } from './stage3-lib.mjs';

const HERE = path.win32.resolve(path.dirname(fileURLToPath(import.meta.url)));
const STAGE2B_DIR = path.win32.resolve(HERE, '..\\region-lab-calibration-confirmatory-windows-stage2b-r1.3.5-attempt3');

function progress(msg) {
  process.stderr.write(`[Stage3] ${msg}\n`);
}
const STAGE2B_BROKER_RESULT = path.win32.join(STAGE2B_DIR, 'v6-broker-qual-result.json');
const EQ3_WORKER = path.win32.join(HERE, 'stage3-eq3-worker.mjs');
const RESULT_PATH = path.win32.join(HERE, 'stage3-smoke-result.json');

const SUCCESS_BYTE_BOUND = 1074;
const ERROR_BYTE_BOUND = 748;
const SMOKE_PACKET_SHA = 'b'.repeat(64);

function reverseKeysDeep(obj) {
  if (Array.isArray(obj)) return obj.map(reverseKeysDeep);
  if (obj == null || typeof obj !== 'object') return obj;
  const out = {};
  for (const k of Object.keys(obj).reverse()) {
    out[k] = reverseKeysDeep(obj[k]);
  }
  return out;
}

function finalizeAndMeasureRecord(entry, rawOutcome, fitHash, slotId, invId) {
  const pre = adaptConfirmatoryProducerOutcome({
    entry,
    rawOutcome,
    packetSha256: SMOKE_PACKET_SHA,
    slotId,
    invocationId: invId,
    fitHash,
  });
  validateConfirmatoryOfflineRecordEnvelope(pre, {
    requireRecordHash: false,
    expectedRoleKey: entry.roleKey,
    label: entry.roleKey,
  });
  const persisted = { ...pre, recordHash: hash(pre) };
  validateConfirmatoryOfflineRecordEnvelope(persisted, {
    requireRecordHash: true,
    expectedRoleKey: entry.roleKey,
    label: entry.roleKey,
  });
  const compactBuf = serializeCompactCanonical(persisted);
  return { persisted, compactBytes: compactBuf.length };
}

async function main() {
  const tStart = performance.now();
  const pins = verifyAllPinnedInputs();
  if (!pins.ok) {
    throw new Error(`STAGE3_PIN_VERIFY_FAILED:${pins.failures.join(';')}`);
  }

  const brokerQual = JSON.parse(fs.readFileSync(STAGE2B_BROKER_RESULT, 'utf8'));
  const brokerExePath = brokerQual?.compiledExePath;
  const brokerExeSha256 = brokerQual?.compiledExeSha256;
  if (
    brokerQual?.overallVerdict !== 'PASS_STAGE2B_V6_BROKER_QUALIFIED' ||
    !brokerExePath ||
    !fs.existsSync(brokerExePath) ||
    sha256File(brokerExePath) !== brokerExeSha256
  ) {
    throw new Error('STAGE2B_BROKER_ARTIFACT_UNVERIFIED');
  }

  const binding = createBinding();
  const fits = buildSmokeFitsMap();
  const predict = createConfirmatoryEnginePredict({ binding, fitsByTierFamily: fits });
  const schema = binding.load('v2/scenario-v2.ts');
  const engine = binding.load('v2/regional-engine-v2.ts');

  // E-Q1: Real simulateRegionalV2 for C/M, C/D, V/M, V/D -> P13 8-key metrics & <= 1,074 B SUCCESS bound.
  progress('E-Q1 starting (C/M, C/D, V/M, V/D live V2 engine)...');
  const eq1Runs = [];
  const eq1Pairs = [
    { family: 'C', candidate: 'M', rho: '0.20' },
    { family: 'C', candidate: 'D', rho: '0.20' },
    { family: 'V', candidate: 'M', rho: '0.20' },
    { family: 'V', candidate: 'D', rho: '0.20' },
  ];
  for (const spec of eq1Pairs) {
    const t0 = performance.now();
    const entry = makeSmokeRole({ ...spec, fitTier: 'fit-4x-pooled', seed: REGISTERED_PRIMARY_SEEDS[0] });
    const fit = fits[`fit-4x-pooled|${spec.family}`];
    const outcome = predict(entry, {
      expectedProfileFitHash: fit.fitHash,
      expectedRateAnchorFitHash: fit.fitHash,
    });
    const { persisted, compactBytes } = finalizeAndMeasureRecord(
      entry,
      outcome,
      fit.fitHash,
      'offline-1',
      `stage3-eq1-${spec.family}-${spec.candidate}`
    );
    const built = buildConfirmatoryScenario({ entry, profileFit: fit, rateAnchorFit4x: fit });
    const { input: adapted } = schema.adaptRegionalScenarioV2(built.scenario);
    const h1 = computeCanonicalInputHash(adapted);
    const h2 = computeCanonicalInputHash(reverseKeysDeep(adapted));
    const metricKeys = outcome.metrics ? Object.keys(outcome.metrics).sort() : [];
    const exact8Keys = JSON.stringify(metricKeys) === JSON.stringify([...CONFIRMATORY_METRICS_KEYS].sort());
    eq1Runs.push({
      ok:
        persisted.status === 'SUCCESS' &&
        exact8Keys &&
        outcome.metrics?.p95Ms > 0 &&
        outcome.metrics?.offered === outcome.metrics?.successes + outcome.metrics?.failures + outcome.metrics?.unresolved &&
        h1 === outcome.inputHash &&
        h1 === h2 &&
        compactBytes <= SUCCESS_BYTE_BOUND &&
        compactBytes <= OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes,
      roleKey: entry.roleKey,
      status: persisted.status,
      errorCode: persisted.errorCode,
      compactBytes,
      successByteBound: SUCCESS_BYTE_BOUND,
      inputHash: persisted.inputHash,
      inputHashKeyOrderInvariant: h1 === h2,
      exact8MetricKeys: exact8Keys,
      metrics: outcome.metrics,
      elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
    });
  }
  const eq1 = {
    ok: eq1Runs.every(r => r.ok),
    maxCompactBytes: Math.max(...eq1Runs.map(r => r.compactBytes)),
    successByteBound: SUCCESS_BYTE_BOUND,
    runs: eq1Runs,
  };

  // E-Q2: Low-sample (< 1,000 successes) real V2 engine p95Ms: null -> PRODUCER_METRICS_INVALID (never 0) & <= 748 B ERROR bound.
  progress(`E-Q1=${eq1.ok} (maxBytes=${eq1.maxCompactBytes}); E-Q2 starting (low-sample p95Ms: null)...`);
  let eq2;
  {
    const t0 = performance.now();
    // (a) End-to-end via createConfirmatoryEnginePredict with high service time (500 ms -> ~95 successes in 240 s).
    const lowFits = buildSmokeFitsMap({ cAppMeanMs: 500, cStubMeanMs: 5, vAppMeanMs: 500, vStubMeanMs: 5 });
    const lowPredict = createConfirmatoryEnginePredict({ binding, fitsByTierFamily: lowFits });
    const entry = makeSmokeRole({ fitTier: 'fit-4x-pooled', family: 'C', rho: '0.20', candidate: 'M', seed: REGISTERED_PRIMARY_SEEDS[0] });
    const lowFit = lowFits['fit-4x-pooled|C'];
    const builtLow = buildConfirmatoryScenario({ entry, profileFit: lowFit, rateAnchorFit4x: lowFit });
    const { input: adaptedLow } = schema.adaptRegionalScenarioV2(builtLow.scenario);
    const rawLow = engine.simulateRegionalV2(adaptedLow);
    const rawP95IsNull = rawLow?.summary?.latency?.p95Ms === null;
    const rawSuccesses = rawLow?.summary?.successfulRequests ?? null;

    let directExtractErrCode = null;
    try {
      extractConfirmatoryMetricsFromRaw(rawLow, builtLow.measurementMs, entry.roleKey);
    } catch (err) {
      directExtractErrCode = err?.code ?? String(err?.message ?? err);
    }

    const lowOutcome = lowPredict(entry, {
      expectedProfileFitHash: lowFit.fitHash,
      expectedRateAnchorFitHash: lowFit.fitHash,
    });
    const { persisted, compactBytes } = finalizeAndMeasureRecord(
      entry,
      lowOutcome,
      lowFit.fitHash,
      'offline-1',
      'stage3-eq2-low-sample'
    );

    eq2 = {
      ok:
        rawSuccesses != null &&
        rawSuccesses < 1000 &&
        rawP95IsNull === true &&
        directExtractErrCode === 'PRODUCER_METRICS_INVALID' &&
        lowOutcome.status === 'ERROR' &&
        lowOutcome.errorCode === 'PRODUCER_METRICS_INVALID' &&
        persisted.status === 'ERROR' &&
        persisted.errorCode === 'PRODUCER_METRICS_INVALID' &&
        persisted.metrics === null &&
        compactBytes <= ERROR_BYTE_BOUND &&
        compactBytes <= OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes,
      rawSuccesses,
      rawP95Ms: rawLow?.summary?.latency?.p95Ms ?? undefined,
      rawP95IsNull,
      directExtractErrCode,
      adapterOutcome: lowOutcome,
      compactBytes,
      errorByteBound: ERROR_BYTE_BOUND,
      elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
    };
  }

  // E-Q3: Real simulateRegionalV2 inside compiled Stage 2B V6WatchdogBroker.exe Job (--max-old-space-size=128).
  progress(`E-Q2=${eq2.ok} (rawP95IsNull=${eq2.rawP95IsNull}, bytes=${eq2.compactBytes}); E-Q3 starting (live V2 inside V6 Job)...`);
  let eq3;
  {
    const t0 = performance.now();
    const ownedDir = createExclusiveTempDir('sf-s3-eq3-own');
    const roleFilePath = path.win32.join(ownedDir, 'role-input.json');
    fs.writeFileSync(
      roleFilePath,
      JSON.stringify({
        fitTier: 'fit-4x-pooled',
        family: 'V',
        rho: '0.20',
        candidate: 'D',
        seed: REGISTERED_PRIMARY_SEEDS[0],
        packetSha256: SMOKE_PACKET_SHA,
      }),
      'utf8'
    );
    const launchSpec = buildChildLaunchSpec({
      roleFilePath,
      ownedDirectory: ownedDir,
      nodeExePath: PINNED_INPUTS.nodeExe.path,
      workerScriptPath: EQ3_WORKER,
    });
    const transport = createLiveBrokerTransport({
      brokerExePath,
      v6DllPath: PINNED_INPUTS.qualifiedV6Dll.path,
      nodeExePath: PINNED_INPUTS.nodeExe.path,
      powerHelperPath: PINNED_INPUTS.powerHelperExe.path,
    });
    const bindingTargets = {
      qualifiedV6Dll: { path: PINNED_INPUTS.qualifiedV6Dll.path, sha256: PINNED_INPUTS.qualifiedV6Dll.sha256 },
      pinnedNodeExe: { path: PINNED_INPUTS.nodeExe.path, sha256: PINNED_INPUTS.nodeExe.sha256 },
      brokerExecutable: { path: brokerExePath, sha256: brokerExeSha256 },
      pinnedPowerHelper: { path: PINNED_INPUTS.powerHelperExe.path, sha256: PINNED_INPUTS.powerHelperExe.sha256 },
      protectedV2EngineSources: {
        files: [
          { path: PINNED_INPUTS.v2ScenarioTs.path, sha256: PINNED_INPUTS.v2ScenarioTs.sha256 },
          { path: PINNED_INPUTS.v2RegionalEngineTs.path, sha256: PINNED_INPUTS.v2RegionalEngineTs.sha256 },
        ],
      },
    };
    const port = createWindowsV6BrokerPort({
      transport,
      bindingTargets,
      syntheticTestOnly: true,
    });
    const clock = createRealMonotonicClock(300000);
    const scheduler = createRealScheduler(clock);
    const obs = await observeWindowsBrokerRole({
      port,
      scheduler,
      clock,
      request: { token: 'stage3-eq3-v2-live', launchSpec },
      allowSyntheticForTestOnly: true,
    });
    if (transport.isBrokerAlive()) {
      transport.killBroker();
      await transport.waitForExit();
    }
    const rawEvents = transport.getRawEvents();
    const exitInfo = transport.getExitInfo();
    const snapEv = rawEvents.filter(e => e.event === 'snapshot_result').slice(-1)[0] ?? null;
    const ownedDirExistsAfter = fs.existsSync(ownedDir);
    tryRemoveDirSafe(ownedDir);

    eq3 = {
      ok:
        obs.ok === true &&
        obs.clean === true &&
        obs.result?.status === 'SUCCESS' &&
        obs.result?.withinSuccessCap === true &&
        obs.nativeHandlesClosed === true &&
        obs.tempRemoved === true &&
        obs.sessionReleased === true &&
        obs.studyLockRetained === false &&
        obs.brokerTerminationVerified === true &&
        obs.brokerKillRequested === false &&
        ownedDirExistsAfter === false &&
        snapEv?.peakCommitOk === true &&
        typeof snapEv?.peakJobCommitBytes === 'number' &&
        snapEv.peakJobCommitBytes <= SAFETY_GATES.maxObservedPeakJobCommitBytes,
      elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
      brokerExePath,
      brokerExeSha256,
      peakJobCommitBytes: snapEv?.peakJobCommitBytes ?? null,
      peakJobCommitMiB: snapEv?.peakJobCommitBytes != null ? Math.round((snapEv.peakJobCommitBytes / 1048576) * 100) / 100 : null,
      ceilingBytes: SAFETY_GATES.maxObservedPeakJobCommitBytes,
      peakCommitOk: snapEv?.peakCommitOk ?? null,
      workerResult: obs.result,
      obs,
      ownedDirExistsAfter,
      brokerExitCode: exitInfo.exitCode,
      brokerStderr: exitInfo.stderrText,
    };
  }

  const totalElapsedMs = Math.round((performance.now() - tStart) * 10) / 10;
  const overallVerdict = eq1.ok && eq2.ok && eq3.ok ? 'PASS_STAGE3_PRODUCER_SMOKE_VERIFIED' : 'FAIL_STAGE3_PRODUCER_SMOKE';

  const result = {
    format: 'RL_SV_STAGE3_PRODUCER_SMOKE_R1_3_5',
    completedAt: new Date().toISOString(),
    overallVerdict,
    bindingIdentity: binding.identity,
    stage2bBrokerResultSha256: sha256File(STAGE2B_BROKER_RESULT),
    r135VerificationSha256: PINNED_INPUTS.r135VerificationJson.sha256,
    p12RemainsInactive: true,
    totalElapsedMs,
    cases: {
      'E-Q1': eq1,
      'E-Q2': eq2,
      'E-Q3': eq3,
    },
  };

  fs.writeFileSync(RESULT_PATH, JSON.stringify(result, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({
    overallVerdict,
    resultPath: RESULT_PATH,
    resultSha256: sha256File(RESULT_PATH),
    eq1Ok: eq1.ok,
    eq1MaxBytes: eq1.maxCompactBytes,
    eq2Ok: eq2.ok,
    eq2CompactBytes: eq2.compactBytes,
    eq2RawP95IsNull: eq2.rawP95IsNull,
    eq3Ok: eq3.ok,
    eq3PeakJobCommitMiB: eq3.peakJobCommitMiB,
    eq3Reason: eq3.obs?.reason ?? null,
    totalElapsedMs,
  }, null, 2));
  process.exit(overallVerdict === 'PASS_STAGE3_PRODUCER_SMOKE_VERIFIED' ? 0 : 1);
}

main().catch(err => {
  console.error(String(err?.stack ?? err));
  process.exit(1);
});
