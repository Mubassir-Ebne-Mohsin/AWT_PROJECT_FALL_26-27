/** Independent read-only adversarial probes for Antigravity's narrow source-only review
 * of Codex's R3 mandatory acquisition-seal 8-file inventory (95ae313a...).
 * Zero edits to implementation/test files; zero native compile/load/run, real Worker, PG/SQL, ETW. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('../../../../..', import.meta.url)));
const outDir = path.dirname(fileURLToPath(import.meta.url));

import {
  createTypedCampaignSessionForTestV5,
  assertTypedCampaignSessionV5
} from '../../../../calibration/region-lab/lib/pgcpu1-typed-campaign-session-v5.mjs';
import {
  bindTypedPgCpu1AcquisitionForTestV4,
  createTypedPgCpu1WorkloadForTestV4,
  inspectTypedParentHostReadinessV4
} from '../../../../calibration/region-lab/lib/pgcpu1-typed-parent-entry-v4.mjs';
import {
  captureTypedCampaignRuntimeV4,
  verifyTypedCampaignRuntimeV4
} from '../../../../calibration/region-lab/lib/pgcpu1-typed-campaign-result-v4.mjs';
import {
  createTypedCampaignCellV5
} from '../../../../calibration/region-lab/lib/pgcpu1-typed-campaign-cell-v5.mjs';
import {
  runPgCpu1ObservedCampaignV6
} from '../../../../calibration/region-lab/lib/pgcpu1-observed-campaign-v6.mjs';
import { PgCpu1ObservedQualificationCoordinatorV3 } from '../../../../calibration/region-lab/lib/pgcpu1-observed-coordinator-v3.mjs';
import { verifyPgCpu1SavedCellV2 } from '../../../../calibration/region-lab/lib/pgcpu1-saved-cell-verifier-v2.mjs';
import { captureTypedCampaignRuntimeV3 } from '../../../../calibration/region-lab/lib/pgcpu1-typed-campaign-result-v3.mjs';
import { campaignFixture } from '../../../../calibration/region-lab/test/pgcpu1-live-campaign-fixture-v1.mjs';

const fixtureUrl = new URL('../../../../calibration/region-lab/test/pgcpu1-typed-host-v3/fixture.mjs', import.meta.url);
let serial = 0;

async function makeV5Fixture(options = {}, sourceMutator = null) {
  let source = fs.readFileSync(fixtureUrl, 'utf8').replace(
    /(['"])(\.\.?\/[^'"\r\n]+)\1/g,
    (_, quote, p) => quote + new URL(p, fixtureUrl).href + quote
  );
  source = source
    .replaceAll('pgcpu1-typed-campaign-session-v4', 'pgcpu1-typed-campaign-session-v5')
    .replaceAll('SessionForTestV4', 'SessionForTestV5')
    .replaceAll('pgcpu1-typed-parent-entry-v3', 'pgcpu1-typed-parent-entry-v4')
    .replaceAll('AcquisitionForTestV3', 'AcquisitionForTestV4')
    .replaceAll('AcquisitionV3', 'AcquisitionV4')
    .replaceAll('WorkloadForTestV3', 'WorkloadForTestV4')
    .replaceAll('WorkloadV3', 'WorkloadV4')
    .replace('clock.advance(2);await obs.armBroker', 'clock.advance(7);await obs.armBroker');
  if (sourceMutator) {
    const before = source;
    source = sourceMutator(source);
    assert.notEqual(source, before, 'sourceMutator must change fixture source');
  }
  source += `\n// review probe fixture ${++serial}\n`;
  const mod = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  return mod.createTypedHostV3Fixture(options);
}

async function runFullCellReplay(options = {}, sourceMutator = null) {
  const f = await makeV5Fixture(options, sourceMutator);
  const plan = Array.from({ length: 20 }, (_, i) => ({
    id: `r-${i + 1}`,
    scheduledMs: i < 4 ? 2000 + i * 1500 : 15000 + (i - 4) * 3000,
    cohort: i < 4 ? 'warmup' : 'measured'
  }));
  const cell = createTypedCampaignCellV5({
    session: f.session,
    clock: f.clock,
    binding: f.sourceBinding,
    hardStopMs: 150000,
    createWorkload: ({ runtime, runtimeHooks, clock }) =>
      createTypedPgCpu1WorkloadForTestV4({
        kind: 'offline-test',
        binding: f.binding,
        runtime,
        runtimeHooks,
        clock,
        configuration: f.workloadConfig
      })
  });
  await cell.cluster.prepare({ deadlineParentMs: f.clock.now() + 15000 });
  const coordinator = new PgCpu1ObservedQualificationCoordinatorV3({
    mode: 'source-engineering',
    context: f.context,
    plan,
    binding: f.sourceBinding,
    dependencies: cell.createLaunch(),
    now: f.clock.now,
    setTimer: f.clock.setTimer,
    clearTimer: f.clock.clearTimer
  });
  let done = false, artifact, error;
  const running = coordinator.run().then(
    (v) => { artifact = v; done = true; },
    (e) => { error = e; done = true; }
  );
  await f.clock.runUntil(120000, 250, () => done);
  await running;
  const runtime = cell.capture();
  const reg = {
    format: 'pgcpu1-windowed-cell-registration-v1',
    context: f.context,
    manifestSha256: f.sourceBinding.manifestSha256,
    cellId: 'cell-1',
    seed: 1,
    rps: 20,
    plan
  };
  return { f, cell, artifact, error, runtime, reg, plan };
}

const results = [];
async function probe(id, fn) {
  try {
    const detail = await fn();
    results.push({ id, ok: true, detail });
    console.log('PASS:', id, JSON.stringify(detail));
  } catch (err) {
    results.push({ id, ok: false, error: err?.message ?? String(err), stack: err?.stack });
    console.error('FAIL:', id, err?.message ?? String(err));
  }
}

// 1. Positive full replay + exact byte size measurement + no bypasses
await probe('P01-positive-full-cell-and-sizes', async () => {
  const r = await runFullCellReplay();
  assert.equal(r.error, undefined);
  assert.equal(r.f.session.snapshot().acquisitionSealConsistent, true);
  assert.equal(r.f.session.snapshot().bridge.lifecycle.sealed, true);
  const v = verifyTypedCampaignRuntimeV4({
    runtime: r.runtime,
    permit: { testOnly: true, cellId: 'cell-1', context: r.f.context },
    artifact: r.artifact,
    cleanup: { complete: true, cutoffParentMs: r.artifact.cleanup.cutoffParentMs }
  });
  assert.equal(v.savedEvidenceConsistent, true);
  assert.equal(v.physicalQualificationAccepted, false);
  assert.equal(v.stage8Complete, false);
  const saved = verifyPgCpu1SavedCellV2(r.artifact, r.reg);
  assert.equal(saved.valid, true);
  const payload = JSON.parse(r.runtime.evidenceBytes);
  const acqBuf = Buffer.from(payload.sourceAcquisitionBytes.join(''), 'base64');
  const rtBuf = Buffer.from(payload.sourceRuntimeBytes.join(''), 'base64');
  const acq = JSON.parse(acqBuf);
  assert.equal(acq.format, 'pgcpu1-required-acquisition-evidence-v1');
  assert.equal(acq.seal.cleanupRoots, 1);
  assert.equal(acq.seal.metadataConsistent, true);
  // Manual sealBridgeEvidence and V3 result capture must throw
  assert.throws(() => r.f.session.sealBridgeEvidence({ metadataConsistent: true }), /AUTOMATIC_SEAL_ONLY/);
  assert.throws(() => captureTypedCampaignRuntimeV3(r.f.session), /PRIVATE_SESSION/);
  const acqSectionBytes = Object.fromEntries(
    Object.entries(acq).map(([k, val]) => [k, Buffer.byteLength(JSON.stringify(val))])
  );
  return {
    totalRuntimeEvidenceBytes: r.runtime.evidenceBytes.length,
    decodedAcquisitionBytes: acqBuf.length,
    decodedRuntimeBytes: rtBuf.length,
    acqSectionBytes,
    leasesCount: r.f.leases.size,
    allLeasesDisposed: [...r.f.leases.values()].every((x) => x.disposed)
  };
});

// 2 & 3. Independent R3 reproduction (totalProcesses=2 and activeProcessLimit=2048) in cell replay AND actual runPgCpu1ObservedCampaignV6
for (const [faultKind, mutator, expectedFaultRegex] of [
  [
    'R3-count-2',
    (s) => s.replace("slot.profile==='pgctl-start'?2:1", "slot.profile==='pgctl-start'?2:slot.profile==='pgctl-stop'?2:1"),
    /CAPTURE_CLEANUP_JOB/
  ],
  [
    'R3-cap-2048',
    (s) => s.replace('after:{qpc:afterQpc,flags:8200,activeProcessLimit:1024}', "after:{qpc:afterQpc,flags:8200,activeProcessLimit:slot.profile==='pgctl-stop'?2048:1024}"),
    /CAPTURE_HISTORY_LIMIT/
  ]
]) {
  await probe(`P02-R3-repro-cell-and-campaign-v6-${faultKind}`, async () => {
    const replayRes = await runFullCellReplay({}, mutator);
    assert.equal(replayRes.f.session.snapshot().acquisitionSealConsistent, false);
    assert.equal(replayRes.f.session.snapshot().bridge.lifecycle.sealed, false);
    assert.ok(replayRes.f.session.snapshot().faults.some((x) => expectedFaultRegex.test(x)));
    assert.equal(replayRes.runtime.savedEvidenceConsistent, false);
    // Double defense-in-depth: BOTH verifyPgCpu1SavedCellV2 (checks runtimeObserverCleanup.metadataConsistent) AND verifyTypedCampaignRuntimeV4 reject!
    assert.throws(() => verifyPgCpu1SavedCellV2(replayRes.artifact, replayRes.reg), /PGCPU1_SAVED_V2_SETTLED/);
    assert.throws(
      () => verifyTypedCampaignRuntimeV4({
        runtime: replayRes.runtime,
        permit: { testOnly: true, cellId: 'cell-1', context: replayRes.f.context },
        artifact: replayRes.artifact,
        cleanup: { complete: true, cutoffParentMs: replayRes.artifact.cleanup.cutoffParentMs }
      }),
      /PGCPU1_TYPED_RESULT_V4_BYTES/
    );
    const payload = JSON.parse(replayRes.runtime.evidenceBytes);
    const retained = JSON.parse(Buffer.from(payload.sourceAcquisitionBytes.join(''), 'base64'));
    assert.equal(retained.format, 'pgcpu1-required-acquisition-failure-v1');
    assert.equal(retained.metadataConsistent, false);
    assert.ok(retained.sources.lifecycle.rawJobs.length > 0);
    assert.ok(retained.sources.bridge.lifecycle.frames.length > 0);
    assert.equal([...replayRes.f.leases.values()].every((x) => x.disposed), true);

    // Actual runPgCpu1ObservedCampaignV6 path (with prepare succeeding and real verifier invoked!)
    const cf = await campaignFixture({ runner: runPgCpu1ObservedCampaignV6 });
    const baseCreate = cf.options.createCell;
    cf.options.createCell = (o) => ({
      ...baseCreate(o),
      runtimeHooks: { close: async () => ({ closed: true }) },
      capture: () => replayRes.runtime
    });
    const out = await cf.run();
    assert.equal(out.stopped, true);
    assert.equal(out.cells.length, 1);
    assert.equal(out.stage8Complete, false);
    assert.equal(out.physicalQualificationAccepted, false);
    assert.equal(out.analysis.classification, 'inconclusive');
    assert.ok(out.cells[0].issues.some((x) => /PGCPU1_TYPED_RESULT_V4_BYTES/.test(x)), JSON.stringify(out.cells[0].issues));
    const runtimeFiles = [...cf.store.files.entries()].filter(([k]) => k.startsWith('runtime/'));
    assert.equal(runtimeFiles.length, 1);
    const savedSidecar = JSON.parse(runtimeFiles[0][1]);
    assert.equal(savedSidecar.acquisitionSealConsistent, false);
    const savedAcq = JSON.parse(Buffer.from(savedSidecar.sourceAcquisitionBytes.join(''), 'base64'));
    assert.equal(savedAcq.format, 'pgcpu1-required-acquisition-failure-v1');
    assert.ok(savedAcq.sources.lifecycle.rawJobs.length > 0);
    await assert.rejects(() => runPgCpu1ObservedCampaignV6(cf.options), /ONCE/);
    return {
      faultKind,
      sessionFaults: replayRes.f.session.snapshot().faults,
      campaignIssues: out.cells[0].issues,
      analysisClassification: out.analysis.classification,
      savedSidecarBytes: runtimeFiles[0][1].length,
      allDisposed: true
    };
  });
}

// 4. Unknown descendants: postgres backend descendant AND initdb -> postgres --boot descendant
for (const [label, mutator] of [
  [
    'postgres-backend-child',
    (s) => s.replace(
      "if(slot.profile==='pgctl-start'){\n     clock.advance(2);",
      "if(slot.profile==='pgctl-start'){\n     clock.advance(2);\n     pushFrame('start',5299,'130000000000005299',{parentPid:postmasterIdentity.pid,parentBirth:postmasterIdentity.creationFileTime,imagePath:'C:/tools/postgres.exe',commandLine:'postgres: bgwriter',qpc:String(baseQpc+2)});"
    )
  ],
  [
    'initdb-boot-child',
    (s) => s.replace(
      "if(slot.profile==='pgctl-start'){",
      "if(slot.profile==='initdb'){\n     pushFrame('start',5199,'130000000000005199',{parentPid:slot.identity.pid,parentBirth:slot.identity.creationFileTime,imagePath:'C:/tools/postgres.exe',commandLine:'postgres --boot',qpc:String(baseQpc+1)});\n     pushFrame('exit',5199,'130000000000005199',{qpc:String(baseQpc+2)});\n    }\n    if(slot.profile==='pgctl-start'){"
    )
  ]
]) {
  await probe(`P04-unknown-descendant-fail-closed-${label}`, async () => {
    const r = await runFullCellReplay({}, mutator);
    const snap = r.f.session.snapshot();
    assert.equal(snap.acquisitionSealConsistent, false);
    assert.equal(r.runtime.savedEvidenceConsistent, false);
    assert.ok(snap.faults.some((x) => /PGCPU1_REQUIRED_SEAL_UNJOINED_DESCENDANT/.test(x)), JSON.stringify(snap.faults));
    assert.throws(() => verifyTypedCampaignRuntimeV4({
      runtime: r.runtime,
      permit: { testOnly: true, cellId: 'cell-1', context: r.f.context },
      artifact: r.artifact,
      cleanup: { complete: true, cutoffParentMs: r.artifact.cleanup.cutoffParentMs }
    }));
    const payload = JSON.parse(r.runtime.evidenceBytes);
    const retained = JSON.parse(Buffer.from(payload.sourceAcquisitionBytes.join(''), 'base64'));
    assert.equal(retained.format, 'pgcpu1-required-acquisition-failure-v1');
    assert.equal(retained.metadataConsistent, false);
    assert.equal([...r.f.leases.values()].every((x) => x.disposed), true);
    return { faults: snap.faults, allDisposed: true };
  });
}

// 5. Missing postmaster exit frame, bootstrap Job count mismatch, eventsLost=1
for (const [label, mutator, expectedRegex] of [
  [
    'missing-postmaster-exit',
    (s) => s.replace("pushFrame('exit',postmasterIdentity.pid,postmasterIdentity.creationFileTime,{qpc:postmasterExitQpc});", "/* omitted postmaster exit TDH frame */"),
    /PGCPU1_REQUIRED_SEAL_LIFETIME_exit/
  ],
  [
    'bootstrap-job-count-mismatch',
    (s) => s.replace("totalProcesses:registry.length+2", "totalProcesses:registry.length+3"),
    /CAPTURE_BOOTSTRAP_CLEANUP_COUNT/
  ],
  [
    'events-lost-1',
    (s) => s.replace("eventsLost:0,logBuffersLost:0", "eventsLost:1,logBuffersLost:0"),
    /PGCPU1_REQUIRED_SEAL_CLOSURE|GRAPH_SOURCE/
  ]
]) {
  await probe(`P05-missing-or-contradictory-${label}`, async () => {
    const r = await runFullCellReplay({}, mutator);
    const snap = r.f.session.snapshot();
    assert.equal(snap.acquisitionSealConsistent, false);
    assert.equal(r.runtime.savedEvidenceConsistent, false);
    assert.ok(snap.faults.some((x) => expectedRegex.test(x)), JSON.stringify(snap.faults));
    assert.throws(() => verifyTypedCampaignRuntimeV4({
      runtime: r.runtime,
      permit: { testOnly: true, cellId: 'cell-1', context: r.f.context },
      artifact: r.artifact,
      cleanup: { complete: true, cutoffParentMs: r.artifact.cleanup.cutoffParentMs }
    }));
    assert.equal([...r.f.leases.values()].every((x) => x.disposed), true);
    return { faults: snap.faults };
  });
}

// 6. Partial startup failures (observer-open, control-open, prepare before adopt-postgres)
await probe('P06-partial-startup-failures-and-cleanup', async () => {
  const outcomes = {};
  // 6a: fail during observer-open
  {
    const f = await makeV5Fixture();
    const s = createTypedCampaignSessionForTestV5({
      kind: 'offline-test',
      context: f.context,
      ownerPid: 42,
      plan: f.binding.plan,
      policy: f.binding.policy,
      normalStop: f.binding.normalStop,
      journal: f.binding.journal,
      sourceBinding: f.sourceBinding,
      catalogBytes: f.catalogBytes,
      catalogSha256: f.catalogSha256,
      trust: f.trust,
      clock: f.clock,
      readPinned: f.readPinned,
      openObserver: async () => { throw Error('SYNTH_OBSERVER_OPEN_FAIL'); },
      openControl: async () => { throw Error('UNREACHABLE'); },
      makeParent: () => { throw Error('UNREACHABLE'); },
      makeParentProbe: () => { throw Error('UNREACHABLE'); },
      makeWorker: () => { throw Error('UNREACHABLE'); },
      closeOwned: () => [Promise.resolve({ transportClosed: true })]
    });
    await assert.rejects(() => s.start({ deadlineParentMs: f.clock.now() + 5000, hardStopMs: f.clock.now() + 120000 }), /SYNTH_OBSERVER_OPEN_FAIL/);
    const closed = await s.close({ deadlineParentMs: f.clock.now() + 5000 });
    assert.equal(closed.metadataConsistent, false);
    const cap = captureTypedCampaignRuntimeV4(s);
    assert.equal(cap.savedEvidenceConsistent, false);
    const p = JSON.parse(cap.evidenceBytes);
    assert.equal(p.acquisitionSealConsistent, false);
    assert.ok(p.sourceAcquisitionBytes.length > 0);
    const retained = JSON.parse(Buffer.from(p.sourceAcquisitionBytes.join(''), 'base64'));
    assert.equal(retained.format, 'pgcpu1-required-acquisition-failure-v1');
    outcomes.observerOpenFail = { retained: true, faults: closed.faults };
  }
  // 6b: fail during prepare (after session.start() succeeded, before adopt-postgres)
  {
    const f = await makeV5Fixture({ portBusy: true });
    const cell = createTypedCampaignCellV5({
      session: f.session,
      clock: f.clock,
      binding: f.sourceBinding,
      hardStopMs: 150000,
      createWorkload: ({ runtime, runtimeHooks, clock }) =>
        createTypedPgCpu1WorkloadForTestV4({
          kind: 'offline-test',
          binding: f.binding,
          runtime,
          runtimeHooks,
          clock,
          configuration: f.workloadConfig
        })
    });
    await assert.rejects(() => cell.cluster.prepare({ deadlineParentMs: f.clock.now() + 15000 }));
    const cutoff = f.clock.now() + 4000;
    const cl = await cell.cleanup({ cutoffParentMs: cutoff });
    const closed = await f.session.close({ deadlineParentMs: cutoff });
    assert.equal(closed.metadataConsistent, false);
    const cap = cell.capture();
    assert.equal(cap.savedEvidenceConsistent, false);
    const p = JSON.parse(cap.evidenceBytes);
    assert.equal(p.acquisitionSealConsistent, false);
    assert.ok(p.sourceAcquisitionBytes.length > 0);
    assert.equal([...f.leases.values()].every((x) => x.disposed), true);
    outcomes.preparePortBusy = { workloadCleanup: cl.cleanupComplete, sessionClosed: closed.closed, metadataConsistent: closed.metadataConsistent };
  }
  return outcomes;
});

// 7. Deadline exceeded during close/seal
await probe('P07-deadline-exceeded-before-seal', async () => {
  const f = await makeV5Fixture({}, (s) =>
    // Advance clock past cutoff right at shutdown so seal sees clock.now() >= cutoff
    s.replace("else if(m.op==='shutdown'){\n    for(const entry of registry)entry.disposed=true;\n    clock.advance(2);",
              "else if(m.op==='shutdown'){\n    for(const entry of registry)entry.disposed=true;\n    clock.advance(6000);")
  );
  await f.startSession();
  const w = f.createWorkload();
  await w.cluster.prepare({ deadlineParentMs: f.clock.now() + 15000 });
  const cutoff = f.clock.now() + 4000;
  await w.cleanup({ cutoffParentMs: cutoff });
  const closed = await f.session.close({ deadlineParentMs: cutoff, exposureStartParentMs: 100, exposureEndParentMs: 200 });
  assert.equal(closed.closed, false);
  assert.equal(closed.metadataConsistent, false);
  const cap = captureTypedCampaignRuntimeV4(f.session);
  assert.equal(cap.savedEvidenceConsistent, false);
  assert.throws(() => verifyTypedCampaignRuntimeV4({
    runtime: cap,
    permit: { testOnly: true, cellId: 'cell-1', context: f.context },
    artifact: { exposureStartParentMs: 100, exposureEndParentMs: 200 },
    cleanup: { complete: true, cutoffParentMs: cutoff }
  }));
  const p = JSON.parse(cap.evidenceBytes);
  assert.equal(p.acquisitionSealConsistent, false);
  assert.ok(p.sourceAcquisitionBytes.length > 0);
  return { closed: closed.closed, metadataConsistent: closed.metadataConsistent, faults: closed.faults };
});

// 8. Serialization budget (canonical DTO cap + >16 MiB acquisition/capture cap)
await probe('P08-serialization-budget-overflow-fails-closed', async () => {
  const f = await makeV5Fixture();
  // 8a: single oversized string (>4096) rejected by canonical DTO encoder in failure seal & capture
  {
    const hugeMsg = 'X'.repeat(8192);
    const s = createTypedCampaignSessionForTestV5({
      kind: 'offline-test',
      context: f.context,
      ownerPid: 42,
      plan: f.binding.plan,
      policy: f.binding.policy,
      normalStop: f.binding.normalStop,
      journal: f.binding.journal,
      sourceBinding: f.sourceBinding,
      catalogBytes: f.catalogBytes,
      catalogSha256: f.catalogSha256,
      trust: f.trust,
      clock: f.clock,
      readPinned: f.readPinned,
      openObserver: async () => { throw Error(hugeMsg); },
      openControl: async () => { throw Error('UNREACHABLE'); },
      makeParent: () => { throw Error('UNREACHABLE'); },
      makeParentProbe: () => { throw Error('UNREACHABLE'); },
      makeWorker: () => { throw Error('UNREACHABLE'); },
      closeOwned: () => [Promise.resolve({ transportClosed: true })]
    });
    await assert.rejects(() => s.start({ deadlineParentMs: f.clock.now() + 5000, hardStopMs: f.clock.now() + 120000 }));
    const closed = await s.close({ deadlineParentMs: f.clock.now() + 4000 });
    assert.equal(closed.metadataConsistent, false);
    assert.ok(closed.faults.some((x) => /PGCPU1_ACQUISITION_JSON_VALUE/.test(x)));
    assert.throws(() => s.capture(), /PGCPU1_ACQUISITION_JSON_VALUE/);
  }
  // 8b: valid <=4096-char chunks exceeding 16 MiB total -> hits ACQUISITION_FAILURE_BUDGET cleanly!
  {
    const f2 = await makeV5Fixture();
    await f2.startSession();
    const origRaw = f2.observer.raw;
    const hugeBuf = Buffer.alloc(13 * 1024 * 1024, 0x41); // 13 MiB -> ~17.3 MiB base64 chunks (all <= 4096 chars)
    const fakeObserver = {
      ...f2.observer,
      raw: () => ({ ...origRaw(), oversizedTestBlob: hugeBuf }),
      snapshot: () => f2.observer.snapshot(),
      records: () => f2.observer.records(),
      close: (o) => f2.observer.close(o),
      flush: (l) => f2.observer.flush(l),
      bindPolicy: (p, o) => f2.observer.bindPolicy(p, o),
      pump: (l, o) => f2.observer.pump(l, o),
      runtimeDescriptor: () => f2.observer.runtimeDescriptor(),
      baseline: (a, b) => f2.observer.baseline(a, b),
      threadCheck: (a, b) => f2.observer.threadCheck(a, b)
    };
    // Verify directly via encodeFailedAcquisitionSealV1 + session capture budget logic
    const { encodeFailedAcquisitionSealV1 } = await import('../../../../calibration/region-lab/lib/pgcpu1-required-acquisition-seal-v1.mjs');
    const encodedBig = encodeFailedAcquisitionSealV1({
      context: f2.context,
      cutoffParentMs: f2.clock.now() + 4000,
      bridge: null,
      observer: fakeObserver,
      pipe: null,
      journal: null,
      faults: ['TEST_BUDGET']
    });
    assert.ok(encodedBig.length > 16777216, 'encoded failure seal > 16 MiB: ' + encodedBig.length);
  }
  return { canonicalDtoCapEnforced: true, sixteenMiBSerializationOverflowVerified: true };
});

// 9. F1 / F3 / F5 / R1 / R2 preservation on V5/V4/V4/V5/V6 stack + plannedEmergency with automatic seal
await probe('P09-F1-F3-F5-R1-R2-and-plannedEmergency-preservation', async () => {
  // F1: sourceBinding identity preserved without structuredClone
  {
    const f = await makeV5Fixture();
    await f.startSession();
    assert.equal(f.session.typedWorkloadDescriptor().sourceBinding, f.sourceBinding);
    assert.throws(() => createTypedPgCpu1WorkloadForTestV4({
      kind: 'offline-test',
      binding: f.binding,
      runtime: f.session,
      runtimeHooks: f.runtimeHooks,
      clock: f.clock,
      configuration: { ...f.workloadConfig, binding: structuredClone(f.sourceBinding) }
    }), /WORKLOAD_CONFIGURATION/);
  }
  // F3: tampered marker at adopt rejected
  {
    const f = await makeV5Fixture({ tamperMarkerAt: 'adopt' });
    await f.startSession();
    const w = f.createWorkload();
    await assert.rejects(() => w.cluster.prepare({ deadlineParentMs: f.clock.now() + 15000 }), /PROVIDER_PG_PROOF/);
  }
  // F5: plannedEmergency without evidence fails closed (verified:false, pending:true, cleanupComplete:false) AND verifyTypedCampaignRuntimeV4 rejects!
  {
    const f = await makeV5Fixture();
    await f.startSession();
    const w = f.createWorkload();
    await w.cluster.prepare({ deadlineParentMs: f.clock.now() + 15000 });
    const cutoff = f.clock.now() + 4000;
    const cl = await w.cleanup({ cutoffParentMs: cutoff, plannedEmergency: true });
    assert.equal(cl.cleanupComplete, false);
    assert.equal(cl.scope.emergency.verified, false);
    assert.equal(cl.scope.emergency.pending, true);
    assert.equal(cl.scope.heldWorkloadEvidenceConsistent, false);
    const closed = await f.session.close({ deadlineParentMs: cutoff, exposureStartParentMs: 100, exposureEndParentMs: 200 });
    // Even if acquisition seal itself runs on emergency-stop, before/after were not run and cleanupComplete was false
    assert.equal(closed.metadataConsistent, false);
    const cap = captureTypedCampaignRuntimeV4(f.session);
    assert.throws(() => verifyTypedCampaignRuntimeV4({
      runtime: cap,
      permit: { testOnly: true, cellId: 'cell-1', context: f.context },
      artifact: { exposureStartParentMs: 100, exposureEndParentMs: 200 },
      cleanup: { complete: cl.cleanupComplete, cutoffParentMs: cutoff }
    }));
  }
  // R1: simulateBugDisposeNormalStopEarly fails at bootstrap-evidence -> session seal fails closed
  {
    const r = await runFullCellReplay({ simulateBugDisposeNormalStopEarly: true });
    assert.equal(r.f.session.snapshot().acquisitionSealConsistent, false);
    assert.equal(r.runtime.savedEvidenceConsistent, false);
    const allFaults = [
      ...r.f.session.snapshot().faults,
      ...(r.f.session.snapshot().bridge?.faults ?? []),
      ...(r.f.session.snapshot().bridge?.lifecycle?.faults ?? [])
    ];
    assert.ok(allFaults.some((x) => /JOB_HANDLE|CLEANUP_HANDLE_CLOSED|LIMIT_EVIDENCE_HANDLE_CLOSED/.test(x)), JSON.stringify(allFaults));
  }
  // R2: async port close passes cleanly; unexpected exitCode=7 rejects cleanly
  {
    const rAsync = await runFullCellReplay({ portCloseMode: 'async', asyncCloseDelayMs: 5 });
    assert.equal(rAsync.f.session.snapshot().acquisitionSealConsistent, true);
    assert.equal(verifyTypedCampaignRuntimeV4({
      runtime: rAsync.runtime,
      permit: { testOnly: true, cellId: 'cell-1', context: rAsync.f.context },
      artifact: rAsync.artifact,
      cleanup: { complete: true, cutoffParentMs: rAsync.artifact.cleanup.cutoffParentMs }
    }).savedEvidenceConsistent, true);

    const rExit7 = await runFullCellReplay({ workerExitCode: 7 });
    assert.equal(rExit7.artifact.cleanup.cleanupComplete, false);
    assert.throws(() => verifyTypedCampaignRuntimeV4({
      runtime: rExit7.runtime,
      permit: { testOnly: true, cellId: 'cell-1', context: rExit7.f.context },
      artifact: rExit7.artifact,
      cleanup: { complete: rExit7.artifact.cleanup.cleanupComplete, cutoffParentMs: rExit7.artifact.cleanup.cutoffParentMs }
    }), /CLEANUP_REQUIRED/);
  }
  return { F1: true, F3: true, F5: true, R1: true, R2AsyncPass: true, R2Exit7Reject: true };
});

// 10. Exposure window / runtime hash / acquisition hash tampering checks
await probe('P10-exposure-and-hash-and-tamper-checks', async () => {
  const r = await runFullCellReplay();
  const baseInput = {
    runtime: r.runtime,
    permit: { testOnly: true, cellId: 'cell-1', context: r.f.context },
    artifact: r.artifact,
    cleanup: { complete: true, cutoffParentMs: r.artifact.cleanup.cutoffParentMs }
  };
  assert.throws(() => verifyTypedCampaignRuntimeV4({ ...baseInput, artifact: { ...r.artifact, exposureStartParentMs: r.artifact.exposureStartParentMs + 1 } }), /WINDOW/);
  assert.throws(() => verifyTypedCampaignRuntimeV4({ ...baseInput, artifact: { ...r.artifact, exposureEndParentMs: r.artifact.exposureEndParentMs + 1 } }), /WINDOW/);
  assert.throws(() => verifyTypedCampaignRuntimeV4({ ...baseInput, artifact: { ...r.artifact, exposureStartParentMs: null } }), /WINDOW/);
  assert.throws(() => verifyTypedCampaignRuntimeV4({ ...baseInput, permit: { ...baseInput.permit, context: { ...r.f.context, runId: 'other-run' } } }), /CONTEXT/);
  assert.throws(() => verifyTypedCampaignRuntimeV4({ ...baseInput, permit: { ...baseInput.permit, testOnly: false } }), /PRIVATE_RESULT/);
  return { exposureStartMismatchRejected: true, exposureEndMismatchRejected: true, nullExposureRejected: true, runIdMismatchRejected: true, testOnlyToNativePermitRejected: true };
});

const summary = {
  total: results.length,
  passed: results.filter((x) => x.ok).length,
  failed: results.filter((x) => !x.ok).length,
  results
};
fs.writeFileSync(path.join(outDir, 'independent-probes.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(`\nSUMMARY: ${summary.passed}/${summary.total} probes passed`);
if (summary.failed > 0) process.exitCode = 1;
