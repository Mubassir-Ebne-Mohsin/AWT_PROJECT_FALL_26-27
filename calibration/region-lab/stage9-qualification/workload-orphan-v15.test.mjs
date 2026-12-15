import test from 'node:test';
import assert from 'node:assert/strict';
import {workloadCellsV15} from './workload-contract-v15.mjs';
import {workloadFixtureV15,driveV15} from './workload-fixture-v15.mjs';
import {runWorkloadCellV15} from './workload-session-v15.mjs';
import {replayWorkloadCaptureV15,evaluateWorkloadCellV15} from './workload-evaluation-v15.mjs';

const cell = workloadCellsV15.find(c => c.mode === 'orphan-after-intermediate-exit');
async function capture({replaceClose = false, loseDescendant = false} = {}) {
  const fixture = workloadFixtureV15(cell);
  const emit = fixture.w.kernel.emit;
  let intermediateClosed = false;
  fixture.w.kernel.emit = (bytes, ...rest) => {
    const message = JSON.parse(bytes);
    if (message.kind !== 'intermediate-closed') return emit(bytes, ...rest);
    intermediateClosed = true;
    if (!replaceClose) return emit(bytes, ...rest);
    const {reportedLeafPid, ...heartbeat} = message;
    return emit(Buffer.from(JSON.stringify({...heartbeat, kind: 'heartbeat'}) + '\n'), ...rest);
  };
  if (loseDescendant) {
    const snapshot = fixture.w.kernel.snapshot;
    fixture.w.kernel.snapshot = async () => {
      const body = await snapshot();
      return intermediateClosed && body.activeProcesses >= 2 ? {...body, activeProcesses: 1} : body;
    };
  }
  const live = await driveV15(runWorkloadCellV15({...fixture, cell, persist: async () => ({durable: true})}), fixture.clock);
  const result = JSON.parse(JSON.stringify(live));
  const profile = fixture.spawner.profile;
  return {result, replay: () => replayWorkloadCaptureV15(result,profile,'INJECTED_TEST_NOT_PHYSICAL'), evaluate: () => evaluateWorkloadCellV15(cell,result,profile)};
}
test('serialized orphan evidence with genuine close and later snapshot passes', async () => {
  const c = await capture();
  assert.equal(c.replay().rawReplay, true);
  assert.equal(c.evaluate().sourceChecksPass, true);
});
test('fabricated orphan time cannot stand in for a missing close event', async () => {
  const c = await capture({replaceClose: true});
  assert.equal(c.result.orphanAt, null);
  c.result.orphanAt = c.result.startParentMs;
  assert.throws(c.replay, /ORPHAN_CLOSE_EVENT/);
  assert.equal(c.evaluate().sourceChecksPass, false);
});
test('changing an existing orphan time fails binding to captured close', async () => {
  const c = await capture();
  c.result.orphanAt -= 1;
  assert.throws(c.replay, /ORPHAN_CLOSE_TIME/);
  assert.equal(c.evaluate().sourceChecksPass, false);
});
test('a moved snapshot timestamp fails binding to its native reply', async () => {
  const c = await capture();
  c.result.snapshots.find(x => x.body.activeProcesses >= 2).observedParentMs = c.result.orphanAt - 1;
  assert.throws(c.replay, /SNAPSHOT_SUMMARY/);
});
test('genuine close without a later surviving descendant fails replay', async () => {
  const c = await capture({loseDescendant: true});
  assert.ok(c.result.closureVerified);
  assert.throws(c.replay, /ORPHAN_NATIVE_ORDER/);
  assert.equal(c.evaluate().sourceChecksPass, false);
});
