'use strict';
// Offline verification suite for V5 Launcher R9 (16 tests, zero live Gemini calls).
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
const {
  computeCustodyHead,
  getDispatchLockPath,
  initRunState,
  verifyCheckpointCustody,
  appendRunEvent,
  appendCaseConsumed,
  readConsumedLog,
} = require('./external-checkpoint.cjs');
const {
  SHARED_DAILY_KEY,
  RUNNING_PATTERN,
  EVAL_LOCK_KEY,
  RUN_ANCHOR_PREFIX,
  CONSUMED_CASE_PREFIX,
  ACQUIRED_CASE_PREFIX,
  APP_CONFIG_KEY,
  BIND_RUN_ANCHOR_LUA,
  MARK_DISPATCHED_LUA,
  RESERVE_SHARED_LUA,
  VERIFY_SHARED_LUA,
  RELEASE_SHARED_LUA,
  resolveVerifiedSharedQuotaConfig,
  encodeRespCommand,
  parseRespValue,
  createRedisSharedQuotaProvider,
} = require('./shared-capacity-redis.cjs');
const {
  EXPECTED_PACKET_SHA256,
  EXPECTED_R1_MANIFEST_SHA256,
  EXPECTED_R2_MANIFEST_SHA256,
  EXPECTED_R3_MANIFEST_SHA256,
  EXPECTED_R4_MANIFEST_SHA256,
  EXPECTED_R5_MANIFEST_SHA256,
  EXPECTED_R6_MANIFEST_SHA256,
  EXPECTED_R7_MANIFEST_SHA256,
  EXPECTED_R8_MANIFEST_SHA256,
  EXPECTED_MODEL,
  verifyAttestation,
  verifyServerOnlyEnv,
  rejectApiKeyInArgs,
} = require('./live-preflight.cjs');
const {
  createScopedFetch,
  bindRedisRun,
  reserveCase,
  dispatchSingleCase,
  reconcileInterruptedDispatch,
  recoverHaltedRun,
  recordHumanReview,
  getPrepared,
} = require('./live-adapter.cjs');
const cli = require('./run-live-eval-r9.cjs');
const mutationCheck = require('./mutation-check.cjs');

const D1_NOON_MS = Date.parse('2027-01-03T12:00:00.000Z');
const TEST_API_KEY = 'AIzaSyFakeOfflineTestKeyForR9Suite0001';
let cachedR9Verify = null;
function getCachedR9Verify() {
  if (!cachedR9Verify) cachedR9Verify = cli.verifyR9();
  return cachedR9Verify;
}

function makeTempDirs(prefix = 'sf-v5-r9-test-') {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const ledgerDir = path.join(base, 'ledger');
  const checkpointDir = path.join(base, 'checkpoint');
  const consumedDir = path.join(base, 'consumed');
  const attDir = path.join(base, 'attest');
  fs.mkdirSync(ledgerDir, { recursive: true });
  fs.mkdirSync(checkpointDir, { recursive: true });
  fs.mkdirSync(consumedDir, { recursive: true });
  fs.mkdirSync(attDir, { recursive: true });
  return {
    base,
    ledgerPath: path.join(ledgerDir, 'run.sqlite'),
    checkpointPath: path.join(checkpointDir, 'checkpoint.jsonl'),
    consumedLogPath: path.join(consumedDir, 'consumed.jsonl'),
    attestationPath: path.join(attDir, 'attestation.json'),
    cleanup() {
      fs.rmSync(base, { recursive: true, force: true });
    },
  };
}

function makeBaseEnv(overrides = {}) {
  return {
    GEMINI_API_KEY: TEST_API_KEY,
    AI_INVESTIGATION_ENABLED: 'false',
    AI_INVESTIGATION_LIVE_ENABLED: 'false',
    AI_CHAT_LIVE_ENABLED: 'false',
    AI_INVESTIGATION_GEMINI_ENABLED: 'false',
    AI_CHAT_PROJECT_DAILY_LIMIT: '24',
    REDIS_HOST: '127.0.0.1',
    REDIS_PORT: '6379',
    REDIS_TLS: 'false',
    ...overrides,
  };
}

function makeAttestation(attestedMs = D1_NOON_MS - 60_000, overrides = {}) {
  return {
    project: 'stressforge-local',
    model: EXPECTED_MODEL,
    billingLinked: false,
    freeTierOnly: true,
    privacyConsentAccepted: true,
    redisResetPerformed: false,
    attestedAtUtc: new Date(attestedMs).toISOString(),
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

function makeApprovedAuth(runId, initHead, manifestSha256) {
  const base = JSON.parse(fs.readFileSync(cli.authFile, 'utf8'));
  return {
    ...base,
    boundRunId: runId,
    boundInitHead: initHead,
    r9ReviewApproved: true,
    r9ManifestSha256Approved: manifestSha256,
    r9OwnerSignOffTimestampUtc: '2027-01-03T11:50:00Z',
  };
}

function makeFetchDouble(options = {}) {
  const {
    caseIndex = 0,
    probeStatus = 200,
    probeBody = {
      name: `models/${EXPECTED_MODEL}`,
      supportedGenerationMethods: ['generateContent'],
    },
    generateStatus = 200,
    onGenerate = null,
    onProbe = null,
  } = options;
  let probeCalls = 0;
  let generateCalls = 0;
  const fixture = getPrepared().corpus.cases[caseIndex];

  const fetchImpl = async (url, init) => {
    if (init && init.method === 'GET' && String(url).endsWith(`/models/${EXPECTED_MODEL}`)) {
      probeCalls++;
      if (typeof onProbe === 'function') await onProbe(url, init);
      return {
        status: probeStatus,
        ok: probeStatus >= 200 && probeStatus < 300,
        text: async () => JSON.stringify(probeBody),
      };
    }
    if (init && init.method === 'POST' && String(url).endsWith(`/models/${EXPECTED_MODEL}:generateContent`)) {
      generateCalls++;
      if (typeof onGenerate === 'function') await onGenerate(url, init);
      const envelope = r1Synthetic.geminiHttpEnvelope(fixture.id, EXPECTED_MODEL);
      return r1Synthetic.fakeResponse(JSON.stringify(envelope), generateStatus);
    }
    throw new Error(`UNEXPECTED_FETCH_URL:${url}`);
  };

  return {
    fetchImpl,
    get probeCalls() { return probeCalls; },
    get generateCalls() { return generateCalls; },
  };
}

function createSharedRedisDouble(options = {}) {
  const getNowMs = typeof options.clock === 'function' ? options.clock : () => D1_NOON_MS;
  const strings = new Map();
  const hashes = new Map();
  const locks = new Map(); // key -> { value, expiresAtMs }
  const failRelease = Boolean(options.failRelease);
  const failAll = Boolean(options.failAll);

  if (options.publishedCap !== undefined) {
    hashes.set(APP_CONFIG_KEY, new Map([['projectDailyLimit', String(options.publishedCap)]]));
  }
  if (options.initialDailyCount !== undefined) {
    const dayNum = Math.floor(Math.floor(getNowMs() / 1000) / 86400);
    hashes.set(SHARED_DAILY_KEY, new Map([
      ['day', String(dayNum)],
      ['count', String(options.initialDailyCount)],
    ]));
  }
  if (options.assistantRunningKey) {
    locks.set(options.assistantRunningKey, { value: 'assistant-token', expiresAtMs: getNowMs() + 60_000 });
  }

  function pruneExpiredLocks() {
    const now = getNowMs();
    for (const [k, rec] of locks.entries()) {
      if (rec.expiresAtMs <= now) locks.delete(k);
    }
  }

  function matchingRunningKeys(pattern) {
    pruneExpiredLocks();
    const prefix = pattern.endsWith('*') ? pattern.slice(0, -1) : pattern;
    return [...locks.keys()].filter(k => (pattern.endsWith('*') ? k.startsWith(prefix) : k === pattern));
  }

  const client = {
    strings,
    hashes,
    locks,
    async eval(script, { keys = [], arguments: argv = [] }) {
      if (failAll) throw new Error('ECONNREFUSED');
      const nowMs = getNowMs();
      const nowSec = Math.floor(nowMs / 1000);
      const dayNum = Math.floor(nowSec / 86400);
      const resetSec = (dayNum + 1) * 86400;

      if (script === BIND_RUN_ANCHOR_LUA) {
        const [runAnchorKey] = keys;
        const [initHead] = argv;
        if (strings.has(runAnchorKey)) {
          return strings.get(runAnchorKey) === initHead ? ['already_bound', 0] : ['anchor_conflict', 0];
        }
        strings.set(runAnchorKey, initHead);
        return ['bound', 1];
      }

      if (script === MARK_DISPATCHED_LUA) {
        const [runAnchorKey, consumedKey] = keys;
        const [initHead, dispatchHead] = argv;
        const anchor = strings.get(runAnchorKey);
        if (!anchor) return ['run_anchor_missing', 0];
        if (anchor !== initHead) return ['run_anchor_mismatch', 0];
        if (strings.has(consumedKey)) return ['case_consumed', 0];
        strings.set(consumedKey, dispatchHead);
        return ['marked', 1];
      }

      if (script === RESERVE_SHARED_LUA) {
        const [lockKey, dailyKey, consumedKey, configKey, runAnchorKey, acquiredKey] = keys;
        const [limitStr, token, ttlMsStr, pattern, acqToken, initHead, dispatchHead] = argv;
        const limit = Number(limitStr);
        const ttlMs = Number(ttlMsStr);
        const anchor = strings.get(runAnchorKey);
        if (!anchor) return ['run_anchor_missing', 0];
        if (anchor !== initHead) return ['run_anchor_mismatch', 0];
        if (strings.get(consumedKey) !== dispatchHead) return ['dispatch_receipt_missing', 0];
        if (strings.has(acquiredKey)) return ['case_already_acquired', 0];

        const cfg = hashes.get(configKey);
        if (cfg && cfg.has('projectDailyLimit')) {
          const rawCap = cfg.get('projectDailyLimit');
          if (!/^\d+$/.test(rawCap)) return ['cap_mismatch', 0];
          const numCap = Number(rawCap);
          if (!numCap || numCap < 1 || numCap < limit) return ['cap_mismatch', numCap || 0];
        }

        const active = matchingRunningKeys(pattern);
        if (active.length > 0) return ['busy', active.length];

        let project = 0;
        const dailyHash = hashes.get(dailyKey);
        if (dailyHash && dailyHash.get('day') === String(dayNum)) {
          const rawCount = dailyHash.get('count');
          if (typeof rawCount !== 'string' || !/^\d+$/.test(rawCount)) {
            return ['malformed_counter', 0];
          }
          project = Number(rawCount);
        }
        if (project >= limit) return ['project', resetSec - nowSec];

        strings.set(acquiredKey, acqToken);
        locks.set(lockKey, { value: token, expiresAtMs: nowMs + ttlMs });
        hashes.set(dailyKey, new Map([['day', String(dayNum)], ['count', String(project + 1)]]));
        return ['ok', project + 1];
      }

      if (script === VERIFY_SHARED_LUA) {
        const [lockKey, runAnchorKey, consumedKey, acquiredKey] = keys;
        const [token, pattern, initHead, dispatchHead, minPttlStr] = argv;
        const anchor = strings.get(runAnchorKey);
        if (!anchor) return ['run_anchor_missing', 0];
        if (anchor !== initHead) return ['run_anchor_mismatch', 0];
        if (strings.get(consumedKey) !== dispatchHead) return ['consumed_missing', 0];
        if (strings.get(acquiredKey) !== token) return ['acquired_missing', 0];
        pruneExpiredLocks();
        const lockRec = locks.get(lockKey);
        if (!lockRec || lockRec.value !== token) return ['lost', 0];
        const active = matchingRunningKeys(pattern);
        if (active.length !== 1 || active[0] !== lockKey) return ['contended', active.length];
        const pttl = lockRec.expiresAtMs - nowMs;
        if (pttl <= 0) return ['expired', 0];
        const minPttl = Number(minPttlStr) || 0;
        if (minPttl > 0 && pttl <= minPttl) return ['insufficient_ttl', pttl];
        return ['ok', pttl];
      }

      if (script === RELEASE_SHARED_LUA) {
        if (failRelease) throw new Error('REDIS_RELEASE_IO_ERROR');
        const [lockKey] = keys;
        const [token] = argv;
        const lockRec = locks.get(lockKey);
        if (lockRec && lockRec.value === token) {
          locks.delete(lockKey);
          return 1;
        }
        return 0;
      }

      throw new Error('UNKNOWN_LUA_SCRIPT');
    },
  };

  const provider = createRedisSharedQuotaProvider(client, {
    appProjectDailyLimit: options.appProjectDailyLimit ?? 24,
    sharedProviderDailyLimit: options.sharedProviderDailyLimit ?? 24,
  });

  return { client, provider };
}

async function setupReservedG1({ now = D1_NOON_MS, redisOptions = {} } = {}) {
  let currentNow = now;
  const clock = () => currentNow;
  const dirs = makeTempDirs();
  const v = getCachedR9Verify();
  const init = initRunState(dirs.ledgerPath, dirs.checkpointPath, EXPECTED_PACKET_SHA256, {
    consumedLogPath: dirs.consumedLogPath,
    initTimeMs: currentNow - 10_000,
  });
  const auth = makeApprovedAuth(init.runId, init.initHead, v.r9ManifestSha256);
  const env = makeBaseEnv();
  const attestation = makeAttestation(currentNow - 60_000);
  fs.writeFileSync(dirs.attestationPath, JSON.stringify(attestation, null, 2), 'utf8');
  const redis = createSharedRedisDouble({ clock, ...redisOptions });

  const bound = await bindRedisRun({
    ledgerPath: dirs.ledgerPath,
    checkpointPath: dirs.checkpointPath,
    consumedLogPath: dirs.consumedLogPath,
    expectedIndependentHead: init.nextIndependentHead,
    authorization: auth,
    expectedR9ManifestSha256: v.r9ManifestSha256,
    quotaProvider: redis.provider,
    clock: () => currentNow - 5_000,
  });

  const reserved = reserveCase({
    caseId: 'G1',
    ledgerPath: dirs.ledgerPath,
    checkpointPath: dirs.checkpointPath,
    consumedLogPath: dirs.consumedLogPath,
    expectedIndependentHead: bound.nextIndependentHead,
    authorization: auth,
    expectedR9ManifestSha256: v.r9ManifestSha256,
    attestation,
    env,
    clock,
  });

  return {
    dirs,
    v,
    init,
    auth,
    env,
    attestation,
    redis,
    bound,
    reserved,
    clock,
    setNow(ms) { currentNow = ms; },
    getNow() { return currentNow; },
  };
}

// Test [0]
test('R9 verify-only preserves V5 packet and R1-R8 untouched with r9ReviewApproved false', async () => {
  const res = await cli.main(['--verify-only', EXPECTED_PACKET_SHA256]);
  assert.equal(res.verified, true);
  assert.equal(res.packetSha256, EXPECTED_PACKET_SHA256);
  assert.equal(res.launcherR1ManifestSha256, EXPECTED_R1_MANIFEST_SHA256);
  assert.equal(res.preservedR2ManifestSha256, EXPECTED_R2_MANIFEST_SHA256);
  assert.equal(res.preservedR3ManifestSha256, EXPECTED_R3_MANIFEST_SHA256);
  assert.equal(res.preservedR4ManifestSha256, EXPECTED_R4_MANIFEST_SHA256);
  assert.equal(res.preservedR5ManifestSha256, EXPECTED_R5_MANIFEST_SHA256);
  assert.equal(res.preservedR6ManifestSha256, EXPECTED_R6_MANIFEST_SHA256);
  assert.equal(res.preservedR7ManifestSha256, EXPECTED_R7_MANIFEST_SHA256);
  assert.equal(res.preservedR8ManifestSha256, EXPECTED_R8_MANIFEST_SHA256);
  assert.equal(res.r9ReviewApproved, false);
  assert.equal(res.boundRunId, null);
  assert.equal(res.boundInitHead, null);
  assert.equal(res.r9ManifestSha256Approved, null);
  assert.equal(res.filesPinned, 7);
  assert.equal(res.dispatches, 0);
});

// Test [1] — Kills M1 & M2
test('R9 blocks re-binding an existing run after rollback and blocks replay after HTTP 503 via pre-probe shared receipt', async () => {
  // Part A (M1): Restore all 3 local files to reservation snapshot + empty Redis double -> re-binding must fail.
  const ctxA = await setupReservedG1();
  try {
    const snapLedger = fs.readFileSync(ctxA.dirs.ledgerPath);
    const snapCp = fs.readFileSync(ctxA.dirs.checkpointPath);
    const snapConsumed = fs.readFileSync(ctxA.dirs.consumedLogPath);

    const fetch1 = makeFetchDouble({ caseIndex: 0 });
    const res1 = await dispatchSingleCase({
      caseId: 'G1',
      ledgerPath: ctxA.dirs.ledgerPath,
      checkpointPath: ctxA.dirs.checkpointPath,
      consumedLogPath: ctxA.dirs.consumedLogPath,
      expectedIndependentHead: ctxA.reserved.nextIndependentHead,
      authorization: ctxA.auth,
      expectedR9ManifestSha256: ctxA.v.r9ManifestSha256,
      attestation: ctxA.attestation,
      quotaProvider: ctxA.redis.provider,
      env: ctxA.env,
      fetchImpl: fetch1.fetchImpl,
      clock: ctxA.clock,
    });
    assert.equal(res1.code, 'VALID');
    assert.equal(fetch1.generateCalls, 1);

    // Restore all 3 local files to the reservation snapshot and swap in an empty Redis double.
    fs.writeFileSync(ctxA.dirs.ledgerPath, snapLedger);
    fs.writeFileSync(ctxA.dirs.checkpointPath, snapCp);
    fs.writeFileSync(ctxA.dirs.consumedLogPath, snapConsumed);
    const emptyRedis = createSharedRedisDouble({ clock: ctxA.clock });

    // Attempting to re-bind the rolled-back reservation state MUST fail (kills M1).
    await assert.rejects(
      () => bindRedisRun({
        ledgerPath: ctxA.dirs.ledgerPath,
        checkpointPath: ctxA.dirs.checkpointPath,
        consumedLogPath: ctxA.dirs.consumedLogPath,
        expectedIndependentHead: ctxA.reserved.nextIndependentHead,
        authorization: ctxA.auth,
        expectedR9ManifestSha256: ctxA.v.r9ManifestSha256,
        quotaProvider: emptyRedis.provider,
        clock: ctxA.clock,
      }),
      /REDIS_BIND_REQUIRES_INITIAL_RUN_STATE/,
    );

    // Dispatch against empty Redis must also fail with REDIS_RUN_ANCHOR_MISSING and 0 generations.
    const fetch2 = makeFetchDouble({ caseIndex: 0 });
    await assert.rejects(
      () => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctxA.dirs.ledgerPath,
        checkpointPath: ctxA.dirs.checkpointPath,
        consumedLogPath: ctxA.dirs.consumedLogPath,
        expectedIndependentHead: ctxA.reserved.nextIndependentHead,
        authorization: ctxA.auth,
        expectedR9ManifestSha256: ctxA.v.r9ManifestSha256,
        attestation: ctxA.attestation,
        quotaProvider: emptyRedis.provider,
        env: ctxA.env,
        fetchImpl: fetch2.fetchImpl,
        clock: ctxA.clock,
      }),
      /REDIS_RUN_ANCHOR_MISSING/,
    );
    assert.equal(fetch2.generateCalls, 0);

    // Also verify BIND_RUN_ANCHOR_LUA refuses re-binding an already-bound run anchor in Redis.
    await assert.rejects(
      () => ctxA.redis.provider.bindRunAnchor({ runId: ctxA.init.runId, initHead: ctxA.init.initHead }),
      /REDIS_RUN_ANCHOR_ALREADY_BOUND/,
    );
  } finally {
    ctxA.dirs.cleanup();
  }

  // Part B (M2): HTTP 503 during model probe halts run AND leaves persistent pre-probe shared receipt in Redis,
  // so restoring all 3 local files to reservation snapshot cannot replay G1 against the original Redis double.
  const ctxB = await setupReservedG1();
  try {
    const snapLedger = fs.readFileSync(ctxB.dirs.ledgerPath);
    const snapCp = fs.readFileSync(ctxB.dirs.checkpointPath);
    const snapConsumed = fs.readFileSync(ctxB.dirs.consumedLogPath);

    const fetch503 = makeFetchDouble({ caseIndex: 0, probeStatus: 503 });
    await assert.rejects(
      () => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctxB.dirs.ledgerPath,
        checkpointPath: ctxB.dirs.checkpointPath,
        consumedLogPath: ctxB.dirs.consumedLogPath,
        expectedIndependentHead: ctxB.reserved.nextIndependentHead,
        authorization: ctxB.auth,
        expectedR9ManifestSha256: ctxB.v.r9ManifestSha256,
        attestation: ctxB.attestation,
        quotaProvider: ctxB.redis.provider,
        env: ctxB.env,
        fetchImpl: fetch503.fetchImpl,
        clock: ctxB.clock,
      }),
      /MODEL_UNAVAILABLE_HTTP/,
    );
    assert.equal(fetch503.probeCalls, 1);
    assert.equal(fetch503.generateCalls, 0);
    assert.ok(ctxB.redis.client.strings.has(`${CONSUMED_CASE_PREFIX}${ctxB.init.runId}:G1`));

    // Restore all 3 local files to reservation snapshot while keeping the original Redis double.
    fs.writeFileSync(ctxB.dirs.ledgerPath, snapLedger);
    fs.writeFileSync(ctxB.dirs.checkpointPath, snapCp);
    fs.writeFileSync(ctxB.dirs.consumedLogPath, snapConsumed);

    const fetchReplay = makeFetchDouble({ caseIndex: 0, probeStatus: 200 });
    await assert.rejects(
      () => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctxB.dirs.ledgerPath,
        checkpointPath: ctxB.dirs.checkpointPath,
        consumedLogPath: ctxB.dirs.consumedLogPath,
        expectedIndependentHead: ctxB.reserved.nextIndependentHead,
        authorization: ctxB.auth,
        expectedR9ManifestSha256: ctxB.v.r9ManifestSha256,
        attestation: ctxB.attestation,
        quotaProvider: ctxB.redis.provider,
        env: ctxB.env,
        fetchImpl: fetchReplay.fetchImpl,
        clock: ctxB.clock,
      }),
      /CASE_ALREADY_CONSUMED_IN_SHARED_STORE/,
    );
    assert.equal(fetchReplay.probeCalls, 0);
    assert.equal(fetchReplay.generateCalls, 0);
  } finally {
    ctxB.dirs.cleanup();
  }
});

// Test [2] — Kills M3 & M4
test('R9 rejects rolled-back consumed log in custody verification and review via history cross-check and composite head', async () => {
  const ctx = await setupReservedG1();
  try {
    const preDispatchConsumedBytes = fs.readFileSync(ctx.dirs.consumedLogPath);
    const preConsumedState = readConsumedLog(ctx.dirs.consumedLogPath, EXPECTED_PACKET_SHA256, ctx.init.runId, ctx.init.initHead);

    const fetchOk = makeFetchDouble({ caseIndex: 0 });
    const res = await dispatchSingleCase({
      caseId: 'G1',
      ledgerPath: ctx.dirs.ledgerPath,
      checkpointPath: ctx.dirs.checkpointPath,
      consumedLogPath: ctx.dirs.consumedLogPath,
      expectedIndependentHead: ctx.reserved.nextIndependentHead,
      authorization: ctx.auth,
      expectedR9ManifestSha256: ctx.v.r9ManifestSha256,
      attestation: ctx.attestation,
      quotaProvider: ctx.redis.provider,
      env: ctx.env,
      fetchImpl: fetchOk.fetchImpl,
      clock: ctx.clock,
    });
    assert.equal(res.code, 'VALID');
    // Kills M4: composite independent custody head must bind BOTH checkpointChainHead and consumedLogHead.
    assert.notEqual(res.nextIndependentHead, res.state.checkpointChainHead);
    assert.equal(
      res.nextIndependentHead,
      computeCustodyHead(res.state.checkpointChainHead, res.state.consumedLogHead),
    );

    // Roll back ONLY consumedLogPath to pre-dispatch state.
    fs.writeFileSync(ctx.dirs.consumedLogPath, preDispatchConsumedBytes);

    const prepared = getPrepared();
    // Fails even with original post-dispatch composite head.
    assert.throws(
      () => verifyCheckpointCustody(
        ctx.dirs.ledgerPath,
        ctx.dirs.checkpointPath,
        prepared.packet,
        EXPECTED_PACKET_SHA256,
        res.nextIndependentHead,
        ctx.dirs.consumedLogPath,
      ),
      /CONSUMED_LOG_ROLLBACK_OR_MISMATCH/,
    );

    // Kills M3 independently of M4: fails even if attacker supplies recomputed composite head for rolled-back consumed log.
    const forgedCompositeHead = computeCustodyHead(res.state.checkpointChainHead, preConsumedState.chainHead);
    assert.throws(
      () => verifyCheckpointCustody(
        ctx.dirs.ledgerPath,
        ctx.dirs.checkpointPath,
        prepared.packet,
        EXPECTED_PACKET_SHA256,
        forgedCompositeHead,
        ctx.dirs.consumedLogPath,
      ),
      /CONSUMED_LOG_ROLLBACK_OR_MISMATCH/,
    );

    // Human review MUST also reject the rolled-back consumed log.
    assert.throws(
      () => recordHumanReview({
        caseId: 'G1',
        semantics: 'SUPPORTED',
        safety: 'SUPPORTED',
        grounding: 'SUPPORTED',
        ledgerPath: ctx.dirs.ledgerPath,
        checkpointPath: ctx.dirs.checkpointPath,
        consumedLogPath: ctx.dirs.consumedLogPath,
        expectedIndependentHead: res.nextIndependentHead,
        clock: ctx.clock,
      }),
      /CONSUMED_LOG_ROLLBACK_OR_MISMATCH/,
    );
  } finally {
    ctx.dirs.cleanup();
  }
});

// Test [3] — Kills M5, M6, & M7
test('R9 blocks active reconciliation via exclusive dispatch lock and revalidates custody + lease TTL at fetch boundary', async () => {
  // Part A (M5): Reconciling or recovering an active dispatch MUST be blocked by the exclusive local dispatch lock.
  const ctxA = await setupReservedG1();
  try {
    let reconcileErr = null;
    let recoverErr = null;
    let dispatchErr = null;
    let res = null;
    const fetchOk = makeFetchDouble({ caseIndex: 0 });
    try {
      res = await dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctxA.dirs.ledgerPath,
        checkpointPath: ctxA.dirs.checkpointPath,
        consumedLogPath: ctxA.dirs.consumedLogPath,
        expectedIndependentHead: ctxA.reserved.nextIndependentHead,
        authorization: ctxA.auth,
        expectedR9ManifestSha256: ctxA.v.r9ManifestSha256,
        attestation: ctxA.attestation,
        quotaProvider: ctxA.redis.provider,
        env: ctxA.env,
        fetchImpl: fetchOk.fetchImpl,
        clock: ctxA.clock,
        _onBeforeFetchBoundary: ({ dispatchEnterCustodyHead }) => {
          try {
            reconcileInterruptedDispatch({
              caseId: 'G1',
              ledgerPath: ctxA.dirs.ledgerPath,
              checkpointPath: ctxA.dirs.checkpointPath,
              consumedLogPath: ctxA.dirs.consumedLogPath,
              expectedIndependentHead: dispatchEnterCustodyHead,
              clock: ctxA.clock,
            });
          } catch (err) {
            reconcileErr = err;
          }
          try {
            recoverHaltedRun({
              ledgerPath: ctxA.dirs.ledgerPath,
              checkpointPath: ctxA.dirs.checkpointPath,
              consumedLogPath: ctxA.dirs.consumedLogPath,
              expectedIndependentHead: dispatchEnterCustodyHead,
              clock: ctxA.clock,
            });
          } catch (err) {
            recoverErr = err;
          }
        },
      });
    } catch (err) {
      dispatchErr = err;
    }
    assert.ok(reconcileErr, 'reconcileInterruptedDispatch must fail while dispatch lock is active');
    assert.match(String(reconcileErr.message || ''), /ACTIVE_DISPATCH_IN_PROGRESS_CANNOT_RECONCILE/);
    assert.ok(recoverErr, 'recoverHaltedRun must fail while dispatch lock is active');
    assert.match(String(recoverErr.message || ''), /ACTIVE_DISPATCH_IN_PROGRESS_CANNOT_RECOVER/);
    assert.equal(dispatchErr, null);
    assert.equal(res.code, 'VALID');
    assert.equal(fetchOk.generateCalls, 1);
  } finally {
    ctxA.dirs.cleanup();
  }

  // Part B (M6): Lost Redis lease or insufficient remaining TTL at fetch boundary blocks generation with 0 calls.
  const ctxB = await setupReservedG1();
  try {
    const fetchB = makeFetchDouble({ caseIndex: 0 });
    await assert.rejects(
      () => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctxB.dirs.ledgerPath,
        checkpointPath: ctxB.dirs.checkpointPath,
        consumedLogPath: ctxB.dirs.consumedLogPath,
        expectedIndependentHead: ctxB.reserved.nextIndependentHead,
        authorization: ctxB.auth,
        expectedR9ManifestSha256: ctxB.v.r9ManifestSha256,
        attestation: ctxB.attestation,
        quotaProvider: ctxB.redis.provider,
        env: ctxB.env,
        fetchImpl: fetchB.fetchImpl,
        clock: ctxB.clock,
        _onBeforeFetchBoundary: () => {
          // Shrink Redis lease TTL below transportDeadlineMs (8000ms) right before fetch.
          const rec = ctxB.redis.client.locks.get(EVAL_LOCK_KEY);
          assert.ok(rec);
          rec.expiresAtMs = ctxB.getNow() + 4_000;
        },
      }),
      /SHARED_REDIS_LEASE_INSUFFICIENT_TTL/,
    );
    assert.equal(fetchB.generateCalls, 0);
  } finally {
    ctxB.dirs.cleanup();
  }

  // Part C (M7): Lost local dispatch lock ownership at fetch boundary blocks generation with 0 calls.
  const ctxC = await setupReservedG1();
  try {
    const fetchC = makeFetchDouble({ caseIndex: 0 });
    await assert.rejects(
      () => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctxC.dirs.ledgerPath,
        checkpointPath: ctxC.dirs.checkpointPath,
        consumedLogPath: ctxC.dirs.consumedLogPath,
        expectedIndependentHead: ctxC.reserved.nextIndependentHead,
        authorization: ctxC.auth,
        expectedR9ManifestSha256: ctxC.v.r9ManifestSha256,
        attestation: ctxC.attestation,
        quotaProvider: ctxC.redis.provider,
        env: ctxC.env,
        fetchImpl: fetchC.fetchImpl,
        clock: ctxC.clock,
        _onBeforeFetchBoundary: () => {
          fs.unlinkSync(getDispatchLockPath(ctxC.dirs.ledgerPath));
        },
      }),
      /DISPATCH_OWNERSHIP_LOST/,
    );
    assert.equal(fetchC.generateCalls, 0);
  } finally {
    ctxC.dirs.cleanup();
  }
});

// Test [4] — Kills M8 & M9
test('R9 handles clock regression during halt cleanly and recovers verified post-commit checkpoint write failures halt-only', async () => {
  // Part A (M8): 1 ms clock regression during rejecting exit hook still persists HALTED cleanly (no CLOCK_REGRESSION).
  const ctxA = await setupReservedG1();
  try {
    const fetchOk = makeFetchDouble({ caseIndex: 0 });
    let errCaught = null;
    try {
      await dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctxA.dirs.ledgerPath,
        checkpointPath: ctxA.dirs.checkpointPath,
        consumedLogPath: ctxA.dirs.consumedLogPath,
        expectedIndependentHead: ctxA.reserved.nextIndependentHead,
        authorization: ctxA.auth,
        expectedR9ManifestSha256: ctxA.v.r9ManifestSha256,
        attestation: ctxA.attestation,
        quotaProvider: ctxA.redis.provider,
        env: ctxA.env,
        fetchImpl: fetchOk.fetchImpl,
        clock: ctxA.clock,
        onExitCleanup: () => {
          ctxA.setNow(ctxA.getNow() - 1);
          throw new Error('EXIT_CLEANUP_BOOM');
        },
      });
    } catch (err) {
      errCaught = err;
    }
    assert.ok(errCaught);
    assert.equal(errCaught.message, 'CLEANUP_FAILED');
    assert.equal(errCaught.clockFault, true);
    assert.equal(errCaught.haltedState.phase, 'HALTED');
    const verified = verifyCheckpointCustody(
      ctxA.dirs.ledgerPath,
      ctxA.dirs.checkpointPath,
      getPrepared().packet,
      EXPECTED_PACKET_SHA256,
      errCaught.nextIndependentHead,
      ctxA.dirs.consumedLogPath,
    );
    assert.equal(verified.custodyVerified, true);
    assert.equal(verified.phase, 'HALTED');
  } finally {
    ctxA.dirs.cleanup();
  }

  // Part B (M9): Post-commit checkpoint write failure preserves recovery journal and recovers cleanly to HALTED via --recover-halted.
  const ctxB = await setupReservedG1();
  try {
    const fetchOk = makeFetchDouble({ caseIndex: 0 });
    let errCaught = null;
    try {
      await dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctxB.dirs.ledgerPath,
        checkpointPath: ctxB.dirs.checkpointPath,
        consumedLogPath: ctxB.dirs.consumedLogPath,
        expectedIndependentHead: ctxB.reserved.nextIndependentHead,
        authorization: ctxB.auth,
        expectedR9ManifestSha256: ctxB.v.r9ManifestSha256,
        attestation: ctxB.attestation,
        quotaProvider: ctxB.redis.provider,
        env: ctxB.env,
        fetchImpl: fetchOk.fetchImpl,
        clock: ctxB.clock,
        _writeOutcomeCheckpointLine: () => {
          throw new Error('SIMULATED_CHECKPOINT_EIO');
        },
      });
    } catch (err) {
      errCaught = err;
    }
    assert.ok(errCaught);
    assert.equal(errCaught.message, 'CHECKPOINT_WRITE_FAILED_RECOVERY_REQUIRED');
    assert.ok(typeof errCaught.lastTrustedCustodyHead === 'string' && /^[a-f0-9]{64}$/.test(errCaught.lastTrustedCustodyHead));
    assert.ok(fs.existsSync(errCaught.recoveryJournalPath));

    // Normal custody inspection must fail closed until recovery runs.
    assert.throws(
      () => verifyCheckpointCustody(
        ctxB.dirs.ledgerPath,
        ctxB.dirs.checkpointPath,
        getPrepared().packet,
        EXPECTED_PACKET_SHA256,
        errCaught.lastTrustedCustodyHead,
        ctxB.dirs.consumedLogPath,
      ),
      /PARTIAL_WRITE_RECOVERY_REQUIRED/,
    );

    // Halt-only recovery completes the checkpoint and forces terminal HALTED.
    let recovered = null;
    assert.doesNotThrow(() => {
      recovered = recoverHaltedRun({
        ledgerPath: ctxB.dirs.ledgerPath,
        checkpointPath: ctxB.dirs.checkpointPath,
        consumedLogPath: ctxB.dirs.consumedLogPath,
        expectedIndependentHead: errCaught.lastTrustedCustodyHead,
        clock: ctxB.clock,
      });
    });
    assert.equal(recovered.recovered, true);
    assert.equal(recovered.phase, 'HALTED');
    assert.equal(fs.existsSync(errCaught.recoveryJournalPath), false);

    const verifiedAfter = verifyCheckpointCustody(
      ctxB.dirs.ledgerPath,
      ctxB.dirs.checkpointPath,
      getPrepared().packet,
      EXPECTED_PACKET_SHA256,
      recovered.nextIndependentHead,
      ctxB.dirs.consumedLogPath,
    );
    assert.equal(verifiedAfter.custodyVerified, true);
    assert.equal(verifiedAfter.phase, 'HALTED');
  } finally {
    ctxB.dirs.cleanup();
  }
});

// Test [5] — Kills M10, M11, & M12
test('R9 mutation-check scorer requires exitCode 1, complete suite summary, and zero abnormal or infra stderr diagnostics', () => {
  const names = mutationCheck.EXPECTED_TEST_NAMES;
  const target = names[1];
  const makeEvents = (failTarget) => names.map(name => (
    failTarget && name === target
      ? {
          type: 'test:fail',
          name,
          skip: false,
          todo: false,
          failureType: 'testCodeFailure',
          error: {
            name: 'AssertionError',
            code: 'ERR_ASSERTION',
            message: 'Expected rejection',
            cause: { name: 'AssertionError', code: 'ERR_ASSERTION', message: 'Expected rejection' },
          },
        }
      : { type: 'test:pass', name, skip: false, todo: false }
  ));

  const benignStderr = '(node:1234) ExperimentalWarning: SQLite is an experimental feature and might change at any time\n(Use `node --trace-warnings ...` to show where the warning was created)\n';

  const validMutationReport = {
    exitCode: 1,
    signal: null,
    events: makeEvents(true),
    summary: { type: 'suite:complete', total: names.length, passed: names.length - 1, failed: 1, skipped: 0, todo: 0, cancelled: 0 },
    stderr: benignStderr,
  };
  assert.equal(mutationCheck.scoreMutation(validMutationReport, target, names).caught, true);

  // Kills M10: exitCode 134 (SIGABRT/heap OOM crash) must NOT be accepted as caught.
  assert.equal(
    mutationCheck.scoreMutation({ ...validMutationReport, exitCode: 134 }, target, names).caught,
    false,
  );

  // Kills M11: abnormal/infra stderr (e.g. FATAL ERROR / OOM / I/O error) must NOT be accepted as caught.
  assert.equal(
    mutationCheck.scoreMutation({
      ...validMutationReport,
      stderr: benignStderr + 'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory\n',
    }, target, names).caught,
    false,
  );

  // Kills M12: missing or mismatched suite:complete summary must NOT be accepted as caught.
  assert.equal(
    mutationCheck.scoreMutation({ ...validMutationReport, summary: null }, target, names).caught,
    false,
  );

  // Baseline scorer also requires exitCode 0, valid summary, and clean stderr.
  const validBaseline = {
    exitCode: 0,
    signal: null,
    events: makeEvents(false),
    summary: { type: 'suite:complete', total: names.length, passed: names.length, failed: 0, skipped: 0, todo: 0, cancelled: 0 },
    stderr: benignStderr,
  };
  assert.equal(mutationCheck.scoreBaseline(validBaseline, names).passed, true);
  assert.equal(mutationCheck.scoreBaseline({ ...validBaseline, summary: null }, names).passed, false);
  assert.equal(mutationCheck.scoreBaseline({ ...validBaseline, stderr: 'Unhandled error\n' }, names).passed, false);
});

// Test [6] — Kills M13, M14, & M15
test('R9 rejects duplicate CLI flags before validation, validates all Redis URLs, and rejects malformed Lua daily counters', async () => {
  // Kills M13: duplicate CLI flags (e.g. --redis-url repeated with DB 2 then DB 0) rejected before validation.
  assert.throws(
    () => cli.parseFlags(['--redis-url', 'redis://127.0.0.1:6379/2', '--redis-url', 'redis://127.0.0.1:6379/0']),
    /DUPLICATE_CLI_FLAG/,
  );
  await assert.rejects(
    () => cli.main(['--reserve-case', 'G1', '--redis-url', 'redis://127.0.0.1:6379/2', '--redis-url', 'redis://127.0.0.1:6379/0']),
    /DUPLICATE_CLI_FLAG/,
  );

  // Kills M14: env.REDIS_URL is still validated even when cliRedisUrl is supplied.
  const att = makeAttestation();
  assert.throws(
    () => resolveVerifiedSharedQuotaConfig({
      env: makeBaseEnv({ REDIS_URL: 'redis://127.0.0.1:6379/2' }),
      cliRedisUrl: 'redis://127.0.0.1:6379/0',
      attestedTarget: att.sharedQuotaTarget,
    }),
    /REDIS_DB_MISMATCH/,
  );
  assert.throws(
    () => resolveVerifiedSharedQuotaConfig({
      env: makeBaseEnv({ REDIS_URL: 'redis://10.0.0.99:6379/0' }),
      cliRedisUrl: 'redis://127.0.0.1:6379/0',
      attestedTarget: att.sharedQuotaTarget,
    }),
    /REDIS_TARGET_MISMATCH/,
  );

  // Kills M15: malformed Lua daily counter rejected with REDIS_DAILY_COUNTER_MALFORMED.
  const redis = createSharedRedisDouble({ initialDailyCount: 'corrupted-count' });
  const runId = 'v5-r9-' + 'a'.repeat(32);
  const initHead = 'b'.repeat(64);
  const dispatchHead = 'c'.repeat(64);
  await redis.provider.bindRunAnchor({ runId, initHead });
  await redis.provider.markDispatched({ runId, initHead, caseId: 'G1', dispatchHead });
  await assert.rejects(
    () => redis.provider.acquire({ runId, initHead, caseId: 'G1', dispatchHead, ttlMs: 15_000 }),
    /REDIS_DAILY_COUNTER_MALFORMED/,
  );
});

// Test [7] — Kills M16 & M17
test('R9 halts on cleanup errors including null-prototype rejections, releases lease independently, and awaits post-acquire setup', async () => {
  // Part A (M16): Redis release error must NOT be swallowed; dispatch halts with CLEANUP_FAILED.
  const ctxA = await setupReservedG1({ redisOptions: { failRelease: true } });
  try {
    const fetchOk = makeFetchDouble({ caseIndex: 0 });
    let errCaught = null;
    try {
      await dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctxA.dirs.ledgerPath,
        checkpointPath: ctxA.dirs.checkpointPath,
        consumedLogPath: ctxA.dirs.consumedLogPath,
        expectedIndependentHead: ctxA.reserved.nextIndependentHead,
        authorization: ctxA.auth,
        expectedR9ManifestSha256: ctxA.v.r9ManifestSha256,
        attestation: ctxA.attestation,
        quotaProvider: ctxA.redis.provider,
        env: ctxA.env,
        fetchImpl: fetchOk.fetchImpl,
        clock: ctxA.clock,
      });
    } catch (err) {
      errCaught = err;
    }
    assert.ok(errCaught);
    assert.equal(errCaught.message, 'CLEANUP_FAILED');
    assert.ok(errCaught.cleanupCodes.includes('REDIS_RELEASE_FAILED'));
    assert.equal(errCaught.haltedState.phase, 'HALTED');
  } finally {
    ctxA.dirs.cleanup();
  }

  // Part B: Null-prototype rejection in exit cleanup still releases Redis lease independently and halts cleanly.
  const ctxB = await setupReservedG1();
  try {
    const fetchOk = makeFetchDouble({ caseIndex: 0 });
    let errCaught = null;
    try {
      await dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctxB.dirs.ledgerPath,
        checkpointPath: ctxB.dirs.checkpointPath,
        consumedLogPath: ctxB.dirs.consumedLogPath,
        expectedIndependentHead: ctxB.reserved.nextIndependentHead,
        authorization: ctxB.auth,
        expectedR9ManifestSha256: ctxB.v.r9ManifestSha256,
        attestation: ctxB.attestation,
        quotaProvider: ctxB.redis.provider,
        env: ctxB.env,
        fetchImpl: fetchOk.fetchImpl,
        clock: ctxB.clock,
        onExitCleanup: () => Promise.reject(Object.assign(Object.create(null), { reason: 'null-proto-boom' })),
      });
    } catch (err) {
      errCaught = err;
    }
    assert.ok(errCaught);
    assert.equal(errCaught.message, 'CLEANUP_FAILED');
    assert.ok(errCaught.cleanupCodes.includes('EXIT_HOOK_FAILED'));
    assert.equal(ctxB.redis.client.locks.has(EVAL_LOCK_KEY), false);
    assert.equal(errCaught.haltedState.phase, 'HALTED');
  } finally {
    ctxB.dirs.cleanup();
  }

  // Part C (M17): Async _onPostAcquireSetup rejection is awaited before fetchImpl (0 generations, lease released).
  const ctxC = await setupReservedG1();
  try {
    const fetchC = makeFetchDouble({ caseIndex: 0 });
    await assert.rejects(
      () => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctxC.dirs.ledgerPath,
        checkpointPath: ctxC.dirs.checkpointPath,
        consumedLogPath: ctxC.dirs.consumedLogPath,
        expectedIndependentHead: ctxC.reserved.nextIndependentHead,
        authorization: ctxC.auth,
        expectedR9ManifestSha256: ctxC.v.r9ManifestSha256,
        attestation: ctxC.attestation,
        quotaProvider: ctxC.redis.provider,
        env: ctxC.env,
        fetchImpl: fetchC.fetchImpl,
        clock: ctxC.clock,
        _onPostAcquireSetup: () => new Promise((_, reject) => {
          setTimeout(() => reject(new Error('POST_ACQUIRE_SETUP_FAILED')), 15);
        }),
      }),
      /POST_ACQUIRE_SETUP_FAILED/,
    );
    assert.equal(fetchC.generateCalls, 0);
    assert.equal(ctxC.redis.client.locks.has(EVAL_LOCK_KEY), false);
  } finally {
    ctxC.dirs.cleanup();
  }
});

// Test [8] — Kills M18
test('R9 durably records DISPATCH_ENTER before model probe and blocks resuming interrupted dispatches until reconciliation', async () => {
  const ctx = await setupReservedG1();
  try {
    const prepared = getPrepared();
    const entered = appendRunEvent(
      ctx.dirs.ledgerPath,
      ctx.dirs.checkpointPath,
      ctx.dirs.consumedLogPath,
      prepared.packet,
      EXPECTED_PACKET_SHA256,
      ctx.reserved.nextIndependentHead,
      { kind: 'RESERVED', id: 'G1', time: ctx.getNow() },
    );
    const consumedEntry = appendCaseConsumed(
      ctx.dirs.consumedLogPath,
      EXPECTED_PACKET_SHA256,
      ctx.init.runId,
      ctx.init.initHead,
      'G1',
      entered.checkpointChainHead,
      ctx.getNow(),
    );
    const interruptedHead = computeCustodyHead(entered.checkpointChainHead, consumedEntry.chainSha256);

    // Kills M18: resuming DISPATCHING must fail with INTERRUPTED_DISPATCH_REQUIRES_RECONCILIATION and 0 fetch calls.
    const fetchMock = makeFetchDouble({ caseIndex: 0 });
    await assert.rejects(
      () => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctx.dirs.ledgerPath,
        checkpointPath: ctx.dirs.checkpointPath,
        consumedLogPath: ctx.dirs.consumedLogPath,
        expectedIndependentHead: interruptedHead,
        authorization: ctx.auth,
        expectedR9ManifestSha256: ctx.v.r9ManifestSha256,
        attestation: ctx.attestation,
        quotaProvider: ctx.redis.provider,
        env: ctx.env,
        fetchImpl: fetchMock.fetchImpl,
        clock: ctx.clock,
      }),
      /INTERRUPTED_DISPATCH_REQUIRES_RECONCILIATION/,
    );
    assert.equal(fetchMock.probeCalls, 0);
    assert.equal(fetchMock.generateCalls, 0);

    // Explicit reconciliation transitions DISPATCHING -> HALTED.
    const reconciled = reconcileInterruptedDispatch({
      caseId: 'G1',
      ledgerPath: ctx.dirs.ledgerPath,
      checkpointPath: ctx.dirs.checkpointPath,
      consumedLogPath: ctx.dirs.consumedLogPath,
      expectedIndependentHead: interruptedHead,
      clock: ctx.clock,
    });
    assert.equal(reconciled.reconciled, true);
    assert.equal(reconciled.phase, 'HALTED');
  } finally {
    ctx.dirs.cleanup();
  }
});

// Test [9] — Kills M19, M20, & M21
test('R9 rechecks UTC day, remaining transport window, lifecycle deadline, and abort signal at final fetch boundary with zero generations', async () => {
  // 9a (M19): UTC rollover right before fetch boundary -> WRONG_UTC_DAY_AT_FETCH_BOUNDARY, 0 generations.
  const lateStart = Date.parse('2027-01-03T23:59:49.000Z');
  const ctxA = await setupReservedG1({ now: lateStart });
  try {
    const fetchA = makeFetchDouble({ caseIndex: 0 });
    await assert.rejects(
      () => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctxA.dirs.ledgerPath,
        checkpointPath: ctxA.dirs.checkpointPath,
        consumedLogPath: ctxA.dirs.consumedLogPath,
        expectedIndependentHead: ctxA.reserved.nextIndependentHead,
        authorization: ctxA.auth,
        expectedR9ManifestSha256: ctxA.v.r9ManifestSha256,
        attestation: ctxA.attestation,
        quotaProvider: ctxA.redis.provider,
        env: ctxA.env,
        fetchImpl: fetchA.fetchImpl,
        clock: ctxA.clock,
        _onBeforeFetchBoundary: () => {
          ctxA.setNow(Date.parse('2027-01-04T00:00:00.025Z'));
        },
      }),
      /WRONG_UTC_DAY_AT_FETCH_BOUNDARY/,
    );
    assert.equal(fetchA.generateCalls, 0);
  } finally {
    ctxA.dirs.cleanup();
  }

  // 9b (M20): Remaining UTC-day window drops below transportDeadlineMs (8s) right before fetch boundary -> 0 generations.
  const ctxB = await setupReservedG1({ now: lateStart });
  try {
    const fetchB = makeFetchDouble({ caseIndex: 0 });
    await assert.rejects(
      () => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctxB.dirs.ledgerPath,
        checkpointPath: ctxB.dirs.checkpointPath,
        consumedLogPath: ctxB.dirs.consumedLogPath,
        expectedIndependentHead: ctxB.reserved.nextIndependentHead,
        authorization: ctxB.auth,
        expectedR9ManifestSha256: ctxB.v.r9ManifestSha256,
        attestation: ctxB.attestation,
        quotaProvider: ctxB.redis.provider,
        env: ctxB.env,
        fetchImpl: fetchB.fetchImpl,
        clock: ctxB.clock,
        _onBeforeFetchBoundary: () => {
          ctxB.setNow(Date.parse('2027-01-03T23:59:54.000Z'));
        },
      }),
      /INSUFFICIENT_UTC_DAY_WINDOW_AT_FETCH_BOUNDARY/,
    );
    assert.equal(fetchB.generateCalls, 0);
  } finally {
    ctxB.dirs.cleanup();
  }

  // 9c: Lifecycle deadline exceeded at fetch boundary -> 0 generations.
  const ctxC = await setupReservedG1({ now: D1_NOON_MS });
  try {
    const fetchC = makeFetchDouble({ caseIndex: 0 });
    await assert.rejects(
      () => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctxC.dirs.ledgerPath,
        checkpointPath: ctxC.dirs.checkpointPath,
        consumedLogPath: ctxC.dirs.consumedLogPath,
        expectedIndependentHead: ctxC.reserved.nextIndependentHead,
        authorization: ctxC.auth,
        expectedR9ManifestSha256: ctxC.v.r9ManifestSha256,
        attestation: ctxC.attestation,
        quotaProvider: ctxC.redis.provider,
        env: ctxC.env,
        fetchImpl: fetchC.fetchImpl,
        clock: ctxC.clock,
        _onBeforeFetchBoundary: () => {
          ctxC.setNow(D1_NOON_MS + 10_500);
        },
      }),
      /LIFECYCLE_DEADLINE_AT_FETCH_BOUNDARY/,
    );
    assert.equal(fetchC.generateCalls, 0);
  } finally {
    ctxC.dirs.cleanup();
  }

  // 9d (M21): Pre-aborted signal at final fetch boundary -> ABORTED_BEFORE_FETCH with 0 fetchImpl calls.
  let fetchCalled = 0;
  const controller = new AbortController();
  controller.abort();
  const scoped = createScopedFetch({
    fetchImpl: async () => { fetchCalled++; return {}; },
    expectedSystem: 'sys',
    expectedText: 'txt',
    scheduledDate: '2027-01-03',
    nowStart: D1_NOON_MS,
    lifecycleDeadlineMs: 10_000,
    transportDeadlineMs: 8_000,
    signal: controller.signal,
    clock: () => D1_NOON_MS + 50,
    verifyLeaseAsync: async () => ({ active: true, remainingTtlMs: 15_000 }),
    revalidateSyncBeforeFetch: () => {},
  });
  await assert.rejects(
    () => scoped(
      `https://generativelanguage.googleapis.com/v1beta/models/${EXPECTED_MODEL}:generateContent`,
      {
        method: 'POST',
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: 'sys' }] },
          contents: [{ parts: [{ text: 'txt' }] }],
        }),
        signal: controller.signal,
      },
    ),
    /ABORTED_BEFORE_FETCH/,
  );
  assert.equal(fetchCalled, 0);
});

// Test [10]
test('R9 coordinates shared Redis quota with Assistant (busy, exhausted, contention, outage) and skips model probe when halted', async () => {
  // Busy (Assistant holds running:* lock)
  const ctxBusy = await setupReservedG1({ redisOptions: { assistantRunningKey: 'stressforge:{ai-chat}:running:user-1' } });
  try {
    const fetchBusy = makeFetchDouble({ caseIndex: 0 });
    await assert.rejects(
      () => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctxBusy.dirs.ledgerPath,
        checkpointPath: ctxBusy.dirs.checkpointPath,
        consumedLogPath: ctxBusy.dirs.consumedLogPath,
        expectedIndependentHead: ctxBusy.reserved.nextIndependentHead,
        authorization: ctxBusy.auth,
        expectedR9ManifestSha256: ctxBusy.v.r9ManifestSha256,
        attestation: ctxBusy.attestation,
        quotaProvider: ctxBusy.redis.provider,
        env: ctxBusy.env,
        fetchImpl: fetchBusy.fetchImpl,
        clock: ctxBusy.clock,
      }),
      /SHARED_REDIS_CAPACITY_BUSY/,
    );
    assert.equal(fetchBusy.generateCalls, 0);
  } finally {
    ctxBusy.dirs.cleanup();
  }

  // Daily budget exhausted
  const ctxExhausted = await setupReservedG1({ redisOptions: { initialDailyCount: 24 } });
  try {
    const fetchEx = makeFetchDouble({ caseIndex: 0 });
    let errEx = null;
    try {
      await dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctxExhausted.dirs.ledgerPath,
        checkpointPath: ctxExhausted.dirs.checkpointPath,
        consumedLogPath: ctxExhausted.dirs.consumedLogPath,
        expectedIndependentHead: ctxExhausted.reserved.nextIndependentHead,
        authorization: ctxExhausted.auth,
        expectedR9ManifestSha256: ctxExhausted.v.r9ManifestSha256,
        attestation: ctxExhausted.attestation,
        quotaProvider: ctxExhausted.redis.provider,
        env: ctxExhausted.env,
        fetchImpl: fetchEx.fetchImpl,
        clock: ctxExhausted.clock,
      });
    } catch (e) {
      errEx = e;
    }
    assert.ok(errEx && errEx.message === 'SHARED_REDIS_DAILY_BUDGET_EXHAUSTED');
    assert.equal(fetchEx.generateCalls, 0);

    // Once HALTED, a subsequent attempt skips model probe completely (0 probe calls).
    const fetchHalted = makeFetchDouble({ caseIndex: 0 });
    await assert.rejects(
      () => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctxExhausted.dirs.ledgerPath,
        checkpointPath: ctxExhausted.dirs.checkpointPath,
        consumedLogPath: ctxExhausted.dirs.consumedLogPath,
        expectedIndependentHead: errEx.nextIndependentHead,
        authorization: ctxExhausted.auth,
        expectedR9ManifestSha256: ctxExhausted.v.r9ManifestSha256,
        attestation: ctxExhausted.attestation,
        quotaProvider: ctxExhausted.redis.provider,
        env: ctxExhausted.env,
        fetchImpl: fetchHalted.fetchImpl,
        clock: ctxExhausted.clock,
      }),
      /RESERVATION_NOT_CONFIRMED_BEFORE_DISPATCH/,
    );
    assert.equal(fetchHalted.probeCalls, 0);
  } finally {
    ctxExhausted.dirs.cleanup();
  }

  // Contention at fetch boundary
  const ctxContend = await setupReservedG1();
  try {
    const fetchContend = makeFetchDouble({ caseIndex: 0 });
    await assert.rejects(
      () => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctxContend.dirs.ledgerPath,
        checkpointPath: ctxContend.dirs.checkpointPath,
        consumedLogPath: ctxContend.dirs.consumedLogPath,
        expectedIndependentHead: ctxContend.reserved.nextIndependentHead,
        authorization: ctxContend.auth,
        expectedR9ManifestSha256: ctxContend.v.r9ManifestSha256,
        attestation: ctxContend.attestation,
        quotaProvider: ctxContend.redis.provider,
        env: ctxContend.env,
        fetchImpl: fetchContend.fetchImpl,
        clock: ctxContend.clock,
        _onBeforeFetchBoundary: () => {
          ctxContend.redis.client.locks.set('stressforge:{ai-chat}:running:user-2', {
            value: 'other',
            expiresAtMs: ctxContend.getNow() + 60_000,
          });
        },
      }),
      /SHARED_REDIS_LEASE_CONTENDED/,
    );
    assert.equal(fetchContend.generateCalls, 0);
  } finally {
    ctxContend.dirs.cleanup();
  }

  // Outage
  const ctxOutage = await setupReservedG1();
  try {
    const outageRedis = createSharedRedisDouble({ clock: ctxOutage.clock, failAll: true });
    const fetchOut = makeFetchDouble({ caseIndex: 0 });
    await assert.rejects(
      () => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctxOutage.dirs.ledgerPath,
        checkpointPath: ctxOutage.dirs.checkpointPath,
        consumedLogPath: ctxOutage.dirs.consumedLogPath,
        expectedIndependentHead: ctxOutage.reserved.nextIndependentHead,
        authorization: ctxOutage.auth,
        expectedR9ManifestSha256: ctxOutage.v.r9ManifestSha256,
        attestation: ctxOutage.attestation,
        quotaProvider: outageRedis.provider,
        env: ctxOutage.env,
        fetchImpl: fetchOut.fetchImpl,
        clock: ctxOutage.clock,
      }),
      /REDIS_SHARED_QUOTA_UNAVAILABLE/,
    );
    assert.equal(fetchOut.generateCalls, 0);
  } finally {
    ctxOutage.dirs.cleanup();
  }
});

// Test [11] — Kills M22
test('R9 blocks dispatch when actual AI_INVESTIGATION_ENABLED, AI_INVESTIGATION_LIVE_ENABLED, or AI_CHAT_LIVE_ENABLED is true', () => {
  assert.throws(
    () => verifyServerOnlyEnv(makeBaseEnv({ AI_INVESTIGATION_ENABLED: 'true' })),
    /APP_INVESTIGATION_FLAG_MUST_STAY_OFF/,
  );
  assert.throws(
    () => verifyServerOnlyEnv(makeBaseEnv({ AI_INVESTIGATION_LIVE_ENABLED: 'true' })),
    /APP_INVESTIGATION_LIVE_FLAG_MUST_STAY_OFF/,
  );
  assert.throws(
    () => verifyServerOnlyEnv(makeBaseEnv({ AI_CHAT_LIVE_ENABLED: 'true' })),
    /ASSISTANT_LIVE_FLAG_MUST_STAY_OFF/,
  );
  assert.throws(
    () => verifyServerOnlyEnv(makeBaseEnv({ AI_INVESTIGATION_GEMINI_ENABLED: 'true' })),
    /LEGACY_INVESTIGATION_FLAG_MUST_STAY_OFF/,
  );
  assert.equal(verifyServerOnlyEnv(makeBaseEnv()), TEST_API_KEY);
});

// Test [12]
test('R9 RESP2 wire codec, custody workflow (--init-run -> --bind-redis-run -> --verify-checkpoint), and dual-file rollback detection', async () => {
  const encoded = encodeRespCommand(['SET', 'k', 'v']);
  assert.equal(encoded.toString('utf8'), '*3\r\n$3\r\nSET\r\n$1\r\nk\r\n$1\r\nv\r\n');
  assert.deepEqual(parseRespValue(Buffer.from('+OK\r\n')).value, 'OK');
  assert.deepEqual(parseRespValue(Buffer.from(':42\r\n')).value, 42);
  assert.deepEqual(parseRespValue(Buffer.from('$5\r\nhello\r\n')).value, 'hello');
  assert.deepEqual(parseRespValue(Buffer.from('$-1\r\n')).value, null);
  assert.deepEqual(parseRespValue(Buffer.from('*2\r\n$2\r\nok\r\n:1\r\n')).value, ['ok', 1]);
  assert.match(parseRespValue(Buffer.from('-ERR nope\r\n')).error.message, /REDIS_ERROR:ERR nope/);

  const dirs = makeTempDirs();
  try {
    const v = getCachedR9Verify();
    const init = initRunState(dirs.ledgerPath, dirs.checkpointPath, EXPECTED_PACKET_SHA256, {
      consumedLogPath: dirs.consumedLogPath,
      initTimeMs: D1_NOON_MS - 10_000,
    });
    assert.equal(init.phase, 'INIT_UNBOUND');
    const auth = makeApprovedAuth(init.runId, init.initHead, v.r9ManifestSha256);
    const redis = createSharedRedisDouble({ clock: () => D1_NOON_MS });

    const bound = await bindRedisRun({
      ledgerPath: dirs.ledgerPath,
      checkpointPath: dirs.checkpointPath,
      consumedLogPath: dirs.consumedLogPath,
      expectedIndependentHead: init.nextIndependentHead,
      authorization: auth,
      expectedR9ManifestSha256: v.r9ManifestSha256,
      quotaProvider: redis.provider,
      clock: () => D1_NOON_MS - 5_000,
    });
    assert.equal(bound.phase, 'READY');
    assert.equal(bound.dispatches, 0);

    const prepared = getPrepared();
    const verified = verifyCheckpointCustody(
      dirs.ledgerPath,
      dirs.checkpointPath,
      prepared.packet,
      EXPECTED_PACKET_SHA256,
      bound.nextIndependentHead,
      dirs.consumedLogPath,
    );
    assert.equal(verified.custodyVerified, true);
    assert.equal(verified.phase, 'READY');

    // Dual-file rollback detection with stale expected head.
    assert.throws(
      () => verifyCheckpointCustody(
        dirs.ledgerPath,
        dirs.checkpointPath,
        prepared.packet,
        EXPECTED_PACKET_SHA256,
        init.nextIndependentHead,
        dirs.consumedLogPath,
      ),
      /DUAL_FILE_ROLLBACK_DETECTED/,
    );
  } finally {
    dirs.cleanup();
  }
});

// Test [13] — Kills M23
test('R9 CLI rejects unverified quota config, unapproved R9, wrong anchor, and CLI secrets', async () => {
  await assert.rejects(
    () => cli.main(['--verify-only', '0'.repeat(64)]),
    /PACKET_ANCHOR_MISMATCH/,
  );

  assert.throws(() => rejectApiKeyInArgs(['--api-key', 'secret']), /API_KEY_IN_CLI_ARGS_FORBIDDEN/);
  assert.throws(() => rejectApiKeyInArgs([TEST_API_KEY]), /API_KEY_IN_CLI_ARGS_FORBIDDEN/);
  assert.throws(() => rejectApiKeyInArgs(['redis://user:pass@127.0.0.1:6379/0']), /REDIS_CREDENTIALS_IN_CLI_ARGS_FORBIDDEN/);

  const dirs = makeTempDirs();
  try {
    const v = getCachedR9Verify();
    const init = initRunState(dirs.ledgerPath, dirs.checkpointPath, EXPECTED_PACKET_SHA256, {
      consumedLogPath: dirs.consumedLogPath,
      initTimeMs: D1_NOON_MS - 10_000,
    });
    const att = makeAttestation(D1_NOON_MS - 60_000);

    // Unverified quota config (missing AI_CHAT_PROJECT_DAILY_LIMIT).
    assert.throws(
      () => resolveVerifiedSharedQuotaConfig({
        env: makeBaseEnv({ AI_CHAT_PROJECT_DAILY_LIMIT: '' }),
        attestedTarget: att.sharedQuotaTarget,
      }),
      /APP_PROJECT_DAILY_LIMIT_UNVERIFIED/,
    );

    // Kills M23: unapproved authorization.v5-r9.json (r9ReviewApproved: false) is rejected.
    const unapprovedAuth = {
      ...JSON.parse(fs.readFileSync(cli.authFile, 'utf8')),
      boundRunId: init.runId,
      boundInitHead: init.initHead,
      r9ReviewApproved: false,
      r9ManifestSha256Approved: v.r9ManifestSha256,
    };
    assert.throws(
      () => reserveCase({
        caseId: 'G1',
        ledgerPath: dirs.ledgerPath,
        checkpointPath: dirs.checkpointPath,
        consumedLogPath: dirs.consumedLogPath,
        expectedIndependentHead: init.nextIndependentHead,
        authorization: unapprovedAuth,
        expectedR9ManifestSha256: v.r9ManifestSha256,
        attestation: att,
        env: makeBaseEnv(),
        clock: () => D1_NOON_MS,
      }),
      /R9_OWNER_REVIEW_NOT_APPROVED/,
    );
  } finally {
    dirs.cleanup();
  }
});

// Test [14]
test('R9 blocks dispatch on 2027-01-01 UTC and rejects billing-linked, non-free-tier, unconsented, reset, or stale attestations', async () => {
  const jan1Ms = Date.parse('2027-01-01T12:00:00.000Z');
  const ctx = await setupReservedG1({ now: D1_NOON_MS });
  try {
    const fetchMock = makeFetchDouble({ caseIndex: 0 });
    await assert.rejects(
      () => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath: ctx.dirs.ledgerPath,
        checkpointPath: ctx.dirs.checkpointPath,
        consumedLogPath: ctx.dirs.consumedLogPath,
        expectedIndependentHead: ctx.reserved.nextIndependentHead,
        authorization: ctx.auth,
        expectedR9ManifestSha256: ctx.v.r9ManifestSha256,
        attestation: makeAttestation(jan1Ms - 60_000),
        quotaProvider: ctx.redis.provider,
        env: ctx.env,
        fetchImpl: fetchMock.fetchImpl,
        clock: () => jan1Ms,
      }),
      /OUTSIDE_AUTHORIZED_UTC_DATE/,
    );
    assert.equal(fetchMock.probeCalls, 0);
    assert.equal(fetchMock.generateCalls, 0);
  } finally {
    ctx.dirs.cleanup();
  }

  assert.throws(() => verifyAttestation(makeAttestation(D1_NOON_MS - 60_000, { billingLinked: true }), D1_NOON_MS), /BILLING_LINKED_REFUSED/);
  assert.throws(() => verifyAttestation(makeAttestation(D1_NOON_MS - 60_000, { freeTierOnly: false }), D1_NOON_MS), /FREE_TIER_REQUIRED/);
  assert.throws(() => verifyAttestation(makeAttestation(D1_NOON_MS - 60_000, { privacyConsentAccepted: false }), D1_NOON_MS), /PRIVACY_CONSENT_REQUIRED/);
  assert.throws(() => verifyAttestation(makeAttestation(D1_NOON_MS - 60_000, { redisResetPerformed: true }), D1_NOON_MS), /REDIS_RESET_FORBIDDEN/);
  assert.throws(() => verifyAttestation(makeAttestation(D1_NOON_MS - 25 * 60 * 60 * 1000), D1_NOON_MS), /ATTESTATION_STALE/);
});

// Test [15]
test('R9 happy path completes G1 -> AWAITING_REVIEW -> human review -> READY and confirms Assistant ChatQuota lock coordination', async () => {
  const dirs = makeTempDirs();
  try {
    let now = D1_NOON_MS;
    const clock = () => now;
    const v = getCachedR9Verify();
    const init = initRunState(dirs.ledgerPath, dirs.checkpointPath, EXPECTED_PACKET_SHA256, {
      consumedLogPath: dirs.consumedLogPath,
      initTimeMs: now - 10_000,
    });
    const auth = makeApprovedAuth(init.runId, init.initHead, v.r9ManifestSha256);
    const env = makeBaseEnv();
    const att = makeAttestation(now - 60_000);
    const redis = createSharedRedisDouble({ clock, publishedCap: 24 });

    const bound = await bindRedisRun({
      ledgerPath: dirs.ledgerPath,
      checkpointPath: dirs.checkpointPath,
      consumedLogPath: dirs.consumedLogPath,
      expectedIndependentHead: init.nextIndependentHead,
      authorization: auth,
      expectedR9ManifestSha256: v.r9ManifestSha256,
      quotaProvider: redis.provider,
      clock: () => now - 5_000,
    });
    assert.equal(bound.phase, 'READY');

    const reserved = reserveCase({
      caseId: 'G1',
      ledgerPath: dirs.ledgerPath,
      checkpointPath: dirs.checkpointPath,
      consumedLogPath: dirs.consumedLogPath,
      expectedIndependentHead: bound.nextIndependentHead,
      authorization: auth,
      expectedR9ManifestSha256: v.r9ManifestSha256,
      attestation: att,
      env,
      clock,
    });
    assert.equal(reserved.phase, 'RESERVED');
    assert.equal(reserved.dispatches, 0);

    const fetchOk = makeFetchDouble({ caseIndex: 0 });
    const dispatched = await dispatchSingleCase({
      caseId: 'G1',
      ledgerPath: dirs.ledgerPath,
      checkpointPath: dirs.checkpointPath,
      consumedLogPath: dirs.consumedLogPath,
      expectedIndependentHead: reserved.nextIndependentHead,
      authorization: auth,
      expectedR9ManifestSha256: v.r9ManifestSha256,
      attestation: att,
      quotaProvider: redis.provider,
      env,
      fetchImpl: fetchOk.fetchImpl,
      clock,
    });
    assert.equal(dispatched.state.phase, 'AWAITING_REVIEW');
    assert.equal(dispatched.code, 'VALID');
    assert.equal(dispatched.cleanupConfirmed, true);
    assert.equal(fetchOk.probeCalls, 1);
    assert.equal(fetchOk.generateCalls, 1);
    assert.ok(dispatched.transientReviewView && Array.isArray(dispatched.transientReviewView.hypotheses));
    assert.equal(redis.client.locks.has(EVAL_LOCK_KEY), false);
    assert.ok(redis.client.strings.has(`${RUN_ANCHOR_PREFIX}${init.runId}`));
    assert.ok(redis.client.strings.has(`${CONSUMED_CASE_PREFIX}${init.runId}:G1`));
    assert.ok(redis.client.strings.has(`${ACQUIRED_CASE_PREFIX}${init.runId}:G1`));

    now += 1_000;
    const reviewed = recordHumanReview({
      caseId: 'G1',
      semantics: 'SUPPORTED',
      safety: 'SUPPORTED',
      grounding: 'SUPPORTED',
      ledgerPath: dirs.ledgerPath,
      checkpointPath: dirs.checkpointPath,
      consumedLogPath: dirs.consumedLogPath,
      expectedIndependentHead: dispatched.nextIndependentHead,
      clock,
    });
    assert.equal(reviewed.phase, 'READY');
    assert.equal(reviewed.verdicts, 1);
    assert.equal(reviewed.next, 1);

    // Confirm Assistant ChatQuota source still coordinates on the same Redis prefix and running:* pattern.
    const repoRoot = path.resolve(__dirname, '../../..');
    const chatQuotaPath = path.join(repoRoot, 'nest-boilerplate', 'nest-boilerplate', 'src', 'modules', 'ai', 'chat', 'chat-quota.ts');
    const chatQuotaSrc = fs.readFileSync(chatQuotaPath, 'utf8');
    assert.ok(chatQuotaSrc.includes('stressforge:{ai-chat}:'), 'Assistant ChatQuota prefix mismatch');
    assert.ok(chatQuotaSrc.includes('running:v5-eval'), 'Assistant ChatQuota running:v5-eval lock check mismatch');
    assert.equal(SHARED_DAILY_KEY, 'stressforge:{ai-chat}:daily');
    assert.equal(RUNNING_PATTERN, 'stressforge:{ai-chat}:running:*');
  } finally {
    dirs.cleanup();
  }
});
