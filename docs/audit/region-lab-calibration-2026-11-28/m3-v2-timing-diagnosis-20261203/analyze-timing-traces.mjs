import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = path.resolve(process.cwd());
const RUN_DIR = 'calibration/region-lab/timing-feasibility-runs/timing-r2-m3-20261203-cleanup2-screen1';
const OUT_FILE = 'docs/audit/region-lab-calibration-2026-11-28/m3-v2-timing-diagnosis-20261203/diagnosis-analysis.json';

const sha256File = (rel) => createHash('sha256').update(fs.readFileSync(path.resolve(ROOT, rel))).digest('hex');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.resolve(ROOT, rel), 'utf8'));
const r3 = (x) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 1000) / 1000 : x);

function quantiles(arr) {
  if (!arr.length) return { count: 0 };
  const s = [...arr].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  return {
    count: s.length,
    min: r3(s[0]),
    mean: r3(mean),
    p50: r3(q(0.5)),
    p75: r3(q(0.75)),
    p90: r3(q(0.9)),
    p95: r3(q(0.95)),
    p99: r3(q(0.99)),
    max: r3(s[s.length - 1]),
  };
}

function rayleighR(timestamps, periodMs) {
  if (!timestamps.length) return { R: 0, meanPhaseMs: 0 };
  let sumCos = 0;
  let sumSin = 0;
  for (const t of timestamps) {
    const angle = (2 * Math.PI * (t % periodMs)) / periodMs;
    sumCos += Math.cos(angle);
    sumSin += Math.sin(angle);
  }
  const R = Math.hypot(sumCos, sumSin) / timestamps.length;
  let meanAngle = Math.atan2(sumSin, sumCos);
  if (meanAngle < 0) meanAngle += 2 * Math.PI;
  const meanPhaseMs = (meanAngle / (2 * Math.PI)) * periodMs;
  return { R: Math.round(R * 10000) / 10000, meanPhaseMs: r3(meanPhaseMs) };
}

function circularDistMs(t, refPhaseMs, periodMs) {
  const p = ((t % periodMs) + periodMs) % periodMs;
  const d = Math.abs(p - refPhaseMs);
  return Math.min(d, periodMs - d);
}

// 1. Verify exact frozen identities & manifest hashes
const pinnedIdentities = {
  v2EngineeringManifest: {
    file: 'calibration/region-lab/timing-r2-m3-engineering.v2.proposed.json',
    expected: '5eb7ba611787f4a3b631eed4f64557885cc7f99766a2e77d87a4ee9b7216f401',
  },
  v2PhysicalPacket: {
    file: 'calibration/region-lab/timing-r2-m3-measurement.v2.proposed.json',
    expected: '0e9ed1c8cfefca6472d92187bdb031d84cb81e94d74f1892182b7fe1333aef4c',
  },
  frozenHelperV2: {
    file: 'calibration/region-lab/native/timing-r2-win32-power-status-v2.exe',
    expected: '78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91',
  },
  frozenBrokerV5: {
    file: 'calibration/region-lab/native/timing-r2-win32-job-broker-v5.exe',
    expected: '4f472660be7d958311c9505dba64322efe50c424c6a35c58813ab9ea1599bf83',
  },
  runManifest: {
    file: `${RUN_DIR}/manifest.json`,
    expected: '1a5222885af046efe4b521af32ab54476343495c29193ab7290ea8ab6f5fc1ab',
  },
};
const preservation = {};
for (const [k, v] of Object.entries(pinnedIdentities)) {
  const actual = sha256File(v.file);
  if (actual !== v.expected) throw new Error(`IDENTITY_DRIFT_${k}: ${actual}`);
  preservation[k] = { file: v.file, sha256: actual, ok: true };
}
preservation.consumedLedger = {
  file: 'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json',
  sha256: sha256File('calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json'),
};
preservation.activatedV2Receipt = {
  file: 'calibration/region-lab/approval.timing-r2-m3-v2.json',
  sha256: sha256File('calibration/region-lab/approval.timing-r2-m3-v2.json'),
};

const manifest = readJson(`${RUN_DIR}/manifest.json`);
let manifestVerifiedCount = 0;
for (const [rel, expectedSha] of Object.entries(manifest.files)) {
  const actual = sha256File(`${RUN_DIR}/${rel}`);
  if (actual !== expectedSha) throw new Error(`RUN_FILE_DRIFT: ${rel}`);
  manifestVerifiedCount++;
}
preservation.runManifestFilesVerified = manifestVerifiedCount;

const summaries = readJson(`${RUN_DIR}/summaries.json`);
const candidatePeriods = [10.0, 15.0, 15.625, 16.0, 16.6667];

const cellAnalyses = [];
const allOutliersGt16_5 = [];
const globalWakeupLateness = [];
const globalCallbackToSend = [];
const globalSendLateness = [];
let globalRoots = 0;
let globalRearmedRoots = 0;
let globalTotalCallbacks = 0;
let globalEarlyCallbacks = 0;

for (const sum of summaries) {
  const cellId = sum.cell.cellId;
  const raw = readJson(`${RUN_DIR}/raw/${cellId}.json`);
  const mode = raw.mode;
  const rps = sum.cell.rps;
  const pos = sum.cell.position;
  const roots = raw.roots;

  const sendLatAll = [];
  const sendLatWarm = [];
  const sendLatObs = [];
  const wakeLatAll = [];
  const cbToSendAll = [];
  const sendLatRearm0 = [];
  const sendLatRearm1Plus = [];
  const earlyFireDeltas = [];
  const allCbEntries = [];
  const rootFinalEntries = [];
  const firstArmAt = [];
  const echoRtts = [];
  const echoRecvTimes = [];

  // Resource query intervals (converted to parent monotonic clock)
  const commonIntervals = raw.commonResources.map((s) => ({
    role: 'common',
    tick: s.plannedTickOffsetMs,
    start: s.sampleOrigin + s.sampleStartParentOrWorker - raw.parentTimeOrigin,
    end: s.sampleOrigin + s.sampleEndParentOrWorker - raw.parentTimeOrigin,
    recv: s.parentReceivedAt,
    dur: s.sampleEndParentOrWorker - s.sampleStartParentOrWorker,
    availMiB: s.availableMiB,
    rssMiB: s.parentProcessRssMiB,
  }));
  const parentIntervals = raw.parentResources.map((s) => ({
    role: 'parent',
    tick: s.plannedTickOffsetMs,
    start: s.sampleStartParentOrWorker,
    end: s.sampleEndParentOrWorker,
    recv: s.parentReceivedAt,
    dur: s.sampleEndParentOrWorker - s.sampleStartParentOrWorker,
    availMiB: s.availableMiB,
    rssMiB: s.parentProcessRssMiB,
  }));
  const allResRecv = [...commonIntervals.map((x) => x.recv), ...parentIntervals.map((x) => x.recv)];

  const rearmHist = {};
  const bins1ms = Array.from({ length: 18 }, () => 0); // 0..16, 17+

  for (const r of roots) {
    globalRoots++;
    const dispArms = r.arms.filter((a) => a.kind === 'dispatch');
    const dispCbs = r.callbacks.filter((c) => c.kind === 'dispatch');
    if (dispArms.length) firstArmAt.push(dispArms[0].armedAtParent);
    for (const cb of dispCbs) {
      globalTotalCallbacks++;
      allCbEntries.push(cb.entryParent);
      if (cb.entryParent < r.scheduledParent) {
        globalEarlyCallbacks++;
        earlyFireDeltas.push(r.scheduledParent - cb.entryParent);
      }
    }

    const wakeLat = r.finalDispatchCallbackParent - r.scheduledParent;
    const cbToSend = r.callbackToSendMs;
    const sendLat = r.sentParent - r.scheduledParent;

    sendLatAll.push(sendLat);
    wakeLatAll.push(wakeLat);
    cbToSendAll.push(cbToSend);
    globalSendLateness.push(sendLat);
    globalWakeupLateness.push(wakeLat);
    globalCallbackToSend.push(cbToSend);
    rootFinalEntries.push({
      id: r.id,
      t: r.finalDispatchCallbackParent,
      target: r.scheduledParent,
      offset: r.scheduledOffsetMs,
      sendLat,
      wakeLat,
      cbToSend,
      rearms: r.rearmCounts.dispatch,
      dispArms,
      dispCbs,
    });

    if (r.scheduledOffsetMs < 3000) sendLatWarm.push(sendLat);
    else sendLatObs.push(sendLat);

    const rc = r.rearmCounts.dispatch;
    rearmHist[rc] = (rearmHist[rc] || 0) + 1;
    if (rc === 0) sendLatRearm0.push(sendLat);
    else {
      globalRearmedRoots++;
      sendLatRearm1Plus.push(sendLat);
    }

    const b = Math.min(17, Math.max(0, Math.floor(sendLat)));
    bins1ms[b]++;

    if (r.echoReceivedParent !== null) {
      echoRtts.push(r.echoReceivedParent - r.sentParent);
      echoRecvTimes.push(r.echoReceivedParent);
    }
  }

  // Cluster final dispatch wakeups (gap < 0.5 ms => same wakeup burst)
  const sortedFinal = [...rootFinalEntries].sort((a, b) => a.t - b.t);
  const clusters = [];
  for (const item of sortedFinal) {
    if (!clusters.length || item.t - clusters[clusters.length - 1].lastT >= 0.5) {
      clusters.push({ firstT: item.t, lastT: item.t, items: [item] });
    } else {
      const c = clusters[clusters.length - 1];
      c.lastT = item.t;
      c.items.push(item);
    }
  }
  const clusterTimes = clusters.map((c) => c.firstT);
  const clusterSizes = clusters.map((c) => c.items.length);
  const interClusterGaps = [];
  let gapsNear15625Multiple = 0;
  const gapsIn10to20 = [];
  for (let i = 1; i < clusterTimes.length; i++) {
    const dt = clusterTimes[i] - clusterTimes[i - 1];
    interClusterGaps.push(dt);
    const nearestK = Math.max(1, Math.round(dt / 15.625));
    if (Math.abs(dt - nearestK * 15.625) <= 0.75) gapsNear15625Multiple++;
    if (dt >= 10 && dt <= 20) gapsIn10to20.push(dt);
  }

  // Rayleigh phase-lock test on cluster wakeup times across candidate periods + fine sweep [15.0, 16.5]
  const periodSpectrum = {};
  for (const p of candidatePeriods) {
    periodSpectrum[String(p)] = rayleighR(clusterTimes, p);
  }
  let bestGridPeriodMs = 0;
  let bestGridRayleighR = 0;
  for (let p = 15.0; p <= 16.5; p += 0.002) {
    const res = rayleighR(clusterTimes, p);
    if (res.R > bestGridRayleighR) {
      bestGridRayleighR = res.R;
      bestGridPeriodMs = Math.round(p * 10000) / 10000;
    }
  }
  const gapBins05 = {};
  for (const g of interClusterGaps) {
    const k = g < 35 ? (Math.floor(g * 2) / 2).toFixed(1) : '35+';
    gapBins05[k] = (gapBins05[k] || 0) + 1;
  }
  const topGapBins05 = Object.entries(gapBins05)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([binStartMs, count]) => ({ binStartMs, count }));
  const pctGapsIn15_5to16_5 = interClusterGaps.length
    ? r3((interClusterGaps.filter((g) => g >= 15.5 && g < 16.5).length / interClusterGaps.length) * 100)
    : 0;
  const gridPhase = rayleighR(clusterTimes, bestGridPeriodMs).meanPhaseMs;

  // Classify each cluster as ON-GRID (within 1.5 ms of 15.625 ms grid phase) vs OFF-GRID
  const onGridRootsLat = [];
  const offGridRootsLat = [];
  let onGridClusters = 0;
  let offGridClusters = 0;
  let offGridNearEchoRecv = 0;
  let offGridNearResRecv = 0;
  const sortedEchoRecv = [...echoRecvTimes].sort((a, b) => a - b);
  const sortedResRecv = [...allResRecv].sort((a, b) => a - b);

  const hasPrecedingEventWithin = (sortedArr, t, windowMs) => {
    // binary search for largest v <= t
    let lo = 0, hi = sortedArr.length - 1, idx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (sortedArr[mid] <= t) { idx = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return idx >= 0 && t - sortedArr[idx] <= windowMs;
  };

  for (const cl of clusters) {
    const dist = circularDistMs(cl.firstT, gridPhase, bestGridPeriodMs);
    const isOnGrid = dist <= 1.5;
    if (isOnGrid) {
      onGridClusters++;
      for (const it of cl.items) onGridRootsLat.push(it.sendLat);
    } else {
      offGridClusters++;
      for (const it of cl.items) offGridRootsLat.push(it.sendLat);
      if (hasPrecedingEventWithin(sortedEchoRecv, cl.firstT, 2.0)) offGridNearEchoRecv++;
      if (hasPrecedingEventWithin(sortedResRecv, cl.firstT, 2.0)) offGridNearResRecv++;
    }
  }

  // Compare sendLateness for roots whose scheduledParent overlaps a resource query window vs outside
  const duringResLat = [];
  const outsideResLat = [];
  const resWindows = [...commonIntervals, ...parentIntervals];
  for (const it of rootFinalEntries) {
    const inWin = resWindows.some((w) => it.target >= w.start && it.target <= w.end);
    if (inWin) duringResLat.push(it.sendLat);
    else outsideResLat.push(it.sendLat);
  }

  // Inspect outliers > 16.5 ms
  for (let ci = 0; ci < clusters.length; ci++) {
    const cl = clusters[ci];
    const prevGap = ci > 0 ? cl.firstT - clusters[ci - 1].firstT : null;
    for (const it of cl.items) {
      if (it.sendLat > 16.5) {
        const nearestRes = resWindows
          .map((w) => ({
            role: w.role,
            tick: w.tick,
            distStartMs: r3(it.target - w.start),
            inWindow: it.target >= w.start && it.target <= w.end,
            durMs: r3(w.dur),
          }))
          .sort((a, b) => Math.abs(a.distStartMs) - Math.abs(b.distStartMs))[0];
        allOutliersGt16_5.push({
          cellId,
          position: pos,
          mode,
          rps,
          rootId: it.id,
          window: it.offset < 3000 ? 'warmup' : 'observation',
          scheduledOffsetMs: r3(it.offset),
          sendLatenessMs: r3(it.sendLat),
          wakeupLatenessMs: r3(it.wakeLat),
          callbackToSendMs: r3(it.cbToSend),
          rearmCount: it.rearms,
          firstArmRequestedDelayMs: it.dispArms[0] ? r3(it.dispArms[0].requestedDelayMs) : null,
          rearmRequestedDelayMs: it.dispArms[1] ? r3(it.dispArms[1].requestedDelayMs) : null,
          prevClusterGapMs: prevGap !== null ? r3(prevGap) : null,
          phaseDistFromBestGridMs: r3(circularDistMs(cl.firstT, gridPhase, bestGridPeriodMs)),
          nearestResourceQuery: nearestRes || null,
        });
      }
    }
  }

  // Test fractional delay rounding hypothesis (rearm === 0)
  // For rearm===0, does overshoot correlate with requestedDelayMs - Math.floor(requestedDelayMs)?
  const fracLowLat = []; // frac < 0.25
  const fracHighLat = []; // frac > 0.75
  for (const it of rootFinalEntries) {
    if (it.rearms === 0 && it.dispArms[0]) {
      const req = it.dispArms[0].requestedDelayMs;
      const frac = req - Math.floor(req);
      if (frac < 0.25) fracLowLat.push(it.sendLat);
      else if (frac > 0.75) fracHighLat.push(it.sendLat);
    }
  }

  const armLoopSpanMs = firstArmAt.length ? Math.max(...firstArmAt) - Math.min(...firstArmAt) : 0;

  cellAnalyses.push({
    position: pos,
    cellId,
    mode,
    rps,
    rootsCount: roots.length,
    beginRoundTripMs: r3(raw.beginRoundTripMs),
    armLoopSpanMs: r3(armLoopSpanMs),
    elu: raw.eluDelta
      ? {
          activeMs: r3(raw.eluDelta.active),
          idleMs: r3(raw.eluDelta.idle),
          utilizationPct: r3(raw.eluDelta.utilization * 100),
        }
      : null,
    resources: {
      commonSamples: commonIntervals.length,
      parentSamples: parentIntervals.length,
      commonAvailMiBMin: r3(Math.min(...commonIntervals.map((x) => x.availMiB))),
      commonAvailMiBMax: r3(Math.max(...commonIntervals.map((x) => x.availMiB))),
      parentRssMiBMax: r3(Math.max(...commonIntervals.map((x) => x.rssMiB), ...(parentIntervals.length ? parentIntervals.map((x) => x.rssMiB) : [0]))),
      commonQueryDurMs: quantiles(commonIntervals.map((x) => x.dur)),
      parentQueryDurMs: parentIntervals.length ? quantiles(parentIntervals.map((x) => x.dur)) : null,
      workerHeapUsedMiBMax: raw.workerMemorySamples.length ? r3(Math.max(...raw.workerMemorySamples.map((x) => x.heapUsedMiB))) : null,
    },
    sendLateness: {
      full: quantiles(sendLatAll),
      warmup: quantiles(sendLatWarm),
      observation: quantiles(sendLatObs),
      bins1ms_0to16_then17plus: bins1ms,
      pctWithin15_625ms: r3((sendLatAll.filter((x) => x <= 15.625).length / sendLatAll.length) * 100),
      pctWithin16_0ms: r3((sendLatAll.filter((x) => x <= 16.0).length / sendLatAll.length) * 100),
      countGt16_5ms: sendLatAll.filter((x) => x > 16.5).length,
    },
    decomposition: {
      wakeupLatenessMs: quantiles(wakeLatAll),
      callbackToSendMs: quantiles(cbToSendAll),
      cbToSendGt0_1ms: cbToSendAll.filter((x) => x > 0.1).length,
      cbToSendGt0_5ms: cbToSendAll.filter((x) => x > 0.5).length,
      cbToSendGt1_0ms: cbToSendAll.filter((x) => x > 1.0).length,
    },
    rearms: {
      histogram: rearmHist,
      rearmedPct: r3(((roots.length - (rearmHist[0] || 0)) / roots.length) * 100),
      earlyFireDeltaMs: earlyFireDeltas.length ? quantiles(earlyFireDeltas) : null,
      sendLatWhenRearm0: quantiles(sendLatRearm0),
      sendLatWhenRearm1Plus: sendLatRearm1Plus.length ? quantiles(sendLatRearm1Plus) : null,
      fracDelayCheckRearm0: {
        fracLt025MeanMs: fracLowLat.length ? quantiles(fracLowLat).mean : null,
        fracGt075MeanMs: fracHighLat.length ? quantiles(fracHighLat).mean : null,
      },
    },
    wakeupQuantization: {
      clusterCount: clusters.length,
      clusterSizeStats: quantiles(clusterSizes),
      interClusterGapMs: quantiles(interClusterGaps),
      gapsIn10to20msStats: gapsIn10to20.length ? quantiles(gapsIn10to20) : null,
      pctGapsWithin0_75msOf15_625Multiple: interClusterGaps.length
        ? r3((gapsNear15625Multiple / interClusterGaps.length) * 100)
        : 0,
      rayleighPeriodSpectrum: periodSpectrum,
      bestGridPeriodMs,
      bestGridRayleighR,
      bestGridMeanPhaseMs: gridPhase,
      pctGapsIn15_5to16_5,
      topGapBins05,
      onGridClusters,
      offGridClusters,
      offGridClusterPct: r3((offGridClusters / clusters.length) * 100),
      offGridClustersPrecededByEchoRecvWithin2ms: offGridNearEchoRecv,
      offGridClustersPrecededByResRecvWithin2ms: offGridNearResRecv,
      onGridRootsSendLat: quantiles(onGridRootsLat),
      offGridRootsSendLat: offGridRootsLat.length ? quantiles(offGridRootsLat) : null,
    },
    resourceOverlapComparison: {
      duringResourceQueryWindow: quantiles(duringResLat),
      outsideResourceQueryWindow: quantiles(outsideResLat),
    },
    echoRttMs: echoRtts.length ? quantiles(echoRtts) : null,
  });
}

// Aggregate by mode and by RPS
const byMode = {};
const byRps = {};
for (const c of cellAnalyses) {
  (byMode[c.mode] ??= []).push(c);
  (byRps[String(c.rps)] ??= []).push(c);
}
const summarizeGroup = (cells) => ({
  cells: cells.map((c) => c.cellId),
  obsP50RangeMs: [Math.min(...cells.map((c) => c.sendLateness.observation.p50)), Math.max(...cells.map((c) => c.sendLateness.observation.p50))],
  obsP99RangeMs: [Math.min(...cells.map((c) => c.sendLateness.observation.p99)), Math.max(...cells.map((c) => c.sendLateness.observation.p99))],
  maxRangeMs: [Math.min(...cells.map((c) => c.sendLateness.full.max)), Math.max(...cells.map((c) => c.sendLateness.full.max))],
  rayleighR_15_625_Range: [
    Math.min(...cells.map((c) => c.wakeupQuantization.rayleighPeriodSpectrum['15.625'].R)),
    Math.max(...cells.map((c) => c.wakeupQuantization.rayleighPeriodSpectrum['15.625'].R)),
  ],
  offGridClusterPctRange: [
    Math.min(...cells.map((c) => c.wakeupQuantization.offGridClusterPct)),
    Math.max(...cells.map((c) => c.wakeupQuantization.offGridClusterPct)),
  ],
  rearmedPctRange: [
    Math.min(...cells.map((c) => c.rearms.rearmedPct)),
    Math.max(...cells.map((c) => c.rearms.rearmedPct)),
  ],
  eluPctRange: [
    Math.min(...cells.map((c) => c.elu?.utilizationPct ?? 0)),
    Math.max(...cells.map((c) => c.elu?.utilizationPct ?? 0)),
  ],
});

const output = {
  format: 'stressforge-m3-v2-timing-diagnosis-analysis-v1',
  generatedAtUtc: new Date().toISOString(),
  runId: 'timing-r2-m3-20261203-cleanup2-screen1',
  nativeExecuted: false,
  sourceChanges: false,
  preservation,
  globalSummary: {
    totalCells: cellAnalyses.length,
    totalRoots: globalRoots,
    totalCallbacks: globalTotalCallbacks,
    totalEarlyCallbacks: globalEarlyCallbacks,
    totalRearmedRoots: globalRearmedRoots,
    rearmedRootPct: r3((globalRearmedRoots / globalRoots) * 100),
    sendLatenessAllRoots: quantiles(globalSendLateness),
    wakeupLatenessAllRoots: quantiles(globalWakeupLateness),
    callbackToSendAllRoots: quantiles(globalCallbackToSend),
    outliersGt16_5msCount: allOutliersGt16_5.length,
  },
  byMode: Object.fromEntries(Object.entries(byMode).map(([k, v]) => [k, summarizeGroup(v)])),
  byRps: Object.fromEntries(Object.entries(byRps).map(([k, v]) => [k, summarizeGroup(v)])),
  outliersGt16_5ms: allOutliersGt16_5.sort((a, b) => b.sendLatenessMs - a.sendLatenessMs),
  cells: cellAnalyses,
};

fs.mkdirSync(path.dirname(path.resolve(ROOT, OUT_FILE)), { recursive: true });
fs.writeFileSync(path.resolve(ROOT, OUT_FILE), JSON.stringify(output, null, 2) + '\n');
console.log(
  JSON.stringify(
    {
      ok: true,
      outFile: OUT_FILE,
      outSha256: sha256File(OUT_FILE),
      manifestFilesVerified: manifestVerifiedCount,
      globalSummary: output.globalSummary,
      byMode: output.byMode,
      byRps: output.byRps,
      top10Outliers: output.outliersGt16_5ms.slice(0, 10),
      cellQuickTable: cellAnalyses.map((c) => ({
        cell: `${c.mode}-${c.rps}`,
        pos: c.position,
        eluPct: c.elu?.utilizationPct,
        obsP50: c.sendLateness.observation.p50,
        obsP99: c.sendLateness.observation.p99,
        max: c.sendLateness.full.max,
        cbMax: c.decomposition.callbackToSendMs.max,
        rearmPct: c.rearms.rearmedPct,
        clusters: c.wakeupQuantization.clusterCount,
        R_15_625: c.wakeupQuantization.rayleighPeriodSpectrum['15.625'].R,
        R_15_0: c.wakeupQuantization.rayleighPeriodSpectrum['15'].R,
        R_16_0: c.wakeupQuantization.rayleighPeriodSpectrum['16'].R,
        gapMed10to20: c.wakeupQuantization.gapsIn10to20msStats?.p50,
        pctMult15625: c.wakeupQuantization.pctGapsWithin0_75msOf15_625Multiple,
        offGridPct: c.wakeupQuantization.offGridClusterPct,
        offGridEcho: c.wakeupQuantization.offGridClustersPrecededByEchoRecvWithin2ms,
        offGridRes: c.wakeupQuantization.offGridClustersPrecededByResRecvWithin2ms,
        onGridP50: c.wakeupQuantization.onGridRootsSendLat.p50,
        offGridP50: c.wakeupQuantization.offGridRootsSendLat?.p50 ?? null,
      })),
    },
    null,
    2,
  ),
);
