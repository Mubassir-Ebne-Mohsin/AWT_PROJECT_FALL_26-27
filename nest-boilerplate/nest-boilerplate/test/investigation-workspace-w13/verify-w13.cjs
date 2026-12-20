'use strict';

const assert = require('node:assert/strict');
const W = require('./workers-w13.cjs');

function verify({ rootPid, rootParentPid, runId, readCompletion, readMemory, readEvents, readHello }) {
  const seen = new Set();

  function json(text, max) {
    assert.equal(typeof text, 'string');
    assert.ok(Buffer.byteLength(text) <= max, 'WORKER_ARTIFACT_LIMIT');
    return JSON.parse(text);
  }

  function lines(text, { allowEmpty = false } = {}) {
    assert.equal(typeof text, 'string');
    assert.ok(Buffer.byteLength(text) <= 1048576, 'WORKER_ARTIFACT_LIMIT');
    if (allowEmpty && text === '') return [];
    assert.ok(text.endsWith('\n'), 'WORKER_TRUNCATED_ARTIFACT');
    return text.trim().split(/\r?\n/).map(JSON.parse);
  }

  function node(pid, parentPid, depth, expectedTerminationMode = 'NORMAL_EXIT') {
    assert.ok(depth <= 32 && seen.size < 128 && !seen.has(pid), 'WORKER_TREE_IDENTITY');
    seen.add(pid);

    const completed = json(readCompletion(pid), 1048576);
    const hello = json(readHello(pid), 8192);
    assert.equal(completed.runId, runId);
    assert.equal(completed.pid, pid);
    assert.equal(completed.parentPid, parentPid);
    assert.equal(completed.ledgerOwnerPid, pid);
    assert.equal(completed.status, 'PASSED');
    assert.equal(completed.failed, null);
    assert.equal(hello.runId, runId);
    assert.equal(hello.pid, pid);
    assert.equal(hello.parentPid, parentPid);
    assert.equal(hello.heapMiB, 768);
    assert.equal(hello.recorderStarted, true);
    assert.ok(Array.isArray(completed.workers) && completed.workers.length <= 32);

    const isSigintShutdown = expectedTerminationMode === 'PARENT_INITIATED_SIGINT';
    if (isSigintShutdown) {
      assert.equal(completed.terminationMode, 'PARENT_INITIATED_SIGINT', 'EXPECTED_SIGINT_TERMINATION_MODE');
      assert.equal(completed.reconciledByParentPid, parentPid, 'SIGINT_RECONCILER_MISMATCH');
    } else {
      assert.ok(
        completed.terminationMode === undefined || completed.terminationMode === 'NORMAL_EXIT',
        'UNEXPECTED_TERMINATION_MODE',
      );
    }

    const memoryText = readMemory(pid);
    const memory = lines(memoryText);
    W.memoryRows(memory, pid, parentPid);
    assert.equal(completed.samples, memory.length);
    assert.equal(completed.memoryBytes, Buffer.byteLength(memoryText));

    const events = lines(readEvents(pid), { allowEmpty: isSigintShutdown });
    if (!isSigintShutdown) {
      assert.ok(events.length > 0 && events.length <= 162, 'WORKER_EVENT_COUNT');
    } else {
      assert.ok(events.length <= 162, 'WORKER_EVENT_COUNT');
    }

    let last = -1;
    const starts = new Set();
    const states = new Map();
    const shutdownSignals = new Map();
    const childExits = new Map();
    let sawComplete = false;

    for (const [i, e] of events.entries()) {
      assert.equal(e.sequence, i + 1);
      assert.equal(e.parentPid, pid);
      assert.ok(Number.isFinite(e.observedParentMs) && e.observedParentMs >= last);
      last = e.observedParentMs;

      if (e.type === 'complete') {
        assert.ok(!isSigintShutdown, 'SIGINT_CHILD_MUST_NOT_HAVE_COMPLETE_EVENT');
        assert.equal(i, events.length - 1);
        assert.equal(e.workers, completed.workers.length);
        sawComplete = true;
        continue;
      }

      const prev = states.get(e.pid);
      if (e.type === 'start') {
        assert.equal(prev, undefined, 'WORKER_EVENT_ORDER');
        assert.ok(!starts.has(e.pid));
        starts.add(e.pid);
        states.set(e.pid, 'start');
      } else if (e.type === 'hello') {
        assert.equal(prev, 'start', 'WORKER_EVENT_ORDER');
        states.set(e.pid, 'hello');
      } else if (e.type === 'shutdown_signal') {
        assert.equal(prev, 'hello', 'WORKER_SHUTDOWN_SIGNAL_ORDER');
        assert.equal(e.signal, 'SIGINT', 'UNREVIEWED_SHUTDOWN_SIGNAL');
        assert.equal(shutdownSignals.has(e.pid), false, 'DUPLICATE_SHUTDOWN_SIGNAL');
        shutdownSignals.set(e.pid, 'SIGINT');
        states.set(e.pid, 'shutdown_signal');
      } else if (e.type === 'exit') {
        assert.ok(prev === 'hello' || prev === 'shutdown_signal', 'WORKER_EVENT_ORDER');
        const normalExit = e.code === 0 && e.signal === null;
        const requestedSigint =
          e.code === null && e.signal === 'SIGINT' && shutdownSignals.get(e.pid) === 'SIGINT';
        assert.ok(normalExit || requestedSigint, 'WORKER_EXIT_UNVERIFIED');
        childExits.set(e.pid, { code: e.code, signal: e.signal });
        states.set(e.pid, 'exit');
      } else if (e.type === 'close') {
        assert.equal(prev, 'exit', 'WORKER_EVENT_ORDER');
        const recorded = childExits.get(e.pid);
        assert.equal(e.code, recorded.code, 'WORKER_CLOSE_CODE_MISMATCH');
        assert.equal(e.signal, recorded.signal, 'WORKER_CLOSE_SIGNAL_MISMATCH');
        states.set(e.pid, 'close');
      } else {
        assert.fail('UNKNOWN_WORKER_EVENT');
      }
    }

    if (!isSigintShutdown) {
      assert.equal(sawComplete, true, 'WORKER_COMPLETE_EVENT_REQUIRED');
    }

    assert.equal(starts.size, completed.workers.length, 'WORKER_COUNT_MISMATCH');

    for (const child of completed.workers) {
      assert.ok(starts.has(child.pid) && states.get(child.pid) === 'close', 'WORKER_CHILD_NOT_CLOSED');
      assert.equal(child.parentPid, pid);
      assert.equal(child.hello?.pid, child.pid);
      assert.equal(child.hello?.parentPid, pid);
      assert.equal(child.hello?.recorderStarted, true);

      const normalChild = child.exit?.code === 0 && child.exit?.signal === null;
      const sigintChild =
        child.exit?.code === null &&
        child.exit?.signal === 'SIGINT' &&
        child.shutdownSignal === 'SIGINT' &&
        shutdownSignals.get(child.pid) === 'SIGINT';
      assert.ok(normalChild || sigintChild, 'WORKER_CHILD_EXIT_UNVERIFIED');
      assert.equal(child.close?.code, child.exit.code);
      assert.equal(child.close?.signal, child.exit.signal);

      const childMode = normalChild ? 'NORMAL_EXIT' : 'PARENT_INITIATED_SIGINT';
      node(child.pid, pid, depth + 1, childMode);
    }
  }

  node(rootPid, rootParentPid, 0, 'NORMAL_EXIT');
  assert.ok(seen.size >= 2, 'EXPECTED_BUILD_WORKER_MISSING');
  return { verified: true, processes: seen.size, rootPid, runId };
}

module.exports = { verify };
