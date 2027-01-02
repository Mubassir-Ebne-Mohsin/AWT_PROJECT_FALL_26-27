// Reproduces Codex's remaining R1.3.2 pin-acquisition finding against UNTOUCHED Stage 2A R1.3.2 (read-only).
// Helper duplicates hParentPin, then fails and returns generic {"ok":false,"error":"..."} without handle fields.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  QUALIFIED_V6_DLL_SHA256,
  EXPECTED_V6_JOB_LIMITS,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.2/v6-host-adapter.mjs';
import { createWindowsPinBridge } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.2/windows-pin-provider.mjs';
import { createConfirmatoryStore } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.2/storage-store.mjs';
import { runConfirmatoryPhysicalBatch } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.2/runner.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PACKET_SHA = 'a'.repeat(64);

function makeRow(id = 0, baseMs = 1, appMs = 20, stubMs = 5) {
  return {
    id, scheduledMs: baseMs, targetMs: appMs, stubTargetMs: stubMs,
    dispatchMs: baseMs, serviceStartMs: baseMs, serviceEndMs: baseMs + appMs,
    stubStartMs: baseMs + appMs, stubEndMs: baseMs + appMs + stubMs,
    appReleaseMs: baseMs + appMs + stubMs, terminalMs: baseMs + appMs + stubMs,
    outcome: 'SUCCESS',
  };
}
function makeClock(start = 1000) {
  return {
    nowMs: () => start,
    isoNow: () => new Date(1798329600000 + start).toISOString(),
  };
}

function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-repro-r132-'));
  let releaseCalls = 0;
  let forceKilled = false;
  let parentHandleHeld = false;
  let runRes = null;
  let lockExists = false;
  try {
    const bridge = createWindowsPinBridge({
      studyDir: dir,
      syntheticTestOnly: true,
      transport: {
        forceKill() { forceKilled = true; },
        sendSync(msg) {
          if (msg.cmd === 'acquire') {
            // Helper already duplicated hParentPin into parent before throwing WATCHDOG_INIT_FAILED
            parentHandleHeld = true;
            return JSON.stringify({
              ok: false,
              error: 'InvalidOperationException:WATCHDOG_INIT_FAILED',
            });
          }
          if (msg.cmd === 'release') {
            releaseCalls += 1;
            parentHandleHeld = false;
            return JSON.stringify({ ok: true, released: true, pinId: msg.pinId, parentHandleClosed: true, helperHandleClosed: true });
          }
          throw new Error(`UNEXPECTED:${msg.cmd}`);
        },
      },
    });
    const store = createConfirmatoryStore({ studyDir: dir, allowCreate: true, fsOps: fs, collectionPinProvider: bridge });
    const r0 = makeRow(0);
    runRes = runConfirmatoryPhysicalBatch({
      batchId: 'fit-1',
      units: [{ unitId: 'fit/C/1', cellId: 'fit/C/1', phase: 'fit', family: 'C', streamSeed: 1, rateRps: 1, warmupMs: 1000, measurementMs: 2000 }],
      packetSha256: PACKET_SHA,
      receipt: {
        format: 'RL_SV_CONFIRMATORY_APPROVAL_R1', packetSha256: PACKET_SHA, authorized: true,
        authorizedBatches: ['fit-1'], automaticRetry: false, releasePromotionAuthorized: false,
        productionPromotionAuthorized: false, gateChangesAuthorized: false, syntheticTestOnly: true,
      },
      store,
      hostProbe: () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' }),
      workerLauncher: u => {
        const w = store.createBoundedStdoutWriter(u.unitId, { expectedRootCount: 1 });
        w.writeRow(r0);
        w.close();
        return {
          v6DllSha256: QUALIFIED_V6_DLL_SHA256,
          limitsFlags: '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16),
          jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
          activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
          minDuringAvailableMiB: 3000, maxMonitorGapMs: 500, exitCode: 0, signal: null,
          workDurationMs: 1000, cleanupDurationMs: 100, timedOut: false, terminationError: 0,
          rootExited: true, jobEmptyVerified: true, activeAfter: 0, pidsAfter: 0, tempRemoved: true,
          collection: { unitId: u.unitId, cellId: u.unitId, phase: 'fit', family: 'C', packetSha256: PACKET_SHA, rows: [r0] },
          stdoutWriter: w,
        };
      },
      clock: makeClock(1000),
      invocationId: 'inv-repro-r132-001',
      isDryRunForTestOnly: true,
    });
    lockExists = fs.existsSync(path.join(dir, 'study.lock.json'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  const finding = {
    reproduced:
      releaseCalls === 0 &&
      forceKilled === false &&
      parentHandleHeld === true &&
      runRes?.failedUnitCleanup?.manualAuditRequired === false &&
      runRes?.studyLockRetained === false &&
      lockExists === false,
    releaseCalls,
    forceKilled,
    parentHandleHeld,
    thrownError: String(runRes?.error ?? ''),
    manualAuditRequired: runRes?.failedUnitCleanup?.manualAuditRequired ?? null,
    studyLockRetained: runRes?.studyLockRetained ?? null,
    lockExists,
  };
  const out = {
    format: 'RL_SV_CONFIRMATORY_WINDOWS_STAGE2A_REPRO_R1_3_2',
    executedAt: new Date().toISOString(),
    targetCandidate: 'calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.2',
    allReproduced: finding.reproduced,
    findings: { F1_generic_error_after_dup_releases_lock: finding },
  };
  const outPath = path.join(HERE, 'repro-r1.3.2-finding.json');
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({ allReproduced: out.allReproduced, sha256: crypto.createHash('sha256').update(fs.readFileSync(outPath)).digest('hex'), finding }, null, 2));
  if (!out.allReproduced) process.exit(1);
}

main();
