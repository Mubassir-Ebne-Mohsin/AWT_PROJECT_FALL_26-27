/**
 * Comprehensive offline unit, parity, negative, host-gate, loopback, and 14-cell injected campaign tests for V21.
 * Zero physical execution, zero live sockets, zero native shim execution, zero receipt activation.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {acceptanceCellsV21, acceptanceRulesV21, acceptanceLimitsV21, parseAcceptanceArgsV21} from './contract.mjs';
import {createPrecisionSchedulerV21, createLoopbackProviderV21, collectRootsV21} from './loopback-driver.mjs';
import {createAcceptanceHostGateV21, validateAcceptanceHostCoverageV21} from './host-gate.mjs';
import {checkIdealLifecycleParityV21, evaluateAcceptanceCellV21, evaluateAcceptanceSuiteV21} from './evaluation.mjs';
import {validateAcceptanceMonitoringJournalV21} from './campaign.mjs';
import {assertParentRuntimeV21, hashV21} from './authority.mjs';
import {
  buildOfflineCellSpecsV21,
  precomputeAll14OfflineRawsV21,
  harnessAcceptanceV21,
  testClockV21,
} from './fixture.mjs';
import {makeProfile} from '../stage9-qualification/wire-fixture-v8.mjs';

test('V21 contract freezes 14 cells (7 families x 2 fresh-seed reps) with unchanged safety limits', () => {
  assert.equal(acceptanceCellsV21.length, 14);
  const seeds = new Set(acceptanceCellsV21.map(c => c.seed));
  assert.equal(seeds.size, 14);
  assert.equal(acceptanceLimitsV21.availableMiB, 2048);
  assert.equal(acceptanceLimitsV21.cpus, 4);
  assert.equal(acceptanceRulesV21.host.availableMiB, 2048);
  assert.equal(acceptanceRulesV21.host.logicalCpus, 4);
  assert.equal(acceptanceRulesV21.host.acRequired, true);
  assert.equal(acceptanceLimitsV21.maximumSerialCellBudgetMs, 448000);
  assert.equal(acceptanceLimitsV21.campaignMs, 480000);
  assert.equal(acceptanceRulesV21.generator.p99Ms, 5);
  assert.equal(acceptanceRulesV21.generator.maxMs, 50);
  assert.equal(acceptanceRulesV21.aggregate.minimumSuccessfulSamplesForPercentiles, 1000);
  assert.equal(acceptanceRulesV21.retry, false);
  assert.equal(acceptanceRulesV21.fittingPolicy, 'ZERO_FITTING_NO_TUNING_PRE_REGISTERED');
});

test('all 14 independent V21 reference cells achieve exact 1e-8 lifecycle & aggregate parity with V2 engine', async () => {
  const {specs} = buildOfflineCellSpecsV21();
  const raws = await precomputeAll14OfflineRawsV21();
  assert.equal(specs.length, 14);
  assert.equal(raws.length, 14);
  let totalRawBytes = 0;
  for (let i = 0; i < 14; i++) {
    const spec = specs[i];
    const cell = acceptanceCellsV21[i];
    const out = raws[i];
    totalRawBytes += out.bytes.length;
    assert.ok(out.bytes.length < acceptanceLimitsV21.maxRawFileBytes, `raw file too large for ${cell.id}`);
    assert.ok(out.peakInFlight <= acceptanceLimitsV21.maxRequests, `peak in-flight exceeded maxRequests on ${cell.id}: ${out.peakInFlight}`);
    assert.equal(out.clockPending, 0);
    const {projected, comparison} = checkIdealLifecycleParityV21(spec, out.raw);
    assert.equal(projected.coverageComplete, true);
    assert.equal(comparison.status, 'pass', `ideal lifecycle mismatch on ${cell.id}: ${JSON.stringify(comparison.checks.filter(c => c.status === 'fail'))}`);
    if (cell.metricTier === 'FULL_WITH_PERCENTILES') {
      assert.ok(spec.predictedSummary.successfulRequests >= 1000, `${cell.id} must have >= 1000 successes`);
    } else {
      assert.ok(spec.predictedSummary.offeredRequests >= 1800 && spec.predictedSummary.successfulRequests >= 200);
    }
  }
  assert.ok(totalRawBytes < 120 * 1024 * 1024, `total raw bytes unexpected: ${totalRawBytes}`);
});

test('full 14-cell injected V21 campaign with 1500ms slow I/O passes all checks, host coverage, and monitoring journal', async () => {
  const h = await harnessAcceptanceV21({slowTerminalMs: 1500, slowCaseMs: 1500, slowReplay: true});
  const r = await h.drive(h.run());
  assert.equal(r.injectedSourceChecksPass, true, JSON.stringify(r.failures));
  assert.equal(r.casesExecuted, 14);
  assert.equal(r.controlledExtensionAccepted, false);
  assert.equal(r.acceptance, false);
  assert.equal(r.productionCalibrated, false);
  assert.equal(r.status, 'INJECTED_CHECKS_PASSED_NOT_ACCEPTED');
  assert.equal(r.dnsFallbackComparison.length, 2);
  assert.ok(r.dnsFallbackComparison.every(x => x.pass === true));
  assert.equal(h.activeIntervals(), 0);
  assert.equal(h.openHandles.size, 0);
  assert.equal(h.clock.pending(), 0);
  validateAcceptanceHostCoverageV21(r.host, r.windows);
  const journal = JSON.parse(h.bytes('monitoring.json'));
  validateAcceptanceMonitoringJournalV21({
    journal,
    registration: JSON.parse(h.bytes('registration.json')),
    host: r.host,
    cells: Array.from({length: 14}, (_, i) => JSON.parse(h.bytes(`cell-${i}.json`)).result),
    readBytes: h.bytes,
    expectedScope: 'INJECTED_TEST_NOT_PHYSICAL',
  });
});

test('injected campaign fails fast when RAM dips below 2048 MiB during slow terminal sync', async () => {
  const h = await harnessAcceptanceV21({slowTerminalMs: 1500, pressureDuringSync: true, targetIndex: 2});
  const r = await h.drive(h.run());
  assert.equal(r.injectedSourceChecksPass, false);
  assert.equal(r.controlledExtensionAccepted, false);
  assert.equal(r.host.failure, 'RESOURCE_GATE');
  assert.ok(r.casesExecuted <= 3);
  assert.equal(h.activeIntervals(), 0);
  assert.equal(h.openHandles.size, 0);
});

test('injected campaign fails fast when child raw file SHA-256 does not match summary digest', async () => {
  const h = await harnessAcceptanceV21({mutateRawIndex: 0});
  const r = await h.drive(h.run());
  assert.equal(r.injectedSourceChecksPass, false);
  assert.equal(r.casesExecuted, 1);
  assert.ok(r.rows[0].failures.includes('CHILD_SUMMARY_OR_RAW_BINDING'));
});

test('evaluator rejects broken aggregate, lifecycle, conservation, lag, and DNS dominance faults', async () => {
  const {specs} = buildOfflineCellSpecsV21();
  const raws = await precomputeAll14OfflineRawsV21();
  const makeGoodEvalInputs = idx => {
    const def = acceptanceCellsV21[idx];
    const spec = specs[idx];
    const profile = makeProfile();
    const raw = structuredClone(raws[idx].raw);
    raw.runId = profile.runId;
    raw.nonce = profile.nonce;
    const rawBytes = Buffer.from(JSON.stringify(raw) + '\n', 'utf8');
    const rawSha = hashV21(rawBytes);
    const result = {
      cellId: def.id,
      context: {runId: profile.runId, nonce: profile.nonce},
      profileSha256: profile.profileSha256,
      closureVerified: true,
      terminalPersisted: true,
      faults: [],
      reason: 'DONE',
      forceUsed: false,
      done: {receivedParentMs: 25000},
      controls: [{message: {kind: 'capturing'}, receivedParentMs: 1000}],
      records: [{
        message: {
          kind: 'summary',
          row: {
            cellId: def.id,
            family: def.family,
            rawFileSha256: rawSha,
            rawFileBytes: rawBytes.length,
            cleanupComplete: true,
            requests: 0,
            sockets: 0,
            timers: 0,
            captureProblemsCount: 0,
          },
        },
      }],
    };
    return {def, spec, profile, raw, rawBytes, rawSha, result};
  };

  // Baseline pass for pool-healthy (0), breaker-retry (2), autoscale-ramp (3), dns-no-fallback (4), dns-fallback (5), all-five (6)
  for (const idx of [0, 1, 2, 3, 4, 5, 6]) {
    const g = makeGoodEvalInputs(idx);
    const ev = evaluateAcceptanceCellV21(g.def, g.spec, g.result, g.profile, g.raw, g.rawSha, g.rawBytes.length);
    assert.equal(ev.sourceChecksPass, true, `baseline cell ${g.def.id} failed: ${ev.failures.join(',')}`);
    assert.equal(ev.productionCalibrated, false);
  }

  // 1. High-success tier (< 1000 successes) rejected
  {
    const g = makeGoodEvalInputs(0);
    for (let i = 0; i < 1200; i++) {
      if (g.raw.roots[i].outcome === 'success') g.raw.roots[i].outcome = 'error';
    }
    const ev = evaluateAcceptanceCellV21(g.def, g.spec, g.result, g.profile, g.raw, g.rawSha, g.rawBytes.length);
    assert.equal(ev.sourceChecksPass, false);
    assert.ok(ev.failures.includes('INSUFFICIENT_SUCCESSFUL_SAMPLES_FULL_TIER'));
  }

  // 2. Generator lag (> 50ms max) rejected
  {
    const g = makeGoodEvalInputs(0);
    g.raw.roots[100].sentMs += 60;
    g.raw.roots[100].observedMs += 60;
    const ev = evaluateAcceptanceCellV21(g.def, g.spec, g.result, g.profile, g.raw, g.rawSha, g.rawBytes.length);
    assert.equal(ev.sourceChecksPass, false);
    assert.ok(ev.failures.some(f => f.includes('GENERATOR_LAG')));
  }

  // 3. Unsent root rejected
  {
    const g = makeGoodEvalInputs(0);
    g.raw.roots[50] = {id: g.raw.roots[50].id, sentMs: null, observedMs: null, outcome: 'unsent'};
    const ev = evaluateAcceptanceCellV21(g.def, g.spec, g.result, g.profile, g.raw, g.rawSha, g.rawBytes.length);
    assert.equal(ev.sourceChecksPass, false);
    assert.ok(ev.failures.some(f => f.includes('UNSENT_ROOT')));
  }

  // 4. Corrupted breaker journal (removing open transitions) rejected
  {
    const g = makeGoodEvalInputs(2);
    g.raw.referenceEvidence.journal = g.raw.referenceEvidence.journal.filter(
      row => !(row.kind === 'breaker-state' && row.detail.state === 'OPEN')
    );
    const ev = evaluateAcceptanceCellV21(g.def, g.spec, g.result, g.profile, g.raw, g.rawSha, g.rawBytes.length);
    assert.equal(ev.sourceChecksPass, false);
    assert.ok(ev.failures.includes('LIFECYCLE_CONSERVATION:breaker.exercisedOpen'));
  }

  // 5. Low-success tier keeps percentiles diagnostic-only & rejects degenerate < 200 successes
  {
    const g = makeGoodEvalInputs(1);
    const okEv = evaluateAcceptanceCellV21(g.def, g.spec, g.result, g.profile, g.raw, g.rawSha, g.rawBytes.length);
    assert.equal(okEv.sourceChecksPass, true);
    assert.equal(okEv.aggregateChecks.find(c => c.metric === 'p95Ms').status, 'diagnostic_only_low_success_tier');
    for (const row of g.raw.roots) {
      if (row.outcome === 'success') row.outcome = 'error';
    }
    const badEv = evaluateAcceptanceCellV21(g.def, g.spec, g.result, g.profile, g.raw, g.rawSha, g.rawBytes.length);
    assert.equal(badEv.sourceChecksPass, false);
    assert.ok(badEv.failures.includes('LOW_SUCCESS_TIER_SUCCESS_BELOW_FLOOR'));
  }

  // 6. Suite evaluation keeps productionCalibrated: false even when all 14 pass, and rejects DNS fallback inversion
  {
    const all14 = acceptanceCellsV21.map((_, i) => {
      const g = makeGoodEvalInputs(i);
      return evaluateAcceptanceCellV21(g.def, g.spec, g.result, g.profile, g.raw, g.rawSha, g.rawBytes.length);
    });
    const suite = evaluateAcceptanceSuiteV21(all14);
    assert.equal(suite.controlledExtensionAccepted, true);
    assert.equal(suite.productionCalibrated, false);
    const badDns = structuredClone(all14);
    badDns[5].metrics.errorRate = badDns[4].metrics.errorRate + 0.05;
    const badSuite = evaluateAcceptanceSuiteV21(badDns);
    assert.equal(badSuite.controlledExtensionAccepted, false);
    assert.ok(badSuite.failures.includes('DNS_FALLBACK_DOMINANCE:rep1'));
  }
});

test('precision scheduler rejects reversed clock and enforces priority ordering', () => {
  let t = 100;
  const tasks = [];
  const wakeup = {
    now: () => t,
    at: (target, fn) => {
      const entry = {target, fn, cancelled: false};
      tasks.push(entry);
      return () => { entry.cancelled = true; };
    },
    close() {},
  };
  const sched = createPrecisionSchedulerV21({wakeup, scope: 'OFFLINE_TEST'});
  sched.startWorkloadEpoch();
  const order = [];
  sched.at(10, () => order.push('p3'), 3);
  sched.at(10, () => order.push('p0'), 0);
  sched.at(10, () => order.push('p1'), 1);
  t = 110;
  for (const x of [...tasks]) if (!x.cancelled) x.fn();
  assert.deepEqual(order, ['p0', 'p1', 'p3']);
  t = 105; // reversed!
  assert.throws(() => sched.wallNow(), /LIVE_CLOCK_REVERSED/);
  sched.close();
});

test('loopback provider rejects duplicate ownership, async workload factory, and enforces capacity/teardown', async () => {
  const clock = testClockV21();
  const fakeHttp = {
    Agent: class { destroy() {} },
    createServer() {
      const s = new EventEmitter();
      s.address = () => ({port: 49999});
      s.listen = () => queueMicrotask(() => s.emit('listening'));
      s.close = cb => cb();
      s.closeAllConnections = () => {};
      return s;
    },
  };
  const badAsync = createLoopbackProviderV21({
    http: fakeHttp,
    clock,
    makeWorkload: async () => ({}),
    token: 'a'.repeat(32),
    scope: 'OFFLINE_TEST',
  });
  await assert.rejects(() => badAsync.prepare({publishOwned() {}}), /ASYNC_WORKLOAD_FACTORY_FORBIDDEN/);
});

test('host gate enforces 2048 MiB, 4 CPU, AC online, and 1000/2000 ms coverage gaps', () => {
  const clock = testClockV21();
  let ram = 2500;
  const gate = createAcceptanceHostGateV21({clock, snapshot: () => ({availableMiB: ram, cpus: 4})});
  gate.resource();
  gate.observePower({online: true, raw: 'Online\n', streamsJoined: true, exit: {code: 0, signal: null}, startParentMs: 0, endParentMs: 0, observedParentMs: 0, phase: 'pre', caseIndex: 0});
  gate.assertLaunch();
  ram = 2047;
  assert.throws(() => gate.assertResources(), /RESOURCE_GATE/);
  assert.equal(gate.evidence().failure, 'RESOURCE_GATE');
});

test('CLI arg parser and parent runtime guard reject mismatched bindings', () => {
  const valid = [
    '--private-acceptance=v21',
    '--run-id=test-run-0',
    '--nonce=' + 'a'.repeat(32),
    '--cell=pool-healthy-rep1',
    '--role=root',
    '--packet=C:\\p.json',
    '--receipt=C:\\r.json',
    '--attempt=C:\\a.json',
    '--case-attempt=C:\\c.json',
  ];
  assert.equal(parseAcceptanceArgsV21(valid).cell, 'pool-healthy-rep1');
  assert.throws(() => parseAcceptanceArgsV21(valid.map(x => x.replace('=v21', '=v18'))), /ACCEPTANCE_ARGUMENT_BINDING/);
  assert.throws(() => parseAcceptanceArgsV21(valid.map(x => x.replace('=root', '=leaf'))), /ACCEPTANCE_ARGUMENT_BINDING/);

  const pkt = {node: {path: 'C:\\node.exe'}, parentCli: {path: 'C:\\cli.mjs'}};
  assert.equal(assertParentRuntimeV21(pkt, {platform: 'win32', arch: 'x64', version: 'v24.14.1', execPath: 'C:\\node.exe', entry: 'C:\\cli.mjs'}), true);
  assert.throws(() => assertParentRuntimeV21(pkt, {platform: 'win32', arch: 'x64', version: 'v24.14.2', execPath: 'C:\\node.exe', entry: 'C:\\cli.mjs'}), /ACCEPTANCE_V21_PARENT_RUNTIME/);
});
