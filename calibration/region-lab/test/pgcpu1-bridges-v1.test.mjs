import test from 'node:test';
import assert from 'node:assert/strict';
import {PgCpu1WireBridge} from '../lib/pgcpu1-wire-bridge-v1.mjs';
import {PgCpu1WorkerBridge,samplePgCpu1Owned,validatePgCpu1SamplerReply,validatePgCpu1ContainmentReply,createPgCpu1OwnedTransport,PgCpu1OwnedBridgeLifecycle} from '../lib/pgcpu1-resource-bridges-v1.mjs';
import {pgCpu1LocalDuration,pgCpu1LocalNanoseconds,pgCpu1CausalCapture,validatePgCpu1CausalMonitoring} from '../lib/pgcpu1-physical-clock-contract-v1.mjs';
import {PGCPU1_SQL,PGCPU1_CHECKSUM,PGCPU1_SETTINGS,pgCpu1QueryCommand} from '../lib/pgcpu1-spec-v1.mjs';
import {PgCpu1FakeLifecycle} from '../lib/pgcpu1-lifecycle-v1.mjs';
const result=()=>({rowCount:1,rows:[{checksum:PGCPU1_CHECKSUM}]});
const context=role=>({runId:'bridges-test',generation:'cell-one',scopeToken:'scope-one',role,parentDomain:'parent',remoteDomain:`${role}-clock`,binarySha256:'a'.repeat(64)});
const members=[{role:'sql-worker',pid:100,creationToken:'created-one'},{role:'postgres',pid:200,creationToken:'created-two'}];
function endpoint(role,edit=()=>{},sharedClock=null){let seq=0,remote=10000;const clock=sharedClock??{now:0},requests=[];const clientSequences=new Map();
 const send=async request=>{requests.push(structuredClone(request));clock.now+=1;remote+=10;const base={clientId:request.payload.clientId,backendPid:request.payload.backendPid};let payload;
  if(request.op==='open')payload={clientId:request.payload.clientId,backendPid:request.payload.clientId==='c0'?1000:1001};
  else if(request.op==='set')payload={...base,applied:true,name:request.payload.name,value:request.payload.value};
  else if(request.op==='settings')payload={...base,settings:{...PGCPU1_SETTINGS}};
  else if(request.op==='oracle')payload={...base,result:result()};
  else if(request.op==='query'){const n=(clientSequences.get(base.clientId)??0)+1;clientSequences.set(base.clientId,n);payload={...base,result:result(),trace:{...base,...request.payload,clockDomain:`${role}-clock`,sequence:n,enqueuedMs:remote,reserveBeginMs:remote,reserveEndMs:remote+.1,queryBeginMs:remote+.2,queryEndMs:remote+1,releaseBeginMs:remote+1.1,releaseEndMs:remote+1.2}};}
  else if(request.op==='end')payload={...base,closed:true,remainingJobs:0};
  else if(request.op==='sample')payload={sample:{tick:request.payload.tick,availableMiB:4096,logicalCpus:12,capturedRemoteMs:remote+1},power:{helperSha256:'b'.repeat(64),queryId:request.requestId,acPower:'Online',rootExited:true,verifiedEmpty:true,remainingPids:[],capturedRemoteMs:remote+2}};
  else if(request.op==='stop')payload={stopped:true,scopeToken:request.scopeToken,cutoffParentMs:request.payload.cutoffParentMs};
  else payload={scopeToken:request.scopeToken,cutoffParentMs:request.payload.cutoffParentMs,brokerExited:true,brokerExitCode:0,listenerAbsent:true,unresolvedContainers:0,
    members:members.map(m=>({...m,proofRequestId:request.requestId,exited:true,verifiedEmpty:true,remainingPids:[]}))};
  const reply={...request,remoteSequence:++seq,remoteReceivedMs:remote,remoteSentMs:remote+3,payload};edit(reply,request);return reply;
 };
 const wire=new PgCpu1WireBridge({mode:'injected-fakes',context:context(role),send,now:()=>clock.now});return {wire,clock,requests};
}
const setCommands=['SET jit = off','SET max_parallel_workers_per_gather = 0',"SET work_mem = '16MB'","SET statement_timeout = '2000ms'"];
const show="SELECT current_setting('jit') AS jit, current_setting('max_parallel_workers_per_gather') AS max_parallel_workers_per_gather, current_setting('work_mem') AS work_mem, current_setting('statement_timeout') AS statement_timeout";
async function ready(worker,id='c0'){const client=worker.createClient({id});await client.connect();for(const text of setCommands)await client.query({text,values:[]});await client.query({text:show,values:[]});await client.query(pgCpu1QueryCommand());return client;}
test('local duration refuses cross-domain subtraction; causal interval does not estimate offset',()=>{
 assert.equal(pgCpu1LocalDuration(10000,10001,'remote','remote'),1);assert.throws(()=>pgCpu1LocalDuration(1,2,'a','b'),/LOCAL_DOMAIN/);
 const s=pgCpu1CausalCapture({parentDomain:'p',remoteDomain:'w',parentSentMs:2,parentReceivedMs:5,remoteReceivedMs:1000,remoteSentMs:1002},1001);
 assert.deepEqual([s.parentLowerMs,s.parentUpperMs],[2,5]);assert.equal(s.noOffsetEstimate,true);assert.equal(s.physicalClockVerified,false);
});
test('monitoring uses worst-case causal gaps and complete pre/post coverage',()=>{
 const rows=[{parentDomain:'p',parentLowerMs:90,parentUpperMs:95},{parentDomain:'p',parentLowerMs:1090,parentUpperMs:1095},{parentDomain:'p',parentLowerMs:2100,parentUpperMs:2105}];
 assert.equal(validatePgCpu1CausalMonitoring(rows,100,2100).valid,true);assert.throws(()=>validatePgCpu1CausalMonitoring(rows.slice(1),100,2100),/COVERAGE/);
 const x=structuredClone(rows);x[1].parentUpperMs=2095;assert.throws(()=>validatePgCpu1CausalMonitoring(x,100,2100),/GAP/);
});
test('wire request/reply binds scope/generation/IDs/role/binary and sequence',async()=>{
 for(const field of ['runId','generation','scopeToken','role','binarySha256','requestId','op','remoteSequence']){const r=endpoint('sampler',reply=>{reply[field]=field==='requestId'||field==='remoteSequence'?999:'wrong';});await assert.rejects(r.wire.call('sample',{}, {deadlineParentMs:100}),/WIRE_FAILED/);assert.equal(r.wire.snapshot().pending,1);}
});
test('parent clock failures retain ownership capture and unresolved request evidence',async()=>{
 let reads=0,captured=false;const e=endpoint('worker');const wire=new PgCpu1WireBridge({mode:'injected-fakes',context:context('worker'),now:()=>{if(++reads===3)throw Error('private clock');return 0;},send:r=>({...r,remoteSequence:1,remoteReceivedMs:10,remoteSentMs:11,payload:{backendPid:100}})});
 await assert.rejects(wire.call('open',{}, {deadlineParentMs:100,capture:()=>{captured=true;}}),/WIRE_FAILED/);assert(captured);assert(wire.snapshot().faults.includes('CLOCK'));assert.equal(wire.snapshot().pending,1);
});
test('late source reply is retained but cannot pass a tightened cleanup cutoff',async()=>{
 const e=endpoint('worker',(frame)=>{e.clock.now=60;});const p=e.wire.call('open',{}, {deadlineParentMs:100,capture:()=>{}});e.wire.freezeCleanupCutoff(50);
 await assert.rejects(p,/WIRE_FAILED/);assert.equal(e.wire.snapshot().records[0].status,'late');assert.equal(e.wire.snapshot().pending,0);
 await assert.rejects(e.wire.call('open',{}, {deadlineParentMs:70}),/FENCE|REQUEST/);
});
test('worker clients enforce fixed setup and query allowlists',async()=>{
 const e=endpoint('worker'),worker=new PgCpu1WorkerBridge({wire:e.wire,now:()=>e.clock.now,rootIds:['r0']});const c=worker.createClient({id:'c0'});await c.connect();
 await assert.rejects(c.query(pgCpu1QueryCommand()),/ORACLE_ORDER/);await assert.rejects(c.query({text:'DROP TABLE users',values:[]}),/SQL_ALLOWLIST/);
 for(const text of setCommands)await c.query({text,values:[]});await c.query({text:show,values:[]});await c.query(pgCpu1QueryCommand());
 worker.bindJob('c0',{rootId:'r0',jobId:'j0'});assert.equal((await c.query(pgCpu1QueryCommand())).rows[0].checksum,PGCPU1_CHECKSUM);assert.equal(worker.snapshot().traces.length,1);assert.equal(worker.snapshot().pendingJobs,0);
});
test('worker setup acknowledgement and real effective settings cannot be invented',async()=>{
 const a=endpoint('worker',(r,q)=>{if(q.op==='set')r.payload.applied=false;});const w=new PgCpu1WorkerBridge({wire:a.wire,now:()=>a.clock.now,rootIds:[]});const c=w.createClient({id:'c0'});await c.connect();await assert.rejects(c.query({text:setCommands[0],values:[]}),/WIRE_FAILED_set/);
 const b=endpoint('worker',(r,q)=>{if(q.op==='settings')r.payload.settings.jit='on';});const x=new PgCpu1WorkerBridge({wire:b.wire,now:()=>b.clock.now,rootIds:[]});await assert.rejects(ready(x),/WIRE_FAILED_settings/);
});
test('root/job registration, stable backend PID and trace lineage are enforced',async()=>{
 for(const edit of [r=>r.payload.trace.jobId='wrong',r=>r.payload.trace.backendPid=5,r=>r.payload.trace.clockDomain='foreign',r=>r.payload.trace.sequence=99,r=>r.payload.trace.releaseEndMs+=10]){
  const e=endpoint('worker',(r,q)=>{if(q.op==='query')edit(r);});const w=new PgCpu1WorkerBridge({wire:e.wire,now:()=>e.clock.now,rootIds:['r0']});const c=await ready(w);w.bindJob('c0',{rootId:'r0',jobId:'j0'});await assert.rejects(c.query(pgCpu1QueryCommand()),/WIRE_FAILED/);assert.equal(w.snapshot().pendingJobs,1);
 }
});
test('unregistered/replayed roots and duplicate backend connections are refused',async()=>{
 const e=endpoint('worker'),w=new PgCpu1WorkerBridge({wire:e.wire,now:()=>e.clock.now,rootIds:['r0']});const c=await ready(w);assert.throws(()=>w.bindJob('c0',{rootId:'foreign',jobId:'j0'}),/JOB/);w.bindJob('c0',{rootId:'r0',jobId:'j0'});await c.query(pgCpu1QueryCommand());assert.throws(()=>w.bindJob('c0',{rootId:'r0',jobId:'j1'}),/JOB/);
 const x=endpoint('worker',(r,q)=>{if(q.op==='open')r.payload.backendPid=1000;});const worker=new PgCpu1WorkerBridge({wire:x.wire,now:()=>x.clock.now,rootIds:[]});await worker.createClient({id:'c0'}).connect();await assert.rejects(worker.createClient({id:'c1'}).connect(),/WIRE_FAILED/);
});
test('sampler requires query ownership/helper identity, capture causality and resource gates',async()=>{
 const e=endpoint('sampler');const s=await samplePgCpu1Owned(e.wire,{tick:0,preflight:true,deadlineParentMs:100,expectedHelperSha256:'b'.repeat(64)});assert.equal(s.availableMiB,4096);assert.equal(s.physicalSampleVerified,false);
 for(const edit of [p=>p.power.remainingPids=[7],p=>p.power.queryId=999,p=>p.power.helperSha256='c'.repeat(64),p=>p.power.acPower='Offline',p=>p.sample.availableMiB=2047,p=>p.sample.capturedRemoteMs=0]){
  const x=endpoint('sampler',(r)=>edit(r.payload));await assert.rejects(samplePgCpu1Owned(x.wire,{tick:0,preflight:true,deadlineParentMs:100,expectedHelperSha256:'b'.repeat(64)}),/RESOURCE_|CAUSAL_CLOCK_|WIRE_FAILED_sample/);
 }
});
test('containment requires exact registered PID/creation-token membership and scoped cutoff',async()=>{
 const e=endpoint('containment');e.wire.freezeCleanupCutoff(100);const r=await e.wire.call('verify',{cutoffParentMs:100},{deadlineParentMs:100});const expected={scopeToken:'scope-one',cutoffParentMs:100,members};assert.equal(validatePgCpu1ContainmentReply(r,expected).cleanupComplete,true);
 for(const edit of [x=>x.payload.members.pop(),x=>x.payload.members[0].creationToken='old',x=>x.payload.members[0].pid=9,x=>x.payload.members[0].proofRequestId=99,x=>x.payload.members[0].remainingPids=[9],x=>x.payload.cutoffParentMs=101,x=>x.payload.listenerAbsent=false]){const x=structuredClone(r);edit(x);assert.throws(()=>validatePgCpu1ContainmentReply(x,expected),/RESOURCE_/);}
});
test('owned transport joins one stop/verify and refuses unknown work or unclosed clients',async()=>{
 const e=endpoint('worker'),w=new PgCpu1WorkerBridge({wire:e.wire,now:()=>e.clock.now,rootIds:[]}),c=await ready(w);const b=endpoint('containment');const t=createPgCpu1OwnedTransport({worker:w,samplerWire:endpoint('sampler',()=>{},e.clock).wire,containmentWire:b.wire,scopeToken:'scope-one',members});t.armCleanup(100);await c.end();const a=t.stopOwned({runId:'bridges-test'}),d=t.stopOwned({runId:'bridges-test'});assert.equal(a,d);await a;const proof=await t.verifyOwned({runId:'bridges-test'});assert.equal(proof.unresolvedContainers,0);assert.equal(proof.physicalCleanupVerified,false);assert.throws(()=>t.armCleanup(101),/CUTOFF_RESET/);
});
test('reviewed lifecycle composes with injected worker and containment bridges',async()=>{
 const e=endpoint('worker'),w=new PgCpu1WorkerBridge({wire:e.wire,now:()=>e.clock.now,rootIds:['r0']}),b=endpoint('containment',()=>{},e.clock);const t=createPgCpu1OwnedTransport({worker:w,samplerWire:endpoint('sampler',()=>{},e.clock).wire,containmentWire:b.wire,scopeToken:'scope-one',members});
 const timers=new Map();let next=0;const life=new PgCpu1OwnedBridgeLifecycle({mode:'synthetic-injected-fakes',runId:'bridges-test',transport:t,now:()=>e.clock.now,setTimer:(fn,ms)=>{timers.set(++next,{fn,ms});return next;},clearTimer:n=>timers.delete(n)});
 await life.start();t.bindJob('c0',{rootId:'r0',jobId:'j0'});await life.execute({clientId:'c0',jobId:'j0'});const clean=await life.stop();assert.equal(clean.cleanupComplete,true);assert.equal(clean.physicalCleanupVerified,false);assert.equal(timers.size,0);
});

test('BigInt conversion subtracts the local origin before numeric conversion',()=>{const base=9007199254740993000000n;assert.equal(pgCpu1LocalNanoseconds(base,base+1234567n,'w').localMs,1.234567);assert.throws(()=>pgCpu1LocalNanoseconds(base,base-1n,'w'),/COUNTER/);});
test('bridge rejects concurrent per-client query commands and unarmed close',async()=>{const e=endpoint('worker'),w=new PgCpu1WorkerBridge({wire:e.wire,now:()=>e.clock.now,rootIds:[]}),c=w.createClient({id:'c0'});await c.connect();const first=c.query({text:setCommands[0],values:[]});await assert.rejects(c.query({text:setCommands[1],values:[]}),/CLIENT_BUSY/);await first;await assert.rejects(c.end(),/UNARMED_CLOSE/);});
test('a clean containment reply cannot hide unclosed worker clients',async()=>{const e=endpoint('worker'),w=new PgCpu1WorkerBridge({wire:e.wire,now:()=>e.clock.now,rootIds:[]});await ready(w);const b=endpoint('containment',()=>{},e.clock),t=createPgCpu1OwnedTransport({worker:w,samplerWire:endpoint('sampler',()=>{},e.clock).wire,containmentWire:b.wire,scopeToken:'scope-one',members});t.armCleanup(1000);await t.stopOwned({runId:'bridges-test'});await assert.rejects(t.verifyOwned({runId:'bridges-test'}),/WORKER_UNRESOLVED/);});
test('automatic startup failure arms cleanup once before any worker close',async()=>{const e=endpoint('worker',(r,q)=>{if(q.op==='settings')r.payload.settings.jit='on';}),w=new PgCpu1WorkerBridge({wire:e.wire,now:()=>e.clock.now,rootIds:[]}),b=endpoint('containment',()=>{},e.clock),t=createPgCpu1OwnedTransport({worker:w,samplerWire:endpoint('sampler',()=>{},e.clock).wire,containmentWire:b.wire,scopeToken:'scope-one',members});const timers=new Map();let n=0;const life=new PgCpu1OwnedBridgeLifecycle({mode:'synthetic-injected-fakes',runId:'bridges-test',transport:t,now:()=>e.clock.now,setTimer:(fn,ms)=>{timers.set(++n,{fn,ms});return n;},clearTimer:i=>timers.delete(i)});await assert.rejects(life.start(),/START_FAILED/);const s=life.snapshot();assert.equal(s.bridgeArmFailure,false);assert(s.bridgeCutoffParentMs>0);assert(e.requests.some(r=>r.op==='end'));assert.equal(s.cleanup.cleanupComplete,false);assert(s.issues.includes('CLEANUP_UNCERTAIN'));assert.equal(b.requests.filter(r=>r.op==='stop').length,1);});

test('unresolved sampler ownership prevents a clean transport proof',async()=>{
 const e=endpoint('worker'),w=new PgCpu1WorkerBridge({wire:e.wire,now:()=>e.clock.now,rootIds:[]});
 const sampler=new PgCpu1WireBridge({mode:'injected-fakes',context:context('sampler'),send:()=>new Promise(()=>{}),now:()=>e.clock.now});
 void sampler.call('sample',{}, {deadlineParentMs:100});await Promise.resolve();
 const b=endpoint('containment',()=>{},e.clock),t=createPgCpu1OwnedTransport({worker:w,samplerWire:sampler,containmentWire:b.wire,scopeToken:'scope-one',members});t.armCleanup(1000);await t.stopOwned({runId:'bridges-test'});await assert.rejects(t.verifyOwned({runId:'bridges-test'}),/SAMPLER_UNRESOLVED/);assert.equal(sampler.snapshot().pending,1);
});

test('invalid power ownership remains unresolved even after a source reply',async()=>{const e=endpoint('sampler',r=>r.payload.power.remainingPids=[7]);await assert.rejects(samplePgCpu1Owned(e.wire,{tick:0,preflight:true,deadlineParentMs:100,expectedHelperSha256:'b'.repeat(64)}),/WIRE_FAILED_sample/);assert.equal(e.wire.snapshot().pending,1);assert.equal(e.wire.snapshot().faults.length,1);});

test('a locally ordered query trace must finish before its source reply',async()=>{const e=endpoint('worker',(r,q)=>{if(q.op==='query')for(const k of ['enqueuedMs','reserveBeginMs','reserveEndMs','queryBeginMs','queryEndMs','releaseBeginMs','releaseEndMs'])r.payload.trace[k]+=10;}),w=new PgCpu1WorkerBridge({wire:e.wire,now:()=>e.clock.now,rootIds:['r0']}),c=await ready(w);w.bindJob('c0',{rootId:'r0',jobId:'j0'});await assert.rejects(c.query(pgCpu1QueryCommand()),/WIRE_FAILED/);assert.equal(w.snapshot().pendingJobs,1);});

test('monitoring never invents a shared domain for unlabelled captures',()=>{assert.throws(()=>validatePgCpu1CausalMonitoring([{parentLowerMs:0,parentUpperMs:1},{parentLowerMs:99,parentUpperMs:100}],2,99),/MONITOR_DOMAIN/);});

test('setup evidence must match the connected persistent backend for each operation',async()=>{for(const op of ['set','settings','oracle']){const e=endpoint('worker',(r,q)=>{if(q.op===op){r.payload.clientId='c1';r.payload.backendPid=9999;}}),w=new PgCpu1WorkerBridge({wire:e.wire,now:()=>e.clock.now,rootIds:[]});await assert.rejects(ready(w),new RegExp('WIRE_FAILED_'+op));assert.equal(w.snapshot().wire.pending,1);assert.equal(w.snapshot().wire.faults.length,1);assert.equal(w.snapshot().clients[0].oracle,false);}});
test('rejected sampler helper identity cannot be hidden by clean containment',async()=>{for(const field of ['queryId','helperSha256','capturedRemoteMs']){const e=endpoint('worker'),w=new PgCpu1WorkerBridge({wire:e.wire,now:()=>e.clock.now,rootIds:[]}),sampler=endpoint('sampler',r=>{r.payload.power[field]=field==='helperSha256'?'c'.repeat(64):999;},e.clock),b=endpoint('containment',()=>{},e.clock);await assert.rejects(samplePgCpu1Owned(sampler.wire,{tick:0,preflight:true,deadlineParentMs:100,expectedHelperSha256:'b'.repeat(64)}),/WIRE_FAILED_sample/);assert.equal(sampler.wire.snapshot().pending,1);const t=createPgCpu1OwnedTransport({worker:w,samplerWire:sampler.wire,containmentWire:b.wire,scopeToken:'scope-one',members});t.armCleanup(1000);await t.stopOwned({runId:'bridges-test'});await assert.rejects(t.verifyOwned({runId:'bridges-test'}),/SAMPLER_UNRESOLVED/);}});

test('causal capture rejects an event before remote receipt independently of sampler guards',()=>{assert.throws(()=>pgCpu1CausalCapture({parentDomain:'p',remoteDomain:'r',parentSentMs:1,parentReceivedMs:2,remoteReceivedMs:10,remoteSentMs:12},9),/BRACKET/);});
