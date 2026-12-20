'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');

function assertNodeFlags(tokens, preloadPath, { allowMissingHeap = false } = {}) {
  assert.ok(Array.isArray(tokens) && tokens.every((t) => typeof t === 'string'));
  const requires = [];
  const heaps = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    assert.ok(!/^--(?:inspect|import|experimental-loader|loader)(?:$|=|-)/.test(t), 'UNREVIEWED_NODE_HOOK');
    if (t === '--require' || t === '-r') {
      assert.ok(tokens[i + 1]);
      requires.push(tokens[++i]);
    } else if (t.startsWith('--require=')) {
      requires.push(t.slice(10));
    } else if (t.startsWith('-r') && t.length > 2) {
      requires.push(t.slice(2));
    } else if (/^--max[-_]old[-_]space[-_]size=/.test(t)) {
      heaps.push(Number(t.slice(t.indexOf('=') + 1)));
    } else if (/^--max[-_]old[-_]space[-_]size$/.test(t)) {
      heaps.push(Number(tokens[++i]));
    } else {
      assert.ok(['--enable-source-maps', '--no-deprecation', '--no-warnings'].includes(t), 'UNREVIEWED_NODE_FLAG');
    }
  }
  assert.ok((allowMissingHeap || heaps.length > 0) && heaps.every((n) => n === 768), 'WORKER_HEAP_BINDING');
  assert.ok(
    requires.length && requires.every((f) => path.resolve(f).toLowerCase() === path.resolve(preloadPath).toLowerCase()),
    'WORKER_PRELOAD_BINDING',
  );
  return { hasHeap: heaps.length > 0 };
}

function memoryRows(rows, pid, parentPid) {
  assert.ok(Array.isArray(rows) && rows.length > 0 && rows.length <= 1200, 'WORKER_MEMORY_REQUIRED');
  assert.ok(Buffer.byteLength(rows.map((r) => JSON.stringify(r) + '\n').join('')) <= 1048576, 'WORKER_MEMORY_LIMIT');
  for (const [i, r] of rows.entries()) {
    assert.equal(r.sequence, i + 1);
    assert.equal(r.role, 'compiler');
    assert.equal(r.pid, pid);
    assert.equal(r.parentPid, parentPid);
    assert.equal(r.requiredAvailableMiB, 1024);
    assert.ok(Number.isFinite(r.availableMiB) && r.availableMiB >= 1024, 'WORKER_MEMORY_FLOOR');
    assert.equal(r.underFloor, false);
    for (const key of ['rssBytes', 'heapUsedBytes', 'heapTotalBytes', 'externalBytes', 'arrayBuffersBytes']) {
      assert.ok(Number.isFinite(r[key]) && r[key] >= 0, 'WORKER_MEMORY_VALUE');
    }
  }
  return true;
}

function create({
  parentPid,
  deadline,
  now = () => performance.now(),
  emit,
  stop,
  handshakeMs = 5000,
  minimumWorkers = 0,
}) {
  assert.ok(Number.isSafeInteger(parentPid) && parentPid > 0);
  assert.ok(Number.isFinite(deadline));
  assert.equal(handshakeMs, 5000);
  assert.ok(minimumWorkers === 0 || minimumWorkers === 1);
  assert.equal(typeof emit, 'function');
  assert.equal(typeof stop, 'function');

  const children = new Map();
  let failed = null;
  let finished = false;
  let last = -1;
  let sequence = 0;

  function fail(reason) {
    if (!failed) {
      failed = reason;
      stop(reason);
    }
    throw Error(failed);
  }

  function clock() {
    const t = now();
    if (!Number.isFinite(t) || t < last) return fail('WORKER_CLOCK');
    last = t;
    if (t >= deadline) return fail('WORKER_ORIGINAL_DEADLINE');
    return t;
  }

  function event(type, data) {
    if (failed) throw Error(failed);
    if (finished) throw Error('WORKER_LEDGER_CLOSED');
    try {
      emit({ sequence: ++sequence, type, parentPid, observedParentMs: clock(), ...data });
    } catch {
      fail('WORKER_EVIDENCE_FAILURE');
    }
  }

  function get(pid) {
    const child = children.get(pid);
    if (!child) return fail('UNREGISTERED_WORKER');
    return child;
  }

  function admit() {
    if (failed) throw Error(failed);
    if (finished) return fail('WORKER_LEDGER_CLOSED');
    clock();
    if (children.size >= 32) return fail('WORKER_IDENTITY_OR_LIMIT');
  }

  return {
    admit,
    start(pid, kind = 'fork') {
      admit();
      if (!['fork', 'spawn'].includes(kind)) return fail('WORKER_KIND');
      if (!Number.isSafeInteger(pid) || pid < 1 || pid === parentPid || children.has(pid) || children.size >= 32) {
        return fail('WORKER_IDENTITY_OR_LIMIT');
      }
      const started = clock();
      event('start', { pid, kind });
      children.set(pid, { pid, parentPid, kind, started, hello: null, shutdownSignal: null, exit: null, close: null });
    },
    hello(pid, record) {
      const c = get(pid);
      if (
        !record ||
        c.hello ||
        c.exit ||
        record.pid !== pid ||
        record.parentPid !== parentPid ||
        record.heapMiB !== 768 ||
        record.recorderStarted !== true
      ) {
        return fail('WORKER_HELLO_BINDING');
      }
      if (clock() >= Math.min(c.started + 5000, deadline)) return fail('WORKER_HELLO_TIMEOUT');
      event('hello', { pid });
      c.hello = {
        pid: record.pid,
        parentPid: record.parentPid,
        heapMiB: record.heapMiB,
        recorderStarted: record.recorderStarted,
      };
    },
    requestShutdown(pid, signal) {
      const c = get(pid);
      if (signal !== 'SIGINT' || !c.hello || c.exit) {
        return fail('UNREVIEWED_WORKER_SHUTDOWN_SIGNAL');
      }
      if (c.shutdownSignal === 'SIGINT') return;
      event('shutdown_signal', { pid, signal: 'SIGINT' });
      c.shutdownSignal = 'SIGINT';
    },
    exit(pid, code, signal = null) {
      const c = get(pid);
      if (c.exit) return fail('WORKER_DUPLICATE_EXIT');
      event('exit', { pid, code, signal });
      c.exit = { code, signal };
      const normalExit = c.hello && code === 0 && signal === null;
      const requestedSigint =
        c.hello && code === null && signal === 'SIGINT' && c.shutdownSignal === 'SIGINT';
      if (!normalExit && !requestedSigint) {
        return fail('WORKER_ABNORMAL_OR_UNOBSERVED_EXIT');
      }
    },
    close(pid, code, signal = null) {
      const c = get(pid);
      if (c.close || !c.exit || c.exit.code !== code || c.exit.signal !== signal) {
        return fail('WORKER_CLOSE_WITHOUT_EXIT');
      }
      event('close', { pid, code, signal });
      c.close = { code, signal };
    },
    poll() {
      clock();
      for (const c of children.values()) {
        if (!c.hello && now() >= Math.min(c.started + 5000, deadline)) return fail('WORKER_HELLO_TIMEOUT');
      }
      if (failed) throw Error(failed);
    },
    error(pid) {
      get(pid);
      return fail('WORKER_PROCESS_ERROR');
    },
    finish(memoryByPid) {
      clock();
      if (failed) throw Error(failed);
      if (children.size < minimumWorkers) return fail('EXPECTED_WORKER_MISSING');
      for (const c of children.values()) {
        if (!c.hello || !c.exit || !c.close) return fail('WORKER_PENDING_EVIDENCE');
        try {
          memoryRows(memoryByPid[c.pid], c.pid, parentPid);
        } catch {
          return fail('WORKER_INVALID_MEMORY');
        }
      }
      event('complete', { workers: children.size });
      finished = true;
      return {
        parentPid,
        workers: [...children.values()].map((c) => structuredClone(c)),
        failed: null,
      };
    },
    reject: fail,
    snapshot() {
      return {
        parentPid,
        failed,
        finished,
        workers: [...children.values()].map((c) => structuredClone(c)),
      };
    },
  };
}

function guardFork({
  target,
  ledger,
  assertOwned,
  defaultExecArgv,
  defaultNodeOptions,
  tokenize,
  preloadPath,
  nodeExecutable,
  workerThreads,
  beforeExit = () => {},
  beforeShutdown = () => {},
}) {
  assert.equal(typeof assertOwned, 'function');
  assertOwned();
  assert.equal(typeof tokenize, 'function');
  assert.ok(path.isAbsolute(nodeExecutable));
  const original = target.fork;
  assert.equal(typeof original, 'function');

  const wrapped = function (modulePath, args, options) {
    if (!Array.isArray(args)) {
      options = args || {};
      args = [];
    }
    options = options || {};
    assertOwned();
    ledger.admit();
    try {
      assert.equal(
        path.resolve(options.execPath || nodeExecutable).toLowerCase(),
        path.resolve(nodeExecutable).toLowerCase(),
      );
      assert.ok(options.env === undefined || (options.env && typeof options.env === 'object'));
      const execArgv = options.execArgv === undefined ? defaultExecArgv : options.execArgv;
      const nodeOptions = options.env === undefined ? defaultNodeOptions : options.env.NODE_OPTIONS || '';
      const isNextWorkerIsolated = options.env?.IS_NEXT_WORKER === 'true';
      const { hasHeap } = assertNodeFlags(
        [...execArgv, ...tokenize(nodeOptions)],
        preloadPath,
        { allowMissingHeap: isNextWorkerIsolated },
      );
      if (!hasHeap) {
        options = { ...options, execArgv: ['--max-old-space-size=768', ...execArgv] };
        assertNodeFlags([...options.execArgv, ...tokenize(nodeOptions)], preloadPath);
      }
    } catch {
      return ledger.reject('WORKER_ARGUMENT_BINDING');
    }

    let child;
    try {
      child = original.call(this, modulePath, args, options);
    } catch {
      return ledger.reject('WORKER_SPAWN_FAILURE');
    }

    ledger.start(child.pid);

    if (typeof child.kill === 'function') {
      const originalKill = child.kill;
      child.kill = function wrappedKill(signal) {
        if (signal === 'SIGINT') {
          try {
            beforeShutdown(child.pid);
            ledger.requestShutdown(child.pid, 'SIGINT');
          } catch {
            // Do not swallow ledger failure; if the child had not exited or sent hello,
            // exit reconciliation will still reject.
          }
        }
        return originalKill.apply(this, arguments);
      };
    }

    child.once('error', () => {
      try {
        ledger.error(child.pid);
      } catch {}
    });
    child.once('exit', (code, signal) => {
      try {
        beforeExit(child.pid);
        ledger.exit(child.pid, code, signal);
      } catch {
        try {
          ledger.reject('WORKER_EXIT_RECONCILIATION');
        } catch {}
      }
    });
    child.once('close', (code, signal) => {
      try {
        ledger.close(child.pid, code, signal);
      } catch {}
    });
    return child;
  };

  target.fork = wrapped;
  const blocked = [];
  for (const name of ['spawn', 'exec', 'execFile', 'spawnSync', 'execSync', 'execFileSync']) {
    if (typeof target[name] === 'function') {
      const value = target[name];
      const replacement = () => ledger.reject('UNREVIEWED_WORKER_LAUNCH');
      target[name] = replacement;
      blocked.push({ object: target, name, value, replacement });
    }
  }
  if (workerThreads) {
    assert.equal(typeof workerThreads.Worker, 'function');
    const value = workerThreads.Worker;
    const replacement = function () {
      return ledger.reject('UNREVIEWED_WORKER_THREAD');
    };
    workerThreads.Worker = replacement;
    blocked.push({ object: workerThreads, name: 'Worker', value, replacement });
  }

  return {
    restore() {
      const state = ledger.snapshot();
      assert.ok(state.finished && !state.failed, 'WORKER_RECONCILIATION_REQUIRED');
      assert.equal(target.fork, wrapped, 'WORKER_HOOK_REPLACED');
      target.fork = original;
      for (const item of blocked) {
        assert.equal(item.object[item.name], item.replacement, 'WORKER_HOOK_REPLACED');
        item.object[item.name] = item.value;
      }
    },
  };
}

module.exports = { assertNodeFlags, memoryRows, create, guardFork };
