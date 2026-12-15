/** Read-only source counterexamples. No process, Worker, listener or native execution. */
import assert from 'node:assert/strict';
import {workloadFixtureV11,driveV11} from '../../../calibration/region-lab/stage9-qualification/workload-fixture-v11.mjs';
import {runWorkloadCellV11} from '../../../calibration/region-lab/stage9-qualification/workload-session-v11.mjs';
import {workloadCellsV11} from '../../../calibration/region-lab/stage9-qualification/workload-contract-v11.mjs';
import {replayWorkloadCaptureV11,evaluateWorkloadCellV11} from '../../../calibration/region-lab/stage9-qualification/workload-evaluation-v11.mjs';
import {deriveClockMapping,summarizeMapping,NATIVE_CLOCK_DOMAIN,PARENT_CLOCK_DOMAIN} from '../../../calibration/region-lab/stage9-qualification/windows-clock-binding-v8.mjs';
const cell=workloadCellsV11[0],f=workloadFixtureV11(cell),r=await driveV11(runWorkloadCellV11({...f,cell,persist:async()=>({durable:true})}),f.clock);
const results=[],probe=(id,mutate)=>{const x=structuredClone(r);mutate(x);let replay;try{replay=replayWorkloadCaptureV11(x,f.spawner.profile,'INJECTED_TEST_NOT_PHYSICAL');}catch(e){replay={rejected:e.message};}const evaluation=evaluateWorkloadCellV11(cell,x);results.push({id,replay,sourceChecksPass:evaluation.sourceChecksPass});};
probe('baseline',()=>{});
probe('R1-clock-probes-shifted-10000ms',x=>{for(const p of x.session.clockSamples){p.sendParentMs+=10000;p.recvParentMs+=10000;}x.session.mapping=summarizeMapping(deriveClockMapping({samples:x.session.clockSamples,nativeDomain:NATIVE_CLOCK_DOMAIN,parentDomain:PARENT_CLOCK_DOMAIN,source:'INJECTED_TEST'}));});
probe('R2-wrong-case-context-and-profile',x=>{x.context={runId:'wrong-case',nonce:'0'.repeat(32)};x.profileSha256='0'.repeat(64);});
for(const x of results){assert.equal(x.replay.rawReplay,true,'Counterexample no longer reproduces: '+x.id);assert.equal(x.sourceChecksPass,true);}
console.log(JSON.stringify({verdict:'CHANGES_REQUIRED',scope:'INJECTED_COUNTEREXAMPLES_ONLY_NOT_PHYSICAL',results,nativeExecuted:false,receiptActivated:false},null,2));
