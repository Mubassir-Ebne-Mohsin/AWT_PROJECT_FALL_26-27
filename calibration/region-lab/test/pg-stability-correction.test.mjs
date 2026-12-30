import {test} from 'node:test';
import assert from 'node:assert/strict';
import {plans,validateCell,loadPacket} from '../lib/pg-stability-core.mjs';
import {FakePool,VirtualTime,FakeEndpoint,rawFixture} from './pg-stability.synthetic.mjs';
const {PgDiagnosticPool}=await import(process.env.PG_CORRECTION_POOL ?? '../lib/pg-stability-correction-pool.mjs');
const {collectPgCell}=await import(process.env.PG_CORRECTION_COLLECTOR ?? '../lib/pg-stability-correction-collector.mjs');
const plan=plans()[0];
class EarlyTime extends VirtualTime {
 set=(fn,ms)=>{const id=++this.next;this.events.set(id,{at:this.t+Math.max(1,Math.floor(ms)),fn});return id;};
}
class CoarseTime extends VirtualTime {
 set=(fn,ms)=>{const id=++this.next;this.events.set(id,{at:this.t+Math.max(16,Math.ceil(ms/16)*16),fn});return id;};
}
async function collect(time,late=false){const endpoint=new FakeEndpoint(plan,time,{late});return time.drive(collectPgCell(plan,{kind:'synthetic',endpoint,host:{},receipt:{},sampleHost:async()=>({availableMiB:4096,acPower:true}),now:time.now,setTimer:time.set,clearTimer:time.clear}));}
test('advancing pool clock uses exactly one acquisition observation across record/event',async()=>{
 let tick=0;const messages=[],pool=new FakePool(),instrument=new PgDiagnosticPool({pool,cell:plan.cell,runId:'synthetic',generation:'g1',now:()=>++tick/100,emit:m=>messages.push(m)});
 await instrument.prewarm();for(let id=0;id<12;id++)instrument.accept({rootId:id,jobId:`r${id}`});const close=await instrument.close();assert.equal(close.openJobs,0);
 const rows=messages.filter(m=>m.type==='query-terminal').map(m=>m.record);assert.equal(rows.length,12);
 for(const q of rows){const match=e=>e.connectionId===q.connectionId&&e.acquisitionSequence===q.acquisitionSequence&&e.workerGeneration===q.workerGeneration;
 const acquisitions=messages.filter(e=>e.type==='acquire'&&match(e));assert.equal(acquisitions.length,1);assert.equal(acquisitions[0].atWorker,q.poolAcquireEventWorker);assert.ok(q.acquireBeginWorker<=q.poolAcquireEventWorker&&q.poolAcquireEventWorker<=q.acquireEndWorker);
 const releases=messages.filter(e=>e.type==='release'&&match(e));assert.equal(releases.length,1);assert.ok(releases[0].atWorker>=q.releaseBeginWorker&&releases[0].atWorker<=q.releaseEndWorker);
 }
});
test('fractional deadlines with early timer callbacks never send before schedule',async()=>{
 const raw=await collect(new EarlyTime());assert.equal(raw.collectorFailure,null);assert.equal(raw.clients.length,plan.roots.length);assert.equal(raw.queries.length,plan.roots.length);assert.equal(raw.cleanupComplete,true);
 for(const c of raw.clients){assert.equal(c.status,'success');assert.ok(c.sentParent>=c.scheduledParent,`early root ${c.id}`);assert.equal(c.scheduledParent,raw.anchorParent+plan.roots[c.id].scheduledMs);assert.ok(c.sentParent-c.scheduledParent<2);}
});
test('exact scheduling stays exact without extra delay',async()=>{const raw=await collect(new VirtualTime());for(const c of raw.clients)assert.equal(c.sentParent,c.scheduledParent);});
test('early callback correction preserves timeout even after late query finishes',async()=>{const raw=await collect(new EarlyTime(),true);const id=plan.roots.find(r=>r.scheduledMs>=5000).id;assert.equal(raw.clients[id].status,'timeout');assert.ok(raw.queries.some(q=>q.rootId===id));assert.ok(raw.clients[id].clientTerminalParent>=raw.clients[id].scheduledParent+1000);});
test('coarse wakeups expose lateness rather than backdate or clip sends',async()=>{
 const raw=await collect(new CoarseTime());const delays=raw.clients.map(c=>c.sentParent-c.scheduledParent).sort((a,b)=>a-b);assert.ok(delays.every(d=>d>=0));assert.ok(delays[Math.ceil(delays.length*.99)-1]>5);assert.equal(loadPacket().validity.maxSendLatenessP99Ms,5);
 const valid=rawFixture(plan);for(const c of valid.clients)c.sentParent=c.scheduledParent+16;const result=validateCell(valid,plan);assert.ok(result.reasons.includes('send lateness'));assert.equal(result.valid,false);
});
test('candidate refuses physical collection before endpoint startup',async()=>{let started=false;const endpoint={synthetic:false,start(){started=true;}};await assert.rejects(collectPgCell(plan,{kind:'physical',endpoint}),/CORRECTION_ENGINEERING_ONLY/);assert.equal(started,false);});
test('existing validator still rejects altered acquisition lineage and early sends',()=>{
 const a=rawFixture(plan);a.queries[0].poolAcquireEventWorker+=.0001;assert.ok(validateCell(a,plan).reasons.includes('pool event lineage'));
 const b=rawFixture(plan);b.clients[0].sentParent=b.clients[0].scheduledParent-.1;assert.ok(validateCell(b,plan).reasons.includes('unsent/expired root'));
});
