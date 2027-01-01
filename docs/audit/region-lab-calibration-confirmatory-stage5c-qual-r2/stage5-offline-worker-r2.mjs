// Stage 5 offline single-role V2 worker R2 (ZERO TypeScript compiler in child).
// Executed INSIDE V6WatchdogBroker.exe (--max-old-space-size=128).
// Loads a parent-verified pre-transpiled bundle (~307 KB) and re-verifies all 22 on-disk
// .ts source SHA-256 hashes before and after simulateRegionalV2 via frozen R1.4 engine-adapter.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  OPTION_C_SCHEMA_BOUNDS,
  RULES,
  adaptConfirmatoryProducerOutcome,
  check,
  hash,
  validateConfirmatoryOfflineRecordEnvelope,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/contract.mjs';
import { createConfirmatoryEnginePredict } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/engine-adapter.mjs';
import { serializeCompactCanonical } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/storage-store.mjs';
import { createPreTranspiledV2Binding } from './v2-pretranspiled-binding.mjs';

const HEX64_RE = /^[a-f0-9]{64}$/;
const VALID_SLOTS = new Set(['offline-1', 'offline-2']);

function readRoleSpecFile(roleFilePath) {
  check(typeof roleFilePath === 'string' && roleFilePath.trim().length > 0, 'ROLE_SPEC_PATH_REQUIRED');
  const st = fs.lstatSync(roleFilePath);
  check(!st.isSymbolicLink() && st.isFile(), `ROLE_SPEC_TARGET_UNSAFE:${roleFilePath}`);
  check(st.size > 0 && st.size <= RULES.maxInputBytes, `ROLE_SPEC_SIZE_INVALID:${st.size}`);
  return JSON.parse(fs.readFileSync(roleFilePath, 'utf8'));
}

export function runOfflineRoleSpecR2(roleSpec, { bindingFactory = createPreTranspiledV2Binding } = {}) {
  check(roleSpec && typeof roleSpec === 'object' && !Array.isArray(roleSpec), 'ROLE_SPEC_INVALID');
  check(typeof roleSpec.packetSha256 === 'string' && HEX64_RE.test(roleSpec.packetSha256), 'ROLE_SPEC_PACKET_SHA_INVALID');
  check(VALID_SLOTS.has(roleSpec.slotId), `ROLE_SPEC_SLOT_INVALID:${String(roleSpec.slotId)}`);
  check(
    typeof roleSpec.invocationId === 'string' && roleSpec.invocationId.length >= 8 && roleSpec.invocationId.length <= 64,
    'ROLE_SPEC_INVOCATION_ID_INVALID'
  );
  check(roleSpec.entry && typeof roleSpec.entry === 'object' && !Array.isArray(roleSpec.entry), 'ROLE_SPEC_ENTRY_MISSING');
  check(
    roleSpec.fitsByTierFamily && typeof roleSpec.fitsByTierFamily === 'object' && !Array.isArray(roleSpec.fitsByTierFamily),
    'ROLE_SPEC_FITS_MISSING'
  );
  check(typeof roleSpec.v2BundlePath === 'string' && roleSpec.v2BundlePath.trim().length > 0, 'ROLE_SPEC_BUNDLE_PATH_REQUIRED');
  check(typeof roleSpec.v2BundleSha256 === 'string' && HEX64_RE.test(roleSpec.v2BundleSha256), 'ROLE_SPEC_BUNDLE_SHA_INVALID');

  const t0 = performance.now();
  const binding = bindingFactory({
    bundlePath: roleSpec.v2BundlePath,
    expectedBundleSha256: roleSpec.v2BundleSha256,
  });
  const fits = roleSpec.fitsByTierFamily;
  const predict = createConfirmatoryEnginePredict({ binding, fitsByTierFamily: fits });
  const entry = roleSpec.entry;
  const profileKey = `${entry.fitTier}|${entry.family}`;
  const anchorKey = `fit-4x-pooled|${entry.family}`;
  const fit = fits[profileKey];
  const anchorFit = fits[anchorKey];
  check(fit && typeof fit.fitHash === 'string' && HEX64_RE.test(fit.fitHash), `ROLE_SPEC_FIT_MISSING:${profileKey}`);
  check(anchorFit && typeof anchorFit.fitHash === 'string' && HEX64_RE.test(anchorFit.fitHash), `ROLE_SPEC_ANCHOR_FIT_MISSING:${anchorKey}`);

  const expectedProfileFitHash = roleSpec.expectedProfileFitHash ?? fit.fitHash;
  const expectedRateAnchorFitHash = roleSpec.expectedRateAnchorFitHash ?? anchorFit.fitHash;

  const rawOutcome = predict(entry, {
    expectedProfileFitHash,
    expectedRateAnchorFitHash,
  });
  const record = adaptConfirmatoryProducerOutcome({
    entry,
    rawOutcome,
    packetSha256: roleSpec.packetSha256,
    slotId: roleSpec.slotId,
    invocationId: roleSpec.invocationId,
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

  return {
    status: persisted.status,
    roleKey: entry.roleKey,
    errorCode: persisted.errorCode,
    inputHash: persisted.inputHash,
    profileFitHash: expectedProfileFitHash,
    rateAnchorFitHash: expectedRateAnchorFitHash,
    metrics: persisted.metrics,
    record: persisted,
    compactBytes,
    withinRecordCap: compactBytes <= OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes,
    elapsedMs,
    memoryUsage: {
      rss: mem.rss,
      heapTotal: mem.heapTotal,
      heapUsed: mem.heapUsed,
      external: mem.external,
    },
  };
}

function main() {
  const roleFilePath = process.argv[2];
  const roleSpec = readRoleSpecFile(roleFilePath);
  const result = runOfflineRoleSpecR2(roleSpec);
  const frame = JSON.stringify(result);
  check(Buffer.byteLength(frame, 'utf8') <= RULES.maxResultBytes, 'WORKER_FRAME_OVERSIZE');
  process.stdout.write(frame);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main();
}
