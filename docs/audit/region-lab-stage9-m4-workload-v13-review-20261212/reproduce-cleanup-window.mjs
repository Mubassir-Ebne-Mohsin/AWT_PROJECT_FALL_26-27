import assert from 'node:assert/strict';
import {workloadCellsV13} from '../../../calibration/region-lab/stage9-qualification/workload-contract-v13.mjs';
import {workloadFixtureV13,driveV13} from '../../../calibration/region-lab/stage9-qualification/workload-fixture-v13.mjs';
import {runWorkloadCellV13} from '../../../calibration/region-lab/stage9-qualification/workload-session-v13.mjs';
import {fakeClock} from '../../../calibration/region-lab/stage9-qualification/held-job-fixture-v5.mjs';

const cell = workloadCellsV13.find(c => c.mode === 'leak-after-done');
async function run(delay) {
  const base = fakeClock();
  // Move only the last grace-window poll timer. Leave the wire and kernel fixture alone.
  const clock = {...base, at(time, fn) { return base.at(time === 1503 ? time + delay : time, fn); }};
  const fixture = workloadFixtureV13(cell, {clock});
  const result = await driveV13(runWorkloadCellV13({...fixture, cell, persist: async () => ({durable:true})}), clock);
  return {
    delay, reason: result.reason, forceUsed: result.forceUsed,
    closureVerified: result.closureVerified, faults: result.faults,
    normalDeadline: result.endedParentMs + cell.normalMs,
    cleanupDeadline: result.cleanupDeadline,
    lastSuccessfulRpc: result.rpcLog.at(-1).request.method,
  };
}

const baseline = await run(0);
const delayed = await run(23);
assert.equal(baseline.forceUsed, true);
assert.equal(baseline.closureVerified, true);
assert.equal(delayed.forceUsed, false);
assert.equal(delayed.closureVerified, false);
assert.ok(delayed.faults.includes('CLEANUP:RPC_TIMEOUT:snapshot'));
console.log(JSON.stringify({baseline, delayed}, null, 2));
