'use strict';
// Offline regression suite for V5 Launcher R3.
// Blocks real globalThis.fetch and raw sockets globally: zero live network calls.
// Explicitly tests all three independent R2 review fixes:
//   1. Atomic exclusive shared-capacity lease & AI_CHAT_LIVE_ENABLED off check
//   2. Actual app flag AI_INVESTIGATION_ENABLED (and AI_INVESTIGATION_LIVE_ENABLED)
//   3. Dual-file rollback detection via independent out-of-band chain-head anchor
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
const r3Cli = require('./run-live-eval-r3.cjs');
const { initRunState, inspectRunState } = require('./external-checkpoint.cjs');
const { createExclusiveLocalLeaseProvider } = require('./shared-capacity-lease.cjs');
const { dispatchSingleCase, recordHumanReview, getPrepared } = require('./live-adapter.cjs');
const {
  EXPECTED_PACKET_SHA256,
  EXPECTED_R1_MANIFEST_SHA256,
  EXPECTED_R2_MANIFEST_SHA256,
  EXPECTED_MODEL,
  EXPECTED_PROJECT,
  rejectApiKeyInArgs,
} = require('./live-preflight.cjs');

const FAKE_SERVER_KEY = 'test-server-only-key-0123456789abcdef';
const DUMMY_R3_MANIFEST = 'b'.repeat(64);

function makeScratchEnv() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-v5-r3-test-'));
  const ledgerDir = path.join(base, 'ledger-store');
  const cpDir = path.join(base, 'external-checkpoint-store');
  const leaseDir = path.join(base, 'shared-lease-store');
  fs.mkdirSync(ledgerDir, { recursive: true });
  fs.mkdirSync(cpDir, { recursive: true });
  fs.mkdirSync(leaseDir, { recursive: true });
  return {
    base,
    ledgerPath: path.join(ledgerDir, 'live-eval.sqlite'),
    checkpointPath: path.join(cpDir, 'trusted-checkpoint.jsonl'),
    leaseDir,
  };
}

function makeApprovedAuth(overrides = {}) {
  const raw = JSON.parse(fs.readFileSync(r3Cli.authFile, 'utf8'));
  return {
    ...raw,
    r3ReviewApproved: true,
    r3ManifestSha256Approved: DUMMY_R3_MANIFEST,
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

test('R3 verify-only passes, preserves V5 packet/R1/R2 untouched, and reports r3ReviewApproved=false', async () => {
  const res = await r3Cli.main(['--verify-only', EXPECTED_PACKET_SHA256]);
  assert.equal(res.verified, true);
  assert.equal(res.packetSha256, EXPECTED_PACKET_SHA256);
  assert.equal(res.launcherR1ManifestSha256, EXPECTED_R1_MANIFEST_SHA256);
  assert.equal(res.preservedR2ManifestSha256, EXPECTED_R2_MANIFEST_SHA256);
  assert.equal(res.r3ReviewApproved, false);
  assert.equal(res.dispatches, 0);
  assert.equal(res.filesPinned, 7);
});

test('R3 CLI rejects dispatch while r3ReviewApproved=false, rejects wrong anchor, and rejects API key in argv', async () => {
  const v = r3Cli.verifyR3();
  const { base, ledgerPath, checkpointPath, leaseDir } = makeScratchEnv();
  try {
    const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
    const utcMs = Date.parse('2027-01-03T10:00:00Z');
    const attPath = path.join(base, 'att.json');
    fs.writeFileSync(attPath, JSON.stringify(makeAttestation(utcMs)), 'utf8');

    await assert.rejects(
      () => r3Cli.main(
        [
          '--dispatch-case', 'G1',
          '--r3-manifest', v.r3ManifestSha256,
          '--ledger', ledgerPath,
          '--checkpoint', checkpointPath,
          '--expected-head', init.checkpointChainHead,
          '--attestation', attPath,
          '--lease-dir', leaseDir,
        ],
        { env: { GEMINI_API_KEY: FAKE_SERVER_KEY }, clock: () => utcMs, fetchImpl: async () => { throw new Error('SHOULD_NOT_CALL'); } },
      ),
      /R3_OWNER_REVIEW_NOT_APPROVED/,
    );

    await assert.rejects(() => r3Cli.main(['--verify-only', '0'.repeat(64)]), /PACKET_ANCHOR_MISMATCH/);
    assert.throws(() => rejectApiKeyInArgs(['--api-key', 'secret']), /API_KEY_IN_CLI_ARGS_FORBIDDEN/);
    assert.throws(() => rejectApiKeyInArgs(['AIzaSyA1234567890123456789012345']), /API_KEY_IN_CLI_ARGS_FORBIDDEN/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('R3 blocks dispatch when actual AI_INVESTIGATION_ENABLED, AI_INVESTIGATION_LIVE_ENABLED, or AI_CHAT_LIVE_ENABLED is true', async () => {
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
    const { base, ledgerPath, checkpointPath, leaseDir } = makeScratchEnv();
    try {
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
      const wire = makeWireFetchDouble(g1);
      await assert.rejects(
        () => dispatchSingleCase({
          caseId: 'G1',
          ledgerPath,
          checkpointPath,
          expectedIndependentHead: init.checkpointChainHead,
          authorization: makeApprovedAuth(),
          expectedR3ManifestSha256: DUMMY_R3_MANIFEST,
          attestation: makeAttestation(utcMs),
          leaseProvider: createExclusiveLocalLeaseProvider(leaseDir),
          env,
          fetchImpl: wire.fetchImpl,
          clock: () => utcMs,
        }),
        pattern,
      );
      const state = inspectRunState(ledgerPath, checkpointPath, ctx.packet, EXPECTED_PACKET_SHA256, init.checkpointChainHead);
      assert.equal(state.events, 0);
      assert.equal(wire.stats().genCalls, 0);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }
});

test('R3 atomic shared-capacity lease blocks concurrent holder, exhausted daily budget, and stolen lease before transport', async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];
  const utcMs = Date.parse('2027-01-03T10:00:00Z');

  // Case A: Concurrent lock already held (e.g., another process/Assistant).
  {
    const { base, ledgerPath, checkpointPath, leaseDir } = makeScratchEnv();
    try {
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
      const leaseProvider = createExclusiveLocalLeaseProvider(leaseDir);
      const competingLease = leaseProvider.acquire({ caseId: 'ASSISTANT_CONCURRENT', utcNowMs: utcMs });
      const wire = makeWireFetchDouble(g1);
      await assert.rejects(
        () => dispatchSingleCase({
          caseId: 'G1',
          ledgerPath,
          checkpointPath,
          expectedIndependentHead: init.checkpointChainHead,
          authorization: makeApprovedAuth(),
          expectedR3ManifestSha256: DUMMY_R3_MANIFEST,
          attestation: makeAttestation(utcMs),
          leaseProvider,
          env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
          fetchImpl: wire.fetchImpl,
          clock: () => utcMs,
        }),
        /SHARED_CAPACITY_LOCK_HELD/,
      );
      leaseProvider.release(competingLease);
      const state = inspectRunState(ledgerPath, checkpointPath, ctx.packet, EXPECTED_PACKET_SHA256, init.checkpointChainHead);
      assert.equal(state.events, 0);
      assert.equal(wire.stats().genCalls, 0);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }

  // Case B: Shared daily budget exhausted.
  {
    const { base, ledgerPath, checkpointPath, leaseDir } = makeScratchEnv();
    try {
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
      const leaseProvider = createExclusiveLocalLeaseProvider(leaseDir, { sharedProviderDailyLimit: 24 });
      const wire = makeWireFetchDouble(g1);
      await assert.rejects(
        () => dispatchSingleCase({
          caseId: 'G1',
          ledgerPath,
          checkpointPath,
          expectedIndependentHead: init.checkpointChainHead,
          authorization: makeApprovedAuth(),
          expectedR3ManifestSha256: DUMMY_R3_MANIFEST,
          attestation: makeAttestation(utcMs),
          leaseProvider,
          externalAssistantDailyUsed: 24,
          env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
          fetchImpl: wire.fetchImpl,
          clock: () => utcMs,
        }),
        /SHARED_PROVIDER_DAILY_BUDGET_EXHAUSTED/,
      );
      const state = inspectRunState(ledgerPath, checkpointPath, ctx.packet, EXPECTED_PACKET_SHA256, init.checkpointChainHead);
      assert.equal(state.events, 0);
      assert.equal(wire.stats().genCalls, 0);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }

  // Case C: Lease stolen between reservation and provider transport halts with CRITICAL and 0 genCalls.
  {
    const { base, ledgerPath, checkpointPath, leaseDir } = makeScratchEnv();
    try {
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
      const realProvider = createExclusiveLocalLeaseProvider(leaseDir);
      const stolenLeaseProvider = {
        acquire: args => realProvider.acquire(args),
        verifyActive: () => { throw new Error('SHARED_LEASE_STOLEN'); },
        release: l => realProvider.release(l),
      };
      const wire = makeWireFetchDouble(g1);
      let now = utcMs;
      const clock = () => { now += 250; return now; };
      const res = await dispatchSingleCase({
        caseId: 'G1',
        ledgerPath,
        checkpointPath,
        expectedIndependentHead: init.checkpointChainHead,
        authorization: makeApprovedAuth(),
        expectedR3ManifestSha256: DUMMY_R3_MANIFEST,
        attestation: makeAttestation(now),
        leaseProvider: stolenLeaseProvider,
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
});

test('R3 detects DUAL-FILE rollback when BOTH SQLite and local checkpoint are restored together to an earlier matching state', async () => {
  const { base, ledgerPath, checkpointPath, leaseDir } = makeScratchEnv();
  try {
    const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
    const ctx = getPrepared();
    const g1 = ctx.corpus.cases[0];

    // Snapshot BOTH live-eval.sqlite AND trusted-checkpoint.jsonl BEFORE G1.
    const backupSqlite = path.join(base, 'pre-g1.sqlite');
    const backupCheckpoint = path.join(base, 'pre-g1.jsonl');
    fs.copyFileSync(ledgerPath, backupSqlite);
    fs.copyFileSync(checkpointPath, backupCheckpoint);

    let now = Date.parse('2027-01-03T10:00:00Z');
    const clock = () => { now += 250; return now; };
    const out = await dispatchSingleCase({
      caseId: 'G1',
      ledgerPath,
      checkpointPath,
      expectedIndependentHead: init.checkpointChainHead,
      authorization: makeApprovedAuth(),
      expectedR3ManifestSha256: DUMMY_R3_MANIFEST,
      attestation: makeAttestation(now),
      leaseProvider: createExclusiveLocalLeaseProvider(leaseDir),
      env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
      fetchImpl: makeWireFetchDouble(g1).fetchImpl,
      clock,
    });

    // Independently retained out-of-band head recorded after G1.
    const independentHeadAfterG1 = out.nextIndependentHead;
    assert.notEqual(independentHeadAfterG1, init.checkpointChainHead);

    // Restore BOTH files together to their matching pre-G1 snapshot!
    fs.copyFileSync(backupSqlite, ledgerPath);
    fs.copyFileSync(backupCheckpoint, checkpointPath);

    // Local files match each other, yet R3 MUST catch the dual-file rollback via independentHeadAfterG1.
    assert.throws(
      () => inspectRunState(ledgerPath, checkpointPath, ctx.packet, EXPECTED_PACKET_SHA256, independentHeadAfterG1),
      /DUAL_FILE_ROLLBACK_DETECTED/,
    );
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('R3 runs all 6 cases G1-G6 through real GeminiInvestigationProvider + atomic lease + independent head chain + human review', async () => {
  const { base, ledgerPath, checkpointPath, leaseDir } = makeScratchEnv();
  try {
    const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
    const ctx = getPrepared();
    const leaseProvider = createExclusiveLocalLeaseProvider(leaseDir);
    const dates = {
      G1: '2027-01-03T09:00:00Z',
      G2: '2027-01-03T11:00:00Z',
      G3: '2027-01-04T09:00:00Z',
      G4: '2027-01-04T11:00:00Z',
      G5: '2027-01-05T09:00:00Z',
      G6: '2027-01-05T11:00:00Z',
    };

    let currentIndependentHead = init.checkpointChainHead;
    let lastState = null;

    for (const fixture of ctx.corpus.cases) {
      let now = Date.parse(dates[fixture.id]);
      const clock = () => { now += 250; return now; };
      const wire = makeWireFetchDouble(fixture);
      let cleanedUp = false;

      const res = await dispatchSingleCase({
        caseId: fixture.id,
        ledgerPath,
        checkpointPath,
        expectedIndependentHead: currentIndependentHead,
        authorization: makeApprovedAuth(),
        expectedR3ManifestSha256: DUMMY_R3_MANIFEST,
        attestation: makeAttestation(now),
        leaseProvider,
        env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
        fetchImpl: wire.fetchImpl,
        clock,
        onExitCleanup: () => { cleanedUp = true; },
      });

      assert.equal(cleanedUp, true);
      assert.equal(res.code, 'VALID');
      assert.equal(res.state.phase, 'AWAITING_REVIEW');
      assert.deepEqual(wire.stats(), { modelChecks: 1, genCalls: 1 });
      currentIndependentHead = res.nextIndependentHead;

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
      currentIndependentHead = lastState.checkpointChainHead;
    }

    assert.equal(lastState.phase, 'EVALUATION_COMPLETE');
    assert.equal(lastState.verdicts, 6);
    assert.equal(lastState.events, 18);
    assert.equal(lastState.checkpointSeq, 18);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('R3 rejects dispatch on 2027-01-01 UTC, billing linked, missing privacy consent, and model unavailable before reservation', async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];
  const utcJan3 = Date.parse('2027-01-03T10:00:00Z');
  const utcJan1 = Date.parse('2027-01-01T08:25:00Z');

  const cases = [
    ['2027-01-01 UTC', { utcMs: utcJan1 }, /OUTSIDE_AUTHORIZED_UTC_DATE/],
    ['billingLinked=true', { attestation: makeAttestation(utcJan3, { billingLinked: true }) }, /BILLING_LINKED_REFUSED/],
    ['privacyConsentAccepted=false', { attestation: makeAttestation(utcJan3, { privacyConsentAccepted: false }) }, /PRIVACY_CONSENT_REQUIRED/],
    ['redisResetPerformed=true', { attestation: makeAttestation(utcJan3, { redisResetPerformed: true }) }, /REDIS_RESET_FORBIDDEN/],
    ['model 404 unavailable', { wire: makeWireFetchDouble(g1, { modelStatus: 404 }) }, /MODEL_UNAVAILABLE_HTTP/],
  ];

  for (const [, overrides, pattern] of cases) {
    const { base, ledgerPath, checkpointPath, leaseDir } = makeScratchEnv();
    try {
      const init = initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
      const utcMs = overrides.utcMs || utcJan3;
      const wire = overrides.wire || makeWireFetchDouble(g1);
      await assert.rejects(
        () => dispatchSingleCase({
          caseId: 'G1',
          ledgerPath,
          checkpointPath,
          expectedIndependentHead: init.checkpointChainHead,
          authorization: makeApprovedAuth(),
          expectedR3ManifestSha256: DUMMY_R3_MANIFEST,
          attestation: overrides.attestation || makeAttestation(utcMs),
          leaseProvider: createExclusiveLocalLeaseProvider(leaseDir),
          env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
          fetchImpl: wire.fetchImpl,
          clock: () => utcMs,
        }),
        pattern,
      );
      const state = inspectRunState(ledgerPath, checkpointPath, ctx.packet, EXPECTED_PACKET_SHA256, init.checkpointChainHead);
      assert.equal(state.events, 0);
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
