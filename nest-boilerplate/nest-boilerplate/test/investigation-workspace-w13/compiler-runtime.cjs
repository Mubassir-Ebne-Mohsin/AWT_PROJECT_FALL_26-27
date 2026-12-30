'use strict';

// Explicitly installed in a future owned preload only; importing this module starts nothing.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const W = require('./workers-w13.cjs');

function reconcileSigintChild({ child, parentPid, runId, read, writeNew }) {
  assert.equal(child.shutdownSignal, 'SIGINT', 'SIGINT_RECONCILE_REQUIRES_REQUEST');
  assert.equal(child.exit?.code, null);
  assert.equal(child.exit?.signal, 'SIGINT');
  assert.equal(child.close?.code, null);
  assert.equal(child.close?.signal, 'SIGINT');

  const memoryText = read('memory-compiler-' + child.pid + '.jsonl', 1048576);
  const memoryRows = memoryText.trim().split(/\r?\n/).map(JSON.parse);
  W.memoryRows(memoryRows, child.pid, parentPid);

  const eventText = read('workers-' + child.pid + '.jsonl', 1048576);
  let events = [];
  if (eventText !== '') {
    assert.ok(eventText.endsWith('\n'), 'SIGINT_CHILD_TRUNCATED_JOURNAL');
    events = eventText.trim().split(/\r?\n/).map(JSON.parse);
  }
  assert.ok(events.length <= 162, 'WORKER_EVENT_LIMIT');

  let last = -1;
  const order = [];
  const childrenMap = new Map();

  for (const [i, e] of events.entries()) {
    assert.equal(e.sequence, i + 1);
    assert.equal(e.parentPid, child.pid);
    assert.ok(Number.isFinite(e.observedParentMs) && e.observedParentMs >= last);
    last = e.observedParentMs;
    assert.notEqual(e.type, 'complete', 'SIGINT_CHILD_MUST_NOT_HAVE_COMPLETE_EVENT');

    let entry = childrenMap.get(e.pid);
    if (e.type === 'start') {
      assert.equal(entry, undefined, 'DUPLICATE_GRANDCHILD_START');
      entry = {
        pid: e.pid,
        parentPid: child.pid,
        kind: e.kind || 'fork',
        started: e.observedParentMs,
        hello: null,
        shutdownSignal: null,
        exit: null,
        close: null,
      };
      childrenMap.set(e.pid, entry);
      order.push(e.pid);
    } else if (e.type === 'hello') {
      assert.ok(entry && !entry.hello && !entry.exit, 'GRANDCHILD_HELLO_ORDER');
      const helloDoc = JSON.parse(read('worker-hello-' + e.pid + '.json', 8192));
      assert.equal(helloDoc.runId, runId);
      assert.equal(helloDoc.pid, e.pid);
      assert.equal(helloDoc.parentPid, child.pid);
      assert.equal(helloDoc.heapMiB, 768);
      assert.equal(helloDoc.recorderStarted, true);
      entry.hello = {
        pid: helloDoc.pid,
        parentPid: helloDoc.parentPid,
        heapMiB: helloDoc.heapMiB,
        recorderStarted: helloDoc.recorderStarted,
      };
    } else if (e.type === 'shutdown_signal') {
      assert.ok(entry && entry.hello && !entry.exit && e.signal === 'SIGINT', 'GRANDCHILD_SHUTDOWN_ORDER');
      entry.shutdownSignal = 'SIGINT';
    } else if (e.type === 'exit') {
      assert.ok(entry && entry.hello && !entry.exit, 'GRANDCHILD_EXIT_ORDER');
      const normalExit = e.code === 0 && e.signal === null;
      const requestedSigint = e.code === null && e.signal === 'SIGINT' && entry.shutdownSignal === 'SIGINT';
      assert.ok(normalExit || requestedSigint, 'GRANDCHILD_EXIT_ABNORMAL');
      entry.exit = { code: e.code, signal: e.signal };
    } else if (e.type === 'close') {
      assert.ok(entry && entry.exit && !entry.close, 'GRANDCHILD_CLOSE_ORDER');
      assert.equal(e.code, entry.exit.code);
      assert.equal(e.signal, entry.exit.signal);
      entry.close = { code: e.code, signal: e.signal };
    } else {
      assert.fail('UNKNOWN_GRANDCHILD_EVENT');
    }
  }

  const workers = order.map((gcPid) => {
    const gc = childrenMap.get(gcPid);
    assert.ok(gc.hello && gc.exit && gc.close, 'GRANDCHILD_INCOMPLETE_ON_SIGINT');
    return gc;
  });

  const completed = {
    parentPid,
    workers,
    failed: null,
    ledgerOwnerPid: child.pid,
    reconciledByParentPid: parentPid,
    terminationMode: 'PARENT_INITIATED_SIGINT',
    runId,
    pid: child.pid,
    status: 'PASSED',
    samples: memoryRows.length,
    memoryBytes: Buffer.byteLength(memoryText),
  };
  writeNew('worker-complete-' + child.pid + '.json', JSON.stringify(completed));
  return { completed, memoryRows };
}

function install({
  directory,
  expectedDirectory,
  runId,
  assertOwned,
  deadline,
  preloadPath,
  tokenize,
  proc = process,
  fsImpl = fs,
  osImpl = os,
  childProcess,
  workerThreads,
  now = () => Date.now(),
  interval = setInterval,
  clear = clearInterval,
  root = false,
  spawnPolicy,
}) {
  assert.equal(typeof assertOwned, 'function');
  assertOwned();
  assert.equal(path.resolve(directory), path.resolve(expectedDirectory));
  assert.equal(fsImpl.realpathSync(directory).toLowerCase(), path.resolve(directory).toLowerCase());
  assert.ok(typeof runId === 'string' && /^[a-z0-9-]{1,100}$/.test(runId));
  assert.ok(Number.isSafeInteger(proc.pid) && proc.pid > 0 && Number.isSafeInteger(proc.ppid) && proc.ppid > 0);
  assert.ok(Number.isFinite(deadline) && now() < deadline, 'ORIGINAL_WORKER_DEADLINE');

  const file = (name) => path.join(directory, name);
  const pid = proc.pid;
  let stopped = null;
  let finished = false;
  let sequence = 0;
  let bytes = 0;
  let eventBytes = 0;
  let timer;

  function stop(reason) {
    if (stopped) return;
    stopped = reason;
    const p = file('resource-stop.json');
    if (!fsImpl.existsSync(p)) {
      fsImpl.writeFileSync(p, JSON.stringify({ runId, pid, reason }), { flag: 'wx' });
    }
  }

  let memoryFd;
  let eventFd;
  try {
    memoryFd = fsImpl.openSync(file('memory-compiler-' + pid + '.jsonl'), 'wx');
    eventFd = fsImpl.openSync(file('workers-' + pid + '.jsonl'), 'wx');
  } catch (e) {
    stop('WORKER_EVIDENCE_OPEN_FAILED');
    if (memoryFd !== undefined) {
      try {
        fsImpl.closeSync(memoryFd);
      } catch {}
    }
    throw e;
  }

  function write(fd, text) {
    assert.equal(fsImpl.writeSync(fd, text), Buffer.byteLength(text), 'WORKER_SHORT_WRITE');
  }

  function emit(event) {
    const text = JSON.stringify(event) + '\n';
    eventBytes += Buffer.byteLength(text);
    assert.ok(eventBytes <= 1048576, 'WORKER_EVENT_LIMIT');
    write(eventFd, text);
  }

  const ledger = W.create({ parentPid: pid, deadline, now, emit, stop, minimumWorkers: root ? 1 : 0 });

  function sample() {
    if (finished) return;
    try {
      const m = proc.memoryUsage();
      const availableMiB = osImpl.freemem() / 1048576;
      for (const n of [availableMiB, m.rss, m.heapUsed, m.heapTotal, m.external, m.arrayBuffers]) {
        assert.ok(Number.isFinite(n) && n >= 0);
      }
      const row = {
        sequence: ++sequence,
        role: 'compiler',
        pid,
        parentPid: proc.ppid,
        utc: new Date().toISOString(),
        availableMiB,
        requiredAvailableMiB: 1024,
        underFloor: availableMiB < 1024,
        rssBytes: m.rss,
        heapUsedBytes: m.heapUsed,
        heapTotalBytes: m.heapTotal,
        externalBytes: m.external,
        arrayBuffersBytes: m.arrayBuffers,
      };
      const text = JSON.stringify(row) + '\n';
      bytes += Buffer.byteLength(text);
      assert.ok(sequence <= 1200 && bytes <= 1048576, 'WORKER_MEMORY_LIMIT');
      write(memoryFd, text);
      if (row.underFloor) stop('WORKER_MEMORY_FLOOR');
    } catch {
      stop('WORKER_MEMORY_OBSERVER_FAILED');
    }
  }

  function read(name, max) {
    const p = file(name);
    assert.ok(!fsImpl.lstatSync(p).isSymbolicLink(), 'WORKER_EVIDENCE_REPARSE');
    assert.ok(fsImpl.statSync(p).size <= max, 'WORKER_EVIDENCE_LIMIT');
    return fsImpl.readFileSync(p, 'utf8');
  }

  function writeNew(name, text) {
    fsImpl.writeFileSync(file(name), text, { flag: 'wx' });
  }

  function hello(childPid, required = false) {
    const state = ledger.snapshot().workers.find((w) => w.pid === childPid);
    if (state?.hello) return;
    const name = 'worker-hello-' + childPid + '.json';
    if (!fsImpl.existsSync(file(name))) {
      if (required) throw Error('WORKER_HELLO_REQUIRED');
      return;
    }
    const value = JSON.parse(read(name, 8192));
    assert.equal(value.runId, runId);
    ledger.hello(childPid, value);
  }

  function poll() {
    if (finished) return;
    sample();
    try {
      spawnHandler?.poll();
      for (const c of ledger.snapshot().workers) {
        if (!c.hello) hello(c.pid);
      }
      ledger.poll();
    } catch {
      stop('WORKER_RECONCILIATION_FAILURE');
    }
  }

  function close() {
    if (finished) return;
    sample();
    finished = true;
    clear(timer);
    try {
      assert.equal(stopped, null, 'WORKER_OBSERVER_FAILED');
      spawnHandler.finish();
      const memory = {};
      for (const c of ledger.snapshot().workers) {
        hello(c.pid, true);
        const completeName = 'worker-complete-' + c.pid + '.json';
        if (fsImpl.existsSync(file(completeName))) {
          const completed = JSON.parse(read(completeName, 1048576));
          assert.equal(completed.runId, runId);
          assert.equal(completed.pid, c.pid);
          assert.equal(completed.parentPid, pid);
          assert.equal(completed.status, 'PASSED');
          memory[c.pid] = read('memory-compiler-' + c.pid + '.jsonl', 1048576)
            .trim()
            .split(/\r?\n/)
            .map(JSON.parse);
        } else {
          const reconciled = reconcileSigintChild({
            child: c,
            parentPid: pid,
            runId,
            read,
            writeNew,
          });
          memory[c.pid] = reconciled.memoryRows;
        }
      }
      const truth = ledger.finish(memory);
      fsImpl.writeFileSync(
        file('worker-complete-' + pid + '.json'),
        JSON.stringify({
          ...truth,
          ledgerOwnerPid: truth.parentPid,
          runId,
          pid,
          parentPid: proc.ppid,
          status: 'PASSED',
          samples: sequence,
          memoryBytes: bytes,
        }),
        { flag: 'wx' },
      );
    } catch {
      stop('WORKER_COMPLETION_UNVERIFIED');
      proc.exitCode = 2;
    } finally {
      for (const fd of [memoryFd, eventFd]) {
        try {
          fsImpl.closeSync(fd);
        } catch {
          stop('WORKER_EVIDENCE_CLOSE_FAILED');
          proc.exitCode = 2;
        }
      }
    }
  }

  let guard;
  let spawnHandler;
  let blockedSpawn;
  const originalSpawn = childProcess.spawn;
  try {
    W.assertNodeFlags([...(proc.execArgv || []), ...tokenize(proc.env.NODE_OPTIONS || '')], preloadPath);
    sample();
    assert.equal(stopped, null);
    fsImpl.writeFileSync(
      file('worker-hello-' + pid + '.json'),
      JSON.stringify({ runId, pid, parentPid: proc.ppid, heapMiB: 768, recorderStarted: true }),
      { flag: 'wx' },
    );
    guard = W.guardFork({
      target: childProcess,
      workerThreads,
      ledger,
      assertOwned,
      defaultExecArgv: proc.execArgv || [],
      defaultNodeOptions: proc.env.NODE_OPTIONS || '',
      tokenize,
      preloadPath,
      nodeExecutable: proc.execPath,
      beforeExit: (childPid) => hello(childPid, true),
      beforeShutdown: (childPid) => hello(childPid, true),
    });
    blockedSpawn = childProcess.spawn;
    spawnHandler = require('./spawn-handler.cjs').create({
      ...spawnPolicy,
      launch: (...args) => originalSpawn.apply(childProcess, args),
      ledger,
      beforeExit: (childPid) => hello(childPid, true),
      now,
      deadline,
    });
    childProcess.spawn = spawnHandler.spawn;
    timer = interval(poll, 500);
    timer.unref?.();
    proc.once('exit', (code) => {
      if (code !== 0) stop('WORKER_ROOT_EXIT_FAILED');
      close();
    });
  } catch (e) {
    stop('WORKER_INSTALL_FAILED');
    for (const fd of [memoryFd, eventFd]) {
      try {
        fsImpl.closeSync(fd);
      } catch {}
    }
    throw e;
  }

  return {
    sample,
    poll,
    close,
    ledger,
    guard: {
      restore() {
        spawnHandler.finish();
        assert.equal(childProcess.spawn, spawnHandler.spawn, 'SPAWN_HOOK_REPLACED');
        childProcess.spawn = blockedSpawn;
        guard.restore();
      },
    },
    status: () => ({ pid, stopped, finished }),
  };
}

module.exports = { install, reconcileSigintChild };
