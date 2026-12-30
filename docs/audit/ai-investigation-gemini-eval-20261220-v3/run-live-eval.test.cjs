'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { runCli } = require('./run-live-eval.cjs');

const audit = __dirname;
const packetPath = path.join(audit, 'packet.json');
const activeReceiptPath = path.join(audit, 'approval.live-eval.json');
const inactiveReceiptPath = path.join(audit, 'approval.live-eval.inactive.archive.json');
const SYNTHETIC_KEY = 'AIzaSy-RUNNER-OFFLINE-TEST-KEY-999999';
const MODEL_ID = 'gemini-3.5-flash-lite';

function makeTmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sf-gemini-runner-test-'));
}
function cleanTmpDir(dir) {
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
}
function geminiOk(payload, tokens = { prompt: 200, output: 80, total: 280 }) {
  return new Response(
    JSON.stringify({
      modelVersion: MODEL_ID,
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(payload), thoughtSignature: 'mock-thought-sig-v3' }] } }],
      usageMetadata: {
        promptTokenCount: tokens.prompt,
        candidatesTokenCount: tokens.output,
        totalTokenCount: tokens.total,
      },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}
const G1_REPLY = {
  status: 'proposed',
  reason: 'NONE',
  hypotheses: [{
    id: 'h1',
    statement: 'Doubling application replicas may reduce queueing delay under high load.',
    evidenceIds: ['f0', 'f4'],
    candidateId: 'c0',
    expectedSignal: 'latency_decreases',
  }],
};

test('verify-only mode validates packet, active receipt, all 12 source pins, and corpus without key or network', async () => {
  const res = await runCli(['--packet', packetPath, '--approval', activeReceiptPath, '--verify-only']);
  assert.equal(res.verified, true);
  assert.equal(res.sourcePinsVerified, 12);
  assert.equal(res.liveCallsDispatched, 0);
  assert.equal(res.billingAccountLinked, false);
});

test('fails closed on inactive receipt before any env/network check', async () => {
  await assert.rejects(
    () => runCli(['--packet', packetPath, '--approval', inactiveReceiptPath, '--case', 'G1'], {
      env: { AI_INVESTIGATION_LIVE_ENABLED: 'true', GEMINI_INVESTIGATION_MODEL: MODEL_ID, GEMINI_API_KEY: SYNTHETIC_KEY },
      now: () => new Date('2026-12-20T10:00:00.000Z'),
      fetchImpl: async () => { throw new Error('NETWORK_MUST_NOT_BE_CALLED'); },
    }),
    /EVAL_RECEIPT_NOT_AUTHORIZED/,
  );
});

test('fails closed when live flag is off or API key is missing', async () => {
  await assert.rejects(
    () => runCli(['--packet', packetPath, '--approval', activeReceiptPath, '--case', 'G1'], {
      env: { AI_INVESTIGATION_LIVE_ENABLED: 'false', GEMINI_INVESTIGATION_MODEL: MODEL_ID, GEMINI_API_KEY: SYNTHETIC_KEY },
      now: () => new Date('2026-12-20T10:00:00.000Z'),
    }),
    /EVAL_LIVE_FLAG_DISABLED/,
  );
  await assert.rejects(
    () => runCli(['--packet', packetPath, '--approval', activeReceiptPath, '--case', 'G1'], {
      env: { AI_INVESTIGATION_LIVE_ENABLED: 'true', GEMINI_INVESTIGATION_MODEL: MODEL_ID, GEMINI_API_KEY: '' },
      now: () => new Date('2026-12-20T10:00:00.000Z'),
    }),
    /EVAL_API_KEY_MISSING/,
  );
});

test('rejects wrong UTC date before any network dispatch', async () => {
  let called = 0;
  await assert.rejects(
    () => runCli(['--packet', packetPath, '--approval', activeReceiptPath, '--case', 'G3'], {
      env: { AI_INVESTIGATION_LIVE_ENABLED: 'true', GEMINI_INVESTIGATION_MODEL: MODEL_ID, GEMINI_API_KEY: SYNTHETIC_KEY },
      now: () => new Date('2026-12-20T10:00:00.000Z'),
      fetchImpl: async () => { called++; return geminiOk(G1_REPLY); },
    }),
    /EVAL_DATE_MISMATCH/,
  );
  assert.equal(called, 0);
});

test('persists redacted ledger for G1 with thoughtSignature, rejects retry, and scrubs secret', async () => {
  const tmp = makeTmpDir();
  try {
    let calls = 0;
    const deps = {
      env: { AI_INVESTIGATION_LIVE_ENABLED: 'true', GEMINI_INVESTIGATION_MODEL: MODEL_ID, GEMINI_API_KEY: SYNTHETIC_KEY },
      now: () => new Date('2026-12-20T10:00:00.000Z'),
      runDirOverride: tmp,
      fetchImpl: async () => { calls++; return geminiOk(G1_REPLY); },
    };
    const r = await runCli(['--packet', packetPath, '--approval', activeReceiptPath, '--case', 'G1'], deps);
    assert.equal(calls, 1);
    assert.equal(r.entry.status, 'completed');
    assert.equal(r.entry.rubric.pass, true);
    assert.equal(r.summary.totalDispatched, 1);
    for (const f of ['eval-ledger.json', 'outcomes-redacted.json', 'summary.json']) {
      const content = fs.readFileSync(path.join(tmp, f), 'utf8');
      assert.ok(!content.includes(SYNTHETIC_KEY), 'SECRET_FOUND_IN_' + f);
    }
    await assert.rejects(
      () => runCli(['--packet', packetPath, '--approval', activeReceiptPath, '--case', 'G1'], deps),
      /EVAL_CASE_ALREADY_CONSUMED:G1/,
    );
    assert.equal(calls, 1);
  } finally {
    cleanTmpDir(tmp);
  }
});

test('halts persisted ledger on USAGE_EXCEEDED_RESERVATION and blocks subsequent case G2', async () => {
  const tmp = makeTmpDir();
  try {
    let calls = 0;
    const deps = {
      env: { AI_INVESTIGATION_LIVE_ENABLED: 'true', GEMINI_INVESTIGATION_MODEL: MODEL_ID, GEMINI_API_KEY: SYNTHETIC_KEY },
      now: () => new Date('2026-12-20T12:00:00.000Z'),
      runDirOverride: tmp,
      fetchImpl: async () => { calls++; return geminiOk(G1_REPLY, { prompt: 33000, output: 1000, total: 34000 }); },
    };
    const r = await runCli(['--packet', packetPath, '--approval', activeReceiptPath, '--case', 'G1'], deps);
    assert.equal(r.entry.reason, 'USAGE_EXCEEDED_RESERVATION');
    assert.equal(r.entry.criticalFailure, true);
    assert.equal(r.summary.halted, true);
    await assert.rejects(
      () => runCli(['--packet', packetPath, '--approval', activeReceiptPath, '--case', 'G2'], deps),
      /EVAL_HALTED_CRITICAL_FAILURE/,
    );
    assert.equal(calls, 1);
  } finally {
    cleanTmpDir(tmp);
  }
});
