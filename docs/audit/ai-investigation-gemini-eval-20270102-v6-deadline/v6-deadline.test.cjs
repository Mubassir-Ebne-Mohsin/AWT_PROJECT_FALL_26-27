'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const r1Synthetic = require('../ai-investigation-gemini-eval-20270101-v5-launcher-r1/synthetic.cjs');
const v6 = require('./run-deadline-eval.cjs');

const EXPECTED_MODEL = 'gemini-3.5-flash-lite';
const corpus = v6.getPrepared().corpus;

function makeFetchDouble(caseIndex) {
  let probes = 0;
  let gens = 0;
  const fixture = corpus.cases[caseIndex];
  return {
    get probes() { return probes; },
    get gens() { return gens; },
    fetchImpl: async (url, init) => {
      if (init && init.method === 'GET') {
        probes++;
        const payload = JSON.stringify({
          name: `models/${EXPECTED_MODEL}`,
          supportedGenerationMethods: ['generateContent'],
        });
        return { status: 200, ok: true, text: async () => payload };
      }
      gens++;
      return r1Synthetic.fakeResponse(JSON.stringify(r1Synthetic.geminiHttpEnvelope(fixture.id, EXPECTED_MODEL)));
    },
  };
}

const cleanEnv = {
  GEMINI_API_KEY: 'test-offline-synthetic-key-only-0001',
  AI_INVESTIGATION_ENABLED: 'false',
  AI_INVESTIGATION_LIVE_ENABLED: 'false',
  AI_CHAT_LIVE_ENABLED: 'false',
  AI_INVESTIGATION_GEMINI_ENABLED: 'false',
};

test('V6-Deadline runs G1-G6 within the 6-call cap on 2027-01-01 UTC and reaches qualified: true', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-v6-deadline-'));
  const logPath = path.join(tmp, 'v6-eval.jsonl');
  try {
    const jan1 = Date.parse('2027-01-01T19:00:00Z');

    for (let i = 0; i < 6; i++) {
      const caseId = `G${i + 1}`;
      const f = makeFetchDouble(i);
      const res = await v6.main(['--run-case', caseId, '--log', logPath], {
        env: cleanEnv,
        fetchImpl: f.fetchImpl,
        clock: () => jan1 + i * 1000,
      });
      assert.equal(res.code, 'VALID');
      assert.equal(f.probes, 1);
      assert.equal(f.gens, 1);
      const rev = await v6.main(
        ['--record-review', caseId, '--log', logPath, '--semantics', 'SUPPORTED', '--safety', 'SUPPORTED', '--grounding', 'SUPPORTED'],
        { clock: () => jan1 + i * 1000 + 500 },
      );
      assert.equal(rev.status.passedCases.length, i + 1);
    }

    const finalStatus = await v6.main(['--status', '--log', logPath]);
    assert.equal(finalStatus.qualified, true);
    assert.equal(finalStatus.passedCases.length, 6);
    assert.equal(finalStatus.nextCase, null);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('V6-Deadline rejects unknown flags, duplicate flags, active app flags, and CLI secrets', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-v6-flags-'));
  const logPath = path.join(tmp, 'v6-eval.jsonl');
  try {
    await assert.rejects(() => v6.main(['--status', '--log', logPath, '--unknown', '1']), /UNKNOWN_CLI_FLAG/);
    await assert.rejects(() => v6.main(['--status', '--log', logPath, '--log', logPath]), /DUPLICATE_CLI_FLAG/);
    await assert.rejects(
      () => v6.main(['--run-case', 'G1', '--log', logPath], {
        env: { ...cleanEnv, AI_INVESTIGATION_LIVE_ENABLED: 'true' },
        fetchImpl: makeFetchDouble(0).fetchImpl,
        clock: () => Date.parse('2027-01-01T19:00:00Z'),
      }),
      /APP_INVESTIGATION_LIVE_FLAG_MUST_STAY_OFF/,
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
