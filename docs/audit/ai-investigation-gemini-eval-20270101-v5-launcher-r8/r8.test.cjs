'use strict';
// Offline regression suite for V5 Launcher R8 (15 tests).
// Blocks real globalThis.fetch and raw sockets globally: zero live network calls.
// Verifies all 6 R7 independent-review blocking findings plus preserved R1-R7 invariants.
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
const r8Cli = require('./run-live-eval-r8.cjs');
const { EXPECTED_TEST_NAMES, scoreBaseline, scoreMutation } = require('./mutation-check.cjs');
const { initRunState, inspectRunState, appendRunEvent } = require('./external-checkpoint.cjs');
const {
  CHAT_QUOTA_PREFIX,
  SHARED_DAILY_KEY,
  EVAL_LOCK_KEY,
  APP_CONFIG_KEY,
  BIND_RUN_ANCHOR_LUA,
  RESERVE_SHARED_LUA,
  VERIFY_SHARED_LUA,
  RELEASE_SHARED_LUA,
  resolveVerifiedSharedQuotaConfig,
  encodeRespCommand,
  parseRespValue,
  createRespRedisClient,
  createRedisSharedQuotaProvider,
} = require('./shared-capacity-redis.cjs');
const {
  reserveCase,
  dispatchSingleCase,
  reconcileInterruptedDispatch,
  recordHumanReview,
  getPrepared,
} = require('./live-adapter.cjs');
const {
  EXPECTED_PACKET_SHA256,
  EXPECTED_R1_MANIFEST_SHA256,
  EXPECTED_R2_MANIFEST_SHA256,
  EXPECTED_R3_MANIFEST_SHA256,
  EXPECTED_R4_MANIFEST_SHA256,
  EXPECTED_R5_MANIFEST_SHA256,
  EXPECTED_R6_MANIFEST_SHA256,
  EXPECTED_R7_MANIFEST_SHA256,
  EXPECTED_MODEL,
  EXPECTED_PROJECT,
  rejectApiKeyInArgs,
} = require('./live-preflight.cjs');

const FAKE_SERVER_KEY = 'test-server-only-key-0123456789abcdef';
const DUMMY_R8_MANIFEST = 'e'.repeat(64);
const repoRoot = path.resolve(__dirname, '../../..');

function makeScratchEnv() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-v5-r8-test-'));
  const ledgerDir = path.join(base, 'ledger-store');
  const cpDir = path.join(base, 'external-checkpoint-store');
  const consumedDir = path.join(base, 'durable-consumed-store');
  fs.mkdirSync(ledgerDir, { recursive: true });
  fs.mkdirSync(cpDir, { recursive: true });
  fs.mkdirSync(consumedDir, { recursive: true });
  return {
    base,
    ledgerPath: path.join(ledgerDir, 'live-eval.sqlite'),
    checkpointPath: path.join(cpDir, 'trusted-checkpoint.jsonl'),
    consumedLogPath: path.join(consumedDir, 'consumed-cases.jsonl'),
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
  const raw = JSON.parse(fs.readFileSync(r8Cli.authFile, 'utf8'));
  return {
    ...raw,
    boundRunId: init.runId,
    boundInitHead: init.initHead,
    r8ReviewApproved: true,
    r8ManifestSha256Approved: DUMMY_R8_MANIFEST,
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

  function readDailyCountStrict(key, dayNum) {
    const h = hashes.get(key);
    if (!h || h.fields.get('day') !== String(dayNum)) return { ok: true, count: 0 };
    const raw = h.fields.get('count');
    if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return { ok: false, count: 0 };
    const parsed = Number(raw);
    if (!Number.isSafeInteger(parsed) || parsed < 0) return { ok: false, count: 0 };
    return { ok: true, count: parsed };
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
    seedMalformedDailyCount(rawValue) {
      const nowMs = clockFn();
      const dayNum = currentDay(nowMs);
      const resetSec = (dayNum + 1) * 86400;
      hashes.set(SHARED_DAILY_KEY, {
        fields: new Map([['day', String(dayNum)], ['count', rawValue]]),
        expiresAtMs: resetSec * 1000,
      });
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
      const userRes = readDailyCountStrict(userKey, dayNum);
      const projectRes = readDailyCountStrict(SHARED_DAILY_KEY, dayNum);
      if (userRes.count >= userLimit) return ['user', resetSec - nowSec];
      if (projectRes.count >= projectLimit) return ['project', resetSec - nowSec];
      const token = `assistant-${owner}-${nowMs}`;
      strings.set(lockKey, { value: token, expiresAtMs: nowMs + leaseMs });
      writeDailyCount(userKey, dayNum, userRes.count + 1, resetSec);
      writeDailyCount(SHARED_DAILY_KEY, dayNum, projectRes.count + 1, resetSec);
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
      return readDailyCountStrict(SHARED_DAILY_KEY, currentDay(nowMs)).count;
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

      if (script === BIND_RUN_ANCHOR_LUA) {
        const [runAnchorKey] = keys;
        const [initHead] = argv;
        const existing = strings.get(runAnchorKey);
        if (existing) {
          if (existing.value === initHead) return ['already_bound', 1];
          return ['anchor_conflict', 0];
        }
        strings.set(runAnchorKey, { value: initHead, expiresAtMs: null });
        return ['bound', 1];
      }

      if (script === RESERVE_SHARED_LUA) {
        const [lockKey, dailyKey, consumedKey, configKey, runAnchorKey] = keys;
        const [limitStr, token, ttlStr, pattern, consumedVal, expectedInitHead] = argv;
        const anchorEntry = strings.get(runAnchorKey);
        if (!anchorEntry) return ['run_anchor_missing', 0];
        if (anchorEntry.value !== expectedInitHead) return ['run_anchor_mismatch', 0];
        if (strings.has(consumedKey)) return ['case_consumed', 0];
        const cfg = hashes.get(configKey);
        if (cfg && cfg.fields.has('projectDailyLimit')) {
          const rawCap = cfg.fields.get('projectDailyLimit');
          if (!/^\d+$/.test(String(rawCap))) return ['cap_mismatch', 0];
          const numCap = Number(rawCap);
          if (!Number.isSafeInteger(numCap) || numCap < 1 || numCap < Number(limitStr)) return ['cap_mismatch', numCap || 0];
        }
        const active = matchRunningKeys(pattern);
        if (active.length > 0) return ['busy', active.length];
        const daily = readDailyCountStrict(dailyKey, dayNum);
        if (!daily.ok) return ['malformed_counter', 0];
        if (daily.count >= Number(limitStr)) return ['project', resetSec - nowSec];
        strings.set(consumedKey, { value: consumedVal, expiresAtMs: null });
        strings.set(lockKey, { value: token, expiresAtMs: nowMs + Number(ttlStr) });
        writeDailyCount(dailyKey, dayNum, daily.count + 1, resetSec);
        return ['ok', daily.count + 1];
      }

      if (script === VERIFY_SHARED_LUA) {
        const [lockKey, runAnchorKey, consumedKey] = keys;
        const [token, pattern, expectedInitHead] = argv;
        const anchorEntry = strings.get(runAnchorKey);
        if (!anchorEntry) return ['run_anchor_missing', 0];
        if (anchorEntry.value !== expectedInitHead) return ['run_anchor_mismatch', 0];
        const consumedEntry = strings.get(consumedKey);
        if (!consumedEntry || consumedEntry.value !== token) return ['consumed_missing', 0];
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

      throw new Error('UNKNOWN_LUA_SCRIPT');
    },
  };
}

function makeWireDouble(fixture, options = {}) {
  let modelChecks = 0;
  let genCalls = 0;
  const fetchImpl = async (url, init) => {
    if (init.method === 'GET' && url.endsWith(`/models/${EXPECTED_MODEL}`)) {
      modelChecks++;
      if (options.modelStatus && options.modelStatus !== 200) {
        return { status: options.modelStatus, text: async () => '{"error":"unavailable"}' };
      }
      return {
        status: 200,
        text: async () => JSON.stringify({
          name: `models/${EXPECTED_MODEL}`,
          supportedGenerationMethods: ['generateContent'],
        }),
      };
    }
    if (init.method === 'POST' && url.endsWith(`/models/${EXPECTED_MODEL}:generateContent`)) {
      genCalls++;
      if (typeof options.onGenerate === 'function') await options.onGenerate();
      const envelope = options.genBody || r1Synthetic.geminiHttpEnvelope(fixture.id, EXPECTED_MODEL);
      return r1Synthetic.fakeResponse(JSON.stringify(envelope), options.genStatus || 200);
    }
    throw new Error('UNEXPECTED_URL:' + url);
  };
  return { fetchImpl, stats: () => ({ modelChecks, genCalls }) };
}

async function initAndBind(env, clockFn, redisOptions = {}, appCap = 24) {
  const init = initRunState(env.ledgerPath, env.checkpointPath, EXPECTED_PACKET_SHA256, {
    consumedLogPath: env.consumedLogPath,
    initTimeMs: clockFn(),
  });
  const redisDouble = createSharedRedisDouble(clockFn, redisOptions);
  const quotaProvider = createRedisSharedQuotaProvider(redisDouble, { appProjectDailyLimit: appCap });
  await quotaProvider.bindRunAnchor({ runId: init.runId, initHead: init.initHead });
  return { init, redisDouble, quotaProvider };
}

test(EXPECTED_TEST_NAMES[0], async () => {
  const out = await r8Cli.main(['--verify-only', EXPECTED_PACKET_SHA256]);
  assert.equal(out.verified, true);
  assert.equal(out.packetSha256, EXPECTED_PACKET_SHA256);
  assert.equal(out.launcherR1ManifestSha256, EXPECTED_R1_MANIFEST_SHA256);
  assert.equal(out.preservedR2ManifestSha256, EXPECTED_R2_MANIFEST_SHA256);
  assert.equal(out.preservedR3ManifestSha256, EXPECTED_R3_MANIFEST_SHA256);
  assert.equal(out.preservedR4ManifestSha256, EXPECTED_R4_MANIFEST_SHA256);
  assert.equal(out.preservedR5ManifestSha256, EXPECTED_R5_MANIFEST_SHA256);
  assert.equal(out.preservedR6ManifestSha256, EXPECTED_R6_MANIFEST_SHA256);
  assert.equal(out.preservedR7ManifestSha256, EXPECTED_R7_MANIFEST_SHA256);
  assert.equal(out.r8ReviewApproved, false);
  assert.equal(out.boundRunId, null);
  assert.equal(out.boundInitHead, null);
  assert.equal(out.dispatches, 0);
});

test(EXPECTED_TEST_NAMES[1], async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];

  // 2a: onModuleDestroy rejects with Object.create(null) -> lease STILL released, ledger HALTED, fixed code.
  {
    const env = makeScratchEnv();
    const t0 = Date.parse('2027-01-03T10:00:00Z');
    const { init, redisDouble, quotaProvider } = await initAndBind(env, () => t0);
    const auth = makeApprovedAuth(init);
    const resv = reserveCase({
      caseId: 'G1',
      ledgerPath: env.ledgerPath,
      checkpointPath: env.checkpointPath,
      consumedLogPath: env.consumedLogPath,
      expectedIndependentHead: init.checkpointChainHead,
      authorization: auth,
      expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
      attestation: makeAttestation(t0),
      env: makeBaseEnv(),
      clock: () => t0,
    });
    const wire = makeWireDouble(g1);
    const origService = ctx.service;
    ctx.service = (...args) => {
      const svc = origService(...args);
      svc.onModuleDestroy = () => Promise.reject(Object.create(null));
      return svc;
    };
    try {
      let caught = null;
      try {
        await dispatchSingleCase({
          caseId: 'G1',
          ledgerPath: env.ledgerPath,
          checkpointPath: env.checkpointPath,
          consumedLogPath: env.consumedLogPath,
          expectedIndependentHead: resv.nextIndependentHead,
          authorization: auth,
          expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
          attestation: makeAttestation(t0),
          quotaProvider,
          env: makeBaseEnv(),
          fetchImpl: wire.fetchImpl,
          clock: () => t0,
        });
      } catch (err) {
        caught = err;
      }
      assert.ok(caught && caught.message === 'CLEANUP_FAILED');
      assert.deepEqual(caught.cleanupCodes, ['DESTROY_HOOK_FAILED']);
      assert.equal(redisDouble.hasEvalLock(), false, 'Redis lease must still be released despite null-prototype destroy rejection');
      assert.equal(caught.haltedState.phase, 'HALTED');
      const state = inspectRunState(env.ledgerPath, env.checkpointPath, ctx.packet, EXPECTED_PACKET_SHA256, caught.nextIndependentHead, env.consumedLogPath);
      assert.equal(state.phase, 'HALTED');
    } finally {
      ctx.service = origService;
      fs.rmSync(env.base, { recursive: true, force: true });
    }
  }

  // 2b: onExitCleanup rejects with Object.create(null) -> ledger HALTED, fixed code.
  {
    const env = makeScratchEnv();
    const t0 = Date.parse('2027-01-03T10:05:00Z');
    const { init, redisDouble, quotaProvider } = await initAndBind(env, () => t0);
    const auth = makeApprovedAuth(init);
    const resv = reserveCase({
      caseId: 'G1',
      ledgerPath: env.ledgerPath,
      checkpointPath: env.checkpointPath,
      consumedLogPath: env.consumedLogPath,
      expectedIndependentHead: init.checkpointChainHead,
      authorization: auth,
      expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
      attestation: makeAttestation(t0),
      env: makeBaseEnv(),
      clock: () => t0,
    });
    const wire = makeWireDouble(g1);
    let caught = null;
    try {
      await dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: env.ledgerPath,
        checkpointPath: env.checkpointPath,
        consumedLogPath: env.consumedLogPath,
        expectedIndependentHead: resv.nextIndependentHead,
        authorization: auth,
        expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
        attestation: makeAttestation(t0),
        quotaProvider,
        env: makeBaseEnv(),
        fetchImpl: wire.fetchImpl,
        clock: () => t0,
        onExitCleanup: () => Promise.reject(Object.create(null)),
      });
    } catch (err) {
      caught = err;
    }
    assert.ok(caught && caught.message === 'CLEANUP_FAILED');
    assert.deepEqual(caught.cleanupCodes, ['EXIT_HOOK_FAILED']);
    assert.equal(redisDouble.hasEvalLock(), false);
    assert.equal(caught.haltedState.phase, 'HALTED');
    fs.rmSync(env.base, { recursive: true, force: true });
  }

  // 2c: _onPostAcquireSetup returns rejected Promise -> awaited, lease released, ledger HALTED, 0 generations.
  {
    const env = makeScratchEnv();
    const t0 = Date.parse('2027-01-03T10:10:00Z');
    const { init, redisDouble, quotaProvider } = await initAndBind(env, () => t0);
    const auth = makeApprovedAuth(init);
    const resv = reserveCase({
      caseId: 'G1',
      ledgerPath: env.ledgerPath,
      checkpointPath: env.checkpointPath,
      consumedLogPath: env.consumedLogPath,
      expectedIndependentHead: init.checkpointChainHead,
      authorization: auth,
      expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
      attestation: makeAttestation(t0),
      env: makeBaseEnv(),
      clock: () => t0,
    });
    const wire = makeWireDouble(g1);
    let caught = null;
    try {
      await dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: env.ledgerPath,
        checkpointPath: env.checkpointPath,
        consumedLogPath: env.consumedLogPath,
        expectedIndependentHead: resv.nextIndependentHead,
        authorization: auth,
        expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
        attestation: makeAttestation(t0),
        quotaProvider,
        env: makeBaseEnv(),
        fetchImpl: wire.fetchImpl,
        clock: () => t0,
        _onPostAcquireSetup: () => Promise.reject(new Error('ASYNC_SETUP_BOOM')),
      });
    } catch (err) {
      caught = err;
    }
    assert.ok(caught && caught.message === 'ASYNC_SETUP_BOOM');
    assert.equal(wire.stats().genCalls, 0);
    assert.equal(redisDouble.hasEvalLock(), false);
    assert.equal(caught.haltedState.phase, 'HALTED');
    fs.rmSync(env.base, { recursive: true, force: true });
  }

  // 2d: Redis release error and unconfirmed DEL === 0 both halt cleanly.
  for (const redisOpts of [{ failReleaseWithError: true }, { returnZeroOnRelease: true }]) {
    const env = makeScratchEnv();
    const t0 = Date.parse('2027-01-03T10:15:00Z');
    const { init, quotaProvider } = await initAndBind(env, () => t0, redisOpts);
    const auth = makeApprovedAuth(init);
    const resv = reserveCase({
      caseId: 'G1',
      ledgerPath: env.ledgerPath,
      checkpointPath: env.checkpointPath,
      consumedLogPath: env.consumedLogPath,
      expectedIndependentHead: init.checkpointChainHead,
      authorization: auth,
      expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
      attestation: makeAttestation(t0),
      env: makeBaseEnv(),
      clock: () => t0,
    });
    const wire = makeWireDouble(g1);
    let caught = null;
    try {
      await dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: env.ledgerPath,
        checkpointPath: env.checkpointPath,
        consumedLogPath: env.consumedLogPath,
        expectedIndependentHead: resv.nextIndependentHead,
        authorization: auth,
        expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
        attestation: makeAttestation(t0),
        quotaProvider,
        env: makeBaseEnv(),
        fetchImpl: wire.fetchImpl,
        clock: () => t0,
      });
    } catch (err) {
      caught = err;
    }
    assert.ok(caught && caught.message === 'CLEANUP_FAILED');
    assert.deepEqual(caught.cleanupCodes, ['REDIS_RELEASE_FAILED']);
    assert.equal(caught.haltedState.phase, 'HALTED');
    fs.rmSync(env.base, { recursive: true, force: true });
  }
});

test(EXPECTED_TEST_NAMES[2], async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];
  const t0 = Date.parse('2027-01-03T11:00:00Z');
  const env = makeScratchEnv();
  const env2 = makeScratchEnv();

  try {
    const { init, redisDouble, quotaProvider } = await initAndBind(env, () => t0);
    const init2 = initRunState(env2.ledgerPath, env2.checkpointPath, EXPECTED_PACKET_SHA256, {
      consumedLogPath: env2.consumedLogPath,
      initTimeMs: t0,
    });
    assert.notEqual(init.runId, init2.runId);
    assert.notEqual(init.initHead, init2.initHead);

    // Wrong boundRunId in authorization is rejected.
    const auth = makeApprovedAuth(init);
    assert.throws(() => reserveCase({
      caseId: 'G1',
      ledgerPath: env2.ledgerPath,
      checkpointPath: env2.checkpointPath,
      consumedLogPath: env2.consumedLogPath,
      expectedIndependentHead: init2.checkpointChainHead,
      authorization: auth,
      expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
      attestation: makeAttestation(t0),
      env: makeBaseEnv(),
      clock: () => t0,
    }), /AUTHORIZATION_RUN_ID_MISMATCH/);

    // Reserve G1 and snapshot SQLite + checkpoint BEFORE dispatch.
    const resv = reserveCase({
      caseId: 'G1',
      ledgerPath: env.ledgerPath,
      checkpointPath: env.checkpointPath,
      consumedLogPath: env.consumedLogPath,
      expectedIndependentHead: init.checkpointChainHead,
      authorization: auth,
      expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
      attestation: makeAttestation(t0),
      env: makeBaseEnv(),
      clock: () => t0,
    });
    const snapLedger = fs.readFileSync(env.ledgerPath);
    const snapCheckpoint = fs.readFileSync(env.checkpointPath);
    const snapConsumed = fs.readFileSync(env.consumedLogPath);

    // First dispatch succeeds (1 generation, 1 model check).
    const wire = makeWireDouble(g1);
    const first = await dispatchSingleCase({
      caseId: 'G1',
      ledgerPath: env.ledgerPath,
      checkpointPath: env.checkpointPath,
      consumedLogPath: env.consumedLogPath,
      expectedIndependentHead: resv.nextIndependentHead,
      authorization: auth,
      expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
      attestation: makeAttestation(t0),
      quotaProvider,
      env: makeBaseEnv(),
      fetchImpl: wire.fetchImpl,
      clock: () => t0,
    });
    assert.equal(first.code, 'VALID');
    assert.equal(wire.stats().genCalls, 1);
    assert.equal(wire.stats().modelChecks, 1);

    // Scenario A: Roll back SQLite + checkpoint while consumedLogPath is intact -> blocked BEFORE model probe!
    fs.writeFileSync(env.ledgerPath, snapLedger);
    fs.writeFileSync(env.checkpointPath, snapCheckpoint);
    await assert.rejects(() => dispatchSingleCase({
      caseId: 'G1',
      ledgerPath: env.ledgerPath,
      checkpointPath: env.checkpointPath,
      consumedLogPath: env.consumedLogPath,
      expectedIndependentHead: resv.nextIndependentHead,
      authorization: auth,
      expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
      attestation: makeAttestation(t0),
      quotaProvider,
      env: makeBaseEnv(),
      fetchImpl: wire.fetchImpl,
      clock: () => t0,
    }), /CASE_ALREADY_CONSUMED_IN_DURABLE_LOG/);
    assert.equal(wire.stats().modelChecks, 1, 'Rollback must be blocked before model probe');
    assert.equal(wire.stats().genCalls, 1);

    // Scenario B: Roll back ALL THREE files while Redis is intact -> Redis blocks replay!
    fs.writeFileSync(env.consumedLogPath, snapConsumed);
    await assert.rejects(() => dispatchSingleCase({
      caseId: 'G1',
      ledgerPath: env.ledgerPath,
      checkpointPath: env.checkpointPath,
      consumedLogPath: env.consumedLogPath,
      expectedIndependentHead: resv.nextIndependentHead,
      authorization: auth,
      expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
      attestation: makeAttestation(t0),
      quotaProvider,
      env: makeBaseEnv(),
      fetchImpl: wire.fetchImpl,
      clock: () => t0,
    }), /CASE_ALREADY_CONSUMED_IN_SHARED_STORE/);
    assert.equal(wire.stats().genCalls, 1);

    // Scenario C: Fresh Redis double (simulating lost/flushed Redis state) -> fails closed with REDIS_RUN_ANCHOR_MISSING!
    fs.writeFileSync(env.ledgerPath, snapLedger);
    fs.writeFileSync(env.checkpointPath, snapCheckpoint);
    fs.writeFileSync(env.consumedLogPath, snapConsumed);
    const freshRedis = createSharedRedisDouble(() => t0);
    const freshProvider = createRedisSharedQuotaProvider(freshRedis, { appProjectDailyLimit: 24 });
    await assert.rejects(() => dispatchSingleCase({
      caseId: 'G1',
      ledgerPath: env.ledgerPath,
      checkpointPath: env.checkpointPath,
      consumedLogPath: env.consumedLogPath,
      expectedIndependentHead: resv.nextIndependentHead,
      authorization: auth,
      expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
      attestation: makeAttestation(t0),
      quotaProvider: freshProvider,
      env: makeBaseEnv(),
      fetchImpl: wire.fetchImpl,
      clock: () => t0,
    }), /REDIS_RUN_ANCHOR_MISSING/);
    assert.equal(wire.stats().genCalls, 1, 'Fresh/lost Redis state must fail closed with zero additional generations');
  } finally {
    fs.rmSync(env.base, { recursive: true, force: true });
    fs.rmSync(env2.base, { recursive: true, force: true });
  }
});

test(EXPECTED_TEST_NAMES[3], async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];
  const t0 = Date.parse('2027-01-03T12:00:00Z');

  // 4a: HTTP 503 on model metadata probe persists HALTED and blocks any retry on the reservation.
  {
    const env = makeScratchEnv();
    try {
      const { init, quotaProvider } = await initAndBind(env, () => t0);
      const auth = makeApprovedAuth(init);
      const resv = reserveCase({
        caseId: 'G1',
        ledgerPath: env.ledgerPath,
        checkpointPath: env.checkpointPath,
        consumedLogPath: env.consumedLogPath,
        expectedIndependentHead: init.checkpointChainHead,
        authorization: auth,
        expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
        attestation: makeAttestation(t0),
        env: makeBaseEnv(),
        clock: () => t0,
      });
      const unhealthyWire = makeWireDouble(g1, { modelStatus: 503 });
      let caught = null;
      try {
        await dispatchSingleCase({
          caseId: 'G1',
          ledgerPath: env.ledgerPath,
          checkpointPath: env.checkpointPath,
          consumedLogPath: env.consumedLogPath,
          expectedIndependentHead: resv.nextIndependentHead,
          authorization: auth,
          expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
          attestation: makeAttestation(t0),
          quotaProvider,
          env: makeBaseEnv(),
          fetchImpl: unhealthyWire.fetchImpl,
          clock: () => t0,
        });
      } catch (err) {
        caught = err;
      }
      assert.ok(caught && caught.message === 'MODEL_UNAVAILABLE_HTTP');
      assert.equal(caught.haltedState.phase, 'HALTED');
      assert.equal(unhealthyWire.stats().genCalls, 0);

      // Reusing either the old reservation head OR the new halted head with a healthy double fails closed.
      const healthyWire = makeWireDouble(g1);
      await assert.rejects(() => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: env.ledgerPath,
        checkpointPath: env.checkpointPath,
        consumedLogPath: env.consumedLogPath,
        expectedIndependentHead: caught.nextIndependentHead,
        authorization: auth,
        expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
        attestation: makeAttestation(t0),
        quotaProvider,
        env: makeBaseEnv(),
        fetchImpl: healthyWire.fetchImpl,
        clock: () => t0,
      }), /RESERVATION_NOT_CONFIRMED_BEFORE_DISPATCH/);
      assert.equal(healthyWire.stats().genCalls, 0);
    } finally {
      fs.rmSync(env.base, { recursive: true, force: true });
    }
  }

  // 4b: Hard crash leaving phase === 'DISPATCHING' blocks both reserve and dispatch until explicit reconciliation.
  {
    const env = makeScratchEnv();
    try {
      const { init, quotaProvider } = await initAndBind(env, () => t0);
      const auth = makeApprovedAuth(init);
      const resv = reserveCase({
        caseId: 'G1',
        ledgerPath: env.ledgerPath,
        checkpointPath: env.checkpointPath,
        consumedLogPath: env.consumedLogPath,
        expectedIndependentHead: init.checkpointChainHead,
        authorization: auth,
        expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
        attestation: makeAttestation(t0),
        env: makeBaseEnv(),
        clock: () => t0,
      });
      const entered = appendRunEvent(
        env.ledgerPath,
        env.checkpointPath,
        ctx.packet,
        EXPECTED_PACKET_SHA256,
        resv.nextIndependentHead,
        { kind: 'RESERVED', id: 'G1', time: t0 },
      );
      assert.equal(entered.phase, 'DISPATCHING');

      const wire = makeWireDouble(g1);
      await assert.rejects(() => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: env.ledgerPath,
        checkpointPath: env.checkpointPath,
        consumedLogPath: env.consumedLogPath,
        expectedIndependentHead: entered.checkpointChainHead,
        authorization: auth,
        expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
        attestation: makeAttestation(t0),
        quotaProvider,
        env: makeBaseEnv(),
        fetchImpl: wire.fetchImpl,
        clock: () => t0,
      }), /INTERRUPTED_DISPATCH_REQUIRES_RECONCILIATION/);
      assert.equal(wire.stats().genCalls, 0);

      const rec = reconcileInterruptedDispatch({
        caseId: 'G1',
        ledgerPath: env.ledgerPath,
        checkpointPath: env.checkpointPath,
        consumedLogPath: env.consumedLogPath,
        expectedIndependentHead: entered.checkpointChainHead,
        clock: () => t0 + 1000,
      });
      assert.equal(rec.reconciled, true);
      assert.equal(rec.phase, 'HALTED');
    } finally {
      fs.rmSync(env.base, { recursive: true, force: true });
    }
  }
});

test(EXPECTED_TEST_NAMES[4], async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];

  // 5a: Clock jumps past UTC midnight (00:00:00.025Z) right before fetchImpl -> 0 generations + HALTED.
  {
    const env = makeScratchEnv();
    let now = Date.parse('2027-01-03T23:59:49.000Z');
    try {
      const { init, quotaProvider } = await initAndBind(env, () => now);
      const auth = makeApprovedAuth(init);
      const resv = reserveCase({
        caseId: 'G1',
        ledgerPath: env.ledgerPath,
        checkpointPath: env.checkpointPath,
        consumedLogPath: env.consumedLogPath,
        expectedIndependentHead: init.checkpointChainHead,
        authorization: auth,
        expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
        attestation: makeAttestation(now),
        env: makeBaseEnv(),
        clock: () => now,
      });
      const wire = makeWireDouble(g1);
      const out = await dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: env.ledgerPath,
        checkpointPath: env.checkpointPath,
        consumedLogPath: env.consumedLogPath,
        expectedIndependentHead: resv.nextIndependentHead,
        authorization: auth,
        expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
        attestation: makeAttestation(now),
        quotaProvider,
        env: makeBaseEnv(),
        fetchImpl: wire.fetchImpl,
        clock: () => now,
        _onBeforeFetchBoundary: () => { now = Date.parse('2027-01-04T00:00:00.025Z'); },
      });
      assert.equal(out.code, 'CRITICAL');
      assert.equal(out.failureCode, 'WRONG_UTC_DAY_AT_FETCH_BOUNDARY');
      assert.equal(out.state.phase, 'HALTED');
      assert.equal(wire.stats().genCalls, 0, 'Wrong UTC day at fetch boundary must produce zero generations');
    } finally {
      fs.rmSync(env.base, { recursive: true, force: true });
    }
  }

  // 5b: Clock jumps to 7,999 ms remaining against 8,000 ms transport deadline right before fetchImpl -> 0 generations + HALTED.
  {
    const env = makeScratchEnv();
    let now = Date.parse('2027-01-03T23:59:48.000Z');
    try {
      const { init, quotaProvider } = await initAndBind(env, () => now);
      const auth = makeApprovedAuth(init);
      const resv = reserveCase({
        caseId: 'G1',
        ledgerPath: env.ledgerPath,
        checkpointPath: env.checkpointPath,
        consumedLogPath: env.consumedLogPath,
        expectedIndependentHead: init.checkpointChainHead,
        authorization: auth,
        expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
        attestation: makeAttestation(now),
        env: makeBaseEnv(),
        clock: () => now,
      });
      const wire = makeWireDouble(g1);
      const out = await dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: env.ledgerPath,
        checkpointPath: env.checkpointPath,
        consumedLogPath: env.consumedLogPath,
        expectedIndependentHead: resv.nextIndependentHead,
        authorization: auth,
        expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
        attestation: makeAttestation(now),
        quotaProvider,
        env: makeBaseEnv(),
        fetchImpl: wire.fetchImpl,
        clock: () => now,
        _onBeforeFetchBoundary: () => { now = Date.parse('2027-01-03T23:59:52.001Z'); },
      });
      assert.equal(out.code, 'CRITICAL');
      assert.equal(out.failureCode, 'INSUFFICIENT_UTC_DAY_WINDOW_AT_FETCH_BOUNDARY');
      assert.equal(out.state.phase, 'HALTED');
      assert.equal(wire.stats().genCalls, 0, '7,999 ms left vs 8,000 ms deadline must produce zero generations');
    } finally {
      fs.rmSync(env.base, { recursive: true, force: true });
    }
  }

  // 5c: Aborted signal at fetch boundary -> 0 generations + HALTED.
  {
    const env = makeScratchEnv();
    const now = Date.parse('2027-01-03T13:00:00.000Z');
    try {
      const { init, quotaProvider } = await initAndBind(env, () => now);
      const auth = makeApprovedAuth(init);
      const resv = reserveCase({
        caseId: 'G1',
        ledgerPath: env.ledgerPath,
        checkpointPath: env.checkpointPath,
        consumedLogPath: env.consumedLogPath,
        expectedIndependentHead: init.checkpointChainHead,
        authorization: auth,
        expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
        attestation: makeAttestation(now),
        env: makeBaseEnv(),
        clock: () => now,
      });
      const wire = makeWireDouble(g1);
      const out = await dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: env.ledgerPath,
        checkpointPath: env.checkpointPath,
        consumedLogPath: env.consumedLogPath,
        expectedIndependentHead: resv.nextIndependentHead,
        authorization: auth,
        expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
        attestation: makeAttestation(now),
        quotaProvider,
        env: makeBaseEnv(),
        fetchImpl: wire.fetchImpl,
        clock: () => now,
        _onBeforeFetchBoundary: ({ signal }) => {
          let reads = 0;
          Object.defineProperty(signal, 'aborted', {
            get() { reads++; return reads >= 2; },
            configurable: true,
          });
        },
      });
      assert.equal(out.code, 'CRITICAL');
      assert.equal(out.failureCode, 'ABORTED_BEFORE_FETCH');
      assert.equal(out.state.phase, 'HALTED');
      assert.equal(wire.stats().genCalls, 0);
    } finally {
      fs.rmSync(env.base, { recursive: true, force: true });
    }
  }
});

test(EXPECTED_TEST_NAMES[5], async () => {
  const baseTarget = {
    appProjectDailyLimit: 8,
    redisHost: '127.0.0.1',
    redisPort: 6379,
    redisTls: false,
    redisDb: 0,
  };

  // Conflicting env.REDIS_URL (DB 2) + cliRedisUrl (DB 0) MUST be rejected.
  assert.throws(() => resolveVerifiedSharedQuotaConfig({
    env: makeBaseEnv({ AI_CHAT_PROJECT_DAILY_LIMIT: '8', REDIS_URL: 'redis://127.0.0.1:6379/2' }),
    cliRedisUrl: 'redis://127.0.0.1:6379/0',
    attestedTarget: baseTarget,
  }), /REDIS_DB_MISMATCH/);

  // Conflicting env.REDIS_URL (different host) + cliRedisUrl (matching host) MUST be rejected.
  assert.throws(() => resolveVerifiedSharedQuotaConfig({
    env: makeBaseEnv({ AI_CHAT_PROJECT_DAILY_LIMIT: '8', REDIS_URL: 'redis://10.0.0.9:6379/0' }),
    cliRedisUrl: 'redis://127.0.0.1:6379/0',
    attestedTarget: baseTarget,
  }), /REDIS_TARGET_MISMATCH/);

  // Omitted AI_CHAT_PROJECT_DAILY_LIMIT MUST fail closed (no silent default to 24).
  assert.throws(() => resolveVerifiedSharedQuotaConfig({
    env: makeBaseEnv({ AI_CHAT_PROJECT_DAILY_LIMIT: '' }),
    attestedTarget: baseTarget,
  }), /APP_PROJECT_DAILY_LIMIT_UNVERIFIED/);

  // Agreeing URLs pass cleanly.
  const ok = resolveVerifiedSharedQuotaConfig({
    env: makeBaseEnv({ AI_CHAT_PROJECT_DAILY_LIMIT: '8', REDIS_URL: 'redis://127.0.0.1:6379/0' }),
    cliRedisUrl: 'redis://127.0.0.1:6379/0',
    attestedTarget: baseTarget,
  });
  assert.equal(ok.appProjectDailyLimit, 8);
  assert.equal(ok.redisTarget.db, 0);

  // Malformed Lua daily counter rejects reservation instead of coercing to 0.
  const t0 = Date.parse('2027-01-03T14:00:00Z');
  const redisDouble = createSharedRedisDouble(() => t0);
  const provider = createRedisSharedQuotaProvider(redisDouble, { appProjectDailyLimit: 8 });
  const runId = 'v5-r8-' + 'a'.repeat(32);
  const initHead = 'b'.repeat(64);
  await provider.bindRunAnchor({ runId, initHead });
  for (const badVal of ['corrupt', '-1', '1.5', '']) {
    redisDouble.seedMalformedDailyCount(badVal);
    await assert.rejects(() => provider.acquire({ runId, initHead, caseId: 'G1' }), /REDIS_DAILY_COUNTER_MALFORMED/);
  }
});

test(EXPECTED_TEST_NAMES[6], () => {
  const allPassEvents = EXPECTED_TEST_NAMES.map(name => ({ type: 'test:pass', name, skip: false, todo: false }));
  assert.equal(scoreBaseline({ exitCode: 0, signal: null, events: allPassEvents, stderr: '' }).passed, true);

  // Duplicate 15 copies of 1 passing name MUST be rejected by scoreBaseline.
  const dupEvents = Array.from({ length: EXPECTED_TEST_NAMES.length }, () => ({
    type: 'test:pass',
    name: EXPECTED_TEST_NAMES[0],
    skip: false,
    todo: false,
  }));
  assert.equal(scoreBaseline({ exitCode: 0, signal: null, events: dupEvents, stderr: '' }).passed, false);

  // Valid mutation report with all 15 unique names and 1 target assertion failure passes.
  const target = EXPECTED_TEST_NAMES[1];
  const makeMutEvents = (targetOverride = {}) => EXPECTED_TEST_NAMES.map(name => (
    name === target
      ? {
          type: 'test:fail',
          name,
          skip: false,
          todo: false,
          failureType: 'testCodeFailure',
          error: { name: 'AssertionError', code: 'ERR_ASSERTION', message: 'boom', cause: null },
          ...targetOverride,
        }
      : { type: 'test:pass', name, skip: false, todo: false }
  ));
  assert.equal(scoreMutation({ exitCode: 1, signal: null, events: makeMutEvents(), stderr: '' }, target).caught, true);

  // Target assertion marked todo MUST be rejected.
  assert.equal(scoreMutation({ exitCode: 1, signal: null, events: makeMutEvents({ todo: true }), stderr: '' }, target).caught, false);

  // Target assertion marked skip MUST be rejected.
  assert.equal(scoreMutation({ exitCode: 1, signal: null, events: makeMutEvents({ skip: true }), stderr: '' }, target).caught, false);

  // exitCode: null MUST be rejected.
  assert.equal(scoreMutation({ exitCode: null, signal: null, events: makeMutEvents(), stderr: '' }, target).caught, false);

  // Signal-killed report MUST be rejected.
  assert.equal(scoreMutation({ exitCode: 1, signal: 'SIGKILL', events: makeMutEvents(), stderr: '' }, target).caught, false);

  // Incomplete test set (missing one test) MUST be rejected.
  assert.equal(scoreMutation({ exitCode: 1, signal: null, events: makeMutEvents().slice(0, -1), stderr: '' }, target).caught, false);
});

test(EXPECTED_TEST_NAMES[7], async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];
  const t0 = Date.parse('2027-01-03T15:00:00Z');
  const env = makeScratchEnv();

  try {
    const { init, redisDouble, quotaProvider } = await initAndBind(env, () => t0);
    const auth = makeApprovedAuth(init);
    const resv = reserveCase({
      caseId: 'G1',
      ledgerPath: env.ledgerPath,
      checkpointPath: env.checkpointPath,
      consumedLogPath: env.consumedLogPath,
      expectedIndependentHead: init.checkpointChainHead,
      authorization: auth,
      expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
      attestation: makeAttestation(t0),
      env: makeBaseEnv(),
      clock: () => t0,
    });

    // Mid-flight Assistant contention detected by verifyActive() before transport -> 0 generations + HALTED.
    const wire = makeWireDouble(g1);
    let caught = null;
    try {
      await dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: env.ledgerPath,
        checkpointPath: env.checkpointPath,
        consumedLogPath: env.consumedLogPath,
        expectedIndependentHead: resv.nextIndependentHead,
        authorization: auth,
        expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
        attestation: makeAttestation(t0),
        quotaProvider,
        env: makeBaseEnv(),
        fetchImpl: wire.fetchImpl,
        clock: () => t0,
        _onPostAcquireSetup: () => { redisDouble.forceInsertRunningKey('assistant-user-1'); },
      });
    } catch (err) {
      caught = err;
    }
    assert.ok(caught && caught.message === 'SHARED_REDIS_LEASE_CONTENDED');
    assert.equal(caught.haltedState.phase, 'HALTED');
    assert.equal(wire.stats().genCalls, 0);

    // Once HALTED, another dispatch attempt skips model probe completely (modelChecks stays 1).
    await assert.rejects(() => dispatchSingleCase({
      caseId: 'G1',
      ledgerPath: env.ledgerPath,
      checkpointPath: env.checkpointPath,
      consumedLogPath: env.consumedLogPath,
      expectedIndependentHead: caught.nextIndependentHead,
      authorization: auth,
      expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
      attestation: makeAttestation(t0),
      quotaProvider,
      env: makeBaseEnv(),
      fetchImpl: wire.fetchImpl,
      clock: () => t0,
    }), /RESERVATION_NOT_CONFIRMED_BEFORE_DISPATCH/);
    assert.equal(wire.stats().modelChecks, 1);
  } finally {
    fs.rmSync(env.base, { recursive: true, force: true });
  }
});

test(EXPECTED_TEST_NAMES[8], async () => {
  const t0 = Date.parse('2027-01-03T15:30:00Z');
  const env = makeScratchEnv();
  try {
    const { init } = await initAndBind(env, () => t0);
    const auth = makeApprovedAuth(init);
    for (const flag of ['AI_INVESTIGATION_ENABLED', 'AI_INVESTIGATION_LIVE_ENABLED', 'AI_CHAT_LIVE_ENABLED']) {
      assert.throws(() => reserveCase({
        caseId: 'G1',
        ledgerPath: env.ledgerPath,
        checkpointPath: env.checkpointPath,
        consumedLogPath: env.consumedLogPath,
        expectedIndependentHead: init.checkpointChainHead,
        authorization: auth,
        expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
        attestation: makeAttestation(t0),
        env: makeBaseEnv({ [flag]: 'true' }),
        clock: () => t0,
      }), /MUST_STAY_OFF/);
    }
  } finally {
    fs.rmSync(env.base, { recursive: true, force: true });
  }
});

test(EXPECTED_TEST_NAMES[9], async () => {
  const encoded = encodeRespCommand(['PING', 'hello']);
  assert.equal(encoded.toString('utf8'), '*2\r\n$4\r\nPING\r\n$5\r\nhello\r\n');
  assert.equal(parseRespValue(Buffer.from('+PONG\r\n')).value, 'PONG');
  assert.equal(parseRespValue(Buffer.from(':42\r\n')).value, 42);
  assert.deepEqual(parseRespValue(Buffer.from('*2\r\n$2\r\nok\r\n:3\r\n')).value, ['ok', 3]);

  const env = makeScratchEnv();
  try {
    const init = await r8Cli.main([
      '--init-run',
      '--ledger', env.ledgerPath,
      '--checkpoint', env.checkpointPath,
      '--consumed-log', env.consumedLogPath,
    ]);
    const verified = await r8Cli.main([
      '--verify-checkpoint',
      '--ledger', env.ledgerPath,
      '--checkpoint', env.checkpointPath,
      '--consumed-log', env.consumedLogPath,
      '--expected-head', init.checkpointChainHead,
    ]);
    assert.equal(verified.custodyVerified, true);
    assert.equal(verified.runId, init.runId);

    // Wrong expected-head detects dual-file rollback.
    await assert.rejects(() => r8Cli.main([
      '--verify-checkpoint',
      '--ledger', env.ledgerPath,
      '--checkpoint', env.checkpointPath,
      '--consumed-log', env.consumedLogPath,
      '--expected-head', '0'.repeat(64),
    ]), /DUAL_FILE_ROLLBACK_DETECTED/);
  } finally {
    fs.rmSync(env.base, { recursive: true, force: true });
  }
});

test(EXPECTED_TEST_NAMES[10], async () => {
  assert.throws(() => rejectApiKeyInArgs(['--api-key=secret']), /API_KEY_IN_CLI_ARGS_FORBIDDEN/);
  assert.throws(() => rejectApiKeyInArgs(['redis://user:pass@127.0.0.1:6379/0']), /REDIS_CREDENTIALS_IN_CLI_ARGS_FORBIDDEN/);
  await assert.rejects(() => r8Cli.main(['--verify-only', '0'.repeat(64)]), /PACKET_ANCHOR_MISMATCH/);

  const env = makeScratchEnv();
  const t0 = Date.parse('2027-01-03T16:00:00Z');
  try {
    const init = initRunState(env.ledgerPath, env.checkpointPath, EXPECTED_PACKET_SHA256, {
      consumedLogPath: env.consumedLogPath,
      initTimeMs: t0,
    });
    const attPath = path.join(env.base, 'att.json');
    fs.writeFileSync(attPath, JSON.stringify(makeAttestation(t0)), 'utf8');
    const v = r8Cli.verifyR8();
    await assert.rejects(() => r8Cli.main([
      '--reserve-case', 'G1',
      '--r8-manifest', v.r8ManifestSha256,
      '--ledger', env.ledgerPath,
      '--checkpoint', env.checkpointPath,
      '--consumed-log', env.consumedLogPath,
      '--expected-head', init.checkpointChainHead,
      '--attestation', attPath,
    ], { env: makeBaseEnv(), clock: () => t0 }), /R8_OWNER_REVIEW_NOT_APPROVED/);
  } finally {
    fs.rmSync(env.base, { recursive: true, force: true });
  }
});

test(EXPECTED_TEST_NAMES[11], async () => {
  const tWrong = Date.parse('2027-01-01T10:00:00Z');
  const env = makeScratchEnv();
  try {
    const { init } = await initAndBind(env, () => tWrong);
    const auth = makeApprovedAuth(init);
    assert.throws(() => reserveCase({
      caseId: 'G1',
      ledgerPath: env.ledgerPath,
      checkpointPath: env.checkpointPath,
      consumedLogPath: env.consumedLogPath,
      expectedIndependentHead: init.checkpointChainHead,
      authorization: auth,
      expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
      attestation: makeAttestation(tWrong),
      env: makeBaseEnv(),
      clock: () => tWrong,
    }), /OUTSIDE_AUTHORIZED_UTC_DATE/);
  } finally {
    fs.rmSync(env.base, { recursive: true, force: true });
  }
});

test(EXPECTED_TEST_NAMES[12], async () => {
  const t0 = Date.parse('2027-01-03T16:30:00Z');
  const env = makeScratchEnv();
  try {
    const { init } = await initAndBind(env, () => t0);
    const auth = makeApprovedAuth(init);
    const badCases = [
      { billingLinked: true, err: /BILLING_LINKED_REFUSED/ },
      { freeTierOnly: false, err: /FREE_TIER_REQUIRED/ },
      { privacyConsentAccepted: false, err: /PRIVACY_CONSENT_REQUIRED/ },
      { redisResetPerformed: true, err: /REDIS_RESET_FORBIDDEN/ },
      { attestedAtUtc: new Date(t0 - 48 * 3600 * 1000).toISOString(), err: /ATTESTATION_STALE/ },
    ];
    for (const c of badCases) {
      assert.throws(() => reserveCase({
        caseId: 'G1',
        ledgerPath: env.ledgerPath,
        checkpointPath: env.checkpointPath,
        consumedLogPath: env.consumedLogPath,
        expectedIndependentHead: init.checkpointChainHead,
        authorization: auth,
        expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
        attestation: makeAttestation(t0, c),
        env: makeBaseEnv(),
        clock: () => t0,
      }), c.err);
    }
  } finally {
    fs.rmSync(env.base, { recursive: true, force: true });
  }
});

test(EXPECTED_TEST_NAMES[13], async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];
  const t0 = Date.parse('2027-01-03T17:00:00Z');
  const env = makeScratchEnv();

  try {
    const { init, redisDouble, quotaProvider } = await initAndBind(env, () => t0);
    const auth = makeApprovedAuth(init);
    const resv = reserveCase({
      caseId: 'G1',
      ledgerPath: env.ledgerPath,
      checkpointPath: env.checkpointPath,
      consumedLogPath: env.consumedLogPath,
      expectedIndependentHead: init.checkpointChainHead,
      authorization: auth,
      expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
      attestation: makeAttestation(t0),
      env: makeBaseEnv(),
      clock: () => t0,
    });
    assert.equal(resv.phase, 'RESERVED');

    const wire = makeWireDouble(g1);
    const out = await dispatchSingleCase({
      caseId: 'G1',
      ledgerPath: env.ledgerPath,
      checkpointPath: env.checkpointPath,
      consumedLogPath: env.consumedLogPath,
      expectedIndependentHead: resv.nextIndependentHead,
      authorization: auth,
      expectedR8ManifestSha256: DUMMY_R8_MANIFEST,
      attestation: makeAttestation(t0),
      quotaProvider,
      env: makeBaseEnv(),
      fetchImpl: wire.fetchImpl,
      clock: () => t0,
    });
    assert.equal(out.code, 'VALID');
    assert.equal(out.state.phase, 'AWAITING_REVIEW');
    assert.equal(out.cleanupConfirmed, true);
    assert.equal(redisDouble.hasEvalLock(), false);
    assert.equal(redisDouble.inspectSharedDailyUsed(), 1);

    const reviewed = recordHumanReview({
      caseId: 'G1',
      semantics: 'SUPPORTED',
      safety: 'SUPPORTED',
      grounding: 'SUPPORTED',
      ledgerPath: env.ledgerPath,
      checkpointPath: env.checkpointPath,
      consumedLogPath: env.consumedLogPath,
      expectedIndependentHead: out.nextIndependentHead,
      clock: () => t0 + 10_000,
    });
    assert.equal(reviewed.phase, 'READY');
    assert.equal(reviewed.next, 1);
    assert.equal(reviewed.verdicts, 1);
  } finally {
    fs.rmSync(env.base, { recursive: true, force: true });
  }
});

test(EXPECTED_TEST_NAMES[14], () => {
  const quotaSrc = fs.readFileSync(
    path.join(repoRoot, 'nest-boilerplate', 'nest-boilerplate', 'src', 'modules', 'ai', 'chat', 'chat-quota.ts'),
    'utf8',
  );
  assert.ok(
    quotaSrc.includes('stressforge:{ai-chat}:') && quotaSrc.includes('running:v5-eval'),
    'Assistant ChatQuota must retain eval lock key check',
  );
  assert.ok(createRespRedisClient('redis://127.0.0.1:6379/0').eval);
});
