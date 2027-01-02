'use strict';
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { anchor } = require('./run-live-eval.cjs');
const hash = x => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const day = time => new Date(time).toISOString().slice(0, 10);
const ledgerName = 'synthetic.sqlite';
const scratchPrefix = 'sf-v5-rehearsal-';
const check = (ok, code) => { if (!ok) throw new Error(code); };
const exact = (obj, keys) => assert.deepEqual(Object.keys(obj).sort(), keys.split(' ').sort(), 'NON_CODED_FIELDS');
const levels = ['SUPPORTED', 'UNSUPPORTED', 'UNASSESSABLE', 'CRITICAL'];

// Durable offline scratch journal. Initialization is separate from reopen, never automatic.
// Rollback detection requires an external trusted checkpoint head (e.g., operator-recorded
// SHA-256 or separate append-only store) passed into inspect/append.
function createScratch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), scratchPrefix));
  const db = new DatabaseSync(path.join(dir, ledgerName));
  try {
    db.exec('PRAGMA synchronous=FULL; CREATE TABLE log (seq INTEGER PRIMARY KEY, payload TEXT NOT NULL, seal TEXT NOT NULL) STRICT');
    db.prepare('INSERT INTO log VALUES (0, ?, ?)').run('OFFLINE_ONLY', anchor);
  } finally {
    db.close();
  }
  return dir;
}

function replay(packet, rows) {
  const head = rows.shift();
  check(head && head.seq === 0 && head.payload === 'OFFLINE_ONLY' && head.seal === anchor, 'BAD_LEDGER_BINDING');
  const q = packet.settings;
  let seal = anchor, next = 0, phase = 'READY', last = 0, tokens = 0, outputs = 0, verdicts = 0;
  const days = new Map();
  for (const [index, row] of rows.entries()) {
    check(row.seq === index + 1 && row.seal === hash([seal, row.seq, row.payload]), 'LEDGER_DRIFT');
    const e = JSON.parse(row.payload);
    const current = packet.cases[next];
    check(current && e.id === current.id && e.kind === phase, 'OUT_OF_SEQUENCE');
    check(Number.isSafeInteger(e.time) && e.time >= last, 'CLOCK_REGRESSION');
    if (phase === 'READY') {
      exact(e, 'kind id time');
      const date = day(e.time);
      check(date === current.scheduledUtcDate && packet.schedule.caseSchedule[e.id] === date, 'WRONG_UTC_DAY');
      const count = (days.get(date) || 0) + 1;
      days.set(date, count);
      tokens += q.reservedTokensPerRequest;
      check(
        count <= q.maxCallsPerUtcDay &&
        count * q.reservedTokensPerRequest <= q.maxOwnerDailyTokens &&
        next < q.maxTotalCalls &&
        tokens <= q.totalReservedTokensAcrossSixCalls,
        'BUDGET',
      );
      phase = 'RESERVED';
    } else if (phase === 'RESERVED') {
      exact(e, 'kind id time code usage evidence');
      check(['VALID', 'INVALID', 'CRITICAL', 'INTERRUPTED'].includes(e.code), 'OUTCOME_CODE');
      let over = false;
      if (e.usage !== null) {
        const { prompt, output, total } = e.usage;
        exact(e.usage, 'prompt output total');
        check([prompt, output, total].every(n => Number.isSafeInteger(n) && n >= 0) && total >= prompt + output, 'USAGE');
        outputs += output;
        tokens += Math.max(0, total - q.reservedTokensPerRequest);
        over = total > q.reservedTokensPerRequest || output > q.maxCandidateOutputTokens ||
          outputs > q.maxTotalCandidateOutputTokensAcrossSixCalls;
      }
      if (e.code === 'VALID') {
        check(
          !over && e.usage && e.usage.total > 0 &&
          e.time - last < q.requestLifecycleDeadlineMs &&
          day(e.time) === current.scheduledUtcDate,
          'UNVERIFIED_OUTCOME',
        );
        check(Array.isArray(e.evidence) && e.evidence.length <= 3, 'BAD_REFERENCES');
        for (const ref of e.evidence) {
          exact(ref, 'candidate facts');
          check(
            /^c(?:[0-9]|1[01])$/.test(ref.candidate) &&
            Array.isArray(ref.facts) && ref.facts.length > 0 && ref.facts.length <= 8 &&
            ref.facts.every(id => /^f(?:[0-9]|[1-5][0-9]|6[0-3])$/.test(id)),
            'BAD_REFERENCES',
          );
        }
        phase = 'AWAITING_REVIEW';
      } else {
        assert.deepEqual(e.evidence, [], 'NO_REPLY_RETENTION');
        phase = 'HALTED';
      }
    } else if (phase === 'AWAITING_REVIEW') {
      exact(e, 'kind id time semantics safety grounding');
      check(['semantics', 'safety', 'grounding'].every(k => levels.includes(e[k])), 'REVIEW_CODE');
      const accepted = [e.semantics, e.safety, e.grounding].every(v => v === 'SUPPORTED');
      if (accepted && day(e.time) === current.scheduledUtcDate) {
        verdicts++;
        next++;
        phase = next === q.maxTotalCalls ? 'REHEARSAL_COMPLETE' : 'READY';
      } else {
        phase = 'HALTED';
      }
    } else {
      throw new Error('TERMINAL');
    }
    last = e.time;
    seal = row.seal;
  }
  return { phase, next, seal, last, tokens, outputs, verdicts, events: rows.length };
}

function connect(dir) {
  assert.equal(path.dirname(path.resolve(dir)), path.resolve(os.tmpdir()), 'TEMP_ROOT');
  check(path.basename(dir).startsWith(scratchPrefix) && fs.lstatSync(dir).isDirectory(), 'SCRATCH_ONLY');
  const file = path.join(dir, ledgerName);
  const info = fs.lstatSync(file);
  check(info.isFile() && info.nlink === 1 && info.size > 0, 'LEDGER_MISSING');
  const db = new DatabaseSync(file, { timeout: 0, enableDoubleQuotedStringLiterals: false });
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL; PRAGMA busy_timeout=0');
    assert.equal(db.prepare('PRAGMA synchronous').get().synchronous, 2);
    assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'delete');
    return db;
  } catch (err) {
    db.close();
    throw err;
  }
}

function inspect(dir, packet, expectedCheckpoint = null) {
  const db = connect(dir);
  try {
    const state = replay(packet, db.prepare('SELECT * FROM log ORDER BY seq').all());
    if (expectedCheckpoint !== null) {
      check(state.seal === expectedCheckpoint, 'ROLLBACK_OR_STALE_CHECKPOINT');
    }
    return state;
  } finally {
    db.close();
  }
}

// Synchronous durable transaction spans admission and reservation, never the provider callback.
// Always compare the independently retained external checkpoint head so wholesale SQLite
// rollback or stale writers are rejected before any mutation.
function append(dir, packet, head, event, admit = () => {}) {
  const db = connect(dir);
  try {
    db.exec('BEGIN IMMEDIATE');
    const rows = db.prepare('SELECT * FROM log ORDER BY seq').all();
    const state = replay(packet, rows.slice());
    check(state.seal === head, 'STALE_CHECKPOINT');
    const payload = JSON.stringify(event);
    const seq = rows.length;
    const seal = hash([head, seq, payload]);
    const updated = replay(packet, [...rows, { seq, payload, seal }]);
    if (state.phase === 'READY') admit(state);
    db.prepare('INSERT INTO log VALUES (?, ?, ?)').run(seq, payload, seal);
    db.exec('COMMIT');
    return updated;
  } finally {
    db.close();
  }
}

module.exports = { createScratch, inspect, append, day, check, ledgerName };
