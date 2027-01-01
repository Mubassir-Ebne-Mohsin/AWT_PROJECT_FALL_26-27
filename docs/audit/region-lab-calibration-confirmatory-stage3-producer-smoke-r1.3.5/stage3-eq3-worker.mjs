// Standalone V2 worker executed INSIDE Stage 2B compiled V6WatchdogBroker.exe (--max-old-space-size=128).
// Measures real simulateRegionalV2 execution, P13 adaptation, and compact record size inside the V6 Job.
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createBinding } from '../../../calibration/region-lab/pilots/service-variability-r2/binding.mjs';
import {
  adaptConfirmatoryProducerOutcome,
  hash,
  validateConfirmatoryOfflineRecordEnvelope,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/contract.mjs';
import { createConfirmatoryEnginePredict } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/engine-adapter.mjs';
import { serializeCompactCanonical } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.3.5/storage-store.mjs';
import { buildSmokeFitsMap, makeSmokeRole } from './stage3-lib.mjs';

const roleFilePath = process.argv[2];
const roleSpec = JSON.parse(fs.readFileSync(roleFilePath, 'utf8'));

const t0 = performance.now();
const binding = createBinding();
const fits = buildSmokeFitsMap();
const predict = createConfirmatoryEnginePredict({ binding, fitsByTierFamily: fits });
const entry = makeSmokeRole(roleSpec);
const fit = fits[`${entry.fitTier}|${entry.family}`];

const rawOutcome = predict(entry, {
  expectedProfileFitHash: fit.fitHash,
  expectedRateAnchorFitHash: fits[`fit-4x-pooled|${entry.family}`].fitHash,
});
const record = adaptConfirmatoryProducerOutcome({
  entry,
  rawOutcome,
  packetSha256: roleSpec.packetSha256,
  slotId: 'offline-1',
  invocationId: 'stage3-eq3-inv-1',
  fitHash: fit.fitHash,
});
validateConfirmatoryOfflineRecordEnvelope(record, {
  requireRecordHash: false,
  expectedRoleKey: entry.roleKey,
  label: entry.roleKey,
});
const persisted = { ...record, recordHash: hash(record) };
validateConfirmatoryOfflineRecordEnvelope(persisted, {
  requireRecordHash: true,
  expectedRoleKey: entry.roleKey,
  label: entry.roleKey,
});
const compactBytes = serializeCompactCanonical(persisted).length;
const mem = process.memoryUsage();
const elapsedMs = Math.round((performance.now() - t0) * 10) / 10;

process.stdout.write(JSON.stringify({
  status: record.status,
  roleKey: entry.roleKey,
  errorCode: record.errorCode,
  inputHash: record.inputHash,
  metrics: record.metrics,
  compactBytes,
  withinSuccessCap: record.status === 'SUCCESS' && compactBytes <= 1074,
  elapsedMs,
  memoryUsage: {
    rss: mem.rss,
    heapTotal: mem.heapTotal,
    heapUsed: mem.heapUsed,
    external: mem.external,
  },
}));
