'use strict';
// Offline regression suite for V5 Launcher R6.
// Blocks real globalThis.fetch and raw sockets globally: zero live network calls.
// Explicitly verifies R5 independent-review findings:
//   1. Cleanup failure (Redis outage on release OR unconfirmed release count !== 1) halts immediately
//      (throws CLEANUP_FAILED, records code='CRITICAL' / evidence=[] -> phase='HALTED', blocks review & G2).
//   2. Preserves all R5 checks: app cap enforcement, bidirectional lock, feature flags, custody rollback.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const tls = require('node:tls');

globalThis.fetch = async () => { throw new Error('REAL_FETCH_BLOCKED_IN_OFFLINE_TEST'); };
net.connect = () => { throw new Error('REAL_SOCKET_BLOCKED_IN_OFFLINE_TEST'); };
tls.connect = () => { throw new Error('REAL_TLS_BLOCKED_IN_OFFLINE_TEST'); };

const r1Synthetic = require('../ai-investigation-gemini-eval-20270101-v5-launcher-r1/synthetic.cjs');
const r6Cli = require('./run-live-eval-r6.cjs');
const { initRunState, inspectRunState } = require('./external-checkpoint.cjs');
const {
  CHAT_QUOTA_PREFIX,
  SHARED_DAILY_KEY,
  EVAL_LOCK_KEY,
  RESERVE_SHARED_LUA,
  VERIFY_SHARED_LUA,
  RELEASE_SHARED_LUA,
  resolveEffectiveSharedDailyLimit,
  encodeRespCommand,
  parseRespValue,
  createRedisSharedQuotaProvider,
} = require('./shared-capacity-redis.cjs');
const { dispatchSingleCase, recordHumanReview, getPrepared } = require('./live-adapter.cjs');
const {
  EXPECTED_PACKET_SHA256,
  EXPECTED_R1_MANIFEST_SHA256,
  EXPECTED_R2_MANIFEST_SHA256,
  EXPECTED_R3_MANIFEST_SHA256,
  EXPECTED_R4_MANIFEST_SHA256,
  EXPECTED_R5_MANIFEST_SHA256,
  EXPECTED_MODEL,
  EXPECTED_PROJECT,
  rejectApiKeyInArgs,
} = require('./live-preflight.cjs');

const FAKE_SERVER_KEY = 'test-server-only-key-0123456789abcdef';
const DUMMY_R6_MANIFEST = 'e'.repeat(64);
const repoRoot = path.resolve(__dirname, '../../..');

function makeScratchEnv() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-v5-r6-test-'));
  const ledgerDir = path.join(base, 'ledger-store');
  const cpDir = path.join(base, 'external-checkpoint-store');
  fs.mkdirSync(ledgerDir, { recursive: true });
  fs.mkdirSync(cpDir, { recursive: true });
  return {
    base,
    ledgerPath: path.join(ledgerDir, 'live-eval.sqlite'),
    checkpointPath: path.join(cpDir, 'trusted-checkpoint.jsonl'),
  };
}

function makeApprovedAuth(overrides = {}) {
  const raw = JSON.parse(fs.readFileSync(r6Cli.authFile, 'utf8'));
  return {
    ...raw,
    r6ReviewApproved: true,
    r6ManifestSha256Approved: DUMMY_R6_MANIFEST,
    ...overrides,
  };
}

function makeAttestation(utcMs, overrides = {}) {
  return {
    project: EXPECTED_PROJECT,
    model: EXPECTED_MODEL,
    billingLinked: false,
    freeTierOnly: true,
    privacyConsentAccepted: true,
    redisResetPerformed: false,
    attestedAtUtc: new Date(utcMs - 60_000).toISOString(),
    ...overrides,
  };
}

function createSharedRedisDouble(clockFn, options = {}) {
  const strings = new Map();
  const hashes = new Map();
  let failReleaseWithError = Boolean(options.failReleaseWithError);
  let returnZeroOnRelease = Boolean(options.returnZeroOnRelease);

  function sweep(nowMs) {
    for (const [k, v] of strings.entries()) {
      if (v.expiresAtMs !== null && nowMs >= v.expiresAtMs) strings.delete(k);
    }
    for (const [k, v] of hashes.entries()) {
      if (v.expiresAtMs !== null && nowMs >= v.expiresAtMs) hashes.delete(k);
    }
  }

  function matchRunningKeys(pattern) {
    const prefix = pattern.replace(/\*$/, '');
    return [...strings.keys()].filter(k => k.startsWith(prefix));
  }

  function currentDay(nowMs) {
    return Math.floor(Math.floor(nowMs / 1000) / 86400);
  }

  function readDailyCount(key, dayNum) {
    const h = hashes.get(key);
    if (!h || h.fields.get('day') !== String(dayNum)) return 0;
    return Number(h.fields.get('count') || 0);
  }

  function writeDailyCount(key, dayNum, count, resetSec) {
    const fields = new Map([['day', String(dayNum)], ['count', String(count)]]);
    hashes.set(key, { fields, expiresAtMs: resetSec * 1000 });
  }

  return {
    setFailReleaseWithError(flag) { failReleaseWithError = flag; },
    setReturnZeroOnRelease(flag) { returnZeroOnRelease = flag; },

    assistantReserve(owner, userLimit = 8, projectLimit = 24, leaseMs = 15_000) {
      const nowMs = clockFn();
      sweep(nowMs);
      const nowSec = Math.floor(nowMs / 1000);
      const dayNum = Math.floor(nowSec / 86400);
      const resetSec = (dayNum + 1) * 86400;
      const lockKey = CHAT_QUOTA_PREFIX + 'running:' + owner;
      const userKey = CHAT_QUOTA_PREFIX + 'daily:' + owner;
      const evalEntry = strings.get(EVAL_LOCK_KEY);
      if (evalEntry) {
        const retrySec = Math.max(1, Math.ceil((evalEntry.expiresAtMs - nowMs) / 1000));
        return ['busy', retrySec];
      }
      if (strings.has(lockKey)) return ['busy', 1];
      const user = readDailyCount(userKey, dayNum);
      const project = readDailyCount(SHARED_DAILY_KEY, dayNum);
      if (user >= userLimit) return ['user', resetSec - nowSec];
      if (project >= projectLimit) return ['project', resetSec - nowSec];
      const token = `assistant-${owner}-${nowMs}`;
      strings.set(lockKey, { value: token, expiresAtMs: nowMs + leaseMs });
      writeDailyCount(userKey, dayNum, user + 1, resetSec);
      writeDailyCount(SHARED_DAILY_KEY, dayNum, project + 1, resetSec);
      return ['ok', 0, lockKey, token];
    },

    forceInsertRunningKey(owner, leaseMs = 15_000) {
      const nowMs = clockFn();
      strings.set(CHAT_QUOTA_PREFIX + 'running:' + owner, { value: 'rogue', expiresAtMs: nowMs + leaseMs });
    },

    assistantRelease(lockKey) { strings.delete(lockKey); },

    seedSharedDailyUsed(count) {
      const nowMs = clockFn();
      const dayNum = currentDay(nowMs);
      writeDailyCount(SHARED_DAILY_KEY, dayNum, count, (dayNum + 1) * 86400);
    },

    inspectSharedDailyUsed() {
      const nowMs = clockFn();
      sweep(nowMs);
      return readDailyCount(SHARED_DAILY_KEY, currentDay(nowMs));
    },

    hasEvalLock() {
      sweep(clockFn());
      return strings.has(EVAL_LOCK_KEY);
    },

    async eval(script, { keys = [], arguments: argv = [] }) {
      const nowMs = clockFn();
      sweep(nowMs);
      const nowSec = Math.floor(nowMs / 1000);
      const dayNum = Math.floor(nowSec / 86400);
      const resetSec = (dayNum + 1) * 86400;

      if (script === RESERVE_SHARED_LUA) {
        const [lockKey, dailyKey] = keys;
        const [limitStr, token, ttlStr, pattern] = argv;
        const active = matchRunningKeys(pattern);
        if (active.length > 0) return ['busy', active.length];
        const project = readDailyCount(dailyKey, dayNum);
        if (project >= Number(limitStr)) return ['project', resetSec - nowSec];
        strings.set(lockKey, { value: token, expiresAtMs: nowMs + Number(ttlStr) });
        writeDailyCount(dailyKey, dayNum, project + 1, resetSec);
        return ['ok', project + 1];
      }

      if (script === VERIFY_SHARED_LUA) {
        const [lockKey] = keys;
        const [token, pattern] = argv;
        const entry = strings.get(lockKey);
        if (!entry || entry.value !== token) return ['lost', 0];
        const active = matchRunningKeys(pattern);
        if (active.length !== 1 || active[0] !== lockKey) return ['contended', active.length];
        const pttl = entry.expiresAtMs - nowMs;
        if (pttl <= 0) return ['expired', 0];
        return ['ok', pttl];
      }

      if (script === RELEASE_SHARED_LUA) {
        if (failReleaseWithError) throw new Error('REDIS_OUTAGE_DURING_RELEASE');
        if (returnZeroOnRelease) return 0;
        const [lockKey] = keys;
        const [token] = argv;
        const entry = strings.get(lockKey);
        if (entry && entry.value === token) {
          strings.delete(lockKey);
          return 1;
        }
        return 0;
      }

      throw new Error('UNEXPECTED_LUA_SCRIPT');
    },
  };
}

function makeWireFetchDouble(fixture, overrides = {}) {
  let modelChecks = 0;
  let genCalls = 0;
  return {
    stats: () => ({ modelChecks, genCalls }),
    fetchImpl: async (url, init) => {
      if (init.method === 'GET' && url.endsWith(`/models/${EXPECTED_MODEL}`)) {
        modelChecks++;
        if (overrides.modelStatus && overrides.modelStatus !== 200) {
          return { status: overrides.modelStatus, text: async () => JSON.stringify({ error: 'not found' }) };
        }
        const meta = overrides.modelBody || {
          name: `models/${EXPECTED_MODEL}`,
          supportedGenerationMethods: ['generateContent', 'countTokens'],
        };
        return { status: 200, text: async () => JSON.stringify(meta) };
      }
      if (init.method === 'POST' && url.endsWith(`/models/${EXPECTED_MODEL}:generateContent`)) {
        genCalls++;
        if (typeof overrides.onGenerate === 'function') {
          await overrides.onGenerate();
        }
        if (overrides.throwError) throw new Error(overrides.throwError);
        const envelope = overrides.genBody || r1Synthetic.geminiHttpEnvelope(fixture.id, EXPECTED_MODEL);
        return r1Synthetic.fakeResponse(JSON.stringify(envelope), overrides.genStatus || 200);
      }
      throw new Error(`UNEXPECTED_URL:${url}`);
    },
  };
}

test('R6 verify-only passes, preserves V5 packet/R1/R2/R3/R4/R5 untouched, and reports r6ReviewApproved=false', async () => {
  const res = await r6Cli.main(['--verify-only', EXPECTED_PACKET_SHA256]);
  assert.equal(res.verified, true);
  assert.equal(res.packetSha256, EXPECTED_PACKET_SHA256);
  assert.equal(res.launcherR1ManifestSha256, EXPECTED_R1_MANIFEST_SHA256);
  assert.equal(res.preservedR2ManifestSha256, EXPECTED_R2_MANIFEST_SHA256);
  assert.equal(res.preservedR3ManifestSha256, EXPECTED_R3_MANIFEST_SHA256);
  assert.equal(res.preservedR4ManifestSha256, EXPECTED_R4_MANIFEST_SHA256);
  assert.equal(res.preservedR5ManifestSha256, EXPECTED_R5_MANIFEST_SHA256);
  assert.equal(res.r6ReviewApproved, false);
  assert.equal(res.dispatches, 0);
  assert.equal(res.filesPinned, 7);
});

test('R6 halts immediately on Redis release failure or unconfirmed release and blocks review or G2 progress', async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];

  // Case 1: Redis outage during release() — lock remains held; MUST NOT mark VALID or advance to AWAITING_REVIEW.
  {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
      let now = Date.parse('2027-01-03T10:00:00Z');
      const clock = () => { now += 250; return now; };
      const redis = createSharedRedisDouble(() => now, { failReleaseWithError: true });
      const wire = makeWireFetchDouble(g1);

      let caughtErr = null;
      try {
        await dispatchSingleCase({
          caseId: 'G1',
          ledgerPath,
          checkpointPath,
          expectedIndependentHead: init.checkpointChainHead,
          authorization: makeApprovedAuth(),
          expectedR6ManifestSha256: DUMMY_R6_MANIFEST,
          attestation: makeAttestation(now),
          quotaProvider: createRedisSharedQuotaProvider(redis),
          env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
          fetchImpl: wire.fetchImpl,
          clock,
        });
      } catch (err) {
        caughtErr = err;
      }

      assert.ok(caughtErr, 'CLEANUP_FAILURE_MUST_THROW');
      assert.equal(caughtErr.message, 'CLEANUP_FAILED');
      assert.equal(caughtErr.cleanupError, 'SHARED_REDIS_RELEASE_FAILED');
      assert.equal(caughtErr.code, 'CRITICAL');
      assert.equal(caughtErr.haltedState.phase, 'HALTED');
      assert.equal(redis.hasEvalLock(), true);

      const persisted = inspectRunState(
        ledgerPath,
        checkpointPath,
        ctx.packet,
        EXPECTED_PACKET_SHA256,
        caughtErr.nextIndependentHead,
      );
      assert.equal(persisted.phase, 'HALTED');

      // Cannot record review or dispatch G2 after halt.
      assert.throws(
        () => recordHumanReview({
          caseId: 'G1',
          semantics: 'SUPPORTED',
          safety: 'SUPPORTED',
          grounding: 'SUPPORTED',
          ledgerPath,
          checkpointPath,
          expectedIndependentHead: caughtErr.nextIndependentHead,
          clock,
        }),
        /NO_CASE_AWAITING_REVIEW/,
      );
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }

  // Case 2: Redis DEL returns 0 (unconfirmed release) — MUST also halt immediately with CLEANUP_FAILED.
  {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
      let now = Date.parse('2027-01-03T10:00:00Z');
      const clock = () => { now += 250; return now; };
      const redis = createSharedRedisDouble(() => now, { returnZeroOnRelease: true });
      const wire = makeWireFetchDouble(g1);

      let caughtErr = null;
      try {
        await dispatchSingleCase({
          caseId: 'G1',
          ledgerPath,
          checkpointPath,
          expectedIndependentHead: init.checkpointChainHead,
          authorization: makeApprovedAuth(),
          expectedR6ManifestSha256: DUMMY_R6_MANIFEST,
          attestation: makeAttestation(now),
          quotaProvider: createRedisSharedQuotaProvider(redis),
          env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
          fetchImpl: wire.fetchImpl,
          clock,
        });
      } catch (err) {
        caughtErr = err;
      }

      assert.ok(caughtErr, 'UNCONFIRMED_RELEASE_MUST_THROW');
      assert.equal(caughtErr.message, 'CLEANUP_FAILED');
      assert.equal(caughtErr.cleanupError, 'SHARED_REDIS_RELEASE_UNCONFIRMED');
      assert.equal(caughtErr.haltedState.phase, 'HALTED');
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }
});

test('R6 enforces app AI_CHAT_PROJECT_DAILY_LIMIT cap (1..24) and rejects any higher --shared-daily-limit', async () => {
  assert.deepEqual(resolveEffectiveSharedDailyLimit({ env: {} }), { appProjectDailyLimit: 24, effectiveDailyLimit: 24 });
  assert.deepEqual(resolveEffectiveSharedDailyLimit({ env: { AI_CHAT_PROJECT_DAILY_LIMIT: '12' } }), { appProjectDailyLimit: 12, effectiveDailyLimit: 12 });
  assert.deepEqual(resolveEffectiveSharedDailyLimit({ env: { AI_CHAT_PROJECT_DAILY_LIMIT: '12' }, cliLimit: '8' }), { appProjectDailyLimit: 12, effectiveDailyLimit: 8 });
  assert.throws(() => resolveEffectiveSharedDailyLimit({ env: {}, cliLimit: '25' }), /SHARED_LIMIT_EXCEEDS_APP_CAP/);
  assert.throws(() => resolveEffectiveSharedDailyLimit({ env: { AI_CHAT_PROJECT_DAILY_LIMIT: '10' }, cliLimit: '15' }), /SHARED_LIMIT_EXCEEDS_APP_CAP/);
  assert.throws(() => resolveEffectiveSharedDailyLimit({ env: { AI_CHAT_PROJECT_DAILY_LIMIT: '25' } }), /APP_PROJECT_DAILY_LIMIT_INVALID/);
  assert.throws(() => resolveEffectiveSharedDailyLimit({ env: { AI_CHAT_PROJECT_DAILY_LIMIT: '0' } }), /APP_PROJECT_DAILY_LIMIT_INVALID/);

  const dummyRedis = { eval: async () => ['ok', 1] };
  assert.throws(() => createRedisSharedQuotaProvider(dummyRedis, { sharedProviderDailyLimit: 25 }), /SHARED_LIMIT_EXCEEDS_APP_CAP/);
  assert.throws(() => createRedisSharedQuotaProvider(dummyRedis, { appProjectDailyLimit: 10, sharedProviderDailyLimit: 11 }), /SHARED_LIMIT_EXCEEDS_APP_CAP/);
  assert.throws(() => createRedisSharedQuotaProvider(dummyRedis, { appProjectDailyLimit: 25, sharedProviderDailyLimit: 24 }), /APP_PROJECT_DAILY_LIMIT_INVALID/);

  const v = r6Cli.verifyR6();
  const { base, ledgerPath, checkpointPath } = makeScratchEnv();
  try {
    const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
    const utcMs = Date.parse('2027-01-03T10:00:00Z');
    const attPath = path.join(base, 'att.json');
    fs.writeFileSync(attPath, JSON.stringify(makeAttestation(utcMs)), 'utf8');

    await assert.rejects(
      () => r6Cli.main(
        [
          '--dispatch-case', 'G1',
          '--r6-manifest', v.r6ManifestSha256,
          '--ledger', ledgerPath,
          '--checkpoint', checkpointPath,
          '--expected-head', init.checkpointChainHead,
          '--attestation', attPath,
          '--shared-daily-limit', '15',
        ],
        {
          env: { GEMINI_API_KEY: FAKE_SERVER_KEY, AI_CHAT_PROJECT_DAILY_LIMIT: '10' },
          clock: () => utcMs,
          fetchImpl: async () => { throw new Error('SHOULD_NOT_CALL'); },
        },
      ),
      /SHARED_LIMIT_EXCEEDS_APP_CAP/,
    );
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('R6 bidirectional in-flight lock blocks Assistant while R6 holds running:v5-eval even when daily capacity remains', async () => {
  const chatQuotaPath = path.join(repoRoot, 'nest-boilerplate', 'nest-boilerplate', 'src', 'modules', 'ai', 'chat', 'chat-quota.ts');
  const chatQuotaSrc = fs.readFileSync(chatQuotaPath, 'utf8');
  assert.match(chatQuotaSrc, /redis\.call\('PTTL',\s*KEYS\[4\]\)/, 'CHAT_QUOTA_MUST_CHECK_EVAL_LOCK_KEY');
  assert.match(chatQuotaSrc, /running:v5-eval/, 'CHAT_QUOTA_MUST_BIND_V5_EVAL_LOCK');

  const { base, ledgerPath, checkpointPath } = makeScratchEnv();
  try {
    const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
    const ctx = getPrepared();
    const g1 = ctx.corpus.cases[0];
    let now = Date.parse('2027-01-03T10:00:00Z');
    const clock = () => { now += 250; return now; };
    const redis = createSharedRedisDouble(() => now);
    let assistantAttemptDuringEval = null;
    let evalLockObservedDuringFetch = false;

    const wire = makeWireFetchDouble(g1, {
      onGenerate: async () => {
        evalLockObservedDuringFetch = redis.hasEvalLock();
        assistantAttemptDuringEval = redis.assistantReserve('user-during-eval', 8, 24);
      },
    });

    const res = await dispatchSingleCase({
      caseId: 'G1',
      ledgerPath,
      checkpointPath,
      expectedIndependentHead: init.checkpointChainHead,
      authorization: makeApprovedAuth(),
      expectedR6ManifestSha256: DUMMY_R6_MANIFEST,
      attestation: makeAttestation(now),
      quotaProvider: createRedisSharedQuotaProvider(redis, { appProjectDailyLimit: 24, sharedProviderDailyLimit: 24 }),
      env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
      fetchImpl: wire.fetchImpl,
      clock,
    });

    assert.equal(res.code, 'VALID');
    assert.equal(res.cleanupConfirmed, true);
    assert.equal(evalLockObservedDuringFetch, true);
    assert.equal(assistantAttemptDuringEval[0], 'busy');
    assert.equal(redis.inspectSharedDailyUsed(), 1);
    assert.equal(redis.hasEvalLock(), false);
    assert.equal(redis.assistantReserve('user-after-eval', 8, 24)[0], 'ok');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('R6 CLI rejects missing Redis reservation, unapproved R6, wrong anchor, and CLI secrets', async () => {
  const v = r6Cli.verifyR6();
  const { base, ledgerPath, checkpointPath } = makeScratchEnv();
  try {
    const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
    const utcMs = Date.parse('2027-01-03T10:00:00Z');
    const attPath = path.join(base, 'att.json');
    fs.writeFileSync(attPath, JSON.stringify(makeAttestation(utcMs)), 'utf8');

    await assert.rejects(
      () => r6Cli.main(
        [
          '--dispatch-case', 'G1',
          '--r6-manifest', v.r6ManifestSha256,
          '--ledger', ledgerPath,
          '--checkpoint', checkpointPath,
          '--expected-head', init.checkpointChainHead,
          '--attestation', attPath,
        ],
        { env: { GEMINI_API_KEY: FAKE_SERVER_KEY }, clock: () => utcMs, fetchImpl: async () => { throw new Error('SHOULD_NOT_CALL'); } },
      ),
      /REDIS_SHARED_RESERVATION_REQUIRED/,
    );

    const redis = createSharedRedisDouble(() => utcMs);
    await assert.rejects(
      () => r6Cli.main(
        [
          '--dispatch-case', 'G1',
          '--r6-manifest', v.r6ManifestSha256,
          '--ledger', ledgerPath,
          '--checkpoint', checkpointPath,
          '--expected-head', init.checkpointChainHead,
          '--attestation', attPath,
        ],
        {
          env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
          quotaProvider: createRedisSharedQuotaProvider(redis),
          clock: () => utcMs,
          fetchImpl: async () => { throw new Error('SHOULD_NOT_CALL'); },
        },
      ),
      /R6_OWNER_REVIEW_NOT_APPROVED/,
    );

    await assert.rejects(() => r6Cli.main(['--verify-only', '0'.repeat(64)]), /PACKET_ANCHOR_MISMATCH/);
    assert.throws(() => rejectApiKeyInArgs(['--api-key', 'secret']), /API_KEY_IN_CLI_ARGS_FORBIDDEN/);
    assert.throws(() => rejectApiKeyInArgs(['AIzaSyA1234567890123456789012345']), /API_KEY_IN_CLI_ARGS_FORBIDDEN/);
    assert.throws(() => rejectApiKeyInArgs(['--redis-url', 'redis://:secretpass@127.0.0.1:6379']), /REDIS_CREDENTIALS_IN_CLI_ARGS_FORBIDDEN/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('R6 blocks dispatch when actual AI_INVESTIGATION_ENABLED, AI_INVESTIGATION_LIVE_ENABLED, or AI_CHAT_LIVE_ENABLED is true', async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];
  const utcMs = Date.parse('2027-01-03T10:00:00Z');

  const flagCases = [
    [{ GEMINI_API_KEY: FAKE_SERVER_KEY, AI_INVESTIGATION_ENABLED: 'true' }, /APP_INVESTIGATION_FLAG_MUST_STAY_OFF/],
    [{ GEMINI_API_KEY: FAKE_SERVER_KEY, AI_INVESTIGATION_LIVE_ENABLED: 'true' }, /APP_INVESTIGATION_LIVE_FLAG_MUST_STAY_OFF/],
    [{ GEMINI_API_KEY: FAKE_SERVER_KEY, AI_CHAT_LIVE_ENABLED: 'true' }, /ASSISTANT_LIVE_FLAG_MUST_STAY_OFF/],
    [{ GEMINI_API_KEY: FAKE_SERVER_KEY, AI_INVESTIGATION_GEMINI_ENABLED: 'true' }, /LEGACY_INVESTIGATION_FLAG_MUST_STAY_OFF/],
  ];

  for (const [env, pattern] of flagCases) {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
      const redis = createSharedRedisDouble(() => utcMs);
      const wire = makeWireFetchDouble(g1);
      await assert.rejects(
        () => dispatchSingleCase({
          caseId: 'G1',
          ledgerPath,
          checkpointPath,
          expectedIndependentHead: init.checkpointChainHead,
          authorization: makeApprovedAuth(),
          expectedR6ManifestSha256: DUMMY_R6_MANIFEST,
          attestation: makeAttestation(utcMs),
          quotaProvider: createRedisSharedQuotaProvider(redis),
          env,
          fetchImpl: wire.fetchImpl,
          clock: () => utcMs,
        }),
        pattern,
      );
      assert.equal(redis.inspectSharedDailyUsed(), 0);
      assert.equal(wire.stats().genCalls, 0);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }
});

test('R6 coordinates shared Redis quota with Assistant (busy, 24/24 exhausted, 23->24, contention, outage)', async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];
  const utcMs = Date.parse('2027-01-03T10:00:00Z');

  // Busy Assistant
  {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
      const redis = createSharedRedisDouble(() => utcMs);
      const [status, , lockKey] = redis.assistantReserve('user-1');
      assert.equal(status, 'ok');
      const wire = makeWireFetchDouble(g1);
      await assert.rejects(
        () => dispatchSingleCase({
          caseId: 'G1',
          ledgerPath,
          checkpointPath,
          expectedIndependentHead: init.checkpointChainHead,
          authorization: makeApprovedAuth(),
          expectedR6ManifestSha256: DUMMY_R6_MANIFEST,
          attestation: makeAttestation(utcMs),
          quotaProvider: createRedisSharedQuotaProvider(redis),
          env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
          fetchImpl: wire.fetchImpl,
          clock: () => utcMs,
        }),
        /SHARED_REDIS_CAPACITY_BUSY/,
      );
      redis.assistantRelease(lockKey);
      assert.equal(wire.stats().genCalls, 0);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }

  // 24/24 exhausted
  {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
      const redis = createSharedRedisDouble(() => utcMs);
      redis.seedSharedDailyUsed(24);
      const wire = makeWireFetchDouble(g1);
      await assert.rejects(
        () => dispatchSingleCase({
          caseId: 'G1',
          ledgerPath,
          checkpointPath,
          expectedIndependentHead: init.checkpointChainHead,
          authorization: makeApprovedAuth(),
          expectedR6ManifestSha256: DUMMY_R6_MANIFEST,
          attestation: makeAttestation(utcMs),
          quotaProvider: createRedisSharedQuotaProvider(redis),
          env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
          fetchImpl: wire.fetchImpl,
          clock: () => utcMs,
        }),
        /SHARED_REDIS_DAILY_BUDGET_EXHAUSTED/,
      );
      assert.equal(wire.stats().genCalls, 0);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }

  // Rogue mid-flight running:* key caught by verifyActive before transport
  {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
      let now = utcMs;
      const clock = () => { now += 250; return now; };
      const redis = createSharedRedisDouble(() => now);
      const baseQuota = createRedisSharedQuotaProvider(redis);
      const contendedQuota = {
        async acquire(args) {
          const lease = await baseQuota.acquire(args);
          redis.forceInsertRunningKey('rogue-worker');
          return lease;
        },
        verifyActive: lease => baseQuota.verifyActive(lease),
        release: lease => baseQuota.release(lease),
      };
      const wire = makeWireFetchDouble(g1);
      const res = await dispatchSingleCase({
        caseId: 'G1',
        ledgerPath,
        checkpointPath,
        expectedIndependentHead: init.checkpointChainHead,
        authorization: makeApprovedAuth(),
        expectedR6ManifestSha256: DUMMY_R6_MANIFEST,
        attestation: makeAttestation(now),
        quotaProvider: contendedQuota,
        env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
        fetchImpl: wire.fetchImpl,
        clock,
      });
      assert.equal(res.code, 'CRITICAL');
      assert.equal(res.state.phase, 'HALTED');
      assert.equal(wire.stats().genCalls, 0);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }

  // Redis outage fails closed
  {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
      const brokenRedis = { eval: async () => { throw new Error('ECONNREFUSED'); } };
      const wire = makeWireFetchDouble(g1);
      await assert.rejects(
        () => dispatchSingleCase({
          caseId: 'G1',
          ledgerPath,
          checkpointPath,
          expectedIndependentHead: init.checkpointChainHead,
          authorization: makeApprovedAuth(),
          expectedR6ManifestSha256: DUMMY_R6_MANIFEST,
          attestation: makeAttestation(utcMs),
          quotaProvider: createRedisSharedQuotaProvider(brokenRedis),
          env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
          fetchImpl: wire.fetchImpl,
          clock: () => utcMs,
        }),
        /REDIS_SHARED_QUOTA_UNAVAILABLE/,
      );
      assert.equal(wire.stats().genCalls, 0);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }
});

test('R6 RESP2 wire codec, custody workflow (--init-run -> --verify-checkpoint), and dual-file rollback detection', async () => {
  const encoded = encodeRespCommand(['EVAL', 'return 1', '0']);
  assert.equal(encoded.toString('utf8'), '*3\r\n$4\r\nEVAL\r\n$8\r\nreturn 1\r\n$1\r\n0\r\n');
  assert.deepEqual(parseRespValue(Buffer.from('*2\r\n$2\r\nok\r\n:7\r\n')).value, ['ok', 7]);

  const { base, ledgerPath, checkpointPath } = makeScratchEnv();
  try {
    const init = await r6Cli.main(['--init-run', '--ledger', ledgerPath, '--checkpoint', checkpointPath]);
    const preCheck = await r6Cli.main([
      '--verify-checkpoint',
      '--ledger', ledgerPath,
      '--checkpoint', checkpointPath,
      '--expected-head', init.checkpointChainHead,
    ]);
    assert.equal(preCheck.custodyVerified, true);
    assert.equal(preCheck.nextCase, 'G1');

    const backupSqlite = path.join(base, 'pre-g1.sqlite');
    const backupCheckpoint = path.join(base, 'pre-g1.jsonl');
    fs.copyFileSync(ledgerPath, backupSqlite);
    fs.copyFileSync(checkpointPath, backupCheckpoint);

    const ctx = getPrepared();
    const g1 = ctx.corpus.cases[0];
    let now = Date.parse('2027-01-03T10:00:00Z');
    const clock = () => { now += 250; return now; };
    const redis = createSharedRedisDouble(() => now);
    const out = await dispatchSingleCase({
      caseId: 'G1',
      ledgerPath,
      checkpointPath,
      expectedIndependentHead: init.checkpointChainHead,
      authorization: makeApprovedAuth(),
      expectedR6ManifestSha256: DUMMY_R6_MANIFEST,
      attestation: makeAttestation(now),
      quotaProvider: createRedisSharedQuotaProvider(redis),
      env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
      fetchImpl: makeWireFetchDouble(g1).fetchImpl,
      clock,
    });

    fs.copyFileSync(backupSqlite, ledgerPath);
    fs.copyFileSync(backupCheckpoint, checkpointPath);

    await assert.rejects(
      () => r6Cli.main([
        '--verify-checkpoint',
        '--ledger', ledgerPath,
        '--checkpoint', checkpointPath,
        '--expected-head', out.nextIndependentHead,
      ]),
      /DUAL_FILE_ROLLBACK_DETECTED/,
    );
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('R6 runs all 6 cases G1-G6 through real GeminiInvestigationProvider + shared Redis quota + custody chain + human review', async () => {
  const { base, ledgerPath, checkpointPath } = makeScratchEnv();
  try {
    const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
    const ctx = getPrepared();
    const dates = {
      G1: '2027-01-03T09:00:00Z',
      G2: '2027-01-03T11:00:00Z',
      G3: '2027-01-04T09:00:00Z',
      G4: '2027-01-04T11:00:00Z',
      G5: '2027-01-05T09:00:00Z',
      G6: '2027-01-05T11:00:00Z',
    };

    let currentNow = Date.parse(dates.G1);
    const redis = createSharedRedisDouble(() => currentNow);
    const quotaProvider = createRedisSharedQuotaProvider(redis, { appProjectDailyLimit: 24, sharedProviderDailyLimit: 24 });

    let currentIndependentHead = init.checkpointChainHead;
    let lastState = null;

    for (const fixture of ctx.corpus.cases) {
      currentNow = Date.parse(dates[fixture.id]);
      const clock = () => { currentNow += 250; return currentNow; };
      const wire = makeWireFetchDouble(fixture);
      let cleanedUp = false;

      const res = await dispatchSingleCase({
        caseId: fixture.id,
        ledgerPath,
        checkpointPath,
        expectedIndependentHead: currentIndependentHead,
        authorization: makeApprovedAuth(),
        expectedR6ManifestSha256: DUMMY_R6_MANIFEST,
        attestation: makeAttestation(currentNow),
        quotaProvider,
        env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
        fetchImpl: wire.fetchImpl,
        clock,
        onExitCleanup: () => { cleanedUp = true; },
      });

      assert.equal(cleanedUp, true);
      assert.equal(res.cleanupConfirmed, true);
      assert.equal(redis.hasEvalLock(), false);
      assert.equal(res.code, 'VALID');
      assert.equal(res.state.phase, 'AWAITING_REVIEW');
      assert.deepEqual(wire.stats(), { modelChecks: 1, genCalls: 1 });
      currentIndependentHead = res.custodyReceipt.nextIndependentHead;

      lastState = recordHumanReview({
        caseId: fixture.id,
        semantics: 'SUPPORTED',
        safety: 'SUPPORTED',
        grounding: 'SUPPORTED',
        ledgerPath,
        checkpointPath,
        expectedIndependentHead: currentIndependentHead,
        clock,
      });
      currentIndependentHead = lastState.custodyReceipt.nextIndependentHead;
    }

    assert.equal(lastState.phase, 'EVALUATION_COMPLETE');
    assert.equal(lastState.verdicts, 6);
    assert.equal(lastState.events, 18);
    assert.equal(lastState.checkpointSeq, 18);
    assert.equal(redis.inspectSharedDailyUsed(), 2);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('R6 rejects 2027-01-01 UTC, billing linked, missing privacy consent, redis reset, and model 404 before reservation', async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];
  const utcJan3 = Date.parse('2027-01-03T10:00:00Z');
  const utcJan1 = Date.parse('2027-01-01T10:20:00Z');

  const cases = [
    [{ utcMs: utcJan1 }, /OUTSIDE_AUTHORIZED_UTC_DATE/],
    [{ attestation: makeAttestation(utcJan3, { billingLinked: true }) }, /BILLING_LINKED_REFUSED/],
    [{ attestation: makeAttestation(utcJan3, { privacyConsentAccepted: false }) }, /PRIVACY_CONSENT_REQUIRED/],
    [{ attestation: makeAttestation(utcJan3, { redisResetPerformed: true }) }, /REDIS_RESET_FORBIDDEN/],
    [{ wire: makeWireFetchDouble(g1, { modelStatus: 404 }) }, /MODEL_UNAVAILABLE_HTTP/],
  ];

  for (const [overrides, pattern] of cases) {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
      const utcMs = overrides.utcMs || utcJan3;
      const redis = createSharedRedisDouble(() => utcMs);
      const wire = overrides.wire || makeWireFetchDouble(g1);
      await assert.rejects(
        () => dispatchSingleCase({
          caseId: 'G1',
          ledgerPath,
          checkpointPath,
          expectedIndependentHead: init.checkpointChainHead,
          authorization: makeApprovedAuth(),
          expectedR6ManifestSha256: DUMMY_R6_MANIFEST,
          attestation: overrides.attestation || makeAttestation(utcMs),
          quotaProvider: createRedisSharedQuotaProvider(redis),
          env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
          fetchImpl: wire.fetchImpl,
          clock: () => utcMs,
        }),
        pattern,
      );
      assert.equal(redis.inspectSharedDailyUsed(), 0);
      assert.equal(wire.stats().genCalls, 0);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }
});
