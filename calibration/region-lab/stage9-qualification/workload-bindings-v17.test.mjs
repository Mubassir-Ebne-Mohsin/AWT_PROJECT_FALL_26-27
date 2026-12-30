import test from 'node:test';import assert from 'node:assert/strict';
import {workloadFixtureV17,driveV17} from './workload-fixture-v17.mjs';import {workloadCellsV17} from './workload-contract-v17.mjs';
import {runWorkloadCellV17} from './workload-session-v17.mjs';import {replayWorkloadCaptureV17,evaluateWorkloadCellV17} from './workload-evaluation-v17.mjs';
import {deriveClockMapping,summarizeMapping,NATIVE_CLOCK_DOMAIN,PARENT_CLOCK_DOMAIN} from './windows-clock-binding-v8.mjs';
import {fakeClock} from './held-job-fixture-v5.mjs';
const cell=workloadCellsV17[0],persist=async()=>({durable:true}),fixture=async options=>{const f=workloadFixtureV17(cell,options);return{f,r:await driveV17(runWorkloadCellV17({...f,cell,persist}),f.clock)};};
const remap=x=>{x.session.mapping=summarizeMapping(deriveClockMapping({samples:x.session.clockSamples,nativeDomain:NATIVE_CLOCK_DOMAIN,parentDomain:PARENT_CLOCK_DOMAIN,source:'INJECTED_TEST'}));};
for(const [name,mutate]of [
 ['all probe times shifted 10 seconds',x=>{for(const p of x.session.clockSamples){p.sendParentMs+=10000;p.recvParentMs+=10000;}remap(x);}],
 ['send time changed within original RTT',x=>{x.session.clockSamples[0].sendParentMs+=0.01;remap(x);}],
 ['receive time changed within original RTT',x=>{x.session.clockSamples.at(-1).recvParentMs+=0.01;remap(x);}],
 ['middle send observation changed without changing map',x=>{x.session.clockSamples[1].recvParentMs-=0.000001;x.session.clockSamples[2].sendParentMs-=0.000001;const old=JSON.stringify(x.session.mapping);remap(x);assert.equal(JSON.stringify(x.session.mapping),old);}],
 ['middle receive observation changed without changing map',x=>{x.session.clockSamples[2].recvParentMs-=0.000001;const old=JSON.stringify(x.session.mapping);remap(x);assert.equal(JSON.stringify(x.session.mapping),old);}],
 ['parent RPC deadline changed',x=>{x.rpcLog[0].request.deadlineMs+=1000;}],
 ['parent arm cutoff changed',x=>{const a=x.rpcLog.find(y=>y.request.method==='arm');a.request.payload.cutoffs.absoluteCutoffMs+=1000;a.reply.body.cutoffs.absoluteCutoffMs+=1000;}],
])test('R1 rejects '+name+' with unchanged captured exchanges',async()=>{const {f,r}=await fixture(),x=structuredClone(r);assert.equal(replayWorkloadCaptureV17(r,f.spawner.profile,'INJECTED_TEST_NOT_PHYSICAL').rawReplay,true);mutate(x);assert.throws(()=>replayWorkloadCaptureV17(x,f.spawner.profile,'INJECTED_TEST_NOT_PHYSICAL'));});
for(const [name,mutate]of [
 ['run ID',x=>{x.context.runId='wrong-case';}],['nonce',x=>{x.context.nonce='0'.repeat(32);}],['profile hash',x=>{x.profileSha256='0'.repeat(64);}],
])test('R2 rejects wrong '+name+' in replay and evaluation',async()=>{const {f,r}=await fixture(),x=structuredClone(r);mutate(x);assert.throws(()=>replayWorkloadCaptureV17(x,f.spawner.profile,'INJECTED_TEST_NOT_PHYSICAL'));assert.equal(evaluateWorkloadCellV17(cell,x,f.spawner.profile).sourceChecksPass,false);});
test('R2 requires a canonical branded profile for evaluation',async()=>{const {r}=await fixture();assert.equal(evaluateWorkloadCellV17(cell,r).sourceChecksPass,false);});
test('positive: advancing parent reads use exact wire observations without a tolerance',async()=>{const base=fakeClock();let reads=0;const clock={now:()=>base.now()+(++reads)*0.000001,at:(t,fn)=>base.at(t,fn),step:()=>base.step()};const {f,r}=await fixture({clock});assert.equal(r.closureVerified,true);let replay;assert.doesNotThrow(()=>{replay=replayWorkloadCaptureV17(r,f.spawner.profile,'INJECTED_TEST_NOT_PHYSICAL');});assert.equal(replay.rawReplay,true);assert.equal(evaluateWorkloadCellV17(cell,r,f.spawner.profile).sourceChecksPass,true);});
