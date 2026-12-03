import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { summarizeStageBSamplesR2, evaluateStageBMarginR2 } from '../../../../calibration/region-lab/lib/timing-r2-stage-b-v8-runner.mjs';

const ROOT = path.resolve(process.cwd());
const sha256File = (rel) => createHash('sha256').update(fs.readFileSync(path.resolve(ROOT, rel))).digest('hex');

const runDirRel = 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v8-run-20261203';
const outRel = 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v8-review-20261203/verified-result.json';

function parsePeHeader(rel) {
  const buf = fs.readFileSync(path.resolve(ROOT, rel));
  if (buf.readUInt16LE(0) !== 0x5a4d) throw new Error('NOT_MZ: ' + rel);
  const peOffset = buf.readUInt32LE(0x3c);
  if (buf.readUInt32LE(peOffset) !== 0x00004550) throw new Error('NOT_PE: ' + rel);
  const machine = buf.readUInt16LE(peOffset + 4);
  const optHeaderOffset = peOffset + 24;
  const optMagic = buf.readUInt16LE(optHeaderOffset);
  const subsystem = buf.readUInt16LE(optHeaderOffset + 68);
  const subsystemName =
    subsystem === 2 ? 'IMAGE_SUBSYSTEM_WINDOWS_GUI' : subsystem === 3 ? 'IMAGE_SUBSYSTEM_WINDOWS_CUI' : `OTHER_${subsystem}`;
  return {
    file: rel,
    bytes: buf.length,
    sha256: createHash('sha256').update(buf).digest('hex'),
    machineHex: '0x' + machine.toString(16),
    isX64: machine === 0x8664,
    optMagicHex: '0x' + optMagic.toString(16),
    subsystem,
    subsystemName,
  };
}

// 1. Inventory all files in runDirRel
const runFiles = fs
  .readdirSync(path.resolve(ROOT, runDirRel))
  .sort()
  .map((name) => {
    const rel = `${runDirRel}/${name}`;
    const stat = fs.statSync(path.resolve(ROOT, rel));
    return { name, file: rel, bytes: stat.size, sha256: sha256File(rel) };
  });

const summary = JSON.parse(fs.readFileSync(path.resolve(ROOT, `${runDirRel}/stage-b-validation-summary.json`), 'utf8'));
const helperProv = JSON.parse(fs.readFileSync(path.resolve(ROOT, `${runDirRel}/helper-v2-build-provenance.json`), 'utf8'));
const brokerProv = JSON.parse(fs.readFileSync(path.resolve(ROOT, `${runDirRel}/broker-v5-build-provenance.json`), 'utf8'));
const verifyDiag = JSON.parse(fs.readFileSync(path.resolve(ROOT, `${runDirRel}/broker-v5-verify-diagnostics.json`), 'utf8'));
const v8Packet = JSON.parse(fs.readFileSync(path.resolve(ROOT, 'calibration/region-lab/timing-feasibility-r2-stage-b-v8.proposed.json'), 'utf8'));
const lp1Packet = JSON.parse(fs.readFileSync(path.resolve(ROOT, 'calibration/region-lab/lp1-native-observation-1.proposed.json'), 'utf8'));
const lp1Manifest = JSON.parse(fs.readFileSync(path.resolve(ROOT, 'docs/audit/region-lab-calibration-2026-11-28/lp1-native-observation-1/manifest.json'), 'utf8'));

// 2. Verify PE headers and binary hashes
const helperPe = parsePeHeader('calibration/region-lab/native/timing-r2-win32-power-status-v2.exe');
const brokerPe = parsePeHeader('calibration/region-lab/native/timing-r2-win32-job-broker-v5.exe');

if (!helperPe.isX64 || helperPe.subsystem !== 2) throw new Error('HELPER_V2_PE_INVALID: ' + JSON.stringify(helperPe));
if (!brokerPe.isX64 || brokerPe.subsystem !== 3) throw new Error('BROKER_V5_PE_INVALID: ' + JSON.stringify(brokerPe));

if (helperPe.sha256 !== helperProv.frozenBinary.sha256 || helperPe.sha256 !== summary.buildResult.helperBinarySha256) {
  throw new Error('HELPER_V2_SHA_MISMATCH');
}
if (brokerPe.sha256 !== brokerProv.frozenBinary.sha256 || brokerPe.sha256 !== summary.buildResult.brokerV5BinarySha256) {
  throw new Error('BROKER_V5_SHA_MISMATCH');
}
if (
  helperProv.buildPassed !== true ||
  helperProv.buildOutput.exitCode !== 0 ||
  helperProv.buildOutput.stdout !== '' ||
  helperProv.buildOutput.stderr !== '' ||
  !helperProv.commandArgs.includes('/target:winexe')
) {
  throw new Error('HELPER_V2_PROVENANCE_INVALID');
}
if (
  brokerProv.buildPassed !== true ||
  brokerProv.buildOutput.exitCode !== 0 ||
  brokerProv.buildOutput.stdout !== '' ||
  brokerProv.buildOutput.stderr !== '' ||
  !brokerProv.commandArgs.includes('/target:exe')
) {
  throw new Error('BROKER_V5_PROVENANCE_INVALID');
}

// 3. Recompute Phase 1 stats independently from raw samples
const p1Samples = summary.phase1.samples;
if (!Array.isArray(p1Samples) || p1Samples.length !== 30) throw new Error('PHASE1_SAMPLE_COUNT_INVALID');
const p1Valid = p1Samples.filter((s) => s.valid === true && s.cleanupComplete === true && s.acPower === true && s.monotonicSubPhases === true);
if (p1Valid.length !== 30) throw new Error('PHASE1_NOT_ALL_VALID: ' + p1Valid.length);
const p1WarmRecomputed = summarizeStageBSamplesR2(p1Samples.slice(1).map((s) => s.completeLifecycleMs));
const p1AllRecomputed = summarizeStageBSamplesR2(p1Samples.map((s) => s.completeLifecycleMs));
if (
  p1WarmRecomputed.maxMs !== summary.phase1.sessionSubsequentWarmStats.maxMs ||
  p1WarmRecomputed.p95NearestRankMs !== summary.phase1.sessionSubsequentWarmStats.p95NearestRankMs ||
  p1WarmRecomputed.p50NearestRankMs !== summary.phase1.sessionSubsequentWarmStats.p50NearestRankMs
) {
  throw new Error('PHASE1_STATS_RECOMPUTE_MISMATCH');
}
const p1Rams = p1Samples.map((s) => s.availableMiB);
const p1MinRam = Math.min(...p1Rams);
const p1MaxRam = Math.max(...p1Rams);
if (p1MinRam < 1536 || p1Samples[0].availableMiB < 2048) throw new Error('PHASE1_RAM_GATE_BREACH');

// 4. Recompute Phase 2 stats independently from raw samples
const p2Samples = summary.phase2.samples;
if (!Array.isArray(p2Samples) || p2Samples.length !== 30) throw new Error('PHASE2_SAMPLE_COUNT_INVALID');
const p2Valid = p2Samples.filter((s) => s.valid === true && s.cleanupComplete === true && s.acPower === true && s.monotonicSubPhases === true);
if (p2Valid.length !== 30) throw new Error('PHASE2_NOT_ALL_VALID: ' + p2Valid.length);
const p2Recomputed = summarizeStageBSamplesR2(p2Samples.map((s) => s.completeLifecycleMs));
const p2Rams = p2Samples.map((s) => s.availableMiB);
const p2MinRam = Math.min(...p2Rams);
const p2MaxRam = Math.max(...p2Rams);
if (p2MinRam < 1536) throw new Error('PHASE2_RAM_GATE_BREACH');
const p2Samplers = {};
for (const s of p2Samples) {
  const k = s.samplerId || 'unknown';
  p2Samplers[k] = (p2Samplers[k] || 0) + 1;
}

// 5. Recompute Phase 3 counts and check outcomes
const p3 = summary.phase3;
if (p3.executedCount !== 10 || p3.passedCount !== 10 || p3.unresolvedContainers !== 0 || p3.operationalAbort !== false) {
  throw new Error('PHASE3_NOT_ALL_PASSED');
}
const p3LaunchesSum = p3.results.reduce((acc, r) => acc + r.actualChildLaunches, 0);
const p3RejectsSum = p3.results.reduce((acc, r) => acc + r.actualPreLaunchRejectedRpcs, 0);
const p3UnresolvedSum = p3.results.reduce((acc, r) => acc + r.unresolvedContainers, 0);
if (p3LaunchesSum !== 13 || p3RejectsSum !== 6 || p3UnresolvedSum !== 0) {
  throw new Error('PHASE3_COUNT_RECOMPUTE_MISMATCH');
}
if (!p3.results.every((r) => r.passed === true && r.cleanupComplete === true && r.unresolvedContainers === 0)) {
  throw new Error('PHASE3_RESULT_INVARIANT_FAILED');
}

// 6. Independently re-evaluate decision via evaluateStageBMarginR2
const reevaluatedDecision = evaluateStageBMarginR2({
  phase1: summary.phase1,
  phase2: summary.phase2,
  phase3: summary.phase3,
  criteria: v8Packet.decisionAndStoppingRules.numericalSufficientMarginCriterion,
});
if (reevaluatedDecision.passed !== true || reevaluatedDecision.classification !== summary.decision.classification) {
  throw new Error('DECISION_REEVALUATION_MISMATCH');
}

// 7. Verify broker-v5-verify-diagnostics.json
if (verifyDiag.count !== 0 || !Array.isArray(verifyDiag.entries) || verifyDiag.entries.length !== 0) {
  throw new Error('VERIFY_DIAGNOSTICS_NONEMPTY');
}

// 8. Verify preserved 40-file V8 source closure, 49-file frozen LP1/V7 sources, 4 prior binaries, 5 LP1 files, receipts, absent R2 ledger
const v8Pins = v8Packet.pinnedStageBExecutableHarness.stageBSourceClosurePins;
let v8PinCount = 0;
for (const [rel, expectedSha] of Object.entries(v8Pins)) {
  if (sha256File(rel) !== expectedSha) throw new Error('V8_SOURCE_DRIFT: ' + rel);
  v8PinCount++;
}
const lp1Pins = lp1Packet.sourcePins;
let lp1PinCount = 0;
for (const [rel, expectedSha] of Object.entries(lp1Pins)) {
  if (sha256File(rel) !== expectedSha) throw new Error('LP1_SOURCE_DRIFT: ' + rel);
  lp1PinCount++;
}
const priorBinaries = v8Packet.parentsAndAcceptedStageAProvenance.preservedPriorFrozenBinaries;
const priorBinaryHashes = {};
for (const [k, ref] of Object.entries(priorBinaries)) {
  const actual = sha256File(ref.file);
  if (actual !== ref.sha256) throw new Error('PRIOR_BINARY_DRIFT: ' + ref.file);
  priorBinaryHashes[k] = actual;
}
let lp1EvidenceFilesVerified = 0;
for (const [fileName, meta] of Object.entries(lp1Manifest.files)) {
  const rel = `docs/audit/region-lab-calibration-2026-11-28/lp1-native-observation-1/${fileName}`;
  if (sha256File(rel) !== meta.sha256) throw new Error('LP1_EVIDENCE_DRIFT: ' + rel);
  lp1EvidenceFilesVerified++;
}
const v7ReceiptRef = v8Packet.parentsAndAcceptedStageAProvenance.preservedLiveV7Receipt;
const v7ReceiptSha = sha256File(v7ReceiptRef.file);
if (v7ReceiptSha !== v7ReceiptRef.sha256) {
  throw new Error('V7_RECEIPT_DRIFT');
}
const r2LedgerExists = fs.existsSync(path.resolve(ROOT, 'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json'));
if (r2LedgerExists) throw new Error('R2_LEDGER_MUST_BE_ABSENT');

const round2 = (n) => Math.round(n * 100) / 100;

const report = {
  format: 'stressforge-stage-b-v8-native-result-verification-v1',
  verifiedAtUtc: new Date().toISOString(),
  milestone: 'S8-M2',
  independentEvidenceReviewRequiredBeforeClosingM2: true,
  stageCAuthorized: summary.stageCAuthorized,
  stage8Complete: summary.stage8Complete,
  classification: summary.decision.classification,
  passed: summary.decision.passed,
  nativeValidationElapsedMs: round2(summary.nativeValidationElapsedMs),
  totalBudgetMs: summary.totalBudgetMs,
  totalWatchdogExceeded: summary.totalWatchdogExceeded,
  unexpectedPhaseError: summary.unexpectedPhaseError,
  r2LedgerAbsentVerified: !r2LedgerExists && summary.r2LedgerAbsentVerified === true,
  runArtifacts: runFiles,
  newlyFrozenV8Binaries: {
    helperV2: helperPe,
    brokerV5: brokerPe,
  },
  phase1Verified: {
    completedCount: summary.phase1.completedCount,
    validCount: p1Valid.length,
    overlaps: summary.phase1.overlaps,
    operationalFailures: summary.phase1.operationalFailures,
    unresolvedContainers: summary.phase1.unresolvedContainers,
    brokerExitCode: summary.phase1.brokerShutdown.exitCode,
    brokerAllVerifiedEmpty: summary.phase1.brokerShutdown.reply.allVerifiedEmpty,
    firstSample0Ms: round2(p1Samples[0].completeLifecycleMs),
    warmMinMs: round2(p1WarmRecomputed.minMs),
    warmP50Ms: round2(p1WarmRecomputed.p50NearestRankMs),
    warmP90Ms: round2(p1WarmRecomputed.p90NearestRankMs),
    warmP95Ms: round2(p1WarmRecomputed.p95NearestRankMs),
    warmMaxMs: round2(p1WarmRecomputed.maxMs),
    ramMinMiB: round2(p1MinRam),
    ramMaxMiB: round2(p1MaxRam),
    acOnlineCount: p1Samples.filter((s) => s.acPower === true).length,
  },
  phase2Verified: {
    completedCount: summary.phase2.completedCount,
    validCount: p2Valid.length,
    overlaps: summary.phase2.overlaps,
    operationalFailures: summary.phase2.operationalFailures,
    unresolvedContainers: summary.phase2.unresolvedContainers,
    samplerCounts: p2Samplers,
    minMs: round2(p2Recomputed.minMs),
    p50Ms: round2(p2Recomputed.p50NearestRankMs),
    p90Ms: round2(p2Recomputed.p90NearestRankMs),
    p95Ms: round2(p2Recomputed.p95NearestRankMs),
    maxMs: round2(p2Recomputed.maxMs),
    ramMinMiB: round2(p2MinRam),
    ramMaxMiB: round2(p2MaxRam),
    acOnlineCount: p2Samples.filter((s) => s.acPower === true).length,
  },
  phase3Verified: {
    executedCount: p3.executedCount,
    passedCount: p3.passedCount,
    totalActualChildLaunches: p3LaunchesSum,
    totalActualPreLaunchRejectedRpcs: p3RejectsSum,
    unresolvedContainers: p3UnresolvedSum,
    checks: p3.results.map((r) => ({
      order: r.order,
      id: r.id,
      passed: r.passed,
      observedReason: r.observedReason,
      actualChildLaunches: r.actualChildLaunches,
      actualPreLaunchRejectedRpcs: r.actualPreLaunchRejectedRpcs,
      unresolvedContainers: r.unresolvedContainers,
    })),
  },
  marginChecks: {
    phase1FirstSample0: { actualMs: round2(summary.decision.checks.phase1SessionFirstSample0.actualMs), limitMs: 600, headroomFactor: round2(600 / summary.decision.checks.phase1SessionFirstSample0.actualMs), passed: true },
    phase1WarmP95: { actualMs: round2(summary.decision.checks.phase1SessionSubsequentWarmP95.actualMs), limitMs: 250, headroomFactor: round2(250 / summary.decision.checks.phase1SessionSubsequentWarmP95.actualMs), passed: true },
    phase1WarmMax: { actualMs: round2(summary.decision.checks.phase1SessionSubsequentWarmMax.actualMs), limitMs: 400, headroomFactor: round2(400 / summary.decision.checks.phase1SessionSubsequentWarmMax.actualMs), passed: true },
    phase2DualSamplerMax: { actualMs: round2(summary.decision.checks.phase2DualSamplerMax.actualMs), limitMs: 500, headroomFactor: round2(500 / summary.decision.checks.phase2DualSamplerMax.actualMs), passed: true },
  },
  verifyDiagnostics: {
    count: verifyDiag.count,
    failedInitialVerifiesObserved: 0,
  },
  preservationVerified: {
    v8SourceClosurePinsVerified: v8PinCount,
    lp1V7FrozenSourcePinsVerified: lp1PinCount,
    priorFrozenBinariesVerified: Object.keys(priorBinaryHashes).length,
    priorBinaryHashes,
    lp1EvidenceTotalFilesIncludingManifest: lp1EvidenceFilesVerified + 1,
    preservedV7ReceiptSha256: v7ReceiptSha,
    activatedV8ReceiptSha256: sha256File('calibration/region-lab/approval.timing-feasibility-r2-stage-b-v8.json'),
  },
};

fs.mkdirSync(path.dirname(path.resolve(ROOT, outRel)), { recursive: true });
fs.writeFileSync(path.resolve(ROOT, outRel), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(
  JSON.stringify(
    {
      ok: true,
      auditFile: outRel,
      auditSha256: sha256File(outRel),
      classification: report.classification,
      elapsedMs: report.nativeValidationElapsedMs,
      runArtifactCount: runFiles.length,
      runArtifactNames: runFiles.map((f) => `${f.name} (${f.bytes}B)`),
      helperPe: { subsystem: helperPe.subsystemName, isX64: helperPe.isX64, sha256: helperPe.sha256 },
      brokerPe: { subsystem: brokerPe.subsystemName, isX64: brokerPe.isX64, sha256: brokerPe.sha256 },
      phase1Verified: report.phase1Verified,
      phase2Verified: report.phase2Verified,
      marginChecks: report.marginChecks,
      phase3Passed: `${report.phase3Verified.passedCount}/${report.phase3Verified.executedCount} (${report.phase3Verified.totalActualChildLaunches} launches, ${report.phase3Verified.totalActualPreLaunchRejectedRpcs} pre-launch rejects, 0 unresolved)`,
      verifyDiagnosticsCount: report.verifyDiagnostics.count,
      preservation: {
        v8Pins: v8PinCount,
        lp1Pins: lp1PinCount,
        priorBinaries: Object.keys(priorBinaryHashes).length,
        lp1Files: lp1EvidenceFilesVerified + 1,
        r2LedgerAbsent: report.r2LedgerAbsentVerified,
      },
    },
    null,
    2,
  ),
);
