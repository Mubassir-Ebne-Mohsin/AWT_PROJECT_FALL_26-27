import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { RULES, check, freeze, canonical, hash } from '../service-variability-r2/contract.mjs';

export { RULES, check, freeze, canonical, hash };

export const VERSION = 'RL-SV-FOLLOWUP-IMPL-R1';
export const DESIGN_PATH = 'docs/audit/region-lab-calibration-followup-design-r1/design.json';
export const DESIGN_REPORT_PATH = 'docs/REGION-LAB-CALIBRATION-FOLLOWUP-DESIGN-R1.md';
export const PRESERVATION_PATH = 'docs/audit/region-lab-calibration-followup-design-r1/preservation.json';
export const DESIGN_SHA256 = 'd6b1da79d4701c5bd333c842901c051d162605f1ed728b429783bee716e8a1c8';
export const DESIGN_REPORT_SHA256 = '813b20d8224b810985484205e2a8d96a82c02273b3135e995001bffe87205224';
export const PRESERVATION_SHA256 = '1707b0ecf2f6928404776e16f6c3f792318c8c5ce716cebb6afe36d9efeddb75';
export const R2_RULES_SHA256 = '475226cd4881c90c97ff921abd71318a04dc5f9d9f173744768bd8418784e005';
export const SEED_NAMESPACE = 'rl-sv-followup-design-r1|';

export function sha256File(filePath) {
  const fd = fs.openSync(filePath, 'r');
  const buffer = Buffer.alloc(64 * 1024);
  const h = createHash('sha256');
  try {
    let bytesRead;
    while ((bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null))) {
      h.update(buffer.subarray(0, bytesRead));
    }
    return h.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

export function deriveSeed(key) {
  check(typeof key === 'string' && key.length > 0, 'SEED_KEY_INVALID');
  const digest = createHash('sha256').update(SEED_NAMESPACE + key, 'utf8').digest();
  const value = digest.readUInt32LE(0);
  check(value > 0 && value <= 4294967295, 'ZERO_DERIVED_SEED');
  return value;
}

export function validateAuthorizationInactive(auth) {
  check(auth && typeof auth === 'object', 'AUTHORIZATION_OBJECT_REQUIRED');
  const requiredFalse = [
    'implementation',
    'newOfflinePredictions',
    'nativeCompilation',
    'nativeLoading',
    'physicalExecution',
    'gateChanges',
    'productionPromotion',
  ];
  for (const field of requiredFalse) {
    check(auth[field] === false, 'AUTHORIZATION_ACTIVE:' + field);
  }
  check(auth.attemptsAuthorized === 0, 'AUTHORIZATION_ATTEMPTS_NONZERO');
  return true;
}

export function loadAndVerifyDesign(root = process.cwd()) {
  const designFile = path.resolve(root, DESIGN_PATH);
  const reportFile = path.resolve(root, DESIGN_REPORT_PATH);
  const preservationFile = path.resolve(root, PRESERVATION_PATH);

  const actualDesignSha = sha256File(designFile);
  check(actualDesignSha === DESIGN_SHA256, 'DESIGN_SHA256_MISMATCH');
  const actualReportSha = sha256File(reportFile);
  check(actualReportSha === DESIGN_REPORT_SHA256, 'DESIGN_REPORT_SHA256_MISMATCH');
  const actualPreservationSha = sha256File(preservationFile);
  check(actualPreservationSha === PRESERVATION_SHA256, 'PRESERVATION_SHA256_MISMATCH');

  const design = JSON.parse(fs.readFileSync(designFile, 'utf8'));
  check(design.format === 'RL_SV_FOLLOWUP_DESIGN_R1', 'DESIGN_FORMAT_INVALID');
  validateAuthorizationInactive(design.authorization);
  check(design.timingDrift?.totalAuthorizedProbes === 0, 'PROBES_AUTHORIZED_NONZERO');
  check(design.rulesSha256 === R2_RULES_SHA256, 'DESIGN_RULES_SHA_MISMATCH');
  check(hash(design.rules) === R2_RULES_SHA256, 'DESIGN_RULES_BODY_MISMATCH');
  check(hash(RULES) === R2_RULES_SHA256, 'LIVE_RULES_SHA_MISMATCH');
  check(design.evidence?.preservationSha256 === PRESERVATION_SHA256, 'DESIGN_PRESERVATION_PIN_MISMATCH');
  check(design.scope?.historicalNumericalAccepted === false, 'HISTORICAL_ACCEPTANCE_ALTERED');
  check(design.scope?.releaseAccepted === false, 'RELEASE_ACCEPTANCE_ALTERED');
  check(design.scope?.productionCalibrated === false, 'PRODUCTION_CALIBRATED_ALTERED');
  return freeze(design);
}

export function verifyPreservation(root = process.cwd()) {
  const preservationFile = path.resolve(root, PRESERVATION_PATH);
  check(sha256File(preservationFile) === PRESERVATION_SHA256, 'PRESERVATION_SHA256_MISMATCH');
  const pres = JSON.parse(fs.readFileSync(preservationFile, 'utf8'));
  const failedFiles = [];
  let okFiles = 0;
  for (const row of pres.files) {
    check(typeof row.path === 'string' && !row.path.includes('..') && !path.isAbsolute(row.path), 'PRESERVATION_PATH_INVALID');
    const full = path.resolve(root, row.path);
    if (fs.existsSync(full) && sha256File(full) === row.sha256) okFiles++;
    else failedFiles.push(row.path);
  }
  const failedExternal = [];
  let okExternal = 0;
  for (const row of pres.external) {
    if (fs.existsSync(row.path) && sha256File(row.path) === row.sha256) okExternal++;
    else failedExternal.push(row.path);
  }
  check(failedFiles.length === 0, 'PROTECTED_FILE_CHANGED:' + failedFiles[0]);
  check(failedExternal.length === 0, 'EXTERNAL_BINARY_CHANGED:' + failedExternal[0]);
  return freeze({
    verified: true,
    protectedFilesVerified: okFiles,
    protectedFilesTotal: pres.files.length,
    externalVerified: okExternal,
    externalTotal: pres.external.length,
  });
}
