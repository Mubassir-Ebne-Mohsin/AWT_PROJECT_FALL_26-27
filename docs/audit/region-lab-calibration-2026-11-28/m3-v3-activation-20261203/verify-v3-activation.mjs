/**
 * Strictly non-native verification of activated M3 V3 receipt and registration.
 * Calls prepareM3PhysicalBindingV3() ONLY (never builds pacer, never starts broker/pacer, never creates V3 ledger).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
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
  prepareM3PhysicalBindingV3,
  getM3ContextV3,
} from '../../../../calibration/region-lab/lib/timing-r2-m3-binding-v3.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const fileHash = (p) => hashR2(fs.readFileSync(p));
const RUN_ID = 'timing-r2-m3-20261203-v3-pacer-screen1';

// 1. Non-native production binding check (does NOT call buildPacer, createBroker, createPacer, or runM3CampaignV3)
const binding = prepareM3PhysicalBindingV3({ root: ROOT });
const ctx = getM3ContextV3(binding);
ctx.assertPins();

// 2. Non-native PowerShell launcher verification (-VerifyEngineering and -VerifyPacket)
const ps = (flag) => {
  const r = spawnSync(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'calibration/region-lab/run-authorized-m3-v3.ps1', flag],
    { cwd: ROOT, encoding: 'utf8', timeout: 30000 },
  );
  let parsed = null;
  try {
    parsed = JSON.parse((r.stdout ?? '').trim());
  } catch {}
  return { exitCode: r.status, parsed, stderr: (r.stderr ?? '').trim() };
};
const psEng = ps('-VerifyEngineering');
const psPkg = ps('-VerifyPacket');

// 3. Preserved frozen pins check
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

// 4. Forbidden execution outputs must still be ABSENT (attempt UNUSED)
const absent = {
  pacerBinaryAbsent: !fs.existsSync(path.join(ROOT, M3_V3_NAMESPACE.pacerBinary)),
  v3LedgerAbsent: !fs.existsSync(path.join(ROOT, M3_V3_NAMESPACE.output, M3_V3_NAMESPACE.ledger)),
  v3RunDirAbsent: !fs.existsSync(path.join(ROOT, M3_V3_NAMESPACE.output, RUN_ID)),
};

const audit = {
  format: 'stressforge-m3-v3-activation-verification-v1',
  verifiedAtUtc: new Date().toISOString(),
  compiledBinaries: false,
  nativeExecuted: false,
  attemptConsumed: false,
  stage8Complete: false,
  activatedFiles: {
    receipt: { file: M3_V3_NAMESPACE.receipt, sha256: fileHash(path.join(ROOT, M3_V3_NAMESPACE.receipt)) },
    registration: { file: M3_V3_NAMESPACE.registration, sha256: fileHash(path.join(ROOT, M3_V3_NAMESPACE.registration)) },
    baselineArchivedRegistration: {
      file: 'docs/audit/region-lab-calibration-2026-11-28/m3-v3-activation-20261203/baseline/timing-r2-m3-registration.v3.pending.json',
      sha256: fileHash(path.join(HERE, 'baseline/timing-r2-m3-registration.v3.pending.json')),
    },
    ownerAuthorizationRecord: {
      file: 'docs/audit/region-lab-calibration-2026-11-28/m3-v3-activation-20261203/owner-authorization-20261203.json',
      sha256: fileHash(path.join(HERE, 'owner-authorization-20261203.json')),
    },
  },
  bindingVerified: {
    testOnly: ctx.testOnly,
    packageSha256: ctx.packageSha,
    receiptSha256: ctx.receiptSha,
    registrationSha256: ctx.registrationSha,
    approvedRunId: ctx.pkg.runId,
    sourceCount: Object.keys(ctx.pkg.sourcePins).length,
    inventorySha256: ctx.pkg.inventorySha256,
  },
  psLauncherChecks: {
    verifyEngineering: { exitCode: psEng.exitCode, verified: psEng.parsed?.verified === true, sourceCount: psEng.parsed?.sourceCount },
    verifyPacket: { exitCode: psPkg.exitCode, verified: psPkg.parsed?.verified === true, sourceCount: psPkg.parsed?.sourceCount },
  },
  advisoryHostSnapshot: {
    availableMiB: Math.round((os.freemem() / 1048576) * 100) / 100,
    totalMiB: Math.round((os.totalmem() / 1048576) * 100) / 100,
    logicalCpus: os.availableParallelism?.() ?? os.cpus().length,
  },
  preservedPins: {
    total: Object.keys(preserved).length,
    allIntact: Object.values(preserved).every((x) => x.intact),
    files: preserved,
  },
  absentChecks: absent,
};

const outFile = path.join(HERE, 'activation-verification.json');
fs.writeFileSync(outFile, JSON.stringify(audit, null, 2) + '\n');
const auditSha = fileHash(outFile);

const ok =
  ctx.testOnly === false &&
  psEng.exitCode === 0 &&
  psEng.parsed?.verified === true &&
  psPkg.exitCode === 0 &&
  psPkg.parsed?.verified === true &&
  audit.preservedPins.allIntact &&
  Object.values(absent).every(Boolean);

console.log(
  JSON.stringify(
    {
      ok,
      auditSha,
      receiptSha: audit.activatedFiles.receipt.sha256,
      registrationSha: audit.activatedFiles.registration.sha256,
      ownerAuthSha: audit.activatedFiles.ownerAuthorizationRecord.sha256,
      advisoryHostSnapshot: audit.advisoryHostSnapshot,
      preservedPinsIntact: `${Object.values(preserved).filter((x) => x.intact).length}/${Object.keys(preserved).length}`,
      absentChecks: absent,
    },
    null,
    2,
  ),
);
if (!ok) process.exitCode = 1;
