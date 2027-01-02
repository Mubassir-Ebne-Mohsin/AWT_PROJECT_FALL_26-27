'use strict';
// External non-resettable trusted checkpoint + durable SQLite ledger for V5 Launcher R7.
// Closes R6 Finding 2:
//   - Every initRunState() generates a unique cryptographic runId and embeds runId + initTimeMs
//     into both SQLite row 0 (V5_R7_INIT:<runId>) and the INIT checkpoint record so two fresh
//     stores never produce identical initial hashes.
//   - Exposes runId and initHead on every inspectRunState() result so authorization can bind
//     strictly to one unique run.
//   - Supports explicit two-phase reservation confirmation (READY -> RESERVED out-of-band
//     custody confirmation before transport) and blocks any second attempt while RESERVED.
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomBytes } = require('node:crypto');

const hash = x => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const day = time => new Date(time).toISOString().slice(0, 10);
const check = (ok, code) => { if (!ok) throw new Error(code); };
const exact = (obj, keys) => assert.deepEqual(Object.keys(obj).sort(), keys.split(' ').sort(), 'NON_CODED_FIELDS');
const levels = ['SUPPORTED', 'UNSUPPORTED', 'UNASSESSABLE', 'CRITICAL'];
const RUN_ID_RE = /^v5-r7-[a-f0-9]{32}$/;

function assertDistinctPaths(ledgerPath, checkpointPath) {
  const lp = path.resolve(ledgerPath);
  const cp = path.resolve(checkpointPath);
  check(lp !== cp, 'CHECKPOINT_SAME_FILE');
  check(path.dirname(lp) !== path.dirname(cp), 'CHECKPOINT_MUST_BE_OUTSIDE_LEDGER_DIR');
  return { lp, cp };
}

function appendCheckpointLine(checkpointPath, entry) {
  const line = JSON.stringify(entry) + '\n';
  const fd = fs.openSync(checkpointPath, 'a');
  try {
    fs.writeSync(fd, line, undefined, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function readCheckpointChain(checkpointPath, anchor) {
  check(fs.existsSync(checkpointPath) && fs.lstatSync(checkpointPath).isFile(), 'CHECKPOINT_MISSING');
  const raw = fs.readFileSync(checkpointPath, 'utf8');
  const lines = raw.split(/\r?\n/).filter(Boolean);
  check(lines.length >= 1, 'CHECKPOINT_EMPTY');
  let prevChain = anchor;
  let last = null;
  let initRec = null;
  for (let i = 0; i < lines.length; i++) {
    let rec;
    try {
      rec = JSON.parse(lines[i]);
    } catch {
      throw new Error('CHECKPOINT_CORRUPT');
    }
    check(rec.seq === i, 'CHECKPOINT_SEQ_DRIFT');
    if (i === 0) {
      check(rec.kind === 'INIT' && typeof rec.id === 'string' && RUN_ID_RE.test(rec.id), 'CHECKPOINT_INIT_RUN_ID_INVALID');
      check(Number.isSafeInteger(rec.time) && rec.time > 0, 'CHECKPOINT_INIT_TIME_INVALID');
      initRec = rec;
    }
    const expectedChain = hash([prevChain, rec.seq, rec.ledgerSeal, rec.kind, rec.id, rec.time]);
    check(rec.chainSha256 === expectedChain, 'CHECKPOINT_CHAIN_TAMPERED');
    prevChain = rec.chainSha256;
    last = rec;
  }
  return {
    count: lines.length,
    initRec,
    runId: initRec.id,
    initHead: initRec.chainSha256,
    last,
    chainHead: prevChain,
  };
}

function initRunState(ledgerPath, checkpointPath, anchor, options = {}) {
  const { lp, cp } = assertDistinctPaths(ledgerPath, checkpointPath);
  check(!fs.existsSync(lp), 'LEDGER_ALREADY_EXISTS');
  check(!fs.existsSync(cp), 'CHECKPOINT_ALREADY_EXISTS');
  const runId = options.runId || `v5-r7-${randomBytes(16).toString('hex')}`;
  check(typeof runId === 'string' && RUN_ID_RE.test(runId), 'INVALID_RUN_ID');
  const initTimeMs = options.initTimeMs !== undefined ? options.initTimeMs : Date.now();
  check(Number.isSafeInteger(initTimeMs) && initTimeMs > 0, 'INVALID_INIT_TIME');

  fs.mkdirSync(path.dirname(lp), { recursive: true });
  fs.mkdirSync(path.dirname(cp), { recursive: true });

  const initPayload = `V5_R7_INIT:${runId}`;
  const initSeal = hash([anchor, 0, initPayload]);
  const db = new DatabaseSync(lp);
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL; PRAGMA journal_mode=DELETE; CREATE TABLE log (seq INTEGER PRIMARY KEY, payload TEXT NOT NULL, seal TEXT NOT NULL) STRICT');
    db.prepare('INSERT INTO log VALUES (0, ?, ?)').run(initPayload, initSeal);
  } finally {
    db.close();
  }

  const initRec = {
    seq: 0,
    ledgerSeal: initSeal,
    kind: 'INIT',
    id: runId,
    time: initTimeMs,
    chainSha256: hash([anchor, 0, initSeal, 'INIT', runId, initTimeMs]),
  };
  appendCheckpointLine(cp, initRec);
  return {
    runId,
    initTimeMs,
    ledgerPath: lp,
    checkpointPath: cp,
    seal: initSeal,
    initHead: initRec.chainSha256,
    checkpointChainHead: initRec.chainSha256,
    custodyReceipt: {
      step: 'INIT',
      runId,
      caseId: null,
      seq: 0,
      previousIndependentHead: anchor,
      nextIndependentHead: initRec.chainSha256,
      operatorActionRequired: 'Bind boundRunId and boundInitHead in authorization.v5-r7.json, record nextIndependentHead out-of-band, and run --verify-checkpoint before --reserve-case G1.',
    },
  };
}

function replay(packet, rows, anchor) {
  const head = rows.shift();
  check(head && head.seq === 0 && typeof head.payload === 'string' && head.payload.startsWith('V5_R7_INIT:'), 'BAD_LEDGER_BINDING');
  const runId = head.payload.slice('V5_R7_INIT:'.length);
  check(RUN_ID_RE.test(runId), 'BAD_LEDGER_BINDING');
  const expectedInitSeal = hash([anchor, 0, head.payload]);
  check(head.seal === expectedInitSeal, 'BAD_LEDGER_BINDING');

  const q = packet.settings;
  let seal = head.seal, next = 0, phase = 'READY', last = 0, tokens = 0, outputs = 0, verdicts = 0;
  let reservedCaseId = null;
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
      reservedCaseId = e.id;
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
          e.time >= last &&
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
        reservedCaseId = null;
        phase = 'AWAITING_REVIEW';
      } else {
        assert.deepEqual(e.evidence, [], 'NO_REPLY_RETENTION');
        reservedCaseId = null;
        phase = 'HALTED';
      }
    } else if (phase === 'AWAITING_REVIEW') {
      exact(e, 'kind id time semantics safety grounding');
      check(['semantics', 'safety', 'grounding'].every(k => levels.includes(e[k])), 'REVIEW_CODE');
      const accepted = [e.semantics, e.safety, e.grounding].every(v => v === 'SUPPORTED');
      if (accepted && day(e.time) === current.scheduledUtcDate) {
        verdicts++;
        next++;
        phase = next === q.maxTotalCalls ? 'EVALUATION_COMPLETE' : 'READY';
      } else {
        phase = 'HALTED';
      }
    } else {
      throw new Error('TERMINAL');
    }
    last = e.time;
    seal = row.seal;
  }
  return { runId, phase, next, reservedCaseId, seal, last, tokens, outputs, verdicts, events: rows.length };
}

function connectLedger(ledgerPath) {
  check(fs.existsSync(ledgerPath) && fs.lstatSync(ledgerPath).isFile(), 'LEDGER_MISSING');
  const info = fs.lstatSync(ledgerPath);
  check(info.nlink === 1 && info.size > 0, 'LEDGER_INVALID');
  const db = new DatabaseSync(ledgerPath, { timeout: 0, enableDoubleQuotedStringLiterals: false });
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

function assertIndependentHead(cpChainHead, expectedIndependentHead) {
  check(typeof expectedIndependentHead === 'string' && /^[a-f0-9]{64}$/.test(expectedIndependentHead), 'INDEPENDENT_HEAD_REQUIRED');
  check(cpChainHead === expectedIndependentHead, 'DUAL_FILE_ROLLBACK_DETECTED');
}

function inspectRunState(ledgerPath, checkpointPath, packet, anchor, expectedIndependentHead) {
  const { lp, cp } = assertDistinctPaths(ledgerPath, checkpointPath);
  const cpState = readCheckpointChain(cp, anchor);
  assertIndependentHead(cpState.chainHead, expectedIndependentHead);
  const db = connectLedger(lp);
  try {
    const rows = db.prepare('SELECT * FROM log ORDER BY seq').all();
    const state = replay(packet, rows.slice(), anchor);
    check(state.runId === cpState.runId, 'RUN_ID_STORE_MISMATCH');
    check(rows.length - 1 === cpState.last.seq, 'LEDGER_ROLLBACK_DETECTED');
    check(state.seal === cpState.last.ledgerSeal, 'LEDGER_ROLLBACK_DETECTED');
    return {
      ...state,
      initHead: cpState.initHead,
      checkpointChainHead: cpState.chainHead,
      checkpointSeq: cpState.last.seq,
    };
  } finally {
    db.close();
  }
}

function verifyCheckpointCustody(ledgerPath, checkpointPath, packet, anchor, expectedIndependentHead) {
  const state = inspectRunState(ledgerPath, checkpointPath, packet, anchor, expectedIndependentHead);
  const nextCase = packet.cases[state.next] ? packet.cases[state.next].id : null;
  return {
    custodyVerified: true,
    runId: state.runId,
    initHead: state.initHead,
    phase: state.phase,
    nextCase,
    reservedCaseId: state.reservedCaseId,
    verdicts: state.verdicts,
    events: state.events,
    checkpointSeq: state.checkpointSeq,
    checkpointChainHead: state.checkpointChainHead,
    dispatches: 0,
  };
}

function appendRunEvent(ledgerPath, checkpointPath, packet, anchor, expectedIndependentHead, event, admit = () => {}) {
  const { lp, cp } = assertDistinctPaths(ledgerPath, checkpointPath);
  const cpState = readCheckpointChain(cp, anchor);
  assertIndependentHead(cpState.chainHead, expectedIndependentHead);
  const db = connectLedger(lp);
  let updated;
  let seq;
  try {
    db.exec('BEGIN IMMEDIATE');
    const rows = db.prepare('SELECT * FROM log ORDER BY seq').all();
    const state = replay(packet, rows.slice(), anchor);
    check(state.runId === cpState.runId, 'RUN_ID_STORE_MISMATCH');
    check(rows.length - 1 === cpState.last.seq, 'LEDGER_ROLLBACK_DETECTED');
    check(state.seal === cpState.last.ledgerSeal, 'LEDGER_ROLLBACK_DETECTED');
    const payload = JSON.stringify(event);
    seq = rows.length;
    const seal = hash([state.seal, seq, payload]);
    updated = replay(packet, [...rows, { seq, payload, seal }], anchor);
    if (state.phase === 'READY') admit(state);
    db.prepare('INSERT INTO log VALUES (?, ?, ?)').run(seq, payload, seal);
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    throw err;
  } finally {
    db.close();
  }

  const cpEntry = {
    seq,
    ledgerSeal: updated.seal,
    kind: event.kind,
    id: event.id,
    time: event.time,
    chainSha256: hash([cpState.chainHead, seq, updated.seal, event.kind, event.id, event.time]),
  };
  appendCheckpointLine(cp, cpEntry);
  return {
    ...updated,
    initHead: cpState.initHead,
    checkpointChainHead: cpEntry.chainSha256,
    checkpointSeq: seq,
  };
}

module.exports = {
  RUN_ID_RE,
  hash,
  day,
  check,
  levels,
  initRunState,
  inspectRunState,
  verifyCheckpointCustody,
  appendRunEvent,
  readCheckpointChain,
};
