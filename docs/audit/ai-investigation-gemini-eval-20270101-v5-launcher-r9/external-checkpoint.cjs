'use strict';
// External non-resettable trusted checkpoint + durable SQLite ledger + independent durable
// consumption log + durable partial-write recovery journal + exclusive dispatch lock for V5 Launcher R9.
// Closes R8 Findings 1, 2, 3, and 4:
//   - Finding 1: Adds explicit INIT_UNBOUND -> READY transition (`REDIS_BOUND`) so `--bind-redis-run`
//     is a strict one-time initialization that refuses to re-bind any run with prior history.
//   - Finding 2: Cross-checks EVERY dispatched case and its exact dispatchHead between ledger,
//     checkpoint, and consumed log; binds both checkpointChainHead and consumedLogHead into a
//     single composite independent custody head (`computeCustodyHead`).
//   - Finding 3: Provides exclusive OS-level `wx` dispatch ownership lock (`acquireDispatchLock` /
//     `verifyDispatchLock` / `releaseDispatchLock` / `isDispatchLockActive`) blocking active
//     reconciliation and detecting lost ownership at the fetch boundary.
//   - Finding 4: Writes a durable fsynced recovery journal before SQLite COMMIT in `appendRunEvent`
//     so any post-commit checkpoint write failure preserves `lastTrustedCustodyHead` and can be
//     safely closed via the halt-only `recoverPartialWriteToHalted()` path (`RECOVERY_HALT`).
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
const RUN_ID_RE = /^v5-r9-[a-f0-9]{32}$/;

function computeCustodyHead(checkpointChainHead, consumedLogHead) {
  check(typeof checkpointChainHead === 'string' && /^[a-f0-9]{64}$/.test(checkpointChainHead), 'INVALID_CHECKPOINT_HEAD');
  check(typeof consumedLogHead === 'string' && /^[a-f0-9]{64}$/.test(consumedLogHead), 'INVALID_CONSUMED_LOG_HEAD');
  return hash(['V5_R9_CUSTODY_HEAD', checkpointChainHead, consumedLogHead]);
}

function getRecoveryJournalPath(checkpointPath) {
  return path.resolve(checkpointPath) + '.recovery-journal.json';
}

function getDispatchLockPath(ledgerPath) {
  return path.resolve(ledgerPath) + '.dispatch.lock';
}

function assertDistinctPaths(ledgerPath, checkpointPath, consumedLogPath) {
  check(typeof consumedLogPath === 'string' && consumedLogPath.trim().length > 0, 'CONSUMED_LOG_PATH_REQUIRED');
  const lp = path.resolve(ledgerPath);
  const cp = path.resolve(checkpointPath);
  const clp = path.resolve(consumedLogPath);
  check(lp !== cp, 'CHECKPOINT_SAME_FILE');
  check(path.dirname(lp) !== path.dirname(cp), 'CHECKPOINT_MUST_BE_OUTSIDE_LEDGER_DIR');
  check(clp !== lp && clp !== cp, 'CONSUMED_LOG_SAME_FILE');
  check(
    path.dirname(clp) !== path.dirname(lp) && path.dirname(clp) !== path.dirname(cp),
    'CONSUMED_LOG_MUST_BE_IN_DISTINCT_DIR',
  );
  return { lp, cp, clp };
}

function writeAtomicJsonFile(filePath, obj) {
  const tmpPath = `${filePath}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`;
  const data = JSON.stringify(obj, null, 2) + '\n';
  const fd = fs.openSync(tmpPath, 'wx');
  try {
    fs.writeSync(fd, data, undefined, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, filePath);
}

function appendJsonlLine(filePath, entry) {
  const line = JSON.stringify(entry) + '\n';
  const fd = fs.openSync(filePath, 'a');
  try {
    fs.writeSync(fd, line, undefined, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function acquireDispatchLock(ledgerPath, { runId, caseId, timeMs }) {
  const lockPath = getDispatchLockPath(ledgerPath);
  const lockToken = `${runId}:${caseId}:${randomBytes(16).toString('hex')}`;
  const payload = JSON.stringify({ runId, caseId, lockToken, pid: process.pid, timeMs }) + '\n';
  let fd;
  try {
    fd = fs.openSync(lockPath, 'wx');
  } catch (err) {
    if (err && err.code === 'EEXIST') {
      throw new Error('ACTIVE_DISPATCH_LOCK_HELD');
    }
    throw new Error('DISPATCH_LOCK_ACQUIRE_FAILED');
  }
  try {
    fs.writeSync(fd, payload, undefined, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  return { lockPath, lockToken, runId, caseId };
}

function verifyDispatchLock(lockHandle) {
  check(lockHandle && typeof lockHandle.lockPath === 'string' && typeof lockHandle.lockToken === 'string', 'DISPATCH_OWNERSHIP_LOST');
  check(fs.existsSync(lockHandle.lockPath) && fs.lstatSync(lockHandle.lockPath).isFile(), 'DISPATCH_OWNERSHIP_LOST');
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(lockHandle.lockPath, 'utf8'));
  } catch {
    throw new Error('DISPATCH_OWNERSHIP_LOST');
  }
  check(
    parsed &&
    parsed.lockToken === lockHandle.lockToken &&
    parsed.runId === lockHandle.runId &&
    parsed.caseId === lockHandle.caseId,
    'DISPATCH_OWNERSHIP_LOST',
  );
  return true;
}

function isDispatchLockActive(ledgerPath) {
  const lockPath = getDispatchLockPath(ledgerPath);
  return fs.existsSync(lockPath);
}

function releaseDispatchLock(lockHandle) {
  if (!lockHandle || !lockHandle.lockPath) return false;
  if (!fs.existsSync(lockHandle.lockPath)) return false;
  try {
    const parsed = JSON.parse(fs.readFileSync(lockHandle.lockPath, 'utf8'));
    if (parsed && parsed.lockToken === lockHandle.lockToken) {
      fs.unlinkSync(lockHandle.lockPath);
      return true;
    }
  } catch {
    // Do not unlink a lock we do not own.
  }
  return false;
}

function readCheckpointChain(checkpointPath, anchor) {
  check(fs.existsSync(checkpointPath) && fs.lstatSync(checkpointPath).isFile(), 'CHECKPOINT_MISSING');
  const raw = fs.readFileSync(checkpointPath, 'utf8');
  const lines = raw.split(/\r?\n/).filter(Boolean);
  check(lines.length >= 1, 'CHECKPOINT_EMPTY');
  let prevChain = anchor;
  let last = null;
  let initRec = null;
  const entries = [];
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
    entries.push(rec);
  }
  return {
    count: lines.length,
    entries,
    initRec,
    runId: initRec.id,
    initHead: initRec.chainSha256,
    last,
    chainHead: prevChain,
  };
}

function readConsumedLog(consumedLogPath, anchor, expectedRunId = null, expectedInitHead = null) {
  check(
    typeof consumedLogPath === 'string' &&
    consumedLogPath.length > 0 &&
    fs.existsSync(consumedLogPath) &&
    fs.lstatSync(consumedLogPath).isFile(),
    'CONSUMED_LOG_MISSING',
  );
  const raw = fs.readFileSync(consumedLogPath, 'utf8');
  const lines = raw.split(/\r?\n/).filter(Boolean);
  check(lines.length >= 1, 'CONSUMED_LOG_EMPTY');
  let prevChain = anchor;
  let initRec = null;
  const consumedCases = new Map();
  for (let i = 0; i < lines.length; i++) {
    let rec;
    try {
      rec = JSON.parse(lines[i]);
    } catch {
      throw new Error('CONSUMED_LOG_CORRUPT');
    }
    check(rec.seq === i, 'CONSUMED_LOG_SEQ_DRIFT');
    if (i === 0) {
      check(
        rec.kind === 'RUN_ANCHOR' &&
        typeof rec.runId === 'string' && RUN_ID_RE.test(rec.runId) &&
        typeof rec.initHead === 'string' && /^[a-f0-9]{64}$/.test(rec.initHead) &&
        Number.isSafeInteger(rec.time) && rec.time > 0,
        'CONSUMED_LOG_ANCHOR_INVALID',
      );
      const expectedChain = hash([prevChain, 0, 'RUN_ANCHOR', rec.runId, rec.initHead, rec.time]);
      check(rec.chainSha256 === expectedChain, 'CONSUMED_LOG_TAMPERED');
      initRec = rec;
      prevChain = rec.chainSha256;
    } else {
      check(
        rec.kind === 'CASE_CONSUMED' &&
        rec.runId === initRec.runId &&
        typeof rec.caseId === 'string' && /^G[1-6]$/.test(rec.caseId) &&
        typeof rec.dispatchHead === 'string' && /^[a-f0-9]{64}$/.test(rec.dispatchHead) &&
        Number.isSafeInteger(rec.time) && rec.time > 0,
        'CONSUMED_LOG_ENTRY_INVALID',
      );
      const expectedChain = hash([prevChain, rec.seq, 'CASE_CONSUMED', rec.runId, rec.caseId, rec.dispatchHead, rec.time]);
      check(rec.chainSha256 === expectedChain, 'CONSUMED_LOG_TAMPERED');
      check(!consumedCases.has(rec.caseId), 'CONSUMED_LOG_DUPLICATE_CASE');
      consumedCases.set(rec.caseId, rec);
      prevChain = rec.chainSha256;
    }
  }
  if (expectedRunId !== null) {
    check(initRec.runId === expectedRunId, 'CONSUMED_LOG_RUN_ID_MISMATCH');
  }
  if (expectedInitHead !== null) {
    check(initRec.initHead === expectedInitHead, 'CONSUMED_LOG_INIT_HEAD_MISMATCH');
  }
  return {
    count: lines.length,
    runId: initRec.runId,
    initHead: initRec.initHead,
    consumedCases,
    chainHead: prevChain,
  };
}

function appendCaseConsumed(consumedLogPath, anchor, expectedRunId, expectedInitHead, caseId, dispatchHead, timeMs) {
  const state = readConsumedLog(consumedLogPath, anchor, expectedRunId, expectedInitHead);
  check(!state.consumedCases.has(caseId), 'CASE_ALREADY_CONSUMED_IN_DURABLE_LOG');
  const seq = state.count;
  const entry = {
    seq,
    kind: 'CASE_CONSUMED',
    runId: expectedRunId,
    caseId,
    dispatchHead,
    time: timeMs,
    chainSha256: hash([state.chainHead, seq, 'CASE_CONSUMED', expectedRunId, caseId, dispatchHead, timeMs]),
  };
  appendJsonlLine(consumedLogPath, entry);
  return entry;
}

function initRunState(ledgerPath, checkpointPath, anchor, options = {}) {
  const consumedLogPath = options.consumedLogPath;
  const { lp, cp, clp } = assertDistinctPaths(ledgerPath, checkpointPath, consumedLogPath);
  check(!fs.existsSync(lp), 'LEDGER_ALREADY_EXISTS');
  check(!fs.existsSync(cp), 'CHECKPOINT_ALREADY_EXISTS');
  check(!fs.existsSync(clp), 'CONSUMED_LOG_ALREADY_EXISTS');
  const runId = options.runId || `v5-r9-${randomBytes(16).toString('hex')}`;
  check(typeof runId === 'string' && RUN_ID_RE.test(runId), 'INVALID_RUN_ID');
  const initTimeMs = options.initTimeMs !== undefined ? options.initTimeMs : Date.now();
  check(Number.isSafeInteger(initTimeMs) && initTimeMs > 0, 'INVALID_INIT_TIME');

  fs.mkdirSync(path.dirname(lp), { recursive: true });
  fs.mkdirSync(path.dirname(cp), { recursive: true });
  fs.mkdirSync(path.dirname(clp), { recursive: true });

  const initPayload = `V5_R9_INIT:${runId}`;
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
  appendJsonlLine(cp, initRec);

  const consumedAnchorRec = {
    seq: 0,
    kind: 'RUN_ANCHOR',
    runId,
    initHead: initRec.chainSha256,
    time: initTimeMs,
    chainSha256: hash([anchor, 0, 'RUN_ANCHOR', runId, initRec.chainSha256, initTimeMs]),
  };
  appendJsonlLine(clp, consumedAnchorRec);

  const custodyHead = computeCustodyHead(initRec.chainSha256, consumedAnchorRec.chainSha256);

  return {
    runId,
    phase: 'INIT_UNBOUND',
    initTimeMs,
    ledgerPath: lp,
    checkpointPath: cp,
    consumedLogPath: clp,
    seal: initSeal,
    initHead: initRec.chainSha256,
    checkpointChainHead: initRec.chainSha256,
    consumedLogHead: consumedAnchorRec.chainSha256,
    nextIndependentHead: custodyHead,
    custodyReceipt: {
      step: 'INIT',
      runId,
      caseId: null,
      seq: 0,
      previousIndependentHead: anchor,
      checkpointChainHead: initRec.chainSha256,
      consumedLogHead: consumedAnchorRec.chainSha256,
      nextIndependentHead: custodyHead,
      operatorActionRequired: 'Bind boundRunId and boundInitHead in authorization.v5-r9.json, run --bind-redis-run once against Redis DB 0, record nextIndependentHead out-of-band, and run --verify-checkpoint before --reserve-case G1.',
    },
  };
}

function replay(packet, rows, anchor) {
  const head = rows.shift();
  check(head && head.seq === 0 && typeof head.payload === 'string' && head.payload.startsWith('V5_R9_INIT:'), 'BAD_LEDGER_BINDING');
  const runId = head.payload.slice('V5_R9_INIT:'.length);
  check(RUN_ID_RE.test(runId), 'BAD_LEDGER_BINDING');
  const expectedInitSeal = hash([anchor, 0, head.payload]);
  check(head.seal === expectedInitSeal, 'BAD_LEDGER_BINDING');

  const q = packet.settings;
  let seal = head.seal, next = 0, phase = 'INIT_UNBOUND', last = 0, tokens = 0, outputs = 0, verdicts = 0;
  let reservedCaseId = null;
  const days = new Map();
  const dispatchedCases = new Map();

  for (const [index, row] of rows.entries()) {
    check(row.seq === index + 1 && row.seal === hash([seal, row.seq, row.payload]), 'LEDGER_DRIFT');
    const e = JSON.parse(row.payload);
    check(Number.isSafeInteger(e.time) && e.time >= last, 'CLOCK_REGRESSION');

    if (e.kind === 'RECOVERY_HALT') {
      exact(e, 'kind id time reason');
      check(
        phase === 'RESERVED' || phase === 'DISPATCHING' || phase === 'AWAITING_REVIEW' || phase === 'READY',
        'RECOVERY_HALT_INVALID_PHASE',
      );
      check(typeof e.reason === 'string' && e.reason.length > 0, 'RECOVERY_HALT_REASON_REQUIRED');
      reservedCaseId = null;
      phase = 'HALTED';
      last = e.time;
      seal = row.seal;
      continue;
    }

    if (phase === 'INIT_UNBOUND') {
      exact(e, 'kind id time');
      check(e.kind === 'INIT_UNBOUND' && e.id === runId, 'OUT_OF_SEQUENCE');
      phase = 'READY';
      last = e.time;
      seal = row.seal;
      continue;
    }

    const current = packet.cases[next];
    check(current && e.id === current.id && e.kind === phase, 'OUT_OF_SEQUENCE');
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
      exact(e, 'kind id time');
      check(day(e.time) === current.scheduledUtcDate, 'WRONG_UTC_DAY');
      reservedCaseId = e.id;
      dispatchedCases.set(e.id, { seq: row.seq, time: e.time });
      phase = 'DISPATCHING';
    } else if (phase === 'DISPATCHING') {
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
  return {
    runId,
    phase,
    next,
    reservedCaseId,
    seal,
    last,
    tokens,
    outputs,
    verdicts,
    events: rows.length,
    dispatchedCases,
  };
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

function assertConsumedHistoryAgreement(state, cpState, consumedState, options = {}) {
  const { allowPendingConsumedForCase = null } = options;
  for (const [caseId, info] of state.dispatchedCases.entries()) {
    const cpRec = cpState.entries[info.seq];
    check(cpRec && cpRec.seq === info.seq && cpRec.kind === 'RESERVED' && cpRec.id === caseId, 'CHECKPOINT_DISPATCH_HISTORY_MISMATCH');
    if (allowPendingConsumedForCase === caseId && !consumedState.consumedCases.has(caseId)) {
      continue;
    }
    const consumedRec = consumedState.consumedCases.get(caseId);
    check(consumedRec && consumedRec.dispatchHead === cpRec.chainSha256, 'CONSUMED_LOG_ROLLBACK_OR_MISMATCH');
  }
  for (const [caseId, consumedRec] of consumedState.consumedCases.entries()) {
    const dispatchedInfo = state.dispatchedCases.get(caseId);
    if (!dispatchedInfo) {
      throw new Error('CASE_ALREADY_CONSUMED_IN_DURABLE_LOG');
    }
    const cpRec = cpState.entries[dispatchedInfo.seq];
    check(cpRec && consumedRec.dispatchHead === cpRec.chainSha256, 'CONSUMED_LOG_ROLLBACK_OR_MISMATCH');
  }
}

function assertIndependentCustodyHead(cpChainHead, consumedLogHead, expectedIndependentHead) {
  check(typeof expectedIndependentHead === 'string' && /^[a-f0-9]{64}$/.test(expectedIndependentHead), 'INDEPENDENT_HEAD_REQUIRED');
  const actualCustodyHead = computeCustodyHead(cpChainHead, consumedLogHead);
  check(actualCustodyHead === expectedIndependentHead, 'DUAL_FILE_ROLLBACK_DETECTED');
  return actualCustodyHead;
}

function inspectRunState(ledgerPath, checkpointPath, packet, anchor, expectedIndependentHead, consumedLogPath, options = {}) {
  const { lp, cp, clp } = assertDistinctPaths(ledgerPath, checkpointPath, consumedLogPath);
  const journalPath = getRecoveryJournalPath(cp);
  if (!options.allowRecoveryJournal && fs.existsSync(journalPath)) {
    throw new Error('PARTIAL_WRITE_RECOVERY_REQUIRED');
  }
  const cpState = readCheckpointChain(cp, anchor);
  const consumedState = readConsumedLog(clp, anchor, cpState.runId, cpState.initHead);
  const db = connectLedger(lp);
  try {
    const rows = db.prepare('SELECT * FROM log ORDER BY seq').all();
    const state = replay(packet, rows.slice(), anchor);
    check(state.runId === cpState.runId, 'RUN_ID_STORE_MISMATCH');
    check(rows.length - 1 === cpState.last.seq, 'LEDGER_ROLLBACK_DETECTED');
    check(state.seal === cpState.last.ledgerSeal, 'LEDGER_ROLLBACK_DETECTED');
    assertConsumedHistoryAgreement(state, cpState, consumedState, {
      allowPendingConsumedForCase: options.allowPendingConsumedForCase || null,
    });
    const custodyHead = assertIndependentCustodyHead(cpState.chainHead, consumedState.chainHead, expectedIndependentHead);
    return {
      ...state,
      initHead: cpState.initHead,
      checkpointChainHead: cpState.chainHead,
      checkpointSeq: cpState.last.seq,
      consumedCases: [...consumedState.consumedCases.keys()],
      consumedLogHead: consumedState.chainHead,
      custodyHead,
    };
  } finally {
    db.close();
  }
}

function verifyCheckpointCustody(ledgerPath, checkpointPath, packet, anchor, expectedIndependentHead, consumedLogPath) {
  const state = inspectRunState(ledgerPath, checkpointPath, packet, anchor, expectedIndependentHead, consumedLogPath);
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
    consumedCases: state.consumedCases,
    consumedLogHead: state.consumedLogHead,
    custodyHead: state.custodyHead,
    dispatches: 0,
  };
}

function appendRunEvent(ledgerPath, checkpointPath, consumedLogPath, packet, anchor, expectedIndependentHead, event, options = {}) {
  const { lp, cp, clp } = assertDistinctPaths(ledgerPath, checkpointPath, consumedLogPath);
  const journalPath = getRecoveryJournalPath(cp);
  check(!fs.existsSync(journalPath), 'PARTIAL_WRITE_RECOVERY_REQUIRED');
  const cpState = readCheckpointChain(cp, anchor);
  const consumedState = readConsumedLog(clp, anchor, cpState.runId, cpState.initHead);
  const priorCustodyHead = assertIndependentCustodyHead(cpState.chainHead, consumedState.chainHead, expectedIndependentHead);
  const writeCpLine = typeof options._writeCheckpointLine === 'function' ? options._writeCheckpointLine : appendJsonlLine;

  const db = connectLedger(lp);
  let updated;
  let seq;
  let cpEntry;
  try {
    db.exec('BEGIN IMMEDIATE');
    const rows = db.prepare('SELECT * FROM log ORDER BY seq').all();
    const state = replay(packet, rows.slice(), anchor);
    check(state.runId === cpState.runId, 'RUN_ID_STORE_MISMATCH');
    check(rows.length - 1 === cpState.last.seq, 'LEDGER_ROLLBACK_DETECTED');
    check(state.seal === cpState.last.ledgerSeal, 'LEDGER_ROLLBACK_DETECTED');
    assertConsumedHistoryAgreement(state, cpState, consumedState);
    const payload = JSON.stringify(event);
    seq = rows.length;
    const seal = hash([state.seal, seq, payload]);
    updated = replay(packet, [...rows, { seq, payload, seal }], anchor);
    cpEntry = {
      seq,
      ledgerSeal: updated.seal,
      kind: event.kind,
      id: event.id,
      time: event.time,
      chainSha256: hash([cpState.chainHead, seq, updated.seal, event.kind, event.id, event.time]),
    };

    // Finding 4: Write durable recovery journal BEFORE SQLite COMMIT so a subsequent checkpoint
    // write failure preserves lastTrustedCustodyHead and supports halt-only recovery.
    writeAtomicJsonFile(journalPath, {
      format: 'v5-r9-recovery-journal-v1',
      runId: state.runId,
      initHead: cpState.initHead,
      lastTrustedCustodyHead: priorCustodyHead,
      prevCheckpointHead: cpState.chainHead,
      consumedLogHead: consumedState.chainHead,
      pendingEntry: cpEntry,
    });

    db.prepare('INSERT INTO log VALUES (?, ?, ?)').run(seq, payload, seal);
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch {}
    try { if (fs.existsSync(journalPath)) fs.unlinkSync(journalPath); } catch {}
    throw err;
  } finally {
    db.close();
  }

  try {
    writeCpLine(cp, cpEntry);
  } catch {
    const err = new Error('CHECKPOINT_WRITE_FAILED_RECOVERY_REQUIRED');
    err.lastTrustedCustodyHead = priorCustodyHead;
    err.recoveryJournalPath = journalPath;
    throw err;
  }

  try {
    if (fs.existsSync(journalPath)) fs.unlinkSync(journalPath);
  } catch {
    // Non-fatal: journal matches committed checkpoint and will be cleaned on next recovery check.
  }

  const nextCustodyHead = computeCustodyHead(cpEntry.chainSha256, consumedState.chainHead);
  return {
    ...updated,
    initHead: cpState.initHead,
    checkpointChainHead: cpEntry.chainSha256,
    consumedLogHead: consumedState.chainHead,
    custodyHead: nextCustodyHead,
    checkpointSeq: seq,
  };
}

// Finding 4: Halt-only recovery path for a verified partial write (SQLite committed, checkpoint
// append failed). Completes the verified missing checkpoint entry from the durable recovery
// journal and guarantees the run ends permanently HALTED (never advancing to READY/COMPLETE).
function recoverPartialWriteToHalted(ledgerPath, checkpointPath, consumedLogPath, packet, anchor, expectedIndependentHead, clock = () => Date.now()) {
  const { lp, cp, clp } = assertDistinctPaths(ledgerPath, checkpointPath, consumedLogPath);
  check(!isDispatchLockActive(lp), 'ACTIVE_DISPATCH_IN_PROGRESS_CANNOT_RECOVER');
  const journalPath = getRecoveryJournalPath(cp);
  check(fs.existsSync(journalPath) && fs.lstatSync(journalPath).isFile(), 'NO_RECOVERY_JOURNAL_PRESENT');

  let journal;
  try {
    journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
  } catch {
    throw new Error('RECOVERY_JOURNAL_CORRUPT');
  }
  check(journal && journal.format === 'v5-r9-recovery-journal-v1', 'RECOVERY_JOURNAL_CORRUPT');
  check(journal.lastTrustedCustodyHead === expectedIndependentHead, 'RECOVERY_TRUSTED_HEAD_MISMATCH');

  const cpState = readCheckpointChain(cp, anchor);
  const consumedState = readConsumedLog(clp, anchor, cpState.runId, cpState.initHead);
  check(journal.runId === cpState.runId && journal.initHead === cpState.initHead, 'RECOVERY_JOURNAL_RUN_MISMATCH');

  const db = connectLedger(lp);
  let rows;
  try {
    rows = db.prepare('SELECT * FROM log ORDER BY seq').all();
  } finally {
    db.close();
  }
  const ledgerState = replay(packet, rows.slice(), anchor);
  check(ledgerState.runId === cpState.runId, 'RUN_ID_STORE_MISMATCH');

  const pending = journal.pendingEntry;
  check(pending && typeof pending === 'object', 'RECOVERY_JOURNAL_CORRUPT');

  if (rows.length - 1 === cpState.last.seq + 1) {
    // Verified partial write: SQLite committed row at pending.seq, checkpoint still at seq - 1.
    check(pending.seq === cpState.last.seq + 1, 'RECOVERY_SEQ_MISMATCH');
    check(pending.ledgerSeal === ledgerState.seal, 'RECOVERY_SEAL_MISMATCH');
    const expectedChain = hash([cpState.chainHead, pending.seq, pending.ledgerSeal, pending.kind, pending.id, pending.time]);
    check(pending.chainSha256 === expectedChain, 'RECOVERY_JOURNAL_TAMPERED');
    appendJsonlLine(cp, pending);
  } else {
    check(rows.length - 1 === cpState.last.seq && ledgerState.seal === cpState.last.ledgerSeal, 'LEDGER_ROLLBACK_DETECTED');
  }

  // Ensure any DISPATCHING case in the recovered ledger is also recorded in consumedLogPath.
  const updatedCp = readCheckpointChain(cp, anchor);
  for (const [caseId, info] of ledgerState.dispatchedCases.entries()) {
    if (!consumedState.consumedCases.has(caseId)) {
      const cpRec = updatedCp.entries[info.seq];
      appendCaseConsumed(clp, anchor, cpState.runId, cpState.initHead, caseId, cpRec.chainSha256, info.time);
    }
  }
  const updatedConsumed = readConsumedLog(clp, anchor, cpState.runId, cpState.initHead);
  fs.unlinkSync(journalPath);

  const recoveredCustodyHead = computeCustodyHead(updatedCp.chainHead, updatedConsumed.chainHead);
  if (ledgerState.phase === 'HALTED') {
    return {
      ...ledgerState,
      recovered: true,
      initHead: cpState.initHead,
      checkpointChainHead: updatedCp.chainHead,
      consumedLogHead: updatedConsumed.chainHead,
      custodyHead: recoveredCustodyHead,
      nextIndependentHead: recoveredCustodyHead,
      checkpointSeq: updatedCp.last.seq,
    };
  }

  // Halt-only: force terminal HALTED state via RECOVERY_HALT (never advancing).
  let rawNow;
  try {
    rawNow = clock();
  } catch {
    rawNow = ledgerState.last;
  }
  const safeNow = Number.isSafeInteger(rawNow) && rawNow >= ledgerState.last ? rawNow : ledgerState.last;
  const targetId = ledgerState.reservedCaseId || (packet.cases[ledgerState.next] ? packet.cases[ledgerState.next].id : ledgerState.runId);
  const halted = appendRunEvent(
    lp,
    cp,
    clp,
    packet,
    anchor,
    recoveredCustodyHead,
    { kind: 'RECOVERY_HALT', id: targetId, time: safeNow, reason: 'PARTIAL_WRITE_RECOVERED_TO_HALTED' },
  );
  return {
    ...halted,
    recovered: true,
    nextIndependentHead: halted.custodyHead,
  };
}

module.exports = {
  RUN_ID_RE,
  hash,
  day,
  check,
  levels,
  computeCustodyHead,
  getRecoveryJournalPath,
  getDispatchLockPath,
  assertDistinctPaths,
  acquireDispatchLock,
  verifyDispatchLock,
  isDispatchLockActive,
  releaseDispatchLock,
  initRunState,
  inspectRunState,
  verifyCheckpointCustody,
  appendRunEvent,
  recoverPartialWriteToHalted,
  readCheckpointChain,
  readConsumedLog,
  appendCaseConsumed,
};
