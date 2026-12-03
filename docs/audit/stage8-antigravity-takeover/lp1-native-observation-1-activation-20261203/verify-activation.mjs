/**
 * Explicitly non-native verification of the owner-authorized activation for
 * lp1-native-observation-1. Never calls claimLP1BrokerStart, never invokes --run,
 * never spawns a native binary, and never creates output or execution-started.json.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  ROOT,
  NAMESPACE,
  REGISTRATION,
  RUN,
  sha,
  createLP1ProductionEngine,
  getLP1Context,
} from '../../../../calibration/region-lab/lib/timing-r2-lp1-native-binding.mjs';

const AUDIT_DIR = path.join(
  ROOT,
  'docs/audit/stage8-antigravity-takeover/lp1-native-observation-1-activation-20261203',
);
const AUDIT_FILE = path.join(AUDIT_DIR, 'activation-verification.json');
const ARCHIVED_PENDING_REG =
  'docs/audit/stage8-antigravity-takeover/lp1-native-observation-1-activation-20261203/baseline/lp1-native-registration.pending.json';
const OWNER_AUTH_FILE =
  'docs/audit/stage8-antigravity-takeover/lp1-native-observation-1-activation-20261203/owner-authorization-20261203.json';
const REVIEW_DECISION_FILE =
  'docs/audit/stage8-antigravity-takeover/lp1-native-observation-1-packet-20261203/independent-packet-review-decision.json';
const ENGINEERING_MANIFEST = 'calibration/region-lab/lp1-native-engineering.v3.proposed.json';

const fileSha = (rel) => sha(fs.readFileSync(path.join(ROOT, rel)));

function main() {
  const outputPath = path.join(ROOT, NAMESPACE.output);
  const markerPath = path.join(outputPath, NAMESPACE.marker);
  assert.equal(fs.existsSync(outputPath), false, 'Output dir must remain absent before owner execution');
  assert.equal(fs.existsSync(markerPath), false, 'Start marker must remain absent before owner execution');

  // 1. Verify archived pre-activation pending registration matches original exact hash
  const archivedPendingSha = fileSha(ARCHIVED_PENDING_REG);
  assert.equal(
    archivedPendingSha,
    'a8fe7dbc743acdc7b56b291cfe4d9e5ff8c6c426e5e71f17c9bff20f3dfb611c',
    'Archived pending registration hash mismatch',
  );

  // 2. Verify live production engine with requireReceipt=true (does NOT call claimLP1BrokerStart!)
  const prod = createLP1ProductionEngine();
  const binding = prod.verify({ packetFile: NAMESPACE.packet, requireReceipt: true });
  const ctx = getLP1Context(binding);
  assert.equal(ctx.packetHash, '2f82d2b647bc2b304b00d0325c908af1b7a6617cd9c70483789bfb010734428e');
  assert.equal(ctx.packet.runId, RUN);
  assert.equal(ctx.packet.sourceInventorySha256, 'aec963b1c87d6c02e6c4e8422b208b2de7ade85d63a4db06d25b5eec08ea07b2');
  assert.equal(ctx.testOnly, false);

  // 3. Verify PowerShell launcher -VerifyEngineering (strictly non-native)
  const psStdout = execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      path.join(ROOT, 'calibration/region-lab/run-authorized-lp1-native-observation.ps1'),
      '-VerifyEngineering',
    ],
    { cwd: ROOT, encoding: 'utf8' },
  ).trim();
  const psVerifyEng = JSON.parse(psStdout);
  assert.equal(psVerifyEng.exitCode, 0);
  assert.equal(psVerifyEng.verified, true);
  assert.equal(psVerifyEng.sourceCount, 49);
  assert.equal(psVerifyEng.nativeExecuted, false);

  // 4. Confirm 49 frozen sources intact, output & marker STILL absent, attempt UNUSED
  const eng = JSON.parse(fs.readFileSync(path.join(ROOT, ENGINEERING_MANIFEST), 'utf8'));
  for (const [rel, expected] of Object.entries(eng.sourcePins)) {
    assert.equal(fileSha(rel), expected, `Frozen source mismatch: ${rel}`);
  }
  assert.equal(fs.existsSync(outputPath), false, 'Output dir must remain absent after verification');
  assert.equal(fs.existsSync(markerPath), false, 'Start marker must remain absent after verification');

  const regSha = fileSha(REGISTRATION);
  const receiptSha = fileSha(NAMESPACE.receipt);
  const ownerAuthSha = fileSha(OWNER_AUTH_FILE);
  const reviewDecisionSha = fileSha(REVIEW_DECISION_FILE);
  const currentHostObserved = {
    availableMiB: Number((os.freemem() / 1048576).toFixed(2)),
    totalMiB: Number((os.totalmem() / 1048576).toFixed(2)),
    logicalCpus: os.availableParallelism?.() ?? os.cpus().length,
    note: 'Read-only observation at activation time with apps open; owner should close heavy apps on AC power to satisfy >=2048 MiB before running standalone PowerShell.',
  };

  const report = {
    format: 'stressforge-lp1-activation-verification-v1',
    dateLocal: '2026-12-03',
    verifiedAtUtc: new Date().toISOString(),
    runId: RUN,
    nativeExecuted: false,
    attemptConsumed: false,
    attemptStatus: 'AUTHORIZED_AND_ACTIVATED_UNUSED',
    stage8Complete: false,
    latestFullSimulatorAccuracy: '29 passed, 9 failed, 4 inconclusive of 42',
    activatedArtifacts: {
      packetFile: NAMESPACE.packet,
      packetSha256: ctx.packetHash,
      sourceInventorySha256: ctx.packet.sourceInventorySha256,
      registrationFile: REGISTRATION,
      registrationSha256: regSha,
      archivedPendingRegistrationFile: ARCHIVED_PENDING_REG,
      archivedPendingRegistrationSha256: archivedPendingSha,
      receiptFile: NAMESPACE.receipt,
      receiptSha256: receiptSha,
      ownerAuthorizationFile: OWNER_AUTH_FILE,
      ownerAuthorizationSha256: ownerAuthSha,
      reviewDecisionFile: REVIEW_DECISION_FILE,
      reviewDecisionSha256: reviewDecisionSha,
    },
    checks: {
      productionBindingRequireReceiptTrue: {
        verified: true,
        nativeExecuted: false,
        claimLP1BrokerStartCalled: false,
        sourceCount: 49,
      },
      powershellVerifyEngineering: psVerifyEng,
      frozenSourcesVerified: 49,
    },
    reservedStateAfterVerification: {
      outputExists: false,
      markerExists: false,
      receiptExists: true,
    },
    currentHostObserved,
  };

  fs.writeFileSync(AUDIT_FILE, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
  const auditSha = sha(fs.readFileSync(AUDIT_FILE));
  console.log(
    JSON.stringify(
      {
        status: 'ACTIVATED_AND_VERIFIED_UNUSED',
        nativeExecuted: false,
        attemptConsumed: false,
        registrationSha256: regSha,
        receiptSha256: receiptSha,
        auditSha256: auditSha,
        currentHostObserved,
      },
      null,
      2,
    ),
  );
}

main();
