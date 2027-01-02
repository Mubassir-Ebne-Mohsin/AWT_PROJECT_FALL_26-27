'use strict';
// Preflight gate enforcement for V5 Launcher R9.
// Preserves V5 packet and R1-R8 untouched; requires unique boundRunId + boundInitHead on
// approved authorizations, verifies attested sharedQuotaTarget, checks actual app feature
// flags, and rejects secrets/credentials in CLI args.
const crypto = require('node:crypto');

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const check = (ok, code) => { if (!ok) throw new Error(code); };
const day = time => new Date(time).toISOString().slice(0, 10);

const EXPECTED_PACKET_SHA256 = '408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6';
const EXPECTED_CORPUS_SHA256 = '5b970ad43fd06309f95622c4f4465632c703ced96a269097d75ca99646e7a140';
const EXPECTED_R1_MANIFEST_SHA256 = '74fba75d86b60516d27251f8d332f03d7c9821fc830099b30c8772c41a84b3e5';
const EXPECTED_R2_MANIFEST_SHA256 = '1c7d29df493e4348cf4e777e5c70a3e426c9e5794faef01233143726f781d4e1';
const EXPECTED_R3_MANIFEST_SHA256 = '9a0f3e36c1bf4bdba49c00874d42d4fb8f59b05d67ac68a2bd3e2216adfff0b8';
const EXPECTED_R4_MANIFEST_SHA256 = '1e037fb2c43c6f96b20b07f6e88659c4237dd63374e31eebc72b2b2d64a7196b';
const EXPECTED_R5_MANIFEST_SHA256 = 'f597ffe817ce212c9baa7a412bc66242d06c2aec1ce879aee9543210b8c61deb';
const EXPECTED_R6_MANIFEST_SHA256 = 'fb5a5cd236a347a31d0d269a557d42e3f0306a00676102c5866dd352aa791d3f';
const EXPECTED_R7_MANIFEST_SHA256 = '0dbb71e3af9d5986271683a5d653c5bf4c54b35afdb5ba27b2c34ea656c3d5fb';
const EXPECTED_R8_MANIFEST_SHA256 = '9c2afbcb5485dfc284b23a7485af1949d73a3a98ef9de0765cb5f662ab2c29ff';
const EXPECTED_MODEL = 'gemini-3.5-flash-lite';
const EXPECTED_PROJECT = 'stressforge-local';
const MAX_ATTESTATION_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_MODEL_RESPONSE_BYTES = 65536;
const RUN_ID_RE = /^v5-r9-[a-f0-9]{32}$/;

function verifyAuthorizationRecord(auth, options = {}) {
  const {
    requireApproved = true,
    expectedR9ManifestSha256 = null,
    expectedRunId = null,
    expectedInitHead = null,
    caseId = null,
    utcNowMs = null,
  } = options;
  check(auth && typeof auth === 'object', 'AUTHORIZATION_MISSING');
  check(auth.format === 'stressforge-ai-investigation-v5-owner-authorization-r9-v1', 'AUTHORIZATION_FORMAT_MISMATCH');
  check(auth.scope === 'V5_SYNTHETIC_INVESTIGATION_EVALUATION_ONLY', 'AUTHORIZATION_SCOPE_MISMATCH');
  check(auth.packetSha256 === EXPECTED_PACKET_SHA256, 'AUTHORIZATION_PACKET_MISMATCH');
  check(auth.corpusSha256 === EXPECTED_CORPUS_SHA256, 'AUTHORIZATION_CORPUS_MISMATCH');
  check(auth.launcherR1ManifestSha256 === EXPECTED_R1_MANIFEST_SHA256, 'AUTHORIZATION_R1_MISMATCH');
  check(auth.preservedR2ManifestSha256 === EXPECTED_R2_MANIFEST_SHA256, 'AUTHORIZATION_R2_MISMATCH');
  check(auth.preservedR3ManifestSha256 === EXPECTED_R3_MANIFEST_SHA256, 'AUTHORIZATION_R3_MISMATCH');
  check(auth.preservedR4ManifestSha256 === EXPECTED_R4_MANIFEST_SHA256, 'AUTHORIZATION_R4_MISMATCH');
  check(auth.preservedR5ManifestSha256 === EXPECTED_R5_MANIFEST_SHA256, 'AUTHORIZATION_R5_MISMATCH');
  check(auth.preservedR6ManifestSha256 === EXPECTED_R6_MANIFEST_SHA256, 'AUTHORIZATION_R6_MISMATCH');
  check(auth.preservedR7ManifestSha256 === EXPECTED_R7_MANIFEST_SHA256, 'AUTHORIZATION_R7_MISMATCH');
  check(auth.preservedR8ManifestSha256 === EXPECTED_R8_MANIFEST_SHA256, 'AUTHORIZATION_R8_MISMATCH');
  check(auth.model === EXPECTED_MODEL, 'AUTHORIZATION_MODEL_MISMATCH');
  check(auth.project === EXPECTED_PROJECT, 'AUTHORIZATION_PROJECT_MISMATCH');
  check(auth.limits && auth.limits.maxAttempts === 6 && auth.limits.maxAttemptsPerUtcDay === 2, 'AUTHORIZATION_LIMITS_MISMATCH');
  check(auth.limits.maxInFlight === 1 && auth.limits.retriesAllowed === 0 && auth.limits.fallbacksAllowed === 0, 'AUTHORIZATION_LIMITS_MISMATCH');
  check(auth.limits.paidUsageAllowed === false && auth.limits.applicationActivationAllowed === false && auth.limits.experimentExecutionAllowed === false, 'AUTHORIZATION_SAFETY_MISMATCH');

  if (requireApproved) {
    check(auth.r9ReviewApproved === true, 'R9_OWNER_REVIEW_NOT_APPROVED');
    check(typeof auth.r9ManifestSha256Approved === 'string' && /^[a-f0-9]{64}$/.test(auth.r9ManifestSha256Approved), 'R9_MANIFEST_NOT_APPROVED');
    if (expectedR9ManifestSha256) {
      check(auth.r9ManifestSha256Approved === expectedR9ManifestSha256, 'R9_MANIFEST_APPROVAL_MISMATCH');
    }
    check(typeof auth.boundRunId === 'string' && RUN_ID_RE.test(auth.boundRunId), 'AUTHORIZATION_RUN_ID_NOT_BOUND');
    check(typeof auth.boundInitHead === 'string' && /^[a-f0-9]{64}$/.test(auth.boundInitHead), 'AUTHORIZATION_INIT_HEAD_NOT_BOUND');
    if (expectedRunId !== null) {
      check(auth.boundRunId === expectedRunId, 'AUTHORIZATION_RUN_ID_MISMATCH');
    }
    if (expectedInitHead !== null) {
      check(auth.boundInitHead === expectedInitHead, 'AUTHORIZATION_INIT_HEAD_MISMATCH');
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
  check(attestation.redisResetPerformed === false, 'REDIS_RESET_FORBIDDEN');
  check(attestation.sharedQuotaTarget && typeof attestation.sharedQuotaTarget === 'object', 'ATTESTED_QUOTA_TARGET_REQUIRED');
  const attestedMs = Date.parse(attestation.attestedAtUtc);
  check(Number.isFinite(attestedMs), 'ATTESTATION_TIMESTAMP_INVALID');
  check(attestedMs <= utcNowMs && utcNowMs - attestedMs <= MAX_ATTESTATION_AGE_MS, 'ATTESTATION_STALE');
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
    if (/^rediss?:\/\/[^/]*@/i.test(s)) {
      throw new Error('REDIS_CREDENTIALS_IN_CLI_ARGS_FORBIDDEN');
    }
  }
  return true;
}

function verifyServerOnlyEnv(env) {
  check(env && typeof env === 'object', 'ENV_MISSING');
  const key = env.GEMINI_API_KEY;
  check(typeof key === 'string' && key.trim().length >= 16, 'SERVER_API_KEY_MISSING');
  check(env.AI_INVESTIGATION_ENABLED !== 'true', 'APP_INVESTIGATION_FLAG_MUST_STAY_OFF');
  check(env.AI_INVESTIGATION_LIVE_ENABLED !== 'true', 'APP_INVESTIGATION_LIVE_FLAG_MUST_STAY_OFF');
  check(env.AI_CHAT_LIVE_ENABLED !== 'true', 'ASSISTANT_LIVE_FLAG_MUST_STAY_OFF');
  check(env.AI_INVESTIGATION_GEMINI_ENABLED !== 'true', 'LEGACY_INVESTIGATION_FLAG_MUST_STAY_OFF');
  return key.trim();
}

module.exports = {
  EXPECTED_PACKET_SHA256,
  EXPECTED_CORPUS_SHA256,
  EXPECTED_R1_MANIFEST_SHA256,
  EXPECTED_R2_MANIFEST_SHA256,
  EXPECTED_R3_MANIFEST_SHA256,
  EXPECTED_R4_MANIFEST_SHA256,
  EXPECTED_R5_MANIFEST_SHA256,
  EXPECTED_R6_MANIFEST_SHA256,
  EXPECTED_R7_MANIFEST_SHA256,
  EXPECTED_R8_MANIFEST_SHA256,
  EXPECTED_MODEL,
  EXPECTED_PROJECT,
  sha,
  check,
  day,
  verifyAuthorizationRecord,
  verifyAttestation,
  verifyModelAvailability,
  rejectApiKeyInArgs,
  verifyServerOnlyEnv,
};
