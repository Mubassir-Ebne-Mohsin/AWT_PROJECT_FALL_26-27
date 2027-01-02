'use strict';
// Offline regression suite for V5 Launcher R4.
// Blocks real globalThis.fetch and raw sockets globally: zero live network calls.
// Explicitly verifies both remaining R3 independent-review safeguards:
//   1. Atomic Redis shared-quota reservation coordinated with Assistant ChatQuota
//      (stressforge:{ai-chat}:daily & stressforge:{ai-chat}:running:*), zero default-to-0 fallback.
//   2. Operator independent chain-head custody workflow (--init-run -> --verify-checkpoint ->
//      dual-file rollback detection -> custody receipts across G1-G6).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const tls = require('node:tls');

const origFetch = globalThis.fetch;
const origNetConnect = net.connect;
const origTlsConnect = tls.connect;
globalThis.fetch = async () => { throw new Error('REAL_FETCH_BLOCKED_IN_OFFLINE_TEST'); };
net.connect = () => { throw new Error('REAL_SOCKET_BLOCKED_IN_OFFLINE_TEST'); };
tls.connect = () => { throw new Error('REAL_TLS_BLOCKED_IN_OFFLINE_TEST'); };

const r1Synthetic = require('../ai-investigation-gemini-eval-20270101-v5-launcher-r1/synthetic.cjs');
const r4Cli = require('./run-live-eval-r4.cjs');
const { initRunState, inspectRunState } = require('./external-checkpoint.cjs');
const {
  CHAT_QUOTA_PREFIX,
  SHARED_DAILY_KEY,
  EVAL_LOCK_KEY,
  RESERVE_SHARED_LUA,
  VERIFY_SHARED_LUA,
  RELEASE_SHARED_LUA,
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
  EXPECTED_MODEL,
  EXPECTED_PROJECT,
  rejectApiKeyInArgs,
} = require('./live-preflight.cjs');

const FAKE_SERVER_KEY = 'test-server-only-key-0123456789abcdef';
const DUMMY_R4_MANIFEST = 'c'.repeat(64);

function makeScratchEnv() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-v5-r4-test-'));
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
  const raw = JSON.parse(fs.readFileSync(r4Cli.authFile, 'utf8'));
  return {
    ...raw,
    r4ReviewApproved: true,
    r4ManifestSha256Approved: DUMMY_R4_MANIFEST,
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

// Faithful in-memory Redis simulator sharing the EXACT keyspace with Assistant ChatQuota
// (nest-boilerplate/nest-boilerplate/src/modules/ai/chat/chat-quota.ts).
function createSharedRedisDouble(clockFn) {
  const strings = new Map(); // key -> { value, expiresAtMs }
  const hashes = new Map();  // key -> { fields: Map, expiresAtMs }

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
    // Simulates Assistant ChatQuota.reserve() directly on stressforge:{ai-chat}:*
    assistantReserve(owner, userLimit = 8, projectLimit = 24, leaseMs = 15_000) {
      const nowMs = clockFn();
      sweep(nowMs);
      const nowSec = Math.floor(nowMs / 1000);
      const dayNum = Math.floor(nowSec / 86400);
      const resetSec = (dayNum + 1) * 86400;
      const lockKey = CHAT_QUOTA_PREFIX + 'running:' + owner;
      const userKey = CHAT_QUOTA_PREFIX + 'daily:' + owner;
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

    assistantRelease(lockKey) {
      strings.delete(lockKey);
    },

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
        if (overrides.throwError) throw new Error(overrides.throwError);
        const envelope = overrides.genBody || r1Synthetic.geminiHttpEnvelope(fixture.id, EXPECTED_MODEL);
        return r1Synthetic.fakeResponse(JSON.stringify(envelope), overrides.genStatus || 200);
      }
      throw new Error(`UNEXPECTED_URL:${url}`);
    },
  };
}

test('R4 verify-only passes, preserves V5 packet/R1/R2/R3 untouched, and reports r4ReviewApproved=false', async () => {
  const res = await r4Cli.main(['--verify-only', EXPECTED_PACKET_SHA256]);
  assert.equal(res.verified, true);
  assert.equal(res.packetSha256, EXPECTED_PACKET_SHA256);
  assert.equal(res.launcherR1ManifestSha256, EXPECTED_R1_MANIFEST_SHA256);
  assert.equal(res.preservedR2ManifestSha256, EXPECTED_R2_MANIFEST_SHA256);
  assert.equal(res.preservedR3ManifestSha256, EXPECTED_R3_MANIFEST_SHA256);
  assert.equal(res.r4ReviewApproved, false);
  assert.equal(res.dispatches, 0);
  assert.equal(res.filesPinned, 7);
});

test('R4 CLI rejects missing Redis reservation (no default-zero fallback), unapproved R4, wrong anchor, and CLI secrets', async () => {
  const v = r4Cli.verifyR4();
  const { base, ledgerPath, checkpointPath } = makeScratchEnv();
  try {
    const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
    const utcMs = Date.parse('2027-01-03T10:00:00Z');
    const attPath = path.join(base, 'att.json');
    fs.writeFileSync(attPath, JSON.stringify(makeAttestation(utcMs)), 'utf8');

    // Missing --redis-url and REDIS_URL MUST fail closed (no default-zero Assistant usage!).
    await assert.rejects(
      () => r4Cli.main(
        [
          '--dispatch-case', 'G1',
          '--r4-manifest', v.r4ManifestSha256,
          '--ledger', ledgerPath,
          '--checkpoint', checkpointPath,
          '--expected-head', init.checkpointChainHead,
          '--attestation', attPath,
        ],
        { env: { GEMINI_API_KEY: FAKE_SERVER_KEY }, clock: () => utcMs, fetchImpl: async () => { throw new Error('SHOULD_NOT_CALL'); } },
      ),
      /REDIS_SHARED_RESERVATION_REQUIRED/,
    );

    // With quotaProvider injected, still blocked while r4ReviewApproved=false.
    const redis = createSharedRedisDouble(() => utcMs);
    await assert.rejects(
      () => r4Cli.main(
        [
          '--dispatch-case', 'G1',
          '--r4-manifest', v.r4ManifestSha256,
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
      /R4_OWNER_REVIEW_NOT_APPROVED/,
    );

    await assert.rejects(() => r4Cli.main(['--verify-only', '0'.repeat(64)]), /PACKET_ANCHOR_MISMATCH/);
    assert.throws(() => rejectApiKeyInArgs(['--api-key', 'secret']), /API_KEY_IN_CLI_ARGS_FORBIDDEN/);
    assert.throws(() => rejectApiKeyInArgs(['AIzaSyA1234567890123456789012345']), /API_KEY_IN_CLI_ARGS_FORBIDDEN/);
    assert.throws(() => rejectApiKeyInArgs(['--redis-url', 'redis://:secretpass@127.0.0.1:6379']), /REDIS_CREDENTIALS_IN_CLI_ARGS_FORBIDDEN/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('R4 blocks dispatch when actual AI_INVESTIGATION_ENABLED, AI_INVESTIGATION_LIVE_ENABLED, or AI_CHAT_LIVE_ENABLED is true', async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];
  const utcMs = Date.parse('2027-01-03T10:00:00Z');

  const flagCases = [
    ['AI_INVESTIGATION_ENABLED=true', { GEMINI_API_KEY: FAKE_SERVER_KEY, AI_INVESTIGATION_ENABLED: 'true' }, /APP_INVESTIGATION_FLAG_MUST_STAY_OFF/],
    ['AI_INVESTIGATION_LIVE_ENABLED=true', { GEMINI_API_KEY: FAKE_SERVER_KEY, AI_INVESTIGATION_LIVE_ENABLED: 'true' }, /APP_INVESTIGATION_LIVE_FLAG_MUST_STAY_OFF/],
    ['AI_CHAT_LIVE_ENABLED=true', { GEMINI_API_KEY: FAKE_SERVER_KEY, AI_CHAT_LIVE_ENABLED: 'true' }, /ASSISTANT_LIVE_FLAG_MUST_STAY_OFF/],
    ['AI_INVESTIGATION_GEMINI_ENABLED=true', { GEMINI_API_KEY: FAKE_SERVER_KEY, AI_INVESTIGATION_GEMINI_ENABLED: 'true' }, /LEGACY_INVESTIGATION_FLAG_MUST_STAY_OFF/],
  ];

  for (const [, env, pattern] of flagCases) {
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
          expectedR4ManifestSha256: DUMMY_R4_MANIFEST,
          attestation: makeAttestation(utcMs),
          quotaProvider: createRedisSharedQuotaProvider(redis),
          env,
          fetchImpl: wire.fetchImpl,
          clock: () => utcMs,
        }),
        pattern,
      );
      const state = inspectRunState(ledgerPath, checkpointPath, ctx.packet, EXPECTED_PACKET_SHA256, init.checkpointChainHead);
      assert.equal(state.events, 0);
      assert.equal(redis.inspectSharedDailyUsed(), 0);
      assert.equal(wire.stats().genCalls, 0);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }
});

test('R4 coordinates shared Redis quota bidirectionally with Assistant ChatQuota and fails closed on contention or Redis outage', async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];
  const utcMs = Date.parse('2027-01-03T10:00:00Z');

  // Case A: Assistant holds stressforge:{ai-chat}:running:user-1 -> R4 blocks with SHARED_REDIS_CAPACITY_BUSY.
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
          expectedR4ManifestSha256: DUMMY_R4_MANIFEST,
          attestation: makeAttestation(utcMs),
          quotaProvider: createRedisSharedQuotaProvider(redis),
          env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
          fetchImpl: wire.fetchImpl,
          clock: () => utcMs,
        }),
        /SHARED_REDIS_CAPACITY_BUSY/,
      );
      redis.assistantRelease(lockKey);
      assert.equal(redis.inspectSharedDailyUsed(), 1);
      assert.equal(wire.stats().genCalls, 0);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }

  // Case B: Assistant already used 24/24 in stressforge:{ai-chat}:daily -> R4 blocks with SHARED_REDIS_DAILY_BUDGET_EXHAUSTED.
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
          expectedR4ManifestSha256: DUMMY_R4_MANIFEST,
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

  // Case C: Bidirectional budget sharing — Assistant used 23/24, R4 reserves the 24th slot,
  // releases ONLY its in-flight lock on exit, and Assistant's subsequent reserve() is blocked by project limit!
  {
    const { base, ledgerPath, checkpointPath } = makeScratchEnv();
    try {
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
      let now = utcMs;
      const clock = () => { now += 250; return now; };
      const redis = createSharedRedisDouble(() => now);
      redis.seedSharedDailyUsed(23);
      const wire = makeWireFetchDouble(g1);
      const res = await dispatchSingleCase({
        caseId: 'G1',
        ledgerPath,
        checkpointPath,
        expectedIndependentHead: init.checkpointChainHead,
        authorization: makeApprovedAuth(),
        expectedR4ManifestSha256: DUMMY_R4_MANIFEST,
        attestation: makeAttestation(now),
        quotaProvider: createRedisSharedQuotaProvider(redis, { sharedProviderDailyLimit: 24 }),
        env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
        fetchImpl: wire.fetchImpl,
        clock,
      });
      assert.equal(res.code, 'VALID');
      assert.equal(res.sharedRedisReservation.reservedSharedDailyTotal, 24);
      assert.equal(redis.hasEvalLock(), false);
      assert.equal(redis.inspectSharedDailyUsed(), 24);
      const [assistantStatus] = redis.assistantReserve('user-2', 8, 24);
      assert.equal(assistantStatus, 'project');
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }

  // Case D: Assistant starts running AFTER R4 acquires lock -> verifyActive catches SHARED_REDIS_LEASE_CONTENDED before transport.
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
          // Simulate Assistant inserting a competing running:* key before transport.
          const [st] = redis.assistantReserve('user-race');
          assert.equal(st, 'ok');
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
        expectedR4ManifestSha256: DUMMY_R4_MANIFEST,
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

  // Case E: Unreachable Redis fails closed with REDIS_SHARED_QUOTA_UNAVAILABLE (0 reservations, 0 genCalls).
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
          expectedR4ManifestSha256: DUMMY_R4_MANIFEST,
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

test('R4 RESP2 wire encoder and parser handle commands, arrays, integers, nulls, and errors offline', () => {
  const encoded = encodeRespCommand(['EVAL', 'return 1', '0']);
  assert.equal(encoded.toString('utf8'), '*3\r\n$4\r\nEVAL\r\n$8\r\nreturn 1\r\n$1\r\n0\r\n');
  assert.deepEqual(parseRespValue(Buffer.from('*2\r\n$2\r\nok\r\n:7\r\n')).value, ['ok', 7]);
  assert.deepEqual(parseRespValue(Buffer.from('+OK\r\n')).value, 'OK');
  assert.deepEqual(parseRespValue(Buffer.from('$-1\r\n')).value, null);
  const errRes = parseRespValue(Buffer.from('-ERR busy\r\n'));
  assert.match(errRes.error.message, /REDIS_ERROR:ERR busy/);
});

test('R4 operator independent chain-head custody workflow (--init-run -> --verify-checkpoint) catches dual-file rollback', async () => {
  const { base, ledgerPath, checkpointPath } = makeScratchEnv();
  try {
    // 1. Initialize run via CLI and capture custodyReceipt.
    const init = await r4Cli.main(['--init-run', '--ledger', ledgerPath, '--checkpoint', checkpointPath]);
    assert.equal(init.custodyReceipt.step, 'INIT');
    assert.equal(init.custodyReceipt.nextIndependentHead, init.checkpointChainHead);

    // 2. Verify operator custody BEFORE G1 via read-only --verify-checkpoint (0 dispatches).
    const preCheck = await r4Cli.main([
      '--verify-checkpoint',
      '--ledger', ledgerPath,
      '--checkpoint', checkpointPath,
      '--expected-head', init.checkpointChainHead,
    ]);
    assert.equal(preCheck.custodyVerified, true);
    assert.equal(preCheck.phase, 'READY');
    assert.equal(preCheck.nextCase, 'G1');
    assert.equal(preCheck.dispatches, 0);

    // 3. Snapshot BOTH SQLite + local checkpoint before G1, then run G1.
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
      expectedR4ManifestSha256: DUMMY_R4_MANIFEST,
      attestation: makeAttestation(now),
      quotaProvider: createRedisSharedQuotaProvider(redis),
      env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
      fetchImpl: makeWireFetchDouble(g1).fetchImpl,
      clock,
    });
    const independentHeadAfterG1 = out.custodyReceipt.nextIndependentHead;
    assert.equal(independentHeadAfterG1, out.nextIndependentHead);

    // 4. Restore BOTH files together to matching pre-G1 snapshot.
    fs.copyFileSync(backupSqlite, ledgerPath);
    fs.copyFileSync(backupCheckpoint, checkpointPath);

    // 5. Read-only --verify-checkpoint AND dispatchSingleCase BOTH catch DUAL_FILE_ROLLBACK_DETECTED.
    await assert.rejects(
      () => r4Cli.main([
        '--verify-checkpoint',
        '--ledger', ledgerPath,
        '--checkpoint', checkpointPath,
        '--expected-head', independentHeadAfterG1,
      ]),
      /DUAL_FILE_ROLLBACK_DETECTED/,
    );
    const wire = makeWireFetchDouble(g1);
    await assert.rejects(
      () => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath,
        checkpointPath,
        expectedIndependentHead: independentHeadAfterG1,
        authorization: makeApprovedAuth(),
        expectedR4ManifestSha256: DUMMY_R4_MANIFEST,
        attestation: makeAttestation(now),
        quotaProvider: createRedisSharedQuotaProvider(redis),
        env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
        fetchImpl: wire.fetchImpl,
        clock,
      }),
      /DUAL_FILE_ROLLBACK_DETECTED/,
    );
    assert.equal(wire.stats().genCalls, 0);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('R4 runs all 6 cases G1-G6 through real GeminiInvestigationProvider + shared Redis quota + custody chain + human review', async () => {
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
    const quotaProvider = createRedisSharedQuotaProvider(redis, { sharedProviderDailyLimit: 24 });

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
        expectedR4ManifestSha256: DUMMY_R4_MANIFEST,
        attestation: makeAttestation(currentNow),
        quotaProvider,
        env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
        fetchImpl: wire.fetchImpl,
        clock,
        onExitCleanup: () => { cleanedUp = true; },
      });

      assert.equal(cleanedUp, true);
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
    assert.equal(redis.inspectSharedDailyUsed(), 2); // 2 cases on final UTC day (2027-01-05)
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('R4 rejects 2027-01-01 UTC, billing linked, missing privacy consent, redis reset, and model 404 before reservation', async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];
  const utcJan3 = Date.parse('2027-01-03T10:00:00Z');
  const utcJan1 = Date.parse('2027-01-01T08:40:00Z');

  const cases = [
    ['2027-01-01 UTC', { utcMs: utcJan1 }, /OUTSIDE_AUTHORIZED_UTC_DATE/],
    ['billingLinked=true', { attestation: makeAttestation(utcJan3, { billingLinked: true }) }, /BILLING_LINKED_REFUSED/],
    ['privacyConsentAccepted=false', { attestation: makeAttestation(utcJan3, { privacyConsentAccepted: false }) }, /PRIVACY_CONSENT_REQUIRED/],
    ['redisResetPerformed=true', { attestation: makeAttestation(utcJan3, { redisResetPerformed: true }) }, /REDIS_RESET_FORBIDDEN/],
    ['model 404 unavailable', { wire: makeWireFetchDouble(g1, { modelStatus: 404 }) }, /MODEL_UNAVAILABLE_HTTP/],
  ];

  for (const [, overrides, pattern] of cases) {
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
          expectedR4ManifestSha256: DUMMY_R4_MANIFEST,
          attestation: overrides.attestation || makeAttestation(utcMs),
          quotaProvider: createRedisSharedQuotaProvider(redis),
          env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
          fetchImpl: wire.fetchImpl,
          clock: () => utcMs,
        }),
        pattern,
      );
      const state = inspectRunState(ledgerPath, checkpointPath, ctx.packet, EXPECTED_PACKET_SHA256, init.checkpointChainHead);
      assert.equal(state.events, 0);
      assert.equal(redis.inspectSharedDailyUsed(), 0);
      assert.equal(wire.stats().genCalls, 0);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }
});

test.after(() => {
  globalThis.fetch = origFetch;
  net.connect = origNetConnect;
  tls.connect = origTlsConnect;
});
