'use strict';
// Preflight gate enforcement for V5 Launcher R2.
// Enforces all 5 owner-mandated preconditions before any reservation or dispatch.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const check = (ok, code) => { if (!ok) throw new Error(code); };
const day = time => new Date(time).toISOString().slice(0, 10);

const EXPECTED_PACKET_SHA256 = '408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6';
const EXPECTED_CORPUS_SHA256 = '5b970ad43fd06309f95622c4f4465632c703ced96a269097d75ca99646e7a140';
const EXPECTED_R1_MANIFEST_SHA256 = '74fba75d86b60516d27251f8d332f03d7c9821fc830099b30c8772c41a84b3e5';
const EXPECTED_MODEL = 'gemini-3.5-flash-lite';
const EXPECTED_PROJECT = 'stressforge-local';
const MAX_ATTESTATION_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_CAPACITY_AGE_MS = 60 * 1000;
const MAX_MODEL_RESPONSE_BYTES = 65536;

function verifyAuthorizationRecord(auth, options = {}) {
  const { requireApproved = true, expectedR2ManifestSha256 = null, caseId = null, utcNowMs = null } = options;
  check(auth && typeof auth === 'object', 'AUTHORIZATION_MISSING');
  check(auth.format === 'stressforge-ai-investigation-v5-owner-authorization-v1', 'AUTHORIZATION_FORMAT_MISMATCH');
  check(auth.scope === 'V5_SYNTHETIC_INVESTIGATION_EVALUATION_ONLY', 'AUTHORIZATION_SCOPE_MISMATCH');
  check(auth.packetSha256 === EXPECTED_PACKET_SHA256, 'AUTHORIZATION_PACKET_MISMATCH');
  check(auth.corpusSha256 === EXPECTED_CORPUS_SHA256, 'AUTHORIZATION_CORPUS_MISMATCH');
  check(auth.launcherR1ManifestSha256 === EXPECTED_R1_MANIFEST_SHA256, 'AUTHORIZATION_R1_MISMATCH');
  check(auth.model === EXPECTED_MODEL, 'AUTHORIZATION_MODEL_MISMATCH');
  check(auth.project === EXPECTED_PROJECT, 'AUTHORIZATION_PROJECT_MISMATCH');
  check(auth.limits && auth.limits.maxAttempts === 6 && auth.limits.maxAttemptsPerUtcDay === 2, 'AUTHORIZATION_LIMITS_MISMATCH');
  check(auth.limits.maxInFlight === 1 && auth.limits.retriesAllowed === 0 && auth.limits.fallbacksAllowed === 0, 'AUTHORIZATION_LIMITS_MISMATCH');
  check(auth.limits.paidUsageAllowed === false && auth.limits.applicationActivationAllowed === false && auth.limits.experimentExecutionAllowed === false, 'AUTHORIZATION_SAFETY_MISMATCH');

  if (requireApproved) {
    check(auth.r2ReviewApproved === true, 'R2_OWNER_REVIEW_NOT_APPROVED');
    check(typeof auth.r2ManifestSha256Approved === 'string' && /^[a-f0-9]{64}$/.test(auth.r2ManifestSha256Approved), 'R2_MANIFEST_NOT_APPROVED');
    if (expectedR2ManifestSha256) {
      check(auth.r2ManifestSha256Approved === expectedR2ManifestSha256, 'R2_MANIFEST_APPROVAL_MISMATCH');
    }
  }

  if (caseId !== null) {
    const scheduledDate = auth.caseSchedule && auth.caseSchedule[caseId];
    check(typeof scheduledDate === 'string' && auth.scheduledUtcDates.includes(scheduledDate), 'UNKNOWN_OR_UNSCHEDULED_CASE');
    if (utcNowMs !== null) {
      check(day(utcNowMs) === scheduledDate, 'OUTSIDE_AUTHORIZED_UTC_DATE');
    }
  }
  return true;
}

function verifyAttestation(attestation, utcNowMs) {
  check(attestation && typeof attestation === 'object', 'ATTESTATION_MISSING');
  check(attestation.project === EXPECTED_PROJECT, 'ATTESTATION_PROJECT_MISMATCH');
  check(attestation.model === EXPECTED_MODEL, 'ATTESTATION_MODEL_MISMATCH');
  check(attestation.billingLinked === false, 'BILLING_LINKED_REFUSED');
  check(attestation.freeTierOnly === true, 'FREE_TIER_REQUIRED');
  check(attestation.privacyConsentAccepted === true, 'PRIVACY_CONSENT_REQUIRED');
  const attestedMs = Date.parse(attestation.attestedAtUtc);
  check(Number.isFinite(attestedMs), 'ATTESTATION_TIMESTAMP_INVALID');
  check(attestedMs <= utcNowMs && utcNowMs - attestedMs <= MAX_ATTESTATION_AGE_MS, 'ATTESTATION_STALE');
  return true;
}

function verifySharedCapacity(capacity, utcNowMs) {
  check(capacity && typeof capacity === 'object', 'SHARED_CAPACITY_MISSING');
  const capturedMs = Date.parse(capacity.capturedAtUtc);
  check(Number.isFinite(capturedMs) && capturedMs <= utcNowMs && utcNowMs - capturedMs <= MAX_CAPACITY_AGE_MS, 'SHARED_CAPACITY_STALE');
  check(Number.isSafeInteger(capacity.assistantInFlight) && capacity.assistantInFlight === 0, 'ASSISTANT_CONCURRENT_REQUEST_ACTIVE');
  check(Number.isSafeInteger(capacity.investigationInFlight) && capacity.investigationInFlight === 0, 'INVESTIGATION_CONCURRENT_REQUEST_ACTIVE');
  check(Number.isSafeInteger(capacity.assistantDailyUsed) && capacity.assistantDailyUsed >= 0, 'ASSISTANT_USAGE_INVALID');
  check(Number.isSafeInteger(capacity.investigationDailyUsed) && capacity.investigationDailyUsed >= 0, 'INVESTIGATION_USAGE_INVALID');
  check(Number.isSafeInteger(capacity.sharedProviderDailyLimit) && capacity.sharedProviderDailyLimit > 0, 'SHARED_LIMIT_INVALID');
  check(
    capacity.assistantDailyUsed + capacity.investigationDailyUsed + 1 <= capacity.sharedProviderDailyLimit,
    'SHARED_PROVIDER_DAILY_BUDGET_EXHAUSTED',
  );
  // Confirm Assistant's StressForge daily limits were not altered or reset by this runner.
  check(capacity.redisResetPerformed === false, 'REDIS_RESET_FORBIDDEN');
  return true;
}

async function verifyModelAvailability({ apiKey, fetchImpl, timeoutMs = 8000 }) {
  check(typeof apiKey === 'string' && apiKey.trim().length >= 16, 'SERVER_API_KEY_MISSING');
  check(typeof fetchImpl === 'function', 'FETCH_IMPLEMENTATION_REQUIRED');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${EXPECTED_MODEL}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        'x-goog-api-key': apiKey,
        'accept': 'application/json',
      },
      signal: controller.signal,
    });
    check(res && res.status === 200, 'MODEL_UNAVAILABLE_HTTP');
    const text = await res.text();
    check(Buffer.byteLength(text, 'utf8') <= MAX_MODEL_RESPONSE_BYTES, 'MODEL_METADATA_OVERSIZED');
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      throw new Error('MODEL_METADATA_INVALID_JSON');
    }
    check(body && body.name === `models/${EXPECTED_MODEL}`, 'MODEL_IDENTITY_MISMATCH');
    check(
      Array.isArray(body.supportedGenerationMethods) && body.supportedGenerationMethods.includes('generateContent'),
      'MODEL_GENERATE_CONTENT_UNSUPPORTED',
    );
    return { verified: true, model: EXPECTED_MODEL };
  } finally {
    clearTimeout(timer);
  }
}

function rejectApiKeyInArgs(argv) {
  for (const arg of argv || []) {
    const s = String(arg);
    if (/api[-_]?key/i.test(s) || /^AIza[0-9A-Za-z_-]{20,}$/.test(s) || /key=/i.test(s)) {
      throw new Error('API_KEY_IN_CLI_ARGS_FORBIDDEN');
    }
  }
  return true;
}

function verifyServerOnlyEnv(env) {
  check(env && typeof env === 'object', 'ENV_MISSING');
  const key = env.GEMINI_API_KEY;
  check(typeof key === 'string' && key.trim().length >= 16, 'SERVER_API_KEY_MISSING');
  // Normal application Investigation flags must stay off during sidecar execution.
  check(env.AI_INVESTIGATION_GEMINI_ENABLED !== 'true', 'APP_INVESTIGATION_FLAG_MUST_STAY_OFF');
  check(env.AI_INVESTIGATION_LIVE_ENABLED !== 'true', 'APP_INVESTIGATION_LIVE_FLAG_MUST_STAY_OFF');
  return key.trim();
}

module.exports = {
  EXPECTED_PACKET_SHA256,
  EXPECTED_CORPUS_SHA256,
  EXPECTED_R1_MANIFEST_SHA256,
  EXPECTED_MODEL,
  EXPECTED_PROJECT,
  sha,
  check,
  day,
  verifyAuthorizationRecord,
  verifyAttestation,
  verifySharedCapacity,
  verifyModelAvailability,
  rejectApiKeyInArgs,
  verifyServerOnlyEnv,
};
