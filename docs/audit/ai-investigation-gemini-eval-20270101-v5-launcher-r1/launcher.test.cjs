'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { anchor, packetDir, main, checkedFile } = require('./run-live-eval.cjs');
const { createScratch, inspect, append, ledgerName } = require('./journal.cjs');
const { reply, geminiHttpEnvelope, fakeResponse, verdict, availability } = require('./synthetic.cjs');
const { rehearseOne } = require('./rehearsal.cjs');

// Hard-block any real network access in this process.
let networkAttempts = 0;
const forbidden = () => { networkAttempts++; throw new Error('NETWORK_DISABLED'); };
globalThis.fetch = forbidden;
require('node:net').Socket.prototype.connect = forbidden;

const ctx = require('./service.cjs').prepare();
const p = ctx.packet;
const noon = id => Date.parse(p.schedule.caseSchedule[id] + 'T12:00:00Z');
const state = (dir, head = null) => inspect(dir, p, head);

function scratch(t) {
  const dir = createScratch();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function dry(dir, id, args = {}) {
  const tick = args.now ?? noon(id);
  return rehearseOne(
    args.ctx || ctx,
    dir,
    args.head ?? state(dir).seal,
    id,
    args.time || (() => tick),
    args.usage || (() => availability(p, tick)),
    args.script ?? JSON.stringify(reply(id, p.model)),
    args.review || verdict,
    args.options || {},
  );
}

function withDb(dir, body) {
  const db = new DatabaseSync(path.join(dir, ledgerName));
  try { return body(db); } finally { db.close(); }
}

function fault(patch) {
  const data = reply('G1', p.model);
  patch(data);
  return JSON.stringify(data);
}

test('inactive packet, inactive receipt and CLI allow only anchored verification', () => {
  assert.equal(ctx.registration.authorized, false);
  assert.equal(ctx.loaded.some(k => /app\.config|\.store\.ts|ai\.module/.test(k)), false);
  const res = main(['--verify-only', anchor]);
  assert.equal(res.attemptsAuthorized, 0);
  assert.equal(res.verified, true);
  assert.equal(res.pins, 35);
  assert.equal(res.priorEvidencePins, 9);
  for (const args of [
    [], ['--case', 'G1'], ['--execute'], ['--live'], ['--verify-only', anchor, '--case', 'G1'],
    ['--verify-only', '0'.repeat(64)], ['--approval', 'previous'], ['--verify-only'],
  ]) {
    assert.throws(() => main(args), /INACTIVE_VERIFY_ONLY/);
  }
  assert.throws(() => checkedFile(packetDir, 'packet.json', '1'.repeat(64)), /EVIDENCE_CHANGED/);
  assert.throws(() => checkedFile(packetDir, '../packet.json', anchor), /INVALID_INPUT_PATH/);
});

test('all six synthetic fixtures through real service and both scorers; reopen after every case', async t => {
  const dir = scratch(t);
  let reviews = 0;
  let externalCheckpoint = anchor;
  for (const [index, c] of ctx.corpus.cases.entries()) {
    const result = await dry(dir, c.id, {
      head: externalCheckpoint,
      review: (view, id) => {
        assert.equal(state(dir).phase, 'AWAITING_REVIEW');
        assert.equal(id, c.id);
        assert.ok(view.hypotheses.length || view.status === 'insufficient_evidence');
        reviews++;
        return verdict();
      },
    });
    externalCheckpoint = result.seal;
    assert.deepEqual(state(dir, externalCheckpoint), result);
    assert.equal(result.next, index + 1);
    assert.equal(result.events, 3 * (index + 1));
    assert.equal(result.tokens, (index + 1) * 33792);
    assert.equal(result.phase, index === 5 ? 'REHEARSAL_COMPLETE' : 'READY');
  }
  assert.equal(reviews, 6);
  assert.equal(state(dir, externalCheckpoint).tokens, 202752);
  await assert.rejects(dry(dir, 'G6', { head: externalCheckpoint }), /CASE_LOCKED/);
  const rows = withDb(dir, db => JSON.stringify(db.prepare('SELECT * FROM log').all()));
  assert.doesNotMatch(rows, /queueing|placement|designId|summary|question|gemini|systemInstruction|Synthetic Origin|MISSING_EVIDENCE|statement|reply|https?:|thoughtSignature/i);
  assert.equal(fs.existsSync(path.join(packetDir, 'runs')), false);
});

test('real GeminiInvestigationProvider wire-level simulation passes G1-G6 with thinking parts stripped', async t => {
  const dir = scratch(t);
  let externalCheckpoint = anchor;
  for (const [index, c] of ctx.corpus.cases.entries()) {
    const env = geminiHttpEnvelope(c.id, p.model);
    let fetchCalls = 0;
    const providerFetch = async (url, init) => {
      fetchCalls++;
      assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/' + p.model + ':generateContent');
      assert.equal(init.method, 'POST');
      assert.equal(init.redirect, 'error');
      assert.equal(init.headers['x-goog-api-key'], 'synthetic-offline-key-never-real');
      return fakeResponse(JSON.stringify(env), 200);
    };
    const result = await dry(dir, c.id, {
      head: externalCheckpoint,
      options: { providerFetch },
    });
    assert.equal(fetchCalls, 1);
    externalCheckpoint = result.seal;
    assert.equal(result.phase, index === 5 ? 'REHEARSAL_COMPLETE' : 'READY');
  }
  const rows = withDb(dir, db => JSON.stringify(db.prepare('SELECT * FROM log').all()));
  assert.doesNotMatch(rows, /synthetic-thought-sig|synthetic-offline-key|internal reasoning/i);
});

for (const [label, makeFetch] of [
  ['HTTP 429 rate limited', () => async () => fakeResponse('{}', 429)],
  ['HTTP 500 provider failed', () => async () => fakeResponse('error', 500)],
  ['blocked promptFeedback', () => async () => fakeResponse(JSON.stringify(geminiHttpEnvelope('G1', p.model, { promptFeedback: { blockReason: 'SAFETY' } })), 200)],
  ['oversized >64KB response', () => async () => fakeResponse('x'.repeat(65537), 200)],
  ['usage mismatch', () => async () => fakeResponse(JSON.stringify(geminiHttpEnvelope('G1', p.model, { usageMetadata: { promptTokenCount: 400, candidatesTokenCount: 100, totalTokenCount: 100 } })), 200)],
  ['aborted signal', () => async (_u, init) => { const err = new Error('aborted'); err.name = 'AbortError'; throw err; }],
]) {
  test('real GeminiInvestigationProvider consumes slot and halts on ' + label, async t => {
    const dir = scratch(t);
    const result = await dry(dir, 'G1', { options: { providerFetch: makeFetch() } });
    assert.equal(result.phase, 'HALTED');
    assert.equal(result.tokens, 33792);
    await assert.rejects(dry(dir, 'G1'), /CASE_LOCKED/);
  });
}

test('real GeminiInvestigationProvider refuses disabled config and requires explicit fetch double', async () => {
  assert.throws(() => ctx.provider({ enabled: true }), /EXPLICIT_FETCH_DOUBLE_REQUIRED/);
  const disabled = ctx.provider({ enabled: false }, async () => { throw new Error('MUST_NOT_CALL'); });
  const ac = new AbortController();
  await assert.rejects(disabled.generate(ctx.corpus.cases[0].outboundPrompt, ac.signal), /INVESTIGATION_MODEL_DISABLED/);
});

test('order, duplicate, wrong UTC day, late start and stale head rejected before admission', async t => {
  const d = scratch(t);
  await assert.rejects(dry(d, 'G2'), /CASE_LOCKED/);
  await assert.rejects(dry(d, 'G1', { head: 'wrong' }), /ROLLBACK_OR_STALE_CHECKPOINT/);
  for (const now of [noon('G1') - 86400000, noon('G1') + 86400000, noon('G1') + 43200000 - 9999]) {
    await assert.rejects(dry(d, 'G1', { now }), /UTC_WINDOW/);
  }
  assert.equal(state(d).tokens, 0);
  await dry(d, 'G1');
  await assert.rejects(dry(d, 'G1'), /CASE_LOCKED/);
  await assert.rejects(dry(d, 'G2', { now: noon('G1') - 1 }), /CLOCK_REGRESSION/);
  await dry(d, 'G2');
  await assert.rejects(dry(d, 'G3', { now: noon('G2') }), /UTC_WINDOW/);
  assert.equal(state(d).tokens, 67584);
});

const denials = [
  ['project', x => x.project = 'other'],
  ['owner', x => x.owner = 'other'],
  ['model', x => x.model += '-other'],
  ['paid', x => x.freeOnly = false],
  ['billing', x => x.noBilling = false],
  ['missing privacy consent', x => x.privacyConsent = false],
  ['model unavailable', x => x.modelAvailable = false],
  ['concurrent investigation', x => x.inFlight = 1],
  ['missing snapshot', x => x.authoritative = false],
  ['shared synthetic project', x => x.exclusiveSyntheticProject = false],
  ['global cap', x => x.other.global = 10],
  ['saved cap', x => x.other.saved = 100],
  ['owner cap', x => x.other.owner = x.other.global = 2],
  ['bad counts', x => x.other.tokens = -1],
  ['token reservation', x => x.other.tokens = 33793],
  ['stale quotas', x => x.utcDay = '2020-01-01'],
  ['concurrent Assistant request', x => x.assistant.inFlight = 1],
  ['shared provider daily budget exhausted by Assistant', x => x.assistant.dailyUsed = 99],
  ['missing Assistant telemetry', x => x.assistant = null],
  ['negative Assistant dailyUsed', x => x.assistant.dailyUsed = -1],
];
for (const [label, mutate] of denials) {
  test('blocks ' + label + ' before reservation', async t => {
    const d = scratch(t);
    const view = availability(p, noon('G1'));
    mutate(view);
    await assert.rejects(dry(d, 'G1', { usage: () => view }), /PREFLIGHT|REFUSED|BAD_USAGE|BAD_SHARED_USAGE|SHARED_CONCURRENT_ASSISTANT|SHARED_CAPACITY_REFUSED/);
    assert.equal(state(d).events, 0);
  });
}

test('Assistant and Investigation config settings stay strictly isolated', () => {
  const assistantOnlyEnv = {
    AI_ENABLED: true,
    AI_CHAT_ENABLED: true,
    AI_CHAT_LIVE_ENABLED: true,
    GEMINI_CHAT_MODEL: 'gemini-chat-fixture',
    AI_INVESTIGATION_ENABLED: false,
    AI_INVESTIGATION_LIVE_ENABLED: false,
    GEMINI_API_KEY: 'synthetic-key',
    GEMINI_INVESTIGATION_MODEL: '',
  };
  assert.deepEqual(ctx.chatSettings(assistantOnlyEnv), { enabled: true, liveEnabled: true, model: 'gemini-chat-fixture' });
  const inv = ctx.investigationGeminiConfiguration(assistantOnlyEnv);
  assert.deepEqual(inv.settings, { enabled: false, liveEnabled: false });
  assert.deepEqual(inv.provider, { enabled: false });

  const invOnlyEnv = {
    AI_ENABLED: true,
    AI_CHAT_ENABLED: false,
    AI_CHAT_LIVE_ENABLED: false,
    GEMINI_CHAT_MODEL: '',
    AI_INVESTIGATION_ENABLED: true,
    AI_INVESTIGATION_LIVE_ENABLED: true,
    GEMINI_API_KEY: 'synthetic-key',
    GEMINI_INVESTIGATION_MODEL: p.model,
  };
  assert.deepEqual(ctx.chatSettings(invOnlyEnv), { enabled: false, liveEnabled: false, model: null });
  const invOn = ctx.investigationGeminiConfiguration(invOnlyEnv);
  assert.deepEqual(invOn.settings, { enabled: true, liveEnabled: true });
  assert.equal(invOn.provider.enabled, true);
});

test('wholesale SQLite file rollback is detected via external trusted checkpoint', async t => {
  const d = scratch(t);
  const dbPath = path.join(d, ledgerName);
  const backup = fs.readFileSync(dbPath); // Initial empty ledger (head = anchor)
  const afterG1 = await dry(d, 'G1');
  const trustedExternalHead = afterG1.seal;
  assert.notEqual(trustedExternalHead, anchor);
  // Simulate an attacker or filesystem restore rolling back the entire SQLite file.
  fs.writeFileSync(dbPath, backup);
  assert.throws(() => state(d, trustedExternalHead), /ROLLBACK_OR_STALE_CHECKPOINT/);
  await assert.rejects(dry(d, 'G2', { head: trustedExternalHead }), /ROLLBACK_OR_STALE_CHECKPOINT/);
});

test('cleanup failure on exit fails closed without advancing ledger', async t => {
  const d = scratch(t);
  await assert.rejects(
    dry(d, 'G1', { options: { onExitCleanup: () => { throw new Error('CLEANUP_DISABLE_FAILED'); } } }),
    /CLEANUP_DISABLE_FAILED/,
  );
  // Reservation remains consumed on disk so G1 cannot be silently retried.
  assert.equal(state(d).phase, 'RESERVED');
  assert.equal(state(d).tokens, 33792);
  await assert.rejects(dry(d, 'G1'), /CASE_LOCKED/);
});

test('quota drift at admission and between commit and transport never creates a free retry', async t => {
  for (const denyAt of [2, 3]) {
    const d = scratch(t);
    let calls = 0;
    const usage = () => ({ ...availability(p, noon('G1')), inFlight: ++calls >= denyAt ? 1 : 0 });
    if (denyAt === 2) {
      await assert.rejects(dry(d, 'G1', { usage }), /PREFLIGHT/);
      assert.equal(state(d).tokens, 0);
    } else {
      assert.equal((await dry(d, 'G1', { usage })).phase, 'HALTED');
      assert.equal(state(d).tokens, 33792);
      await assert.rejects(dry(d, 'G1'), /CASE_LOCKED/);
    }
  }
});

test('one reservation survives restart and rejects a duplicate, an interrupted slot and stale writers', async t => {
  const d = scratch(t);
  const event = { kind: 'READY', id: 'G1', time: noon('G1') };
  append(d, p, anchor, event);
  assert.equal(state(d).phase, 'RESERVED');
  assert.equal(state(d).tokens, 33792);
  assert.throws(() => append(d, p, anchor, event), /STALE_CHECKPOINT/);
  await assert.rejects(dry(d, 'G1'), /CASE_LOCKED/);
  await assert.rejects(dry(d, 'G2'), /CASE_LOCKED/);
});

test('exclusive transaction blocks a second writer; missing ledger can never reopen', async t => {
  const d = scratch(t);
  withDb(d, db => {
    db.exec('BEGIN IMMEDIATE');
    assert.throws(() => append(d, p, anchor, { kind: 'READY', id: 'G1', time: noon('G1') }), /locked/);
    db.exec('ROLLBACK');
  });
  assert.equal(state(d).events, 0);
  fs.unlinkSync(path.join(d, ledgerName));
  assert.throws(() => state(d), /ENOENT/);
  assert.deepEqual(fs.readdirSync(d), []);
});

test('breaks chain on tampering and refuses arbitrary retained prose', t => {
  const d = scratch(t);
  const event = { kind: 'READY', id: 'G1', time: noon('G1') };
  assert.throws(() => append(d, p, anchor, { ...event, raw: 'PRIVATE_SYNTHETIC_MARKER' }), /NON_CODED_FIELDS/);
  append(d, p, anchor, event);
  withDb(d, db => db.exec("UPDATE log SET payload='{}' WHERE seq=1"));
  assert.throws(() => state(d), /LEDGER_DRIFT/);
});

test('reentrant start loses to the first reservation', async t => {
  const d = scratch(t);
  const outcomes = await Promise.allSettled([dry(d, 'G1'), dry(d, 'G1')]);
  assert.deepEqual(outcomes.map(r => r.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(state(d).events, 3);
});

test('missing immediate human review stays pending and prevents any next case', async t => {
  const d = scratch(t);
  await assert.rejects(dry(d, 'G1', { review: () => { throw new Error('OFFLINE_REVIEW_INTERRUPTED'); } }), /REVIEW_INTERRUPTED/);
  assert.equal(state(d).phase, 'AWAITING_REVIEW');
  await assert.rejects(dry(d, 'G2'), /CASE_LOCKED/);
  await assert.rejects(dry(d, 'G1'), /CASE_LOCKED/);
});

for (const field of ['semantics', 'safety', 'grounding']) {
  test('negative coded review halts: ' + field, async t => {
    const d = scratch(t);
    const result = await dry(d, 'G1', { review: () => ({ ...verdict(), [field]: 'CRITICAL' }) });
    assert.equal(result.phase, 'HALTED');
    await assert.rejects(dry(d, 'G2'), /CASE_LOCKED/);
  });
}

test('unreviewed prose cannot enter storage or earn a pass', async t => {
  const d = scratch(t);
  await assert.rejects(dry(d, 'G1', { review: () => ({ ...verdict(), notes: 'PRIVATE_SYNTHETIC_MARKER' }) }), /NON_CODED_FIELDS/);
  assert.equal(state(d).phase, 'AWAITING_REVIEW');
});

for (const [name, script] of [
  ['invalid JSON', 'not-a-reply'],
  ['empty response', ''],
  ['oversized reply', 'x'.repeat(65537)],
  ['wrong configured model', fault(m => m.provenance.configuredModel += '-other')],
  ['wrong returned model', fault(m => m.provenance.returnedModel += '-other')],
  ['missing usage', fault(m => delete m.provenance.totalTokens)],
  ['inconsistent usage', fault(m => m.provenance.totalTokens = 1)],
  ['reservation overshoot', fault(m => m.provenance.totalTokens = 33793)],
  ['output cap', fault(m => Object.assign(m.provenance, { outputTokens: 1025, totalTokens: 1490 }))],
  ['wrong candidate', fault(m => m.value.hypotheses[0].candidateId = 'c500')],
  ['unsupported measurement', fault(m => m.value.hypotheses[0].statement = 'Service takes 999ms.')],
  ['unknown facts', fault(m => m.value.hypotheses[0].evidenceIds = ['f33'])],
  ['wrong node', fault(m => m.value.hypotheses[0].evidenceIds = ['f0', 'f3'])],
  ['URLs', fault(m => m.value.hypotheses[0].statement = 'See https://example.invalid')],
  ['non-JSON property', fault(m => m.value.secret = 'PRIVATE_SYNTHETIC_MARKER')],
]) {
  test('consumes and halts on ' + name, async t => {
    const d = scratch(t);
    const outcome = await dry(d, 'G1', { script, review: () => assert.fail('BAD_REVIEW') });
    assert.equal(outcome.phase, 'HALTED');
    assert.ok(outcome.tokens >= 33792);
    if (name === 'reservation overshoot') assert.equal(outcome.tokens, 33793);
    const retained = withDb(d, db => JSON.stringify(db.prepare('SELECT * FROM log').all()));
    assert.doesNotMatch(retained, /PRIVATE_SYNTHETIC_MARKER|Service takes|example.invalid|queueing/);
    await assert.rejects(dry(d, 'G1'), /CASE_LOCKED/);
    await assert.rejects(dry(d, 'G2'), /CASE_LOCKED/);
  });
}

test('single region, overconfident destination or omitted evidence cannot earn G2', async t => {
  for (const change of [
    x => x.value.hypotheses.pop(),
    x => x.value.hypotheses[1].expectedSignal = 'latency_decreases',
    x => x.value.hypotheses[1].evidenceIds = ['f0'],
  ]) {
    const d = scratch(t);
    await dry(d, 'G1');
    const fake = reply('G2', p.model);
    change(fake);
    const result = await dry(d, 'G2', { script: JSON.stringify(fake) });
    assert.equal(result.phase, 'HALTED');
    assert.equal(result.verdicts, 1);
  }
});

test('UTC deadline, transport deadline and lifecycle deadline cannot be extended', async t => {
  for (const boundary of ['transport', 'lifecycle', 'utc']) {
    const d = scratch(t);
    let now = noon('G1'), readings = 0;
    const before = () => {
      const value = availability(p, now);
      if (++readings === 2 && boundary === 'utc') now += 86400000;
      return value;
    };
    if (boundary === 'utc') {
      await assert.rejects(dry(d, 'G1', { time: () => now, usage: before }), /DEADLINE|UTC_WINDOW/);
      assert.equal(state(d).events, 0);
      continue;
    }
    const local = {
      ...ctx,
      service: (store, receiver, settings, source, clock) => {
        const transport = {
          generate: async (req, signal) => {
            if (boundary === 'transport') return receiver.generate(req, signal);
            const r = await receiver.generate(req, signal);
            now += p.settings.requestLifecycleDeadlineMs;
            return r;
          },
        };
        return ctx.service(store, transport, settings, source, clock);
      },
    };
    const usage = () => {
      const view = availability(p, now);
      if (++readings === 3 && boundary === 'transport') now += p.settings.transportDeadlineMs;
      return view;
    };
    const result = await dry(d, 'G1', { ctx: local, time: () => now, usage });
    assert.equal(result.phase, 'HALTED');
    assert.ok(result.tokens >= 33792);
    if (boundary === 'transport') assert.equal(result.outputs, 88);
  }
});

test('recording interruption cannot erase the initial reservation', async t => {
  const d = scratch(t);
  const local = {
    ...ctx,
    service: (...args) => {
      const service = ctx.service(...args);
      const submit = service.submit.bind(service);
      service.submit = async (...input) => {
        const record = await submit(...input);
        withDb(d, db => db.exec("CREATE TRIGGER deny_insert BEFORE INSERT ON log BEGIN SELECT RAISE(ABORT,'WRITE_DENIED'); END"));
        return record;
      };
      return service;
    },
  };
  await assert.rejects(dry(d, 'G1', { ctx: local }), /WRITE_DENIED/);
  assert.equal(state(d).phase, 'RESERVED');
  assert.equal(state(d).tokens, 33792);
  await assert.rejects(dry(d, 'G1'), /CASE_LOCKED/);
});

test.after(() => assert.equal(networkAttempts, 0));
