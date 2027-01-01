import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as P12Contract from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1/contract.mjs';
import * as P12Planner from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1/planner.mjs';
import * as P12Store from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1/storage-store.mjs';
import * as P12Runner from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1/runner.mjs';
import * as P13Contract from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/contract.mjs';
import * as P13Planner from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/planner.mjs';
import * as P13Store from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/storage-store.mjs';
import * as P13Runner from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/runner.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const PACKET_SHA = 'a'.repeat(64);
const CAP_64M = P13Contract.CONFIRMATORY_LIMITS.maxCumulativeStudyBytes;
const CAP_16K = P13Contract.OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes;
const META_MAX = P13Contract.OPTION_C_SCHEMA_BOUNDS.maxMetadataBytesPerInvocation;
const FAIL_RES = P13Contract.FAILURE_EVIDENCE_RESERVE_BYTES;
const ADM_MAX = P13Contract.ADMITTED_MARKER_MAX_BYTES;

function makeClock(start = 1000) {
  let now = start;
  return { nowMs: () => now, advance: ms => { now += ms; }, isoNow: () => new Date(1798329600000 + now).toISOString() };
}
function makeReceipt(batches) {
  return {
    format: 'RL_SV_CONFIRMATORY_APPROVAL_R1',
    packetSha256: PACKET_SHA,
    authorized: true,
    authorizedBatches: batches,
    automaticRetry: false,
    releasePromotionAuthorized: false,
    productionPromotionAuthorized: false,
    gateChangesAuthorized: false,
    syntheticTestOnly: true,
  };
}
function makeCont(fromBatch, toBatch, prior) {
  return {
    format: 'RL_SV_CONFIRMATORY_CONTINUATION_R1',
    templateOnly: false,
    authorized: true,
    ownerApproved: true,
    packetSha256: PACKET_SHA,
    fromBatch,
    toBatch,
    priorAttemptSha256: prior.attemptSha256,
    priorTranscriptSha256: prior.transcriptSha256,
    priorFinalizationSha256: prior.finalizationSha256,
    priorObserverAckSha256: prior.observerAckSha256,
    priorContinuationGrantSha256: prior.continuationGrantSha256,
    priorObservedPostAckMs: prior.observedPostAckElapsedMs,
    syntheticTestOnly: true,
  };
}
function priorEv(batchId, r) {
  return {
    batchId,
    attemptSha256: r.attemptSha256,
    transcriptSha256: r.transcriptSha256,
    finalizationSha256: r.finalizationSha256,
    observerAckSha256: r.observerAckSha256,
    continuationGrantSha256: r.continuationGrantSha256,
    observedPostAckMs: r.observedPostAckElapsedMs,
  };
}
function makeValidMetrics() {
  return { errorRate: 0, failures: 0, offered: 1500, p50Ms: 25, p95Ms: 50, successes: 1500, throughputRps: 8, unresolved: 0 };
}
function makeRow(id = 0, baseMs = 1, appMs = 20, stubMs = 5) {
  return {
    id, scheduledMs: baseMs, targetMs: appMs, stubTargetMs: stubMs,
    dispatchMs: baseMs, serviceStartMs: baseMs, serviceEndMs: baseMs + appMs,
    stubStartMs: baseMs + appMs, stubEndMs: baseMs + appMs + stubMs,
    appReleaseMs: baseMs + appMs + stubMs, terminalMs: baseMs + appMs + stubMs,
    outcome: 'SUCCESS',
  };
}
function makeFitSeg(family, seg) {
  const unitId = `fit/${family}/${seg}`;
  const hexTag = family === 'C' ? 'c' : 'e';
  const rows = Array.from({ length: 1000 }, (_, i) => makeRow(i, 20000 + i * 200, 20, 5));
  return { unitId, cellId: unitId, phase: 'fit', family, segment: seg, warmupMs: 20000, measurementMs: 240000, engineeringValid: true, failures: [], captureHash: `${hexTag}${seg}`.repeat(32).slice(0, 64), rows };
}

function runPhysChain(mod, design, studyDir, clock, receipt) {
  const { Store, Runner, Planner, Contract } = mod;
  const pin = Store.createSyntheticProtectedPinFixture({ studyDir });
  const store = Store.createConfirmatoryStore({ studyDir, allowCreate: true, fsOps: pin.fsOps, collectionPinProvider: pin.collectionPinProvider });
  const phys = Planner.buildConfirmatoryPhysicalPlan(design);
  const segById = new Map([...[1, 2, 3, 4].map(s => makeFitSeg('C', s)), ...[1, 2, 3, 4].map(s => makeFitSeg('V', s))].map(s => [s.unitId, s]));
  const hostProbe = () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' });
  const obs = Runner.createSyntheticTestObserver(clock);
  const worker = u => {
    const seg = segById.get(u.unitId);
    const rows = seg ? seg.rows : [makeRow(0)];
    const w = store.createBoundedStdoutWriter(u.unitId, { expectedRootCount: rows.length });
    for (const r of rows) w.writeRow(r);
    w.close();
    return {
      v6DllSha256: Contract.QUALIFIED_V6_DLL_SHA256,
      limitsFlags: '0x' + Contract.EXPECTED_V6_JOB_LIMITS.flags.toString(16),
      jobCommitBytes: Contract.EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
      activeProcessLimit: Contract.EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
      minDuringAvailableMiB: 3000, maxMonitorGapMs: 500, exitCode: 0, signal: null,
      workDurationMs: 1000, cleanupDurationMs: 100, activeAfter: 0, pidsAfter: 0, tempRemoved: true,
      collection: seg ? { ...seg, packetSha256: PACKET_SHA } : { unitId: u.unitId, cellId: u.unitId, phase: u.phase, family: u.family, packetSha256: PACKET_SHA, rows },
      stdoutWriter: w,
    };
  };
  const f1 = Runner.runConfirmatoryPhysicalBatch({ batchId: 'fit-1', units: phys.fitUnits.filter(u => u.batchId === 'fit-1'), design, packetSha256: PACKET_SHA, receipt, store, hostProbe, workerLauncher: worker, clock, invocationId: 'inv-rep-fit1-0001', completionObserver: obs, isDryRunForTestOnly: true });
  const f2 = Runner.runConfirmatoryPhysicalBatch({ batchId: 'fit-2', units: phys.fitUnits.filter(u => u.batchId === 'fit-2'), design, packetSha256: PACKET_SHA, receipt, continuationReceipt: makeCont('fit-1', 'fit-2', f1), priorBatchEvidence: priorEv('fit-1', f1), store, hostProbe, workerLauncher: worker, clock, invocationId: 'inv-rep-fit2-0002', completionObserver: obs, isDryRunForTestOnly: true });
  const admit = Store.verifyAndAdmitRemainingStudyStorage({ store, design, packetSha256: PACKET_SHA, isDryRunForTestOnly: true });
  const ho = admit.heldoutPlans.physicalPlan.heldoutUnits;
  const h1 = Runner.runConfirmatoryPhysicalBatch({ batchId: 'heldout-1', units: ho.filter(u => u.batchId === 'heldout-1'), design, packetSha256: PACKET_SHA, receipt, continuationReceipt: makeCont('fit-2', 'heldout-1', f2), priorBatchEvidence: priorEv('fit-2', f2), store, hostProbe, workerLauncher: worker, clock, invocationId: 'inv-rep-ho1-00003', completionObserver: obs, isDryRunForTestOnly: true });
  const h2 = Runner.runConfirmatoryPhysicalBatch({ batchId: 'heldout-2', units: ho.filter(u => u.batchId === 'heldout-2'), design, packetSha256: PACKET_SHA, receipt, continuationReceipt: makeCont('heldout-1', 'heldout-2', h1), priorBatchEvidence: priorEv('heldout-1', h1), store, hostProbe, workerLauncher: worker, clock, invocationId: 'inv-rep-ho2-00004', completionObserver: obs, isDryRunForTestOnly: true });
  const h3 = Runner.runConfirmatoryPhysicalBatch({ batchId: 'heldout-3', units: ho.filter(u => u.batchId === 'heldout-3'), design, packetSha256: PACKET_SHA, receipt, continuationReceipt: makeCont('heldout-2', 'heldout-3', h2), priorBatchEvidence: priorEv('heldout-2', h2), store, hostProbe, workerLauncher: worker, clock, invocationId: 'inv-rep-ho3-00005', completionObserver: obs, isDryRunForTestOnly: true });
  return { store, pin, h3 };
}

function makeBaseBody(entry, slotId = 'offline-1', invId = 'inv-rep-off1-001') {
  return {
    format: P13Contract.OFFLINE_RECORD_FORMAT,
    version: P13Contract.CONFIRMATORY_VERSION,
    packetSha256: PACKET_SHA,
    slotId,
    invocationId: invId,
    roleKey: entry.roleKey,
    fitTier: entry.fitTier,
    family: entry.family,
    rho: entry.rho,
    candidate: entry.candidate,
    seed: entry.seed,
    isPrimaryConfirmatory: entry.isPrimaryConfirmatory,
    isIn15SeedPanel: entry.isIn15SeedPanel,
    isAblationExtra: entry.isAblationExtra,
    diagnosticOnly: entry.diagnosticOnly,
    fitHash: null,
    status: 'SUCCESS',
    inputHash: 'b'.repeat(64),
    metrics: makeValidMetrics(),
    errorCode: null,
  };
}

export function runP12VsP13Repro() {
  const { design } = P13Contract.loadAndVerifyConfirmatoryDesign(ROOT);
  const offlinePlan = P13Planner.buildConfirmatoryOfflinePlan(design);
  const expectedRoles = new Map(offlinePlan.batches.flatMap(b => b.records.map(r => [r.roleKey, r])));
  const entry0 = offlinePlan.batches[0].records[0];
  const receipt = makeReceipt(['fit-1', 'fit-2', 'heldout-1', 'heldout-2', 'heldout-3', 'offline-1', 'offline-2']);
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-r2-repro-'));

  try {
    // Issue A: extra metrics key, NaN coercion, extra top-level key with recomputed recordHash
    const p12ADir = path.join(tmpRoot, 'a-p12');
    const p13ADir = path.join(tmpRoot, 'a-p13');
    const s12A = P12Store.createConfirmatoryStore({ studyDir: p12ADir, allowCreate: true });
    const s13A = P13Store.createConfirmatoryStore({ studyDir: p13ADir, allowCreate: true });
    const extraMetricBody = { ...makeBaseBody(entry0), metrics: { ...makeValidMetrics(), extraDiag: 'unbounded' } };
    const extraTopBody = { ...makeBaseBody(entry0), unexpectedTopKey: 'allowed-on-p12' };
    const nanMetricBody = { ...makeBaseBody(entry0), metrics: { ...makeValidMetrics(), p95Ms: NaN } };

    const p12ExtraMetricAccepted = (() => { s12A.writeOfflineRecord(entry0.roleKey, extraMetricBody); return s12A.scanAndVerifyPersistedOfflineStore({ expectedRolesMap: expectedRoles, expectedPacketSha256: PACKET_SHA }).persistedTotalCount === 1; })();
    const p12ExtraTopAccepted = (() => { s12A.writeOfflineRecord(entry0.roleKey, extraTopBody); return s12A.scanAndVerifyPersistedOfflineStore({ expectedRolesMap: expectedRoles, expectedPacketSha256: PACKET_SHA }).persistedTotalCount === 1; })();
    const p12NanAccepted = (() => { s12A.writeOfflineRecord(entry0.roleKey, nanMetricBody); return s12A.scanAndVerifyPersistedOfflineStore({ expectedRolesMap: expectedRoles, expectedPacketSha256: PACKET_SHA }).persistedTotalCount === 1; })();

    const tryErr = fn => { try { fn(); return { rejected: false, error: null }; } catch (e) { return { rejected: true, error: String(e.message) }; } };
    const p13ExtraMetric = tryErr(() => s13A.writeOfflineRecord(entry0.roleKey, extraMetricBody));
    const p13ExtraTop = tryErr(() => s13A.writeOfflineRecord(entry0.roleKey, extraTopBody));
    const p13Nan = tryErr(() => s13A.writeOfflineRecord(entry0.roleKey, nanMetricBody));

    // Issue B: 17,000-character thrown exception inside offline-1
    const baseP12Dir = path.join(tmpRoot, 'base-p12');
    const c12 = makeClock();
    const p12Chain = runPhysChain({ Store: P12Store, Runner: P12Runner, Planner: P12Planner, Contract: P12Contract }, design, baseP12Dir, c12, receipt);
    const baseP13Dir = path.join(tmpRoot, 'base-p13');
    const c13 = makeClock();
    const p13Chain = runPhysChain({ Store: P13Store, Runner: P13Runner, Planner: P13Planner, Contract: P13Contract }, design, baseP13Dir, c13, receipt);

    const p12BDir = path.join(tmpRoot, 'b-p12');
    fs.cpSync(baseP12Dir, p12BDir, { recursive: true });
    const p12BStore = P12Store.createConfirmatoryStore({ studyDir: p12BDir, allowCreate: false });
    const p12B = P12Runner.runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan, packetSha256: PACKET_SHA, receipt,
      continuationReceipt: makeCont('heldout-3', 'offline-1', p12Chain.h3), priorBatchEvidence: priorEv('heldout-3', p12Chain.h3),
      store: p12BStore, enginePredict: () => { throw new Error('E'.repeat(17000)); },
      clock: makeClock(), invocationId: 'inv-rep-b-p12-001', completionObserver: P12Runner.createSyntheticTestObserver(makeClock()), isDryRunForTestOnly: true,
    });

    const p13BDir = path.join(tmpRoot, 'b-p13');
    fs.cpSync(baseP13Dir, p13BDir, { recursive: true });
    const p13BStore = P13Store.createConfirmatoryStore({ studyDir: p13BDir, allowCreate: false });
    const p13BClock = makeClock();
    let p13BCount = 0;
    const p13B = P13Runner.runConfirmatoryOfflineSlot({
      slotId: 'offline-1', offlinePlan, packetSha256: PACKET_SHA, receipt,
      continuationReceipt: makeCont('heldout-3', 'offline-1', p13Chain.h3), priorBatchEvidence: priorEv('heldout-3', p13Chain.h3),
      store: p13BStore,
      enginePredict: entry => {
        p13BCount++;
        if (p13BCount === 1) throw new Error('SECRET_TOKEN_XYZ ' + 'E'.repeat(17000));
        p13BClock.advance(250000);
        return { status: 'SUCCESS', inputHash: 'b'.repeat(64), metrics: makeValidMetrics() };
      },
      clock: p13BClock, invocationId: 'inv-rep-b-p13-001', completionObserver: P13Runner.createSyntheticTestObserver(p13BClock), isDryRunForTestOnly: true,
    });
    const p13BRec0 = JSON.parse(fs.readFileSync(path.join(p13BDir, 'records', `${P13Contract.hash({ roleKey: entry0.roleKey }).slice(0, 24)}.json`), 'utf8'));

    // Issue C: offline-2 record 252 commits & clearAdmittedRoleMarker fails with EIO at P12 exact preflight cap (67,108,864 B)
    const prep251 = (mod, dir, h3, prefix) => {
      const { Store, Runner } = mod;
      const st = Store.createConfirmatoryStore({ studyDir: dir, allowCreate: false });
      const clk = makeClock();
      let cnt = 0;
      const off1 = Runner.runConfirmatoryOfflineSlot({
        slotId: 'offline-1', offlinePlan, packetSha256: PACKET_SHA, receipt,
        continuationReceipt: makeCont('heldout-3', 'offline-1', h3), priorBatchEvidence: priorEv('heldout-3', h3),
        store: st,
        enginePredict: () => {
          cnt++;
          if (cnt === 251) clk.advance(250000);
          return { status: 'SUCCESS', inputHash: 'b'.repeat(64), metrics: makeValidMetrics() };
        },
        clock: clk, invocationId: `inv-${prefix}-off1-01`, completionObserver: Runner.createSyntheticTestObserver(clk), isDryRunForTestOnly: true,
      });
      return off1;
    };

    const p12CDir = path.join(tmpRoot, 'c-p12');
    fs.cpSync(baseP12Dir, p12CDir, { recursive: true });
    const p12Off1 = prep251({ Store: P12Store, Runner: P12Runner }, p12CDir, p12Chain.h3, 'p12c');
    const p12Off2Inv = 'inv-p12c-off2-02';
    const p12LockLen = Buffer.byteLength(JSON.stringify({ format: 'RL_SV_CONFIRMATORY_STUDY_LOCK_R1', invocationId: p12Off2Inv, packetSha256: PACKET_SHA, pid: process.pid, unitId: 'offline-2' }) + '\n');
    const p12Cur = P12Store.createConfirmatoryStore({ studyDir: p12CDir, allowCreate: false }).getEffectiveChargedBytes();
    const p12Pad = CAP_64M - (p12Cur + p12LockLen + CAP_16K + META_MAX * 2 + FAIL_RES);
    fs.mkdirSync(path.join(p12CDir, 'pad'), { recursive: true });
    fs.writeFileSync(path.join(p12CDir, 'pad', 'filler.bin'), Buffer.alloc(p12Pad, 0x41));
    const p12CStore = P12Store.createConfirmatoryStore({
      studyDir: p12CDir, allowCreate: false,
      fsOps: { ...fs, unlinkSync: f => { if (String(f).endsWith('.admitted.json')) throw Object.assign(new Error('MARKER_EIO'), { code: 'EIO' }); return fs.unlinkSync(f); } },
    });
    const p12CClk = makeClock(500000);
    const p12CRes = P12Runner.runConfirmatoryOfflineSlot({
      slotId: 'offline-2', offlinePlan, packetSha256: PACKET_SHA, receipt,
      continuationReceipt: makeCont('offline-1', 'offline-2', p12Off1), priorBatchEvidence: priorEv('offline-1', p12Off1),
      store: p12CStore, enginePredict: () => ({ status: 'SUCCESS', inputHash: 'b'.repeat(64), metrics: makeValidMetrics() }),
      clock: p12CClk, invocationId: p12Off2Inv, completionObserver: P12Runner.createSyntheticTestObserver(p12CClk), isDryRunForTestOnly: true,
    });
    const p12OverBudgetBytes = P12Store.createConfirmatoryStore({ studyDir: p12CDir, allowCreate: false }).getEffectiveChargedBytes() + CAP_16K - 0; // actual post-run bytes + unused record slack vs formula

    const p13CDir = path.join(tmpRoot, 'c-p13');
    fs.cpSync(baseP13Dir, p13CDir, { recursive: true });
    const p13Off1 = prep251({ Store: P13Store, Runner: P13Runner }, p13CDir, p13Chain.h3, 'p13c');
    const p13Off2Inv = 'inv-p13c-off2-02';
    const p13LockLen = Buffer.byteLength(JSON.stringify({ format: 'RL_SV_CONFIRMATORY_STUDY_LOCK_R1', invocationId: p13Off2Inv, packetSha256: PACKET_SHA, pid: process.pid, unitId: 'offline-2' }) + '\n');
    const p13Cur = P13Store.createConfirmatoryStore({ studyDir: p13CDir, allowCreate: false }).getEffectiveChargedBytes();
    // Same P12 exact pad (512 B LESS headroom than P13 requires!) -> P13 MUST reject preflight BEFORE attempt!
    const p13PadAtP12Cap = CAP_64M - (p13Cur + p13LockLen + CAP_16K + META_MAX * 2 + FAIL_RES);
    fs.mkdirSync(path.join(p13CDir, 'pad'), { recursive: true });
    fs.writeFileSync(path.join(p13CDir, 'pad', 'filler.bin'), Buffer.alloc(p13PadAtP12Cap, 0x41));
    let p13CallsAtP12Cap = 0;
    const p13CResReject = P13Runner.runConfirmatoryOfflineSlot({
      slotId: 'offline-2', offlinePlan, packetSha256: PACKET_SHA, receipt,
      continuationReceipt: makeCont('offline-1', 'offline-2', p13Off1), priorBatchEvidence: priorEv('offline-1', p13Off1),
      store: P13Store.createConfirmatoryStore({ studyDir: p13CDir, allowCreate: false }),
      enginePredict: () => { p13CallsAtP12Cap++; return { status: 'SUCCESS', inputHash: 'b'.repeat(64), metrics: makeValidMetrics() }; },
      clock: makeClock(500000), invocationId: p13Off2Inv, completionObserver: P13Runner.createSyntheticTestObserver(makeClock(500000)), isDryRunForTestOnly: true,
    });

    // Issue D: live enginePredict adapter check (static)
    const launcherSrc = fs.readFileSync(path.join(ROOT, 'docs/audit/region-lab-calibration-confirmatory-exec-r1/run-confirmatory-offline.mjs'), 'utf8');
    const liveWired = !launcherSrc.includes('LIVE_EXECUTION_NOT_WIRED_IN_SOURCE_ONLY_CHECKPOINT');

    const report = {
      format: 'RL_SV_CONFIRMATORY_P12_VS_P13_REPRO_R2',
      generatedAt: new Date().toISOString(),
      issueA: {
        p12: { extraMetricAccepted: p12ExtraMetricAccepted, extraTopKeyAccepted: p12ExtraTopAccepted, nanAccepted: p12NanAccepted },
        p13: { extraMetric: p13ExtraMetric, extraTopKey: p13ExtraTop, nan: p13Nan },
      },
      issueB: {
        p12: { status: p12B.status, stopReason: p12B.stopReason, error: p12B.error, persistedTotalCount: p12B.persistedTotalCount, unresolvedInterruptedCount: p12B.unresolvedInterruptedCount, studyCompletionState: p12B.studyCompletionState },
        p13: { status: p13B.status, stopReason: p13B.stopReason, persistedTotalCount: p13B.persistedTotalCount, persistedErrorCount: p13B.persistedErrorCount, unresolvedInterruptedCount: p13B.unresolvedInterruptedCount, recordedErrorCode: p13BRec0.errorCode, secretLeaked: JSON.stringify(p13BRec0).includes('SECRET_TOKEN_XYZ') },
      },
      issueC: {
        p12PreflightAdmittedWithout512BMarker: p12CRes.attemptConsumed === true,
        p12Result: { status: p12CRes.status, attemptConsumed: p12CRes.attemptConsumed, stopReason: p12CRes.stopReason, error: p12CRes.error, persistedTotalCount: p12CRes.persistedTotalCount },
        p12FormulaShortByBytes: ADM_MAX,
        p13PreflightAtP12Cap: { status: p13CResReject.status, attemptConsumed: p13CResReject.attemptConsumed, error: p13CResReject.error, engineCalls: p13CallsAtP12Cap },
        p12TheoreticalPeakWithLingeringMarker: CAP_64M + ADM_MAX,
        p12OverBudgetBytesCheck: p12OverBudgetBytes,
      },
      issueD: {
        p13PureAdapterExported: typeof P13Contract.adaptConfirmatoryProducerOutcome === 'function',
        liveEngineAdapterWired: liveWired,
        liveProducerCompatibility: 'UNVERIFIED',
      },
    };
    const outPath = path.join(HERE, 'p12-vs-p13-repro.json');
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
    return report;
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = runP12VsP13Repro();
  console.log(JSON.stringify(r, null, 2));
}
