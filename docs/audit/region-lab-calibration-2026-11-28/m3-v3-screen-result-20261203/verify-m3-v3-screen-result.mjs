/**
 * Strictly read-only forensic verifier for completed M3 V3 physical timing screen
 * timing-r2-m3-20261203-v3-pacer-screen1.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashR2 } from '../../../../calibration/region-lab/lib/timing-r2-core.mjs';
import {
  ROOT,
  M3_V3_NAMESPACE,
  FROZEN_M3_BINARIES,
  M3_PROVENANCE,
  PRESERVED_V2_ARTIFACTS,
  V8_PACKET,
  V8_PACKET_SHA,
} from '../../../../calibration/region-lab/lib/timing-r2-m3-binding-v3.mjs';
import { verifyM3SavedRunV3 } from '../../../../calibration/region-lab/lib/timing-r2-m3-verifier-v3.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUN_ID = 'timing-r2-m3-20261203-v3-pacer-screen1';
const RUN_DIR = path.join(ROOT, M3_V3_NAMESPACE.output, RUN_ID);
const fileHash = (p) => hashR2(fs.readFileSync(p));
const r3 = (x) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 1000) / 1000 : null);

// 1. Official offline verifier
const officialVerify = verifyM3SavedRunV3(RUN_DIR);

// 2. Read saved artifacts
const manifest = JSON.parse(fs.readFileSync(path.join(RUN_DIR, 'manifest.json'), 'utf8'));
const report = JSON.parse(fs.readFileSync(path.join(RUN_DIR, 'report.json'), 'utf8'));
const summaries = JSON.parse(fs.readFileSync(path.join(RUN_DIR, 'summaries.json'), 'utf8'));
const pacerProv = JSON.parse(fs.readFileSync(path.join(RUN_DIR, 'pacer-v1-build-provenance.json'), 'utf8'));
const v3LedgerPath = path.join(ROOT, M3_V3_NAMESPACE.output, M3_V3_NAMESPACE.ledger);
const v3Ledger = JSON.parse(fs.readFileSync(v3LedgerPath, 'utf8'));

// 3. Per-cell summary & invariant audit
const cells = summaries.map((s) => {
  const raw = JSON.parse(fs.readFileSync(path.join(RUN_DIR, 'raw', s.cell.cellId + '.json'), 'utf8'));
  const p = raw.highResPacer;
  const allRes = [...raw.commonResources, ...raw.parentResources];
  const minRamMiB = Math.min(...allRes.map((x) => x.availableMiB));
  const allAcOnline = allRes.every((x) => x.acPower === true && x.valid === true);
  const totalDispatchRearms = raw.roots.reduce((a, r) => a + (r.rearmCounts?.dispatch ?? 0), 0);
  return {
    position: s.cell.position,
    cellId: s.cell.cellId,
    mode: s.cell.mode,
    rps: s.cell.rps,
    operationalValid: s.operationalValid,
    timingPass: s.timingPass,
    cleanupProofV2Valid: s.cleanupProofV2?.valid === true,
    cleanupProofV3Valid: s.cleanupProofV3?.valid === true,
    obsCount: s.dispatch.observation.count,
    obsMinMs: r3(s.dispatch.observation.min),
    obsP50Ms: r3(s.dispatch.observation.p50),
    obsP95Ms: r3(s.dispatch.observation.p95),
    obsP99Ms: r3(s.dispatch.observation.p99),
    obsMaxMs: r3(s.dispatch.observation.max),
    fullCount: s.dispatch.full.count,
    fullP99Ms: r3(s.dispatch.full.p99),
    fullMaxMs: r3(s.dispatch.full.max),
    totalDispatchRearms,
    eluPct: r3((raw.eluDelta?.utilization ?? 0) * 100),
    minRamMiB: r3(minRamMiB),
    allAcOnline,
    cleanupDurationMs: r3(raw.cleanup.durationMs),
    brokerExitCode: raw.broker?.shutdown?.exitCode ?? null,
    pacerExitCode: p.exitCode,
    pacerGlobalTimerResUnchanged: p.globalTimerResUnchanged,
    pacerBeforeCurRes100ns: p.beforeCurRes100ns,
    pacerAfterCurRes100ns: p.afterCurRes100ns,
    pacerPingRttMs: p.pingRttMs,
    pacerArmedCount: p.armedCount,
    pacerFiredCount: p.firedCount,
    pacerHelperActiveRemaining: p.helperActiveRemaining,
  };
});

// 4. Preserved frozen pins
const preservedTargets = {
  ...FROZEN_M3_BINARIES,
  ...M3_PROVENANCE,
  ...PRESERVED_V2_ARTIFACTS,
  [V8_PACKET]: V8_PACKET_SHA,
};
const preserved = Object.fromEntries(
  Object.entries(preservedTargets).map(([rel, expected]) => {
    const actual = fileHash(path.join(ROOT, rel));
    return [rel, { expected, actual, intact: actual === expected }];
  }),
);

const audit = {
  format: 'stressforge-m3-v3-screen-result-audit-v1',
  verifiedAtUtc: new Date().toISOString(),
  runId: RUN_ID,
  attemptConsumed: true,
  nativeExecuted: false,
  stage8Complete: false,
  officialVerify,
  manifestSha256: fileHash(path.join(RUN_DIR, 'manifest.json')),
  v3LedgerSha256: fileHash(v3LedgerPath),
  v3Ledger,
  pacerBuildProvenance: {
    sha256: fileHash(path.join(RUN_DIR, 'pacer-v1-build-provenance.json')),
    binaryFile: pacerProv.binaryFile,
    binarySha256: pacerProv.binarySha256,
    binaryBytes: pacerProv.binaryBytes,
    peMachine: pacerProv.peMachine,
    peSubsystem: pacerProv.peSubsystem,
    exitCode: pacerProv.exitCode,
    noGlobalTimerMutation: pacerProv.noGlobalTimerMutation,
  },
  preflight: {
    valid: report.preflight?.valid === true,
    acPower: report.preflight?.acPower === true,
    availableMiB: r3(report.preflight?.availableMiB),
    logicalCpus: report.preflight?.logicalCpus,
    cleanupComplete: report.preflight?.cleanupComplete === true,
    brokerExitCode: report.preflight?.broker?.shutdown?.exitCode ?? null,
  },
  aggregate: {
    classification: report.classification,
    totalCells: cells.length,
    operationalValidCells: cells.filter((c) => c.operationalValid).length,
    timingPassCells: cells.filter((c) => c.timingPass).length,
    obsP99RangeMs: [Math.min(...cells.map((c) => c.obsP99Ms)), Math.max(...cells.map((c) => c.obsP99Ms))],
    fullMaxRangeMs: [Math.min(...cells.map((c) => c.fullMaxMs)), Math.max(...cells.map((c) => c.fullMaxMs))],
    totalDispatchRearmsAcrossAllCells: cells.reduce((a, c) => a + c.totalDispatchRearms, 0),
    minRamMiBAcrossAllCells: Math.min(...cells.map((c) => c.minRamMiB)),
    maxCleanupDurationMs: Math.max(...cells.map((c) => c.cleanupDurationMs)),
    allGlobalTimerResUnchanged: cells.every((c) => c.pacerGlobalTimerResUnchanged === true && c.pacerBeforeCurRes100ns === 156250 && c.pacerAfterCurRes100ns === 156250),
    allPacerExitZero: cells.every((c) => c.pacerExitCode === 0 && c.pacerHelperActiveRemaining === 0),
    allBrokerExitZero: cells.every((c) => c.brokerExitCode === 0),
  },
  cells,
  preservedPins: {
    total: Object.keys(preserved).length,
    allIntact: Object.values(preserved).every((x) => x.intact),
    files: preserved,
  },
};

const outPath = path.join(HERE, 'verified-result.json');
fs.writeFileSync(outPath, JSON.stringify(audit, null, 2) + '\n');
console.log(
  JSON.stringify(
    {
      ok: officialVerify.verified && audit.preservedPins.allIntact && audit.aggregate.timingPassCells === 9,
      auditSha: fileHash(outPath),
      manifestSha: audit.manifestSha256,
      pacerBinarySha: pacerProv.binarySha256,
      aggregate: audit.aggregate,
      preservedIntact: `${Object.values(preserved).filter((x) => x.intact).length}/${Object.keys(preserved).length}`,
    },
    null,
    2,
  ),
);
