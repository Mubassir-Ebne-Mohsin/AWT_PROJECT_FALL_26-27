import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fileHash } from '../../../../calibration/region-lab/lib/timing-r1-native-v3.mjs';
import { hashR2 } from '../../../../calibration/region-lab/lib/timing-r2-core.mjs';
import {
  TIMING_SOURCE_ALLOWLIST_STAGE_B_R2,
  verifyLocalImportClosureR2,
} from '../../../../calibration/region-lab/lib/timing-r2-harness.mjs';
import { PINNED_CSC_SHA256 } from '../../../../calibration/region-lab/lib/timing-r2-stage-b-runner.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
const outFile = path.join(here, 'prerequisite-gate-blocked.json');

if (fs.existsSync(outFile)) {
  throw new Error(`REFUSING_TO_OVERWRITE_EXCLUSIVE_AUDIT:${outFile}`);
}

const v6PacketRel = 'calibration/region-lab/timing-feasibility-r2-stage-b-v6.proposed.json';
const v6PacketFull = path.resolve(repo, v6PacketRel);
const v6Packet = JSON.parse(fs.readFileSync(v6PacketFull, 'utf8'));
const v6PacketSha = fileHash(v6PacketFull);

const closure = verifyLocalImportClosureR2(TIMING_SOURCE_ALLOWLIST_STAGE_B_R2, repo);
const livePins = {};
for (const rel of TIMING_SOURCE_ALLOWLIST_STAGE_B_R2) {
  livePins[rel] = fileHash(path.resolve(repo, rel));
}
const liveInventorySha = hashR2(livePins);

const csc64Path = v6Packet.buildAndFreezeSpec.compiler.executable;
const csc32Path = 'C:/Windows/Microsoft.NET/Framework/v4.0.30319/csc.exe';

const inspectCompiler = (p) => {
  const exists = fs.existsSync(p);
  if (!exists) return { path: p, exists: false };
  const st = fs.statSync(p);
  const sha256 = fileHash(p);
  const probe = spawnSync(p, ['/version'], { encoding: 'utf8', timeout: 10000, windowsHide: true });
  const bannerFirstLines = (probe.stdout || '').split(/\r?\n/).filter(Boolean).slice(0, 3);
  return {
    path: p,
    exists: true,
    sha256,
    sizeBytes: st.size,
    mtimeIso: st.mtime.toISOString(),
    birthtimeIso: st.birthtime.toISOString(),
    bannerFirstLines,
    matchesPinnedSha256: sha256 === PINNED_CSC_SHA256,
  };
};

const csc64 = inspectCompiler(csc64Path);
const csc32 = inspectCompiler(csc32Path);

const freeMemMiB = Math.round(os.freemem() / (1024 * 1024));
const totalMemMiB = Math.round(os.totalmem() / (1024 * 1024));
const logicalCpus = os.cpus().length;
const minFreeBeforeMiB = v6Packet.hostGatesAndResourceBudgets.minFreeMemoryBeforePhaseMiB;
const minLogicalCpus = v6Packet.hostGatesAndResourceBudgets.minLogicalCpus;

const deferredReceiptPath = path.resolve(repo, 'calibration/region-lab/approval.timing-feasibility-r2.json');
const deferredReceiptSha = fileHash(deferredReceiptPath);
const deferredReceiptIntact = deferredReceiptSha === '9debada6a56be5e2da523d8c4c5785a6efb5a0440426358344513d49c9a24a37';

const stageBBinariesAbsent =
  !fs.existsSync(path.resolve(repo, 'calibration/region-lab/native/timing-r2-win32-power-status.exe')) &&
  !fs.existsSync(path.resolve(repo, 'calibration/region-lab/native/timing-r2-win32-job-broker-v3.exe')) &&
  !fs.existsSync(path.resolve(repo, 'calibration/region-lab/native/timing-r2-win32-job-broker-v4.exe'));
const r2LedgerAbsent = !fs.existsSync(
  path.resolve(repo, 'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json'),
);
const stageBV6RunDirAbsent = !fs.existsSync(
  path.resolve(repo, v6Packet.hostGatesAndResourceBudgets.exclusiveOutputDirectory),
);

const failedPrerequisites = [];
if (!csc64.matchesPinnedSha256) {
  failedPrerequisites.push({
    gate: 'PINNED_COMPILER_SHA256',
    code: 'TIMING_R2_COMPILER_SHA256_MISMATCH',
    expected: {
      executable: csc64Path,
      version: v6Packet.buildAndFreezeSpec.compiler.version,
      sha256: PINNED_CSC_SHA256,
    },
    observed: {
      executable: csc64.path,
      bannerFirstLines: csc64.bannerFirstLines,
      sha256: csc64.sha256,
      birthtimeIso: csc64.birthtimeIso,
      mtimeIso: csc64.mtimeIso,
    },
    explanation:
      'Live Framework64 csc.exe on this Windows host was updated (birthtime 2026-12-01T06:40:15.825Z) from 4.8.9221.0 (46809206...) to 14.8.10001.0 for C# 5 (eca02e6b...). Under buildStageBBinariesR2 line 226, compilation would fail closed with TIMING_R2_COMPILER_SHA256_MISMATCH before invoking csc.exe. Updating PINNED_CSC_SHA256 and packet compiler pins requires a source-only Stage B V7 pin update, Codex review, and new owner authorization (forbidden under this run authorization).',
  });
}
if (freeMemMiB < minFreeBeforeMiB) {
  failedPrerequisites.push({
    gate: 'HOST_PRE_PHASE_FREE_MEMORY_MIB',
    code: 'HOST_GATE_BLOCKED_MEMORY',
    expected: { operator: '>=', limitMiB: minFreeBeforeMiB },
    observed: { freeMemMiB, totalMemMiB, logicalCpus },
    explanation: `Live os.freemem() is ${freeMemMiB} MiB, below the unchanged ${minFreeBeforeMiB} MiB pre-phase gate. Freeing host memory before any future authorized Stage B run is required without relaxing the 2048 MiB gate.`,
  });
}

const report = {
  kind: 'timing-r2-stage-b-v6-prerequisite-gate-blocked',
  generatedAt: new Date().toISOString(),
  classification: 'PREREQUISITE_GATE_BLOCKED_STOPPED_BEFORE_RECEIPT_ACTIVATION',
  authorizedPacketVerified: {
    packetFile: v6PacketRel,
    expectedPacketSha256: 'b2873bfe9c860e17e498f67bf3e9a8ab2b774cb0dcba5dcde3205f34ddeda15f',
    actualPacketSha256: v6PacketSha,
    packetShaMatched: v6PacketSha === 'b2873bfe9c860e17e498f67bf3e9a8ab2b774cb0dcba5dcde3205f34ddeda15f',
    expectedInventorySha256: 'a61e20e3206c5e24122fa6c17f17d297299a0d3ad72b406164e0ed31d5d13a73',
    actualInventorySha256: liveInventorySha,
    inventoryShaMatched: liveInventorySha === 'a61e20e3206c5e24122fa6c17f17d297299a0d3ad72b406164e0ed31d5d13a73',
    pinCount: Object.keys(livePins).length,
    missingLocalImports: closure.missing,
  },
  hostAndCompilerChecks: {
    csc64,
    csc32,
    freeMemMiB,
    totalMemMiB,
    minFreeBeforeMiB,
    memoryGatePassed: freeMemMiB >= minFreeBeforeMiB,
    logicalCpus,
    minLogicalCpus,
    cpuGatePassed: logicalCpus >= minLogicalCpus,
  },
  failedPrerequisites,
  actionsNotTakenBecauseStoppedFailClosed: {
    deferredReceiptActivated: false,
    deferredReceiptSha256: deferredReceiptSha,
    deferredReceiptIntact,
    stageBCompilationExecuted: false,
    stageBNativeExecuted: false,
    stageCExecuted: false,
    stageBBinariesAbsent,
    r2LedgerAbsent,
    stageBV6RunDirAbsent,
    sourceFilesModified: false,
    unresolvedCleanupDebt: 0,
    stage8Complete: false,
  },
  preservedFrozenBinaries: {
    brokerV1: {
      file: 'calibration/region-lab/native/timing-r1-win32-job-broker.exe',
      sha256: fileHash(path.resolve(repo, 'calibration/region-lab/native/timing-r1-win32-job-broker.exe')),
      intact:
        fileHash(path.resolve(repo, 'calibration/region-lab/native/timing-r1-win32-job-broker.exe')) ===
        '04bee4e0a56baeceb0769cc6f46795d227350fbcbd6d278b8dffae4da0524871',
    },
    brokerV2: {
      file: 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe',
      sha256: fileHash(path.resolve(repo, 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe')),
      intact:
        fileHash(path.resolve(repo, 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe')) ===
        '3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f',
    },
  },
  recommendedNextStep:
    'No source edits or retries performed under this authorization. To proceed cleanly: (1) authorize a narrow source-only Stage B V7 compiler-pin refresh updating PINNED_CSC_SHA256 (46809206... -> eca02e6b...) and compiler metadata (4.8.9221.0 -> 14.8.10001.0 for C# 5) in timing-r2-stage-b-runner.mjs + Stage B V7 packet, reviewed by Codex; (2) free host RAM above >=2048 MiB (currently 1815 MiB) and confirm AC power Online; (3) issue exact owner authorization for one Stage B V7 build-and-freeze + Phases 1-3 isolated native validation run.',
};

fs.writeFileSync(outFile, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
console.log(
  JSON.stringify(
    {
      outFile,
      outSha256: fileHash(outFile),
      classification: report.classification,
      packetShaMatched: report.authorizedPacketVerified.packetShaMatched,
      inventoryShaMatched: report.authorizedPacketVerified.inventoryShaMatched,
      failedPrerequisiteCodes: failedPrerequisites.map((f) => f.code),
      csc64Sha: csc64.sha256,
      csc64Banner: csc64.bannerFirstLines[0] ?? null,
      freeMemMiB,
      totalMemMiB,
      logicalCpus,
      deferredReceiptIntact,
      stageBBinariesAbsent,
      r2LedgerAbsent,
    },
    null,
    2,
  ),
);
