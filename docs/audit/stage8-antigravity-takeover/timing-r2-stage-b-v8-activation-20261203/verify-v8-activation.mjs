import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { verifyStageBV8PackageAndSourcesR2 } from '../../../../calibration/region-lab/timing-feasibility-r2-stage-b-v8.mjs';

const ROOT = path.resolve(process.cwd());
const sha256File = (rel) => createHash('sha256').update(fs.readFileSync(path.resolve(ROOT, rel))).digest('hex');

const receiptRel = 'calibration/region-lab/approval.timing-feasibility-r2-stage-b-v8.json';
const packetRel = 'calibration/region-lab/timing-feasibility-r2-stage-b-v8.proposed.json';
const ownerAuthRel = 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v8-activation-20261203/owner-authorization-20261203.json';
const reviewDecisionRel = 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v8-20261203/independent-v8-review-decision.json';
const lp1PacketRel = 'calibration/region-lab/lp1-native-observation-1.proposed.json';
const lp1ManifestRel = 'docs/audit/region-lab-calibration-2026-11-28/lp1-native-observation-1/manifest.json';
const outRel = 'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v8-activation-20261203/activation-verification.json';

const receipt = JSON.parse(fs.readFileSync(path.resolve(ROOT, receiptRel), 'utf8'));
const packet = JSON.parse(fs.readFileSync(path.resolve(ROOT, packetRel), 'utf8'));
const lp1Packet = JSON.parse(fs.readFileSync(path.resolve(ROOT, lp1PacketRel), 'utf8'));
const lp1Manifest = JSON.parse(fs.readFileSync(path.resolve(ROOT, lp1ManifestRel), 'utf8'));

// 1. Direct non-native verification WITH activated receipt required
const directVerify = verifyStageBV8PackageAndSourcesR2({
  receipt,
  requireReceipt: true,
  packetPath: packetRel,
  root: ROOT,
});
if (directVerify.verified !== true || directVerify.nativeExecuted !== false) {
  throw new Error('DIRECT_VERIFY_FAILED: ' + JSON.stringify(directVerify));
}

// 2. Negative in-memory receipt fail-closed mutation checks (non-native, zero disk mutation)
const negativeMutations = [
  { name: 'wrong_packet_sha', mutate: (r) => ({ ...r, stageBPacketSha256: '0'.repeat(64) }), expectedError: 'TIMING_R2_STAGE_B_V8_PACKET_RECEIPT_MISMATCH' },
  { name: 'two_attempts', mutate: (r) => ({ ...r, attemptsAuthorized: 2 }), expectedError: 'TIMING_R2_STAGE_B_V8_PACKET_RECEIPT_MISMATCH' },
  { name: 'automatic_retry_true', mutate: (r) => ({ ...r, automaticRetry: true }), expectedError: 'TIMING_R2_STAGE_B_V8_PACKET_RECEIPT_MISMATCH' },
  { name: 'stage_c_enabled', mutate: (r) => ({ ...r, stageCPhysicalMeasurementAuthorized: true }), expectedError: 'TIMING_R2_STAGE_B_V8_PACKET_RECEIPT_MISMATCH' },
  { name: 'stage_b_disabled', mutate: (r) => ({ ...r, stageBCompilationAndNativeAuthorized: false }), expectedError: 'TIMING_R2_STAGE_B_NOT_AUTHORIZED' },
  { name: 'wrong_proposal_sha', mutate: (r) => ({ ...r, proposalSha256: 'f'.repeat(64) }), expectedError: 'TIMING_R2_ENGINEERING_APPROVAL' },
  { name: 'wrong_format', mutate: (r) => ({ ...r, stageBV8Format: 'wrong' }), expectedError: 'TIMING_R2_STAGE_B_V8_PACKET_RECEIPT_MISMATCH' },
];
const negativeMutationResults = [];
for (const m of negativeMutations) {
  let caught = null;
  try {
    verifyStageBV8PackageAndSourcesR2({
      receipt: m.mutate(receipt),
      requireReceipt: true,
      packetPath: packetRel,
      root: ROOT,
    });
  } catch (err) {
    caught = err?.message || String(err);
  }
  if (caught !== m.expectedError) {
    throw new Error(`NEGATIVE_MUTATION_FAILED(${m.name}): expected ${m.expectedError}, got ${caught}`);
  }
  negativeMutationResults.push({ name: m.name, expectedError: m.expectedError, caught, ok: true });
}

// 3. PowerShell launcher -VerifyPacket check (strictly non-native)
const psRun = spawnSync(
  'powershell',
  ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'calibration/region-lab/run-authorized-stage-b-v8.ps1', '-VerifyPacket'],
  { cwd: ROOT, encoding: 'utf8', windowsHide: true },
);
if (psRun.status !== 0) {
  throw new Error('PS_VERIFY_PACKET_FAILED: ' + JSON.stringify({ status: psRun.status, stdout: psRun.stdout, stderr: psRun.stderr }));
}
const psVerifyJson = JSON.parse(psRun.stdout.trim());
if (psVerifyJson.verified !== true || psVerifyJson.nativeExecuted !== false) {
  throw new Error('PS_VERIFY_JSON_INVALID: ' + psRun.stdout);
}

// 4. Synthetic/mocked Stage B V8 test suite (pinned test file untouched; V8-7 is the pre-activation receipt-absence guard)
const testRun = spawnSync(
  process.execPath,
  ['--test', '--test-reporter=tap', 'calibration/region-lab/test/timing-r2-stage-b-v8.test.mjs'],
  { cwd: ROOT, encoding: 'utf8', windowsHide: true },
);
const tapOut = testRun.stdout || '';
const expectedPassingTests = ['V8-1:', 'V8-2:', 'V8-3:', 'V8-4:', 'V8-5:', 'V8-6:', 'V8-8:'];
for (const prefix of expectedPassingTests) {
  if (!tapOut.includes(`ok `) || !new RegExp(`^ok \\d+ - ${prefix}`, 'm').test(tapOut)) {
    throw new Error(`EXPECTED_V8_TEST_DID_NOT_PASS(${prefix}):\n${tapOut}`);
  }
}
const v87PreActivationGuardTriggered =
  /^not ok \d+ - V8-7:/m.test(tapOut) && tapOut.includes('V8 receipt must remain absent');
if (!v87PreActivationGuardTriggered) {
  throw new Error(`UNEXPECTED_V8_7_BEHAVIOR:\n${tapOut}`);
}

// 5. Absent artifacts check (zero compilation/execution/run/ledger)
const mustBeAbsent = [
  'calibration/region-lab/native/timing-r2-win32-power-status-v2.exe',
  'calibration/region-lab/native/timing-r2-win32-job-broker-v5.exe',
  'docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v8-run-20261203',
  'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json',
];
const absentCheck = {};
for (const rel of mustBeAbsent) {
  const present = fs.existsSync(path.resolve(ROOT, rel));
  if (present) throw new Error('FORBIDDEN_ARTIFACT_PRESENT: ' + rel);
  absentCheck[rel] = 'ABSENT';
}

// 6. Frozen 49-file LP1/V7 source inventory check
const lp1Pins = lp1Packet.sourcePins;
let lp1Verified = 0;
for (const [rel, expectedSha] of Object.entries(lp1Pins)) {
  const actualSha = sha256File(rel);
  if (actualSha !== expectedSha) throw new Error('FROZEN_SOURCE_DRIFT: ' + rel);
  lp1Verified++;
}

// 7. Prior 4 frozen binaries check
const priorBinaries = packet.parentsAndAcceptedStageAProvenance.preservedPriorFrozenBinaries;
const priorBinaryCheck = {};
for (const [key, ref] of Object.entries(priorBinaries)) {
  const actualSha = sha256File(ref.file);
  if (actualSha !== ref.sha256) throw new Error('PRIOR_BINARY_DRIFT: ' + ref.file);
  priorBinaryCheck[key] = { file: ref.file, sha256: actualSha, ok: true };
}

// 8. Preserved live V7 receipt check
const v7ReceiptRef = packet.parentsAndAcceptedStageAProvenance.preservedLiveV7Receipt;
const v7ReceiptActual = sha256File(v7ReceiptRef.file);
if (v7ReceiptActual !== v7ReceiptRef.sha256) {
  throw new Error('PRESERVED_V7_RECEIPT_DRIFT');
}

// 9. Preserved LP1 evidence check (manifest + 4 files)
const lp1EvidenceDir = 'docs/audit/region-lab-calibration-2026-11-28/lp1-native-observation-1';
let lp1EvidenceCount = 0;
for (const [fileName, meta] of Object.entries(lp1Manifest.files)) {
  const rel = `${lp1EvidenceDir}/${fileName}`;
  const actualSha = sha256File(rel);
  if (actualSha !== meta.sha256) throw new Error('LP1_EVIDENCE_DRIFT: ' + rel);
  lp1EvidenceCount++;
}

const report = {
  format: 'stressforge-stage-b-v8-activation-verification-v1',
  verifiedAtUtc: new Date().toISOString(),
  milestone: 'S8-M2',
  compiledBinaries: false,
  nativeExecuted: false,
  attemptConsumed: false,
  singleAttemptState: 'UNUSED',
  hashes: {
    activatedReceipt: { file: receiptRel, sha256: sha256File(receiptRel) },
    ownerAuthorizationRecord: { file: ownerAuthRel, sha256: sha256File(ownerAuthRel) },
    stageBV8Packet: { file: packetRel, sha256: sha256File(packetRel) },
    reviewDecision: { file: reviewDecisionRel, sha256: sha256File(reviewDecisionRel) },
    preservedV7Receipt: { file: v7ReceiptRef.file, sha256: v7ReceiptActual },
    lp1Manifest: { file: lp1ManifestRel, sha256: sha256File(lp1ManifestRel) },
  },
  directReceiptAndPacketVerification: directVerify,
  negativeReceiptMutationChecks: {
    total: negativeMutationResults.length,
    caught: negativeMutationResults.filter((r) => r.ok).length,
    results: negativeMutationResults,
  },
  powershellVerifyPacketResult: psVerifyJson,
  pinnedV8SyntheticTestCheck: {
    pinnedTestFileUntouched: true,
    passedNonPreActivationTests: expectedPassingTests.length,
    totalTests: 8,
    v87PreActivationReceiptAbsenceGuardTriggeredAsExpected: v87PreActivationGuardTriggered,
    note: 'Pinned timing-r2-stage-b-v8.test.mjs is part of the 40-file closure and must remain unmodified; V8-7 asserts pre-activation receipt absence and fails only on that exact line once the owner activates approval.timing-feasibility-r2-stage-b-v8.json.',
  },
  absentArtifactChecks: absentCheck,
  preservedFrozenIntegrity: {
    frozenLp1V7SourceCountVerified: lp1Verified,
    priorFrozenBinariesVerified: Object.keys(priorBinaryCheck).length,
    priorFrozenBinaries: priorBinaryCheck,
    lp1EvidenceDataFilesVerified: lp1EvidenceCount,
    lp1EvidenceTotalFilesIncludingManifest: lp1EvidenceCount + 1,
  },
  hostAdvisoryReadOnly: {
    nodeFreeMemMiB: Math.round((os.freemem() / 1048576) * 100) / 100,
    totalMemMiB: Math.round((os.totalmem() / 1048576) * 100) / 100,
    logicalCpus: os.cpus().length,
    recommendedFreeMemMiBBeforeStandaloneRun: 2500,
    hardPhase1GateMinMiB: 2048,
  },
};

fs.writeFileSync(path.resolve(ROOT, outRel), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
const outSha = sha256File(outRel);
console.log(
  JSON.stringify(
    {
      ok: true,
      auditFile: outRel,
      auditSha256: outSha,
      activatedReceiptSha256: report.hashes.activatedReceipt.sha256,
      ownerAuthorizationSha256: report.hashes.ownerAuthorizationRecord.sha256,
      stageBV8PacketSha256: report.hashes.stageBV8Packet.sha256,
      sourcePinCount: directVerify.sourcePinCount,
      inventorySha256: directVerify.inventorySha256,
      negativeReceiptMutationsCaught: `${report.negativeReceiptMutationChecks.caught}/${report.negativeReceiptMutationChecks.total}`,
      pinnedV8SyntheticTests: `${expectedPassingTests.length}/7 non-guard passed + V8-7 pre-activation receipt-absence guard triggered as expected`,
      absentArtifactChecks: report.absentArtifactChecks,
      preservedFrozenIntegrity: {
        frozenLp1V7SourceCountVerified: lp1Verified,
        priorFrozenBinariesVerified: Object.keys(priorBinaryCheck).length,
        lp1EvidenceTotalFilesIncludingManifest: lp1EvidenceCount + 1,
      },
      hostAdvisoryReadOnly: report.hostAdvisoryReadOnly,
    },
    null,
    2,
  ),
);
