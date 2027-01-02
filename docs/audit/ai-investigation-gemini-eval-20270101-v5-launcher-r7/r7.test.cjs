'use strict';
// Offline regression suite for V5 Launcher R7 (13 tests).
// Blocks real globalThis.fetch and raw sockets globally: zero live network calls.
// Verifies all five R6 independent-review findings plus the model-probe ordering fix.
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
const r7Cli = require('./run-live-eval-r7.cjs');
const { scoreBaseline, scoreMutation } = require('./mutation-check.cjs');
const { initRunState, inspectRunState } = require('./external-checkpoint.cjs');
const {
  CHAT_QUOTA_PREFIX,
  SHARED_DAILY_KEY,
  EVAL_LOCK_KEY,
  APP_CONFIG_KEY,
  RESERVE_SHARED_LUA,
  VERIFY_SHARED_LUA,
  RELEASE_SHARED_LUA,
  resolveVerifiedSharedQuotaConfig,
  encodeRespCommand,
  parseRespValue,
  createRespRedisClient,
  createRedisSharedQuotaProvider,
} = require('./shared-capacity-redis.cjs');
const { reserveCase, dispatchSingleCase, recordHumanReview, getPrepared } = require('./live-adapter.cjs');
const {
  EXPECTED_PACKET_SHA256,
  EXPECTED_R1_MANIFEST_SHA256,
  EXPECTED_R2_MANIFEST_SHA256,
  EXPECTED_R3_MANIFEST_SHA256,
  EXPECTED_R4_MANIFEST_SHA256,
  EXPECTED_R5_MANIFEST_SHA256,
  EXPECTED_R6_MANIFEST_SHA256,
  EXPECTED_MODEL,
  EXPECTED_PROJECT,
  rejectApiKeyInArgs,
} = require('./live-preflight.cjs');

const FAKE_SERVER_KEY = 'test-server-only-key-0123456789abcdef';
const DUMMY_R7_MANIFEST = 'f'.repeat(64);
const repoRoot = path.resolve(__dirname, '../../..');

function makeScratchEnv() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-v5-r7-test-'));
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

function makeBaseEnv(overrides = {}) {
  return {
    GEMINI_API_KEY: FAKE_SERVER_KEY,
    AI_CHAT_PROJECT_DAILY_LIMIT: '24',
    REDIS_HOST: '127.0.0.1',
    REDIS_PORT: '6379',
    REDIS_TLS: 'false',
    ...overrides,
  };
}

function makeApprovedAuth(init, overrides = {}) {
  const raw = JSON.parse(fs.readFileSync(r7Cli.authFile, 'utf8'));
  return {
    ...raw,
    boundRunId: init.runId,
    boundInitHead: init.initHead,
    r7ReviewApproved: true,
    r7ManifestSha256Approved: DUMMY_R7_MANIFEST,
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
    sharedQuotaTarget: {
      appProjectDailyLimit: 24,
      redisHost: '127.0.0.1',
      redisPort: 6379,
      redisTls: false,
      redisDb: 0,
    },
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
    setPublishedAppCap(cap) {
      hashes.set(APP_CONFIG_KEY, { fields: new Map([['projectDailyLimit', String(cap)]]), expiresAtMs: null });
    },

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
        const [lockKey, dailyKey, consumedKey, configKey] = keys;
        const [limitStr, token, ttlStr, pattern, consumedVal, consumedTtlSec] = argv;
        if (strings.has(consumedKey)) return ['case_consumed', 0];
        const cfg = hashes.get(configKey);
        if (cfg && cfg.fields.has('projectDailyLimit')) {
          const numCap = Number(cfg.fields.get('projectDailyLimit'));
          if (!Number.isFinite(numCap) || numCap < Number(limitStr)) return ['cap_mismatch', numCap || 0];
        }
        const active = matchRunningKeys(pattern);
        if (active.length > 0) return ['busy', active.length];
        const project = readDailyCount(dailyKey, dayNum);
        if (project >= Number(limitStr)) return ['project', resetSec - nowSec];
        strings.set(consumedKey, { value: consumedVal, expiresAtMs: nowMs + Number(consumedTtlSec) * 1000 });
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

function reserveG1Helper({ ledgerPath, checkpointPath, init, auth, now, env = makeBaseEnv() }) {
  return reserveCase({
    caseId: 'G1',
    ledgerPath,
    checkpointPath,
    expectedIndependentHead: init.checkpointChainHead,
    authorization: auth,
    expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
    attestation: makeAttestation(now),
    env,
    clock: () => now,
  });
}

// Test 1
test('R7 verify-only passes, preserves V5 packet and R1-R6 untouched, and reports r7ReviewApproved=false', async () => {
  const res = await r7Cli.main(['--verify-only', EXPECTED_PACKET_SHA256]);
  assert.equal(res.verified, true);
  assert.equal(res.packetSha256, EXPECTED_PACKET_SHA256);
  assert.equal(res.launcherR1ManifestSha256, EXPECTED_R1_MANIFEST_SHA256);
  assert.equal(res.preservedR2ManifestSha256, EXPECTED_R2_MANIFEST_SHA256);
  assert.equal(res.preservedR3ManifestSha256, EXPECTED_R3_MANIFEST_SHA256);
  assert.equal(res.preservedR4ManifestSha256, EXPECTED_R4_MANIFEST_SHA256);
  assert.equal(res.preservedR5ManifestSha256, EXPECTED_R5_MANIFEST_SHA256);
  assert.equal(res.preservedR6ManifestSha256, EXPECTED_R6_MANIFEST_SHA256);
  assert.equal(res.r7ReviewApproved, false);
  assert.equal(res.boundRunId, null);
  assert.equal(res.dispatches, 0);
  assert.equal(res.filesPinned, 7);
});

// Test 2 (Finding 1: M1-M5)
test('R7 halts on Redis release failure, unconfirmed release, rejected hook promises, falsy throws, and post-acquire setup errors', async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];

  // 2a. Redis outage during release()
  {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      let now = Date.parse('2027-01-03T10:00:00Z');
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256, { initTimeMs: now - 5000 });
      const auth = makeApprovedAuth(init);
      const resv = reserveG1Helper({ ledgerPath, checkpointPath, init, auth, now });
      const clock = () => { now += 250; return now; };
      const redis = createSharedRedisDouble(() => now, { failReleaseWithError: true });
      const wire = makeWireFetchDouble(g1);

      let caught = null;
      try {
        await dispatchSingleCase({
          caseId: 'G1', ledgerPath, checkpointPath,
          expectedIndependentHead: resv.reservationHead,
          authorization: auth, expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
          attestation: makeAttestation(now),
          quotaProvider: createRedisSharedQuotaProvider(redis, { appProjectDailyLimit: 24 }),
          env: makeBaseEnv(), fetchImpl: wire.fetchImpl, clock,
        });
      } catch (err) { caught = err; }

      assert.ok(caught, 'CLEANUP_FAILURE_MUST_THROW');
      assert.equal(caught.message, 'CLEANUP_FAILED');
      assert.equal(caught.cleanupError, 'SHARED_REDIS_RELEASE_FAILED');
      assert.equal(caught.haltedState.phase, 'HALTED');
      assert.equal(redis.hasEvalLock(), true);
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  }

  // 2b. Redis DEL returns 0
  {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      let now = Date.parse('2027-01-03T10:00:00Z');
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256, { initTimeMs: now - 5000 });
      const auth = makeApprovedAuth(init);
      const resv = reserveG1Helper({ ledgerPath, checkpointPath, init, auth, now });
      const clock = () => { now += 250; return now; };
      const redis = createSharedRedisDouble(() => now, { returnZeroOnRelease: true });
      const wire = makeWireFetchDouble(g1);

      let caught = null;
      try {
        await dispatchSingleCase({
          caseId: 'G1', ledgerPath, checkpointPath,
          expectedIndependentHead: resv.reservationHead,
          authorization: auth, expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
          attestation: makeAttestation(now),
          quotaProvider: createRedisSharedQuotaProvider(redis, { appProjectDailyLimit: 24 }),
          env: makeBaseEnv(), fetchImpl: wire.fetchImpl, clock,
        });
      } catch (err) { caught = err; }

      assert.ok(caught);
      assert.equal(caught.message, 'CLEANUP_FAILED');
      assert.equal(caught.cleanupError, 'SHARED_REDIS_RELEASE_UNCONFIRMED');
      assert.equal(caught.haltedState.phase, 'HALTED');
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  }

  // 2c. Rejected promise from onExitCleanup() MUST halt (not advance to AWAITING_REVIEW)
  {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      let now = Date.parse('2027-01-03T10:00:00Z');
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256, { initTimeMs: now - 5000 });
      const auth = makeApprovedAuth(init);
      const resv = reserveG1Helper({ ledgerPath, checkpointPath, init, auth, now });
      const clock = () => { now += 250; return now; };
      const redis = createSharedRedisDouble(() => now);
      const wire = makeWireFetchDouble(g1);

      let caught = null;
      try {
        await dispatchSingleCase({
          caseId: 'G1', ledgerPath, checkpointPath,
          expectedIndependentHead: resv.reservationHead,
          authorization: auth, expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
          attestation: makeAttestation(now),
          quotaProvider: createRedisSharedQuotaProvider(redis, { appProjectDailyLimit: 24 }),
          env: makeBaseEnv(), fetchImpl: wire.fetchImpl, clock,
          onExitCleanup: async () => { throw new Error('ASYNC_EXIT_HOOK_FAILED'); },
        });
      } catch (err) { caught = err; }

      assert.ok(caught, 'REJECTED_EXIT_HOOK_MUST_HALT');
      assert.equal(caught.message, 'CLEANUP_FAILED');
      assert.equal(caught.cleanupError, 'ASYNC_EXIT_HOOK_FAILED');
      assert.equal(caught.haltedState.phase, 'HALTED');
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  }

  // 2d. Synchronous `throw null` from onExitCleanup() MUST halt (falsy throw cannot be ignored)
  {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      let now = Date.parse('2027-01-03T10:00:00Z');
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256, { initTimeMs: now - 5000 });
      const auth = makeApprovedAuth(init);
      const resv = reserveG1Helper({ ledgerPath, checkpointPath, init, auth, now });
      const clock = () => { now += 250; return now; };
      const redis = createSharedRedisDouble(() => now);
      const wire = makeWireFetchDouble(g1);

      let caught = null;
      try {
        await dispatchSingleCase({
          caseId: 'G1', ledgerPath, checkpointPath,
          expectedIndependentHead: resv.reservationHead,
          authorization: auth, expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
          attestation: makeAttestation(now),
          quotaProvider: createRedisSharedQuotaProvider(redis, { appProjectDailyLimit: 24 }),
          env: makeBaseEnv(), fetchImpl: wire.fetchImpl, clock,
          onExitCleanup: () => { throw null; },
        });
      } catch (err) { caught = err; }

      assert.ok(caught, 'FALSY_THROW_MUST_HALT');
      assert.equal(caught.message, 'CLEANUP_FAILED');
      assert.equal(caught.haltedState.phase, 'HALTED');
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  }

  // 2e. Rejected promise from service.onModuleDestroy() MUST halt
  {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    const origService = ctx.service;
    try {
      ctx.service = (...args) => {
        const svc = origService(...args);
        const origDestroy = svc.onModuleDestroy.bind(svc);
        svc.onModuleDestroy = async () => { origDestroy(); throw new Error('ASYNC_MODULE_DESTROY_FAILED'); };
        return svc;
      };
      let now = Date.parse('2027-01-03T10:00:00Z');
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256, { initTimeMs: now - 5000 });
      const auth = makeApprovedAuth(init);
      const resv = reserveG1Helper({ ledgerPath, checkpointPath, init, auth, now });
      const clock = () => { now += 250; return now; };
      const redis = createSharedRedisDouble(() => now);
      const wire = makeWireFetchDouble(g1);

      let caught = null;
      try {
        await dispatchSingleCase({
          caseId: 'G1', ledgerPath, checkpointPath,
          expectedIndependentHead: resv.reservationHead,
          authorization: auth, expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
          attestation: makeAttestation(now),
          quotaProvider: createRedisSharedQuotaProvider(redis, { appProjectDailyLimit: 24 }),
          env: makeBaseEnv(), fetchImpl: wire.fetchImpl, clock,
        });
      } catch (err) { caught = err; }

      assert.ok(caught, 'REJECTED_MODULE_DESTROY_MUST_HALT');
      assert.equal(caught.message, 'CLEANUP_FAILED');
      assert.equal(caught.cleanupError, 'ASYNC_MODULE_DESTROY_FAILED');
      assert.equal(caught.haltedState.phase, 'HALTED');
    } finally {
      ctx.service = origService;
      fs.rmSync(base, { recursive: true, force: true });
    }
  }

  // 2f. Post-acquire setup exception MUST release Redis lock AND halt ledger (never leave lock held or READY)
  {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      let now = Date.parse('2027-01-03T10:00:00Z');
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256, { initTimeMs: now - 5000 });
      const auth = makeApprovedAuth(init);
      const resv = reserveG1Helper({ ledgerPath, checkpointPath, init, auth, now });
      const clock = () => { now += 250; return now; };
      const redis = createSharedRedisDouble(() => now);
      const wire = makeWireFetchDouble(g1);

      const out = await dispatchSingleCase({
        caseId: 'G1', ledgerPath, checkpointPath,
        expectedIndependentHead: resv.reservationHead,
        authorization: auth, expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
        attestation: makeAttestation(now),
        quotaProvider: createRedisSharedQuotaProvider(redis, { appProjectDailyLimit: 24 }),
        env: makeBaseEnv(), fetchImpl: wire.fetchImpl, clock,
        _onPostAcquireSetup: () => { throw new Error('SETUP_BOOM_AFTER_LEASE'); },
      });

      assert.equal(out.code, 'CRITICAL');
      assert.equal(out.state.phase, 'HALTED');
      assert.equal(redis.hasEvalLock(), false);
      assert.equal(wire.stats().genCalls, 0);
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  }
});

// Test 3 (Finding 2: M6-M8)
test('R7 binds unique runId/initHead, requires two-phase reservation confirmation, and blocks replay after dual-file rollback', async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];
  const env1 = makeScratchEnv();
  const env2 = makeScratchEnv();
  try {
    let now = Date.parse('2027-01-03T10:00:00Z');
    const init1 = initRunState(env1.ledgerPath, env1.checkpointPath, EXPECTED_PACKET_SHA256, { initTimeMs: now - 5000 });
    const init2 = initRunState(env2.ledgerPath, env2.checkpointPath, EXPECTED_PACKET_SHA256, { initTimeMs: now - 5000 });

    // Two fresh stores MUST NOT produce identical initial hashes or runIds.
    assert.notEqual(init1.runId, init2.runId);
    assert.notEqual(init1.checkpointChainHead, init2.checkpointChainHead);

    // Approval bound to init1 MUST reject init2.
    const auth1 = makeApprovedAuth(init1);
    assert.throws(
      () => reserveCase({
        caseId: 'G1',
        ledgerPath: env2.ledgerPath,
        checkpointPath: env2.checkpointPath,
        expectedIndependentHead: init2.checkpointChainHead,
        authorization: auth1,
        expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
        attestation: makeAttestation(now),
        env: makeBaseEnv(),
        clock: () => now,
      }),
      /AUTHORIZATION_RUN_ID_MISMATCH/,
    );

    // Dispatching directly from READY (without confirmed reservation) MUST be rejected.
    const redis = createSharedRedisDouble(() => now);
    const quotaProvider = createRedisSharedQuotaProvider(redis, { appProjectDailyLimit: 24 });
    const wire = makeWireFetchDouble(g1);
    await assert.rejects(
      () => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: env1.ledgerPath,
        checkpointPath: env1.checkpointPath,
        expectedIndependentHead: init1.checkpointChainHead,
        authorization: auth1,
        expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
        attestation: makeAttestation(now),
        quotaProvider,
        env: makeBaseEnv(),
        fetchImpl: wire.fetchImpl,
        clock: () => now,
      }),
      /RESERVATION_NOT_CONFIRMED_BEFORE_DISPATCH/,
    );
    assert.equal(wire.stats().genCalls, 0);

    // Phase 1: Reserve G1 and snapshot both local stores at RESERVED state (simulating pre-outcome crash).
    const resv = reserveG1Helper({ ledgerPath: env1.ledgerPath, checkpointPath: env1.checkpointPath, init: init1, auth: auth1, now });
    assert.equal(resv.phase, 'RESERVED');

    // Unresolved reservation MUST block another reserveCase attempt.
    assert.throws(
      () => reserveCase({
        caseId: 'G1',
        ledgerPath: env1.ledgerPath,
        checkpointPath: env1.checkpointPath,
        expectedIndependentHead: resv.reservationHead,
        authorization: auth1,
        expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
        attestation: makeAttestation(now),
        env: makeBaseEnv(),
        clock: () => now,
      }),
      /UNRESOLVED_RESERVATION_BLOCKS_ATTEMPT/,
    );

    const backupReservedSqlite = path.join(env1.base, 'reserved.sqlite');
    const backupReservedCp = path.join(env1.base, 'reserved.jsonl');
    fs.copyFileSync(env1.ledgerPath, backupReservedSqlite);
    fs.copyFileSync(env1.checkpointPath, backupReservedCp);

    // Phase 2: Dispatch G1 once.
    const clock = () => { now += 250; return now; };
    const first = await dispatchSingleCase({
      caseId: 'G1',
      ledgerPath: env1.ledgerPath,
      checkpointPath: env1.checkpointPath,
      expectedIndependentHead: resv.reservationHead,
      authorization: auth1,
      expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
      attestation: makeAttestation(now),
      quotaProvider,
      env: makeBaseEnv(),
      fetchImpl: wire.fetchImpl,
      clock,
    });
    assert.equal(first.code, 'VALID');
    assert.equal(wire.stats().genCalls, 1);

    // Simulate interruption before operator got new hash + rollback of BOTH local files to RESERVED state.
    fs.copyFileSync(backupReservedSqlite, env1.ledgerPath);
    fs.copyFileSync(backupReservedCp, env1.checkpointPath);

    // Re-attempting G1 MUST be blocked by durable Redis consumption marker (zero second send).
    await assert.rejects(
      () => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: env1.ledgerPath,
        checkpointPath: env1.checkpointPath,
        expectedIndependentHead: resv.reservationHead,
        authorization: auth1,
        expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
        attestation: makeAttestation(now),
        quotaProvider,
        env: makeBaseEnv(),
        fetchImpl: wire.fetchImpl,
        clock,
      }),
      /CASE_ALREADY_CONSUMED_IN_SHARED_STORE/,
    );
    assert.equal(wire.stats().genCalls, 1);
  } finally {
    fs.rmSync(env1.base, { recursive: true, force: true });
    fs.rmSync(env2.base, { recursive: true, force: true });
  }
});

// Test 4 (Finding 3: M9-M10)
test('R7 refuses admission with insufficient UTC-day window and rechecks UTC day immediately before transport', async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];

  // 4a. Starting at 2027-01-03T23:59:59.950Z MUST be refused at admission (zero calls).
  {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      const nearMidnight = Date.parse('2027-01-03T23:59:59.950Z');
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256, { initTimeMs: nearMidnight - 60_000 });
      const auth = makeApprovedAuth(init);
      assert.throws(
        () => reserveCase({
          caseId: 'G1', ledgerPath, checkpointPath,
          expectedIndependentHead: init.checkpointChainHead,
          authorization: auth, expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
          attestation: makeAttestation(nearMidnight),
          env: makeBaseEnv(), clock: () => nearMidnight,
        }),
        /INSUFFICIENT_UTC_DAY_WINDOW/,
      );
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  }

  // 4b. Admitted cleanly on Jan 3, then clock jumps across midnight during verifyActive -> MUST refuse BEFORE transport (genCalls === 0).
  {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      let now = Date.parse('2027-01-03T23:59:49.000Z');
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256, { initTimeMs: now - 60_000 });
      const auth = makeApprovedAuth(init);
      const resv = reserveG1Helper({ ledgerPath, checkpointPath, init, auth, now });
      const redis = createSharedRedisDouble(() => now);
      const baseQuota = createRedisSharedQuotaProvider(redis, { appProjectDailyLimit: 24 });
      const midnightJumpingQuota = {
        acquire: args => baseQuota.acquire(args),
        async verifyActive(lease) {
          const ok = await baseQuota.verifyActive(lease);
          // Jump across UTC midnight right before transport.
          now = Date.parse('2027-01-04T00:00:00.055Z');
          return ok;
        },
        release: lease => baseQuota.release(lease),
      };
      const wire = makeWireFetchDouble(g1);

      const out = await dispatchSingleCase({
        caseId: 'G1', ledgerPath, checkpointPath,
        expectedIndependentHead: resv.reservationHead,
        authorization: auth, expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
        attestation: makeAttestation(now),
        quotaProvider: midnightJumpingQuota,
        env: makeBaseEnv(), fetchImpl: wire.fetchImpl, clock: () => now,
      });

      assert.equal(out.code, 'CRITICAL');
      assert.equal(out.state.phase, 'HALTED');
      assert.equal(wire.stats().genCalls, 0);
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  }

  // 4c. Admitted cleanly on Jan 3, then clock advances 4s (< 10s lifecycle deadline) into final 7s (<= 8s transport deadline) -> MUST refuse BEFORE transport (genCalls === 0).
  {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      let now = Date.parse('2027-01-03T23:59:49.000Z');
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256, { initTimeMs: now - 60_000 });
      const auth = makeApprovedAuth(init);
      const resv = reserveG1Helper({ ledgerPath, checkpointPath, init, auth, now });
      const redis = createSharedRedisDouble(() => now);
      const baseQuota = createRedisSharedQuotaProvider(redis, { appProjectDailyLimit: 24 });
      const windowShrinkingQuota = {
        acquire: args => baseQuota.acquire(args),
        async verifyActive(lease) {
          const ok = await baseQuota.verifyActive(lease);
          // Advance 4s (< 10s lifecycle deadline), leaving only 7s (<= 8s transport deadline) before UTC midnight.
          now = Date.parse('2027-01-03T23:59:53.000Z');
          return ok;
        },
        release: lease => baseQuota.release(lease),
      };
      const wire = makeWireFetchDouble(g1);

      const out = await dispatchSingleCase({
        caseId: 'G1', ledgerPath, checkpointPath,
        expectedIndependentHead: resv.reservationHead,
        authorization: auth, expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
        attestation: makeAttestation(now),
        quotaProvider: windowShrinkingQuota,
        env: makeBaseEnv(), fetchImpl: wire.fetchImpl, clock: () => now,
      });

      assert.equal(out.code, 'CRITICAL');
      assert.equal(out.state.phase, 'HALTED');
      assert.equal(wire.stats().genCalls, 0);
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  }
});

// Test 5 (Finding 4: adversarial false-positive tests on mutation-check scoring)
test('R7 mutation checker scoring rejects skipped baselines, teardown failures, MODULE_NOT_FOUND, and R7_MANIFEST_DRIFT', () => {
  // 5a. Baseline with 0 passed and 13 skipped MUST be rejected.
  const skippedBaseline = scoreBaseline({
    exitCode: 0,
    events: Array.from({ length: 13 }, (_, i) => ({ type: 'test:pass', name: `t${i}`, skip: true, todo: false })),
    stderr: '',
  }, 13);
  assert.equal(skippedBaseline.passed, false);
  assert.equal(skippedBaseline.testsSkipped, 13);

  // 5b. Passing target + unrelated teardown/hook failure MUST NOT count as caught.
  const teardownFail = scoreMutation({
    exitCode: 1,
    events: [
      { type: 'test:pass', name: 'target test', skip: false, todo: false },
      { type: 'test:fail', name: 'after hook', failureType: 'hookFailed', error: { name: 'Error', message: 'boom' } },
    ],
    stderr: '',
  }, 'target test');
  assert.equal(teardownFail.caught, false);

  // 5c. MODULE_NOT_FOUND under expected test name MUST NOT count as caught.
  const moduleNotFound = scoreMutation({
    exitCode: 1,
    events: [
      {
        type: 'test:fail',
        name: 'target test',
        failureType: 'testCodeFailure',
        error: { name: 'Error', code: 'MODULE_NOT_FOUND', message: "Cannot find module './missing'" },
      },
    ],
    stderr: '',
  }, 'target test');
  assert.equal(moduleNotFound.caught, false);

  // 5d. R7_MANIFEST_DRIFT under expected test name MUST NOT count as caught.
  const manifestDrift = scoreMutation({
    exitCode: 1,
    events: [
      {
        type: 'test:fail',
        name: 'target test',
        failureType: 'testCodeFailure',
        error: { name: 'AssertionError', code: 'ERR_ASSERTION', message: 'R7_MANIFEST_DRIFT' },
      },
    ],
    stderr: '',
  }, 'target test');
  assert.equal(manifestDrift.caught, false);

  // 5e. Clean AssertionError (ERR_ASSERTION) on exact target test MUST count as caught.
  const cleanCatch = scoreMutation({
    exitCode: 1,
    events: [
      {
        type: 'test:fail',
        name: 'target test',
        failureType: 'testCodeFailure',
        error: { name: 'Error', code: 'ERR_TEST_FAILURE', cause: { name: 'AssertionError', code: 'ERR_ASSERTION', message: 'expected true' } },
      },
    ],
    stderr: '',
  }, 'target test');
  assert.equal(cleanCatch.caught, true);
  assert.equal(cleanCatch.assertionFailureVerified, true);
});

// Test 6 (Finding 5: M11-M14)
test('R7 requires verified agreement on app project daily cap and Redis instance/DB with no silent default', () => {
  const validTarget = {
    appProjectDailyLimit: 8,
    redisHost: '127.0.0.1',
    redisPort: 6379,
    redisTls: false,
    redisDb: 0,
  };
  const validEnv = makeBaseEnv({ AI_CHAT_PROJECT_DAILY_LIMIT: '8' });

  // Agreeing config succeeds.
  const ok = resolveVerifiedSharedQuotaConfig({
    env: validEnv,
    cliLimit: '6',
    cliRedisUrl: 'redis://127.0.0.1:6379/0',
    attestedTarget: validTarget,
  });
  assert.equal(ok.appProjectDailyLimit, 8);
  assert.equal(ok.effectiveDailyLimit, 6);
  assert.equal(ok.redisTarget.db, 0);

  // Omitted AI_CHAT_PROJECT_DAILY_LIMIT MUST fail closed (never silently default to 24).
  const envNoCap = makeBaseEnv();
  delete envNoCap.AI_CHAT_PROJECT_DAILY_LIMIT;
  assert.throws(
    () => resolveVerifiedSharedQuotaConfig({ env: envNoCap, attestedTarget: validTarget }),
    /APP_PROJECT_DAILY_LIMIT_UNVERIFIED/,
  );

  // Mismatched cap between env and attestation MUST fail closed.
  assert.throws(
    () => resolveVerifiedSharedQuotaConfig({
      env: makeBaseEnv({ AI_CHAT_PROJECT_DAILY_LIMIT: '24' }),
      attestedTarget: validTarget,
    }),
    /APP_PROJECT_DAILY_LIMIT_MISMATCH/,
  );

  // --shared-daily-limit exceeding app cap MUST fail closed.
  assert.throws(
    () => resolveVerifiedSharedQuotaConfig({ env: validEnv, cliLimit: '9', attestedTarget: validTarget }),
    /SHARED_LIMIT_EXCEEDS_APP_CAP/,
  );

  // Separately supplied --redis-url pointing to a different host/port MUST fail closed.
  assert.throws(
    () => resolveVerifiedSharedQuotaConfig({
      env: validEnv,
      cliRedisUrl: 'redis://127.0.0.1:6380/0',
      attestedTarget: validTarget,
    }),
    /REDIS_TARGET_MISMATCH/,
  );

  // Non-zero Redis DB index (/1) MUST fail closed.
  assert.throws(
    () => resolveVerifiedSharedQuotaConfig({
      env: validEnv,
      cliRedisUrl: 'redis://127.0.0.1:6379/1',
      attestedTarget: validTarget,
    }),
    /REDIS_DB_MISMATCH/,
  );

  // createRedisSharedQuotaProvider without explicit appProjectDailyLimit MUST fail closed.
  assert.throws(
    () => createRedisSharedQuotaProvider({ eval: async () => ['ok', 1] }, {}),
    /APP_PROJECT_DAILY_LIMIT_UNVERIFIED/,
  );
});

// Test 7
test('R7 bidirectional in-flight lock blocks Assistant while R7 holds running:v5-eval even when daily capacity remains', async () => {
  const chatQuotaPath = path.join(repoRoot, 'nest-boilerplate', 'nest-boilerplate', 'src', 'modules', 'ai', 'chat', 'chat-quota.ts');
  const chatQuotaSrc = fs.readFileSync(chatQuotaPath, 'utf8');
  assert.match(chatQuotaSrc, /redis\.call\('PTTL',\s*KEYS\[4\]\)/, 'CHAT_QUOTA_MUST_CHECK_EVAL_LOCK_KEY');
  assert.match(chatQuotaSrc, /running:v5-eval/, 'CHAT_QUOTA_MUST_BIND_V5_EVAL_LOCK');

  const { base, ledgerPath, checkpointPath } = makeScratchEnv();
  try {
    let now = Date.parse('2027-01-03T10:00:00Z');
    const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256, { initTimeMs: now - 5000 });
    const auth = makeApprovedAuth(init);
    const resv = reserveG1Helper({ ledgerPath, checkpointPath, init, auth, now });
    const ctx = getPrepared();
    const g1 = ctx.corpus.cases[0];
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
      caseId: 'G1', ledgerPath, checkpointPath,
      expectedIndependentHead: resv.reservationHead,
      authorization: auth, expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
      attestation: makeAttestation(now),
      quotaProvider: createRedisSharedQuotaProvider(redis, { appProjectDailyLimit: 24, sharedProviderDailyLimit: 24 }),
      env: makeBaseEnv(), fetchImpl: wire.fetchImpl, clock,
    });

    assert.equal(res.code, 'VALID');
    assert.equal(res.cleanupConfirmed, true);
    assert.equal(evalLockObservedDuringFetch, true);
    assert.equal(assistantAttemptDuringEval[0], 'busy');
    assert.equal(redis.inspectSharedDailyUsed(), 1);
    assert.equal(redis.hasEvalLock(), false);
    assert.equal(redis.assistantReserve('user-after-eval', 8, 24)[0], 'ok');
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

// Test 8 (M17)
test('R7 CLI rejects unverified quota config, unapproved R7, wrong anchor, and CLI secrets', async () => {
  const v = r7Cli.verifyR7();
  const { base, ledgerPath, checkpointPath } = makeScratchEnv();
  try {
    const utcMs = Date.parse('2027-01-03T10:00:00Z');
    const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256, { initTimeMs: utcMs - 5000 });
    const attPath = path.join(base, 'att.json');
    fs.writeFileSync(attPath, JSON.stringify(makeAttestation(utcMs)), 'utf8');

    // Missing AI_CHAT_PROJECT_DAILY_LIMIT fails closed.
    await assert.rejects(
      () => r7Cli.main(
        [
          '--reserve-case', 'G1',
          '--r7-manifest', v.r7ManifestSha256,
          '--ledger', ledgerPath,
          '--checkpoint', checkpointPath,
          '--expected-head', init.checkpointChainHead,
          '--attestation', attPath,
        ],
        { env: { GEMINI_API_KEY: FAKE_SERVER_KEY }, clock: () => utcMs },
      ),
      /APP_PROJECT_DAILY_LIMIT_UNVERIFIED/,
    );

    // Unapproved R7 authorization record fails closed.
    await assert.rejects(
      () => r7Cli.main(
        [
          '--reserve-case', 'G1',
          '--r7-manifest', v.r7ManifestSha256,
          '--ledger', ledgerPath,
          '--checkpoint', checkpointPath,
          '--expected-head', init.checkpointChainHead,
          '--attestation', attPath,
        ],
        { env: makeBaseEnv(), clock: () => utcMs },
      ),
      /R7_OWNER_REVIEW_NOT_APPROVED/,
    );

    await assert.rejects(() => r7Cli.main(['--verify-only', '0'.repeat(64)]), /PACKET_ANCHOR_MISMATCH/);
    assert.throws(() => rejectApiKeyInArgs(['--api-key', 'secret']), /API_KEY_IN_CLI_ARGS_FORBIDDEN/);
    assert.throws(() => rejectApiKeyInArgs(['AIzaSyA1234567890123456789012345']), /API_KEY_IN_CLI_ARGS_FORBIDDEN/);
    assert.throws(() => rejectApiKeyInArgs(['--redis-url', 'redis://:secretpass@127.0.0.1:6379']), /REDIS_CREDENTIALS_IN_CLI_ARGS_FORBIDDEN/);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

// Test 9 (M15)
test('R7 blocks dispatch when actual AI_INVESTIGATION_ENABLED, AI_INVESTIGATION_LIVE_ENABLED, or AI_CHAT_LIVE_ENABLED is true', async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];
  const utcMs = Date.parse('2027-01-03T10:00:00Z');

  const flagCases = [
    [makeBaseEnv({ AI_INVESTIGATION_ENABLED: 'true' }), /APP_INVESTIGATION_FLAG_MUST_STAY_OFF/],
    [makeBaseEnv({ AI_INVESTIGATION_LIVE_ENABLED: 'true' }), /APP_INVESTIGATION_LIVE_FLAG_MUST_STAY_OFF/],
    [makeBaseEnv({ AI_CHAT_LIVE_ENABLED: 'true' }), /ASSISTANT_LIVE_FLAG_MUST_STAY_OFF/],
    [makeBaseEnv({ AI_INVESTIGATION_GEMINI_ENABLED: 'true' }), /LEGACY_INVESTIGATION_FLAG_MUST_STAY_OFF/],
  ];

  for (const [env, pattern] of flagCases) {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256, { initTimeMs: utcMs - 5000 });
      const auth = makeApprovedAuth(init);
      const resv = reserveG1Helper({ ledgerPath, checkpointPath, init, auth, now: utcMs });
      const redis = createSharedRedisDouble(() => utcMs);
      const wire = makeWireFetchDouble(g1);
      await assert.rejects(
        () => dispatchSingleCase({
          caseId: 'G1', ledgerPath, checkpointPath,
          expectedIndependentHead: resv.reservationHead,
          authorization: auth, expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
          attestation: makeAttestation(utcMs),
          quotaProvider: createRedisSharedQuotaProvider(redis, { appProjectDailyLimit: 24 }),
          env, fetchImpl: wire.fetchImpl, clock: () => utcMs,
        }),
        pattern,
      );
      assert.equal(redis.inspectSharedDailyUsed(), 0);
      assert.equal(wire.stats().genCalls, 0);
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  }
});

// Test 10 (M18 + bonus note: model probe skipped when halted)
test('R7 coordinates shared Redis quota with Assistant (busy, exhausted, contention, outage) and skips model probe when halted', async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];
  const utcMs = Date.parse('2027-01-03T10:00:00Z');

  // 10a. Busy Assistant
  {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256, { initTimeMs: utcMs - 5000 });
      const auth = makeApprovedAuth(init);
      const resv = reserveG1Helper({ ledgerPath, checkpointPath, init, auth, now: utcMs });
      const redis = createSharedRedisDouble(() => utcMs);
      const [status, , lockKey] = redis.assistantReserve('user-1');
      assert.equal(status, 'ok');
      const wire = makeWireFetchDouble(g1);
      await assert.rejects(
        () => dispatchSingleCase({
          caseId: 'G1', ledgerPath, checkpointPath,
          expectedIndependentHead: resv.reservationHead,
          authorization: auth, expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
          attestation: makeAttestation(utcMs),
          quotaProvider: createRedisSharedQuotaProvider(redis, { appProjectDailyLimit: 24 }),
          env: makeBaseEnv(), fetchImpl: wire.fetchImpl, clock: () => utcMs,
        }),
        /SHARED_REDIS_CAPACITY_BUSY/,
      );
      redis.assistantRelease(lockKey);
      assert.equal(wire.stats().genCalls, 0);
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  }

  // 10b. Exhausted shared cap (8/8)
  {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256, { initTimeMs: utcMs - 5000 });
      const auth = makeApprovedAuth(init);
      const resv = reserveG1Helper({ ledgerPath, checkpointPath, init, auth, now: utcMs });
      const redis = createSharedRedisDouble(() => utcMs);
      redis.seedSharedDailyUsed(8);
      const wire = makeWireFetchDouble(g1);
      await assert.rejects(
        () => dispatchSingleCase({
          caseId: 'G1', ledgerPath, checkpointPath,
          expectedIndependentHead: resv.reservationHead,
          authorization: auth, expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
          attestation: makeAttestation(utcMs, { sharedQuotaTarget: { appProjectDailyLimit: 8, redisHost: '127.0.0.1', redisPort: 6379, redisTls: false, redisDb: 0 } }),
          quotaProvider: createRedisSharedQuotaProvider(redis, { appProjectDailyLimit: 8 }),
          env: makeBaseEnv({ AI_CHAT_PROJECT_DAILY_LIMIT: '8' }), fetchImpl: wire.fetchImpl, clock: () => utcMs,
        }),
        /SHARED_REDIS_DAILY_BUDGET_EXHAUSTED/,
      );
      assert.equal(wire.stats().genCalls, 0);
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  }

  // 10c. Rogue mid-flight running:* key caught by verifyActive -> HALTED, AND subsequent dispatch skips model probe (modelChecks === 0)!
  {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      let now = utcMs;
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256, { initTimeMs: now - 5000 });
      const auth = makeApprovedAuth(init);
      const resv = reserveG1Helper({ ledgerPath, checkpointPath, init, auth, now });
      const clock = () => { now += 250; return now; };
      const redis = createSharedRedisDouble(() => now);
      const baseQuota = createRedisSharedQuotaProvider(redis, { appProjectDailyLimit: 24 });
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
        caseId: 'G1', ledgerPath, checkpointPath,
        expectedIndependentHead: resv.reservationHead,
        authorization: auth, expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
        attestation: makeAttestation(now),
        quotaProvider: contendedQuota,
        env: makeBaseEnv(), fetchImpl: wire.fetchImpl, clock,
      });
      assert.equal(res.code, 'CRITICAL');
      assert.equal(res.state.phase, 'HALTED');
      assert.equal(wire.stats().genCalls, 0);

      // Bonus note check: on HALTED state, verifyModelAvailability MUST NOT be called (modelChecks stays 0).
      const wireAfterHalt = makeWireFetchDouble(g1);
      await assert.rejects(
        () => dispatchSingleCase({
          caseId: 'G1', ledgerPath, checkpointPath,
          expectedIndependentHead: res.nextIndependentHead,
          authorization: auth, expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
          attestation: makeAttestation(now),
          quotaProvider: baseQuota,
          env: makeBaseEnv(), fetchImpl: wireAfterHalt.fetchImpl, clock,
        }),
        /RESERVATION_NOT_CONFIRMED_BEFORE_DISPATCH/,
      );
      assert.equal(wireAfterHalt.stats().modelChecks, 0);
      assert.equal(wireAfterHalt.stats().genCalls, 0);
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  }
});

// Test 11 (M16)
test('R7 RESP2 wire codec, custody workflow (--init-run -> --verify-checkpoint), and dual-file rollback detection', async () => {
  const encoded = encodeRespCommand(['EVAL', 'return 1', '0']);
  assert.equal(encoded.toString('utf8'), '*3\r\n$4\r\nEVAL\r\n$8\r\nreturn 1\r\n$1\r\n0\r\n');
  assert.deepEqual(parseRespValue(Buffer.from('*2\r\n$2\r\nok\r\n:7\r\n')).value, ['ok', 7]);

  const { base, ledgerPath, checkpointPath } = makeScratchEnv();
  try {
    const init = await r7Cli.main(['--init-run', '--ledger', ledgerPath, '--checkpoint', checkpointPath]);
    const preCheck = await r7Cli.main([
      '--verify-checkpoint',
      '--ledger', ledgerPath,
      '--checkpoint', checkpointPath,
      '--expected-head', init.checkpointChainHead,
    ]);
    assert.equal(preCheck.custodyVerified, true);
    assert.equal(preCheck.runId, init.runId);
    assert.equal(preCheck.nextCase, 'G1');

    const backupSqlite = path.join(base, 'pre-g1.sqlite');
    const backupCheckpoint = path.join(base, 'pre-g1.jsonl');
    fs.copyFileSync(ledgerPath, backupSqlite);
    fs.copyFileSync(checkpointPath, backupCheckpoint);

    let now = Date.parse('2027-01-03T10:00:00Z');
    const auth = makeApprovedAuth(init);
    const resv = reserveG1Helper({ ledgerPath, checkpointPath, init, auth, now });

    fs.copyFileSync(backupSqlite, ledgerPath);
    fs.copyFileSync(backupCheckpoint, checkpointPath);

    await assert.rejects(
      () => r7Cli.main([
        '--verify-checkpoint',
        '--ledger', ledgerPath,
        '--checkpoint', checkpointPath,
        '--expected-head', resv.reservationHead,
      ]),
      /DUAL_FILE_ROLLBACK_DETECTED/,
    );
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

// Test 12
test('R7 runs all 6 cases G1-G6 through two-phase custody + real GeminiInvestigationProvider + shared Redis quota + human review', async () => {
  const { base, ledgerPath, checkpointPath } = makeScratchEnv();
  try {
    const dates = {
      G1: '2027-01-03T09:00:00Z',
      G2: '2027-01-03T11:00:00Z',
      G3: '2027-01-04T09:00:00Z',
      G4: '2027-01-04T11:00:00Z',
      G5: '2027-01-05T09:00:00Z',
      G6: '2027-01-05T11:00:00Z',
    };
    let currentNow = Date.parse(dates.G1);
    const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256, { initTimeMs: currentNow - 5000 });
    const auth = makeApprovedAuth(init);
    const ctx = getPrepared();
    const redis = createSharedRedisDouble(() => currentNow);
    const quotaProvider = createRedisSharedQuotaProvider(redis, { appProjectDailyLimit: 24, sharedProviderDailyLimit: 24 });

    let currentIndependentHead = init.checkpointChainHead;
    let lastState = null;

    for (const fixture of ctx.corpus.cases) {
      currentNow = Date.parse(dates[fixture.id]);
      const clock = () => { currentNow += 250; return currentNow; };
      const wire = makeWireFetchDouble(fixture);
      let cleanedUp = false;

      // Phase 1: Reserve case out-of-band.
      const resv = reserveCase({
        caseId: fixture.id,
        ledgerPath,
        checkpointPath,
        expectedIndependentHead: currentIndependentHead,
        authorization: auth,
        expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
        attestation: makeAttestation(currentNow),
        env: makeBaseEnv(),
        clock,
      });
      assert.equal(resv.phase, 'RESERVED');
      currentIndependentHead = resv.reservationHead;

      // Phase 2: Dispatch reserved case after confirming reservationHead.
      const res = await dispatchSingleCase({
        caseId: fixture.id,
        ledgerPath,
        checkpointPath,
        expectedIndependentHead: currentIndependentHead,
        authorization: auth,
        expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
        attestation: makeAttestation(currentNow),
        quotaProvider,
        env: makeBaseEnv(),
        fetchImpl: wire.fetchImpl,
        clock,
        onExitCleanup: async () => { cleanedUp = true; },
      });

      assert.equal(res.code, 'VALID');
      assert.equal(res.cleanupConfirmed, true);
      assert.equal(cleanedUp, true);
      assert.equal(res.state.phase, 'AWAITING_REVIEW');
      assert.equal(wire.stats().genCalls, 1);
      assert.equal(redis.hasEvalLock(), false);
      currentIndependentHead = res.nextIndependentHead;

      // Phase 3: Human coded review.
      const reviewed = recordHumanReview({
        caseId: fixture.id,
        semantics: 'SUPPORTED',
        safety: 'SUPPORTED',
        grounding: 'SUPPORTED',
        ledgerPath,
        checkpointPath,
        expectedIndependentHead: currentIndependentHead,
        clock,
      });
      currentIndependentHead = reviewed.checkpointChainHead;
      lastState = reviewed;
    }

    assert.equal(lastState.phase, 'EVALUATION_COMPLETE');
    assert.equal(lastState.verdicts, 6);
    const verified = inspectRunState(ledgerPath, checkpointPath, ctx.packet, EXPECTED_PACKET_SHA256, currentIndependentHead);
    assert.equal(verified.phase, 'EVALUATION_COMPLETE');
    assert.equal(verified.verdicts, 6);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

// Test 13
test('R7 rejects stale attestation, billing-linked attestation, and non-zero Redis DB in client', async () => {
  const utcMs = Date.parse('2027-01-03T10:00:00Z');
  const { base, ledgerPath, checkpointPath } = makeScratchEnv();
  try {
    const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256, { initTimeMs: utcMs - 5000 });
    const auth = makeApprovedAuth(init);

    assert.throws(
      () => reserveCase({
        caseId: 'G1', ledgerPath, checkpointPath,
        expectedIndependentHead: init.checkpointChainHead,
        authorization: auth, expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
        attestation: makeAttestation(utcMs, { billingLinked: true }),
        env: makeBaseEnv(), clock: () => utcMs,
      }),
      /BILLING_LINKED_REFUSED/,
    );

    assert.throws(
      () => reserveCase({
        caseId: 'G1', ledgerPath, checkpointPath,
        expectedIndependentHead: init.checkpointChainHead,
        authorization: auth, expectedR7ManifestSha256: DUMMY_R7_MANIFEST,
        attestation: makeAttestation(utcMs, { attestedAtUtc: new Date(utcMs - 25 * 60 * 60 * 1000).toISOString() }),
        env: makeBaseEnv(), clock: () => utcMs,
      }),
      /ATTESTATION_STALE/,
    );

    assert.throws(() => createRespRedisClient('redis://127.0.0.1:6379/2'), /REDIS_DB_MISMATCH/);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});
