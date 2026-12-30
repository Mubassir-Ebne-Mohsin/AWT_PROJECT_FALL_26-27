import test from 'node:test';
import assert from 'node:assert/strict';
import { createPgCpu1NativeLifetimeBackend } from '../lib/pgcpu1-native-lifetime-journal-v1.mjs';

// Engineering fakes only. These tests demonstrate existing contract boundaries;
// they do not assert that Windows supplied any event or that ETW was run.
async function fixture(role = 'parent', options = {}) {
  const identity = { imageId: 'owned', role, pid: 700, threadId: role === 'parent' ? 0 : 1,
    creationToken: 'birth-700', nonce: 'private-owned' };
  const context = { runId: 'boundary-only', generation: 'one', scopeToken: 'owned-scope' };
  let callback, seq = 0, clock = 1, closed = 0;
  const source = { async open(request) {
    callback = request.onEvent;
    return { armed: true, beforeCreate: options.beforeCreate ?? role !== 'parent', beforePhase: true,
      async attach(image) { return { owned: true, identity: image, baselineComplete: true,
        baselinePaths: ['C:/owned/program.exe'] }; },
      async barrier({ identity: image }) { return { identity: image, sequence: seq,
        lostEvents: 0, complete: options.watermarkComplete ?? true }; },
      async close() { closed++; options.duringClose?.(emit); return { closed: true }; }
    };
  } };
  function emit(fields) {
    callback({ key: 'owned-key', ...context, sequence: ++seq, observedParentMs: clock++,
      pid: identity.pid, threadId: identity.threadId, creationToken: identity.creationToken, ...fields });
  }
  const backend = createPgCpu1NativeLifetimeBackend({ source, now: () => clock });
  const session = await backend.arm({ role, key: 'owned-key', context, metadata: {}, deadlineParentMs: 100 });
  return { identity, session, emit, get closed() { return closed; } };
}

test('a flushed-but-unproven live source cannot pass the current watermark gate', async () => {
  const f = await fixture('parent', { watermarkComplete: false });
  await f.session.attach(f.identity);
  await assert.rejects(f.session.observe({ stage: 'before-exposure', deadlineParentMs: 100 }), /WATERMARK/);
});

test('after-birth attach is refused for a persistent child despite before-phase readiness', async () => {
  const f = await fixture('sql-worker', { beforeCreate: false });
  assert.equal(f.session.armed, false);
  await assert.rejects(f.session.attach(f.identity), /ATTACH_ONCE/);
  await f.session.close({ deadlineParentMs: 100 });
  assert.equal(f.closed, 1);
});

test('a parent baseline provides continuity but never claims the pre-existing birth', async () => {
  const f = await fixture();
  await f.session.attach(f.identity);
  const row = await f.session.observe({ stage: 'before-exposure', deadlineParentMs: 100 });
  assert.equal(row.complete, true);
  assert.equal(row.armedBeforeCreate, false);
  assert.equal(row.fullLifetime, false);
});

test('Node worker identity cannot silently be replaced with the native OS event thread ID', async () => {
  const f = await fixture('sql-worker');
  await f.session.attach(f.identity);
  f.emit({ kind: 'start', threadId: 9812 });
  const row = await f.session.observe({ stage: 'image-start', deadlineParentMs: 100 });
  assert.equal(row.complete, false);
  assert(row.faults.some(x => x.includes('PID_REUSE')));
});

test('events delivered during source close are rejected rather than certified as a sealed trace', async () => {
  const f = await fixture('parent', { duringClose: emit => emit({ kind: 'module', path: 'C:/owned/late.dll' }) });
  await f.session.attach(f.identity);
  await f.session.close({ deadlineParentMs: 100 });
  const snapshot = f.session.snapshot();
  assert.equal(snapshot.events.length, 0);
  assert(snapshot.faults.some(x => x.includes('EVENT_CONTEXT')));
});

test('an exit-only ephemeral trace is not accepted as a full lifetime', async () => {
  const f = await fixture('power-helper');
  await f.session.attach(f.identity);
  f.emit({ kind: 'exit' });
  await assert.rejects(f.session.observe({ stage: 'image-end', deadlineParentMs: 100 }), /LIFETIME/);
  assert(f.session.snapshot().faults.some(x => x.includes('DUPLICATE_EXIT')));
});

test('a complete synthetic ephemeral lifetime retains every module event', async () => {
  const f = await fixture('power-helper');
  await f.session.attach(f.identity);
  f.emit({ kind: 'start' });
  f.emit({ kind: 'module', path: 'C:/owned/transient.dll' });
  f.emit({ kind: 'exit' });
  const row = await f.session.observe({ stage: 'image-end', deadlineParentMs: 100 });
  assert.equal(row.complete, true);
  assert.equal(row.fullLifetime, true);
  assert(row.paths.includes('C:/owned/transient.dll'));
  assert.deepEqual(row.events.map(x => x.kind), ['start', 'module', 'exit']);
});

test('loss stays disqualifying even when the live source asserts a complete barrier', async () => {
  const f = await fixture();
  await f.session.attach(f.identity);
  f.emit({ kind: 'lost' });
  const row = await f.session.observe({ stage: 'after-drain', deadlineParentMs: 100 });
  assert.equal(row.complete, false);
  assert.equal(row.lostEvents, 1);
});
