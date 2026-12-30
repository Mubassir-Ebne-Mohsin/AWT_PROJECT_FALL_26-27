import test from 'node:test';
import assert from 'node:assert/strict';
import {workloadCellsV15} from './workload-contract-v15.mjs';
import {workloadFixtureV15,driveV15} from './workload-fixture-v15.mjs';
import {runWorkloadCellV15} from './workload-session-v15.mjs';
import {replayWorkloadCaptureV15} from './workload-evaluation-v15.mjs';
import {fakeClock} from './held-job-fixture-v5.mjs';

const cell = workloadCellsV15.find(c => c.mode === 'leak-after-done');
const persist = async () => ({durable: true});
async function capture({delay = 0, invalidSnapshot = false, hang = false} = {}) {
  const base = fakeClock();
  const clock = {...base, at(time, fn) {
    // The frozen V13 reproduction found a grace-window poll scheduled for 1503 ms.
    return base.at(time === 1503 ? time + delay : time, fn);
  }};
  const fixture = workloadFixtureV15(cell, {clock});
  const original = fixture.w.kernel.snapshot;
  fixture.w.kernel.snapshot = async () => {
    const body = await original();
    if (body.activeProcesses === 1) {
      if (hang) return new Promise(() => {});
      if (invalidSnapshot) return {...body, kernelMembership: false};
    }
    return body;
  };
  const r = await driveV15(runWorkloadCellV15({...fixture, cell, persist}), clock);
  return {r, profile: fixture.spawner.profile};
}
for (const delay of [0,23,24,30]) {
  test('survivor is terminated and joined when final poll shift is '+delay+' ms', async () => {
    const {r,profile} = await capture({delay});
    assert.equal(r.reason,'DONE');
    assert.deepEqual(r.faults,[]);
    assert.equal(r.forceUsed,true);
    assert.equal(r.closureVerified,true);
    const methods = r.rpcLog.map(x => x.request.method);
    assert.deepEqual(methods.slice(-4),['terminate','snapshot','closeChannels','release']);
    const grace = r.endedParentMs + cell.normalMs;
    const terminate = r.rpcLog.find(x => x.request.method === 'terminate');
    assert.ok(terminate.request.requestedMs >= grace);
    const cleanup = r.rpcLog.slice(methods.indexOf('fence'));
    assert.ok(cleanup.every(x => x.request.deadlineMs === r.cleanupDeadline));
    assert.ok(r.endParentMs < r.cleanupDeadline);
    assert.equal(replayWorkloadCaptureV15(JSON.parse(JSON.stringify(r)),profile,'INJECTED_TEST_NOT_PHYSICAL').rawReplay,true);
  });
}
test('invalid native snapshot stays a cleanup fault', async () => {
  const {r} = await capture({invalidSnapshot:true});
  assert.ok(r.faults.some(f => /^CLEANUP:(NATIVE_SNAPSHOT|RPC_REPLY)$/.test(f)), JSON.stringify(r.faults));
  if (r.faults.includes('CLEANUP:RPC_REPLY')) assert.ok(r.session.nativeFailures.length > 0);
  assert.equal(r.closureVerified,false);
});
test('unanswered native snapshot faults at the original hard deadline', async () => {
  const {r} = await capture({hang:true});
  assert.ok(r.faults.includes('CLEANUP:RPC_TIMEOUT:snapshot'));
  assert.equal(r.closureVerified,false);
  assert.equal(r.forceUsed,false);
  assert.equal(r.cleanupDeadline,r.endedParentMs+cell.cleanupMs);
  assert.ok(r.endParentMs >= r.cleanupDeadline);
});
