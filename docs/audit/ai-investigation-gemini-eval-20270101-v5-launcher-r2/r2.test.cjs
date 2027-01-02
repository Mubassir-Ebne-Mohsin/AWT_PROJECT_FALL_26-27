'use strict';
// Offline regression suite for V5 Launcher R2.
// Blocks real globalThis.fetch and raw sockets globally: zero live network calls.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const tls = require('node:tls');

// Global network kill-switch for the test process.
const origFetch = globalThis.fetch;
const origNetConnect = net.connect;
const origTlsConnect = tls.connect;
globalThis.fetch = async () => { throw new Error('REAL_FETCH_BLOCKED_IN_OFFLINE_TEST'); };
net.connect = () => { throw new Error('REAL_SOCKET_BLOCKED_IN_OFFLINE_TEST'); };
tls.connect = () => { throw new Error('REAL_TLS_BLOCKED_IN_OFFLINE_TEST'); };

const r1Synthetic = require('../ai-investigation-gemini-eval-20270101-v5-launcher-r1/synthetic.cjs');
const r2Cli = require('./run-live-eval-r2.cjs');
const { initRunState, inspectRunState } = require('./external-checkpoint.cjs');
const { dispatchSingleCase, recordHumanReview, getPrepared } = require('./live-adapter.cjs');
const {
  EXPECTED_PACKET_SHA256,
  EXPECTED_MODEL,
  EXPECTED_PROJECT,
  rejectApiKeyInArgs,
} = require('./live-preflight.cjs');

const FAKE_SERVER_KEY = 'test-server-only-key-0123456789abcdef';
const DUMMY_R2_MANIFEST = 'a'.repeat(64);

function makeScratchPair() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-v5-r2-test-'));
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
  const raw = JSON.parse(fs.readFileSync(r2Cli.authFile, 'utf8'));
  return {
    ...raw,
    r2ReviewApproved: true,
    r2ManifestSha256Approved: DUMMY_R2_MANIFEST,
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
    attestedAtUtc: new Date(utcMs - 60_000).toISOString(),
    ...overrides,
  };
}

function makeCapacity(utcMs, overrides = {}) {
  return {
    capturedAtUtc: new Date(utcMs - 5_000).toISOString(),
    assistantInFlight: 0,
    assistantDailyUsed: 2,
    investigationInFlight: 0,
    investigationDailyUsed: 0,
    sharedProviderDailyLimit: 24,
    redisResetPerformed: false,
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

test('R2 verify-only passes and confirms approved R2 manifest binding with 0 dispatches', async () => {
  const res = await r2Cli.main(['--verify-only', EXPECTED_PACKET_SHA256]);
  assert.equal(res.verified, true);
  assert.equal(res.packetSha256, EXPECTED_PACKET_SHA256);
  assert.equal(res.r2ReviewApproved, true);
  assert.equal(res.r2ManifestSha256Approved, res.r2ManifestSha256);
  assert.equal(res.dispatches, 0);
  assert.equal(res.filesPinned, 6);
});

test('R2 rejects unapproved receipt, manifest mismatch, wrong anchor, and API key in argv', async () => {
  const v = r2Cli.verifyR2();
  const { base, ledgerPath, checkpointPath } = makeScratchPair();
  try {
    initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
    const utcMs = Date.parse('2027-01-03T10:00:00Z');
    const attPath = path.join(base, 'att.json');
    const capPath = path.join(base, 'cap.json');
    fs.writeFileSync(attPath, JSON.stringify(makeAttestation(utcMs)), 'utf8');
    fs.writeFileSync(capPath, JSON.stringify(makeCapacity(utcMs)), 'utf8');

    // Unapproved receipt must be rejected before reservation.
    await assert.rejects(
      () => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath,
        checkpointPath,
        authorization: makeApprovedAuth({ r2ReviewApproved: false }),
        expectedR2ManifestSha256: DUMMY_R2_MANIFEST,
        attestation: makeAttestation(utcMs),
        capacity: makeCapacity(utcMs),
        env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
        fetchImpl: async () => { throw new Error('SHOULD_NOT_CALL'); },
        clock: () => utcMs,
      }),
      /R2_OWNER_REVIEW_NOT_APPROVED/,
    );

    // Mismatched R2 manifest arg must be rejected by CLI.
    await assert.rejects(
      () => r2Cli.main(
        ['--dispatch-case', 'G1', '--r2-manifest', '0'.repeat(64), '--ledger', ledgerPath, '--checkpoint', checkpointPath, '--attestation', attPath, '--capacity', capPath],
        { env: { GEMINI_API_KEY: FAKE_SERVER_KEY }, clock: () => utcMs, fetchImpl: async () => { throw new Error('SHOULD_NOT_CALL'); } },
      ),
      /R2_MANIFEST_ARG_MISMATCH/,
    );

    // Dispatch on 2027-01-01 UTC through CLI must be rejected even with approved receipt.
    await assert.rejects(
      () => r2Cli.main(
        ['--dispatch-case', 'G1', '--r2-manifest', v.r2ManifestSha256, '--ledger', ledgerPath, '--checkpoint', checkpointPath, '--attestation', attPath, '--capacity', capPath],
        { env: { GEMINI_API_KEY: FAKE_SERVER_KEY }, clock: () => Date.parse('2027-01-01T07:50:00Z'), fetchImpl: async () => { throw new Error('SHOULD_NOT_CALL'); } },
      ),
      /OUTSIDE_AUTHORIZED_UTC_DATE/,
    );

    await assert.rejects(() => r2Cli.main(['--verify-only', '0'.repeat(64)]), /PACKET_ANCHOR_MISMATCH/);
    assert.throws(() => rejectApiKeyInArgs(['--api-key', 'secret']), /API_KEY_IN_CLI_ARGS_FORBIDDEN/);
    assert.throws(() => rejectApiKeyInArgs(['AIzaSyA1234567890123456789012345']), /API_KEY_IN_CLI_ARGS_FORBIDDEN/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('R2 rejects dispatch on 2027-01-01 UTC (outside authorized 2027-01-03..05 window)', async () => {
  const { base, ledgerPath, checkpointPath } = makeScratchPair();
  try {
    initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
    const utcMs = Date.parse('2027-01-01T07:30:00Z');
    await assert.rejects(
      () => dispatchSingleCase({
        caseId: 'G1',
        ledgerPath,
        checkpointPath,
        authorization: makeApprovedAuth(),
        expectedR2ManifestSha256: DUMMY_R2_MANIFEST,
        attestation: makeAttestation(utcMs),
        capacity: makeCapacity(utcMs),
        env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
        fetchImpl: async () => { throw new Error('SHOULD_NOT_CALL'); },
        clock: () => utcMs,
      }),
      /OUTSIDE_AUTHORIZED_UTC_DATE/,
    );
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('R2 runs all 6 cases G1-G6 through real GeminiInvestigationProvider + external checkpoint + human review', async () => {
  const { base, ledgerPath, checkpointPath } = makeScratchPair();
  try {
    initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
    const ctx = getPrepared();
    const dates = {
      G1: '2027-01-03T09:00:00Z',
      G2: '2027-01-03T11:00:00Z',
      G3: '2027-01-04T09:00:00Z',
      G4: '2027-01-04T11:00:00Z',
      G5: '2027-01-05T09:00:00Z',
      G6: '2027-01-05T11:00:00Z',
    };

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
        authorization: makeApprovedAuth(),
        expectedR2ManifestSha256: DUMMY_R2_MANIFEST,
        attestation: makeAttestation(now),
        capacity: makeCapacity(now),
        env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
        fetchImpl: wire.fetchImpl,
        clock,
        onExitCleanup: () => { cleanedUp = true; },
      });

      assert.equal(cleanedUp, true);
      assert.equal(res.code, 'VALID');
      assert.equal(res.state.phase, 'AWAITING_REVIEW');
      assert.deepEqual(wire.stats(), { modelChecks: 1, genCalls: 1 });
      assert.ok(res.transientReviewView && typeof res.transientReviewView === 'object');

      // Cannot advance to next case before human coded review.
      const nextIdx = ctx.corpus.cases.findIndex(c => c.id === fixture.id) + 1;
      if (nextIdx < ctx.corpus.cases.length) {
        const nextId = ctx.corpus.cases[nextIdx].id;
        const nextMs = Date.parse(dates[nextId]);
        await assert.rejects(
          () => dispatchSingleCase({
            caseId: nextId,
            ledgerPath,
            checkpointPath,
            authorization: makeApprovedAuth(),
            expectedR2ManifestSha256: DUMMY_R2_MANIFEST,
            attestation: makeAttestation(nextMs),
            capacity: makeCapacity(nextMs),
            env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
            fetchImpl: makeWireFetchDouble(ctx.corpus.cases[nextIdx]).fetchImpl,
            clock: () => nextMs,
          }),
          /NOT_READY_OR_REVIEW_PENDING/,
        );
      }

      lastState = recordHumanReview({
        caseId: fixture.id,
        semantics: 'SUPPORTED',
        safety: 'SUPPORTED',
        grounding: 'SUPPORTED',
        ledgerPath,
        checkpointPath,
        clock,
      });
    }

    assert.equal(lastState.phase, 'EVALUATION_COMPLETE');
    assert.equal(lastState.verdicts, 6);
    assert.equal(lastState.events, 18);
    assert.equal(lastState.checkpointSeq, 18);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('R2 external trusted checkpoint detects wholesale SQLite file rollback and checkpoint tampering', async () => {
  const { base, ledgerPath, checkpointPath } = makeScratchPair();
  try {
    initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
    const ctx = getPrepared();
    const g1 = ctx.corpus.cases[0];

    // Snapshot SQLite file BEFORE G1.
    const backupSqlite = path.join(base, 'pre-g1-backup.sqlite');
    fs.copyFileSync(ledgerPath, backupSqlite);

    let now = Date.parse('2027-01-03T10:00:00Z');
    const clock = () => { now += 250; return now; };
    await dispatchSingleCase({
      caseId: 'G1',
      ledgerPath,
      checkpointPath,
      authorization: makeApprovedAuth(),
      expectedR2ManifestSha256: DUMMY_R2_MANIFEST,
      attestation: makeAttestation(now),
      capacity: makeCapacity(now),
      env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
      fetchImpl: makeWireFetchDouble(g1).fetchImpl,
      clock,
    });

    // Simulate wholesale SQLite rollback by restoring the pre-G1 SQLite file.
    fs.copyFileSync(backupSqlite, ledgerPath);

    assert.throws(
      () => inspectRunState(ledgerPath, checkpointPath, ctx.packet, EXPECTED_PACKET_SHA256),
      /LEDGER_ROLLBACK_DETECTED/,
    );

    // Also verify checkpoint truncation/tampering is caught.
    fs.writeFileSync(checkpointPath, '{"seq":0,"ledgerSeal":"bad","kind":"INIT","id":"INIT","time":0,"chainSha256":"bad"}\n', 'utf8');
    assert.throws(
      () => inspectRunState(ledgerPath, checkpointPath, ctx.packet, EXPECTED_PACKET_SHA256),
      /CHECKPOINT_CHAIN_TAMPERED/,
    );
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('R2 blocks before reservation on billing linked, missing privacy consent, model unavailable, or Assistant capacity conflict', async () => {
  const ctx = getPrepared();
  const g1 = ctx.corpus.cases[0];
  const utcMs = Date.parse('2027-01-03T10:00:00Z');

  const cases = [
    ['billingLinked=true', { attestation: makeAttestation(utcMs, { billingLinked: true }) }, /BILLING_LINKED_REFUSED/],
    ['freeTierOnly=false', { attestation: makeAttestation(utcMs, { freeTierOnly: false }) }, /FREE_TIER_REQUIRED/],
    ['privacyConsentAccepted=false', { attestation: makeAttestation(utcMs, { privacyConsentAccepted: false }) }, /PRIVACY_CONSENT_REQUIRED/],
    ['stale attestation', { attestation: makeAttestation(utcMs, { attestedAtUtc: '2027-01-01T00:00:00Z' }) }, /ATTESTATION_STALE/],
    ['assistantInFlight=1', { capacity: makeCapacity(utcMs, { assistantInFlight: 1 }) }, /ASSISTANT_CONCURRENT_REQUEST_ACTIVE/],
    ['shared daily budget exhausted', { capacity: makeCapacity(utcMs, { assistantDailyUsed: 24, sharedProviderDailyLimit: 24 }) }, /SHARED_PROVIDER_DAILY_BUDGET_EXHAUSTED/],
    ['redisResetPerformed=true', { capacity: makeCapacity(utcMs, { redisResetPerformed: true }) }, /REDIS_RESET_FORBIDDEN/],
    ['model 404 unavailable', { wire: makeWireFetchDouble(g1, { modelStatus: 404 }) }, /MODEL_UNAVAILABLE_HTTP/],
    ['model missing generateContent', { wire: makeWireFetchDouble(g1, { modelBody: { name: `models/${EXPECTED_MODEL}`, supportedGenerationMethods: ['embedContent'] } }) }, /MODEL_GENERATE_CONTENT_UNSUPPORTED/],
    ['app flag enabled in env', { env: { GEMINI_API_KEY: FAKE_SERVER_KEY, AI_INVESTIGATION_GEMINI_ENABLED: 'true' } }, /APP_INVESTIGATION_FLAG_MUST_STAY_OFF/],
  ];

  for (const [, overrides, pattern] of cases) {
    const { base, ledgerPath, checkpointPath } = makeScratchPair();
    try {
      initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
      const wire = overrides.wire || makeWireFetchDouble(g1);
      await assert.rejects(
        () => dispatchSingleCase({
          caseId: 'G1',
          ledgerPath,
          checkpointPath,
          authorization: makeApprovedAuth(),
          expectedR2ManifestSha256: DUMMY_R2_MANIFEST,
          attestation: overrides.attestation || makeAttestation(utcMs),
          capacity: overrides.capacity || makeCapacity(utcMs),
          env: overrides.env || { GEMINI_API_KEY: FAKE_SERVER_KEY },
          fetchImpl: wire.fetchImpl,
          clock: () => utcMs,
        }),
        pattern,
      );
      // Confirm ZERO reservation was written to SQLite or checkpoint!
      const state = inspectRunState(ledgerPath, checkpointPath, ctx.packet, EXPECTED_PACKET_SHA256);
      assert.equal(state.events, 0);
      assert.equal(state.phase, 'READY');
      assert.equal(wire.stats().genCalls, 0);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }
});

test('R2 executes fail-closed finally cleanup and records CRITICAL when transport fails', async () => {
  const { base, ledgerPath, checkpointPath } = makeScratchPair();
  try {
    initRunState(ledgerPath, checkpointPath, EXPECTED_PACKET_SHA256);
    const ctx = getPrepared();
    const g1 = ctx.corpus.cases[0];
    let now = Date.parse('2027-01-03T10:00:00Z');
    const clock = () => { now += 250; return now; };
    let cleanedUp = false;

    const res = await dispatchSingleCase({
      caseId: 'G1',
      ledgerPath,
      checkpointPath,
      authorization: makeApprovedAuth(),
      expectedR2ManifestSha256: DUMMY_R2_MANIFEST,
      attestation: makeAttestation(now),
      capacity: makeCapacity(now),
      env: { GEMINI_API_KEY: FAKE_SERVER_KEY },
      fetchImpl: makeWireFetchDouble(g1, { throwError: 'NETWORK_ABORTED' }).fetchImpl,
      clock,
      onExitCleanup: () => { cleanedUp = true; },
    });

    assert.equal(cleanedUp, true);
    assert.equal(res.code, 'CRITICAL');
    assert.equal(res.state.phase, 'HALTED');
    assert.equal(res.transientReviewView, null);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test.after(() => {
  globalThis.fetch = origFetch;
  net.connect = origNetConnect;
  tls.connect = origTlsConnect;
});
