import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {retainsWorkAfterStopV15} from './workload-lifecycle-v15.mjs';
import {workloadCellsV15} from './workload-contract-v15.mjs';
import {workloadFixtureV15,driveV15} from './workload-fixture-v15.mjs';
import {runWorkloadCellV15} from './workload-session-v15.mjs';
import {replayWorkloadCaptureV15,evaluateWorkloadCellV15} from './workload-evaluation-v15.mjs';
test('only root leak controls retain work on a normal stop',()=>{
 for(const mode of ['leak-after-done','orphan-after-intermediate-exit']){
  assert.equal(retainsWorkAfterStopV15({mode,role:'root',code:0}),true);
  assert.equal(retainsWorkAfterStopV15({mode,role:'leaf',code:0}),false);
  assert.equal(retainsWorkAfterStopV15({mode,role:'root',code:2}),false);
  assert.equal(retainsWorkAfterStopV15({mode,role:'root',code:3}),false);
 }
 for(const mode of ['healthy','power','http'])assert.equal(retainsWorkAfterStopV15({mode,role:'root',code:0}),false);
});
for(const mode of ['leak-after-done','orphan-after-intermediate-exit'])test(mode+' retains the root after stop until Job termination',async()=>{
 const cell=workloadCellsV15.find(x=>x.mode===mode),f=workloadFixtureV15(cell);
 const result=await driveV15(runWorkloadCellV15({...f,cell,persist:async()=>({durable:true})}),f.clock);
 const requested=result.rpcLog.find(x=>x.request.method==='requestStop').receivedParentMs;
 assert.ok(result.snapshots.some(x=>x.observedParentMs>=requested&&x.body.activeProcesses>=1&&x.body.rootExited===false));
 assert.equal(result.forceUsed,true);
 assert.equal(result.closureVerified,true);
 assert.equal(replayWorkloadCaptureV15(result,f.spawner.profile,'INJECTED_TEST_NOT_PHYSICAL').rawReplay,true);
});
test('the recorded V14 clean exit stays a failed forced-cleanup case',()=>{
 const url=new URL('../../../docs/audit/region-lab-stage9-m4-workload-v14-20261212/s9-m4-workload-v14-20261212-screen1/cell-4.json',import.meta.url);
 const a=JSON.parse(fs.readFileSync(url));
 assert.equal(a.result.closureVerified,true);
 assert.equal(a.result.forceUsed,false);
 assert.equal(a.evaluation.sourceChecksPass,false);
 assert.deepEqual(a.evaluation.failures,['CONTROL_OUTCOME_OR_CLOSURE']);
});
test('orphan exit before any surviving snapshot remains a failure',async()=>{
 const cell=workloadCellsV15.find(x=>x.mode==='orphan-after-intermediate-exit'),f=workloadFixtureV15(cell);
 const snapshot=f.w.kernel.snapshot;f.w.kernel.snapshot=async()=>{const x=await snapshot();return x.activeProcesses>=2?{...x,activeProcesses:1}:x;};
 const r=await driveV15(runWorkloadCellV15({...f,cell,persist:async()=>({durable:true})}),f.clock);
 assert.equal(evaluateWorkloadCellV15(cell,r,f.spawner.profile).sourceChecksPass,false);
 assert.throws(()=>replayWorkloadCaptureV15(r,f.spawner.profile,'INJECTED_TEST_NOT_PHYSICAL'),/ORPHAN_NATIVE_ORDER/);
});

test('clean exit modeled from the V14 observation is rejected without forced cleanup',async()=>{
 const cell=workloadCellsV15.find(x=>x.mode==='leak-after-done');
 const f=workloadFixtureV15(cell,{cleanExitAfterStop:true});
 const r=await driveV15(runWorkloadCellV15({...f,cell,persist:async()=>({durable:true})}),f.clock);
 assert.equal(r.closureVerified,true);assert.equal(r.forceUsed,false);
 assert.equal(evaluateWorkloadCellV15(cell,r,f.spawner.profile).sourceChecksPass,false);
});
