import {test} from 'node:test';
import assert from 'node:assert/strict';
import {plans,validateCell} from '../lib/pg-stability-core.mjs';
import {FakePool,VirtualTime,FakeEndpoint} from './pg-stability.synthetic.mjs';
import {PgDiagnosticPool} from '../lib/pg-stability-correction-pool.mjs';
const {collectPgCell}=await import(process.env.PG_CORRECTION_V2_COLLECTOR??'../lib/pg-stability-correction-v2-collector.mjs');
const plan=plans()[0];
class TrackingTime extends VirtualTime {
 expireCallbacks=0;
 set=(fn,ms)=>{const id=++this.next,isExpiry=ms>990&&ms<1000;this.events.set(id,{at:this.t+Math.max(1,Math.floor(ms)),fn:()=>{if(isExpiry)this.expireCallbacks++;fn();}});return id;};
}
async function run(time,endpoint=new FakeEndpoint(plan,time),now=time.now){return time.drive(collectPgCell(plan,{kind:'synthetic',endpoint,now,setTimer:time.set,clearTimer:time.clear,sampleHost:async()=>({availableMiB:4096,acPower:true})}));}
test('settled clients cancel expiry handles: zero dead timeout callbacks',async()=>{const t=new TrackingTime(),raw=await run(t);assert.equal(raw.clients.filter(c=>c.status==='success').length,plan.roots.length);assert.equal(t.expireCallbacks,0);assert.equal(t.events.size,0);});
test('completion boundary uses one observed instant for outcome and terminal timestamps',async()=>{
 const t=new VirtualTime(),e=new FakeEndpoint(plan,t);let burst=false,reads=0;
 const now=()=>t.now()+(burst?(reads++)*.02:0);
 e.send=job=>{e.onMessage({type:'admitted',rootId:job.rootId});t.set(()=>{burst=true;reads=0;e.onMessage({type:'query-terminal',record:{...e.fixture.queries[job.rootId],outcome:'success'}});burst=false;},999.97);};
 const raw=await run(t,e,now);for(const c of raw.clients){const q=raw.queries.find(q=>q.rootId===c.id);assert.equal(c.status,'success');assert.equal(c.clientTerminalParent,q.doneParent);assert.ok(c.clientTerminalParent<c.scheduledParent+1000);}
});
test('collection end rechecks an early finish callback against immutable full drain deadline',async()=>{
 const t=new VirtualTime(),original=t.set;let early=false;t.set=(fn,ms)=>{if(!early&&ms>17000&&ms<19000){early=true;return original(fn,ms-1.6);}return original(fn,ms);};
 const raw=await run(t);assert.equal(early,true);assert.ok(raw.endParent>=raw.anchorParent+18000);assert.equal(t.events.size,0);
});
test('multiple early wakeups converge without early sends or early timeouts',async()=>{
 const t=new VirtualTime();t.set=(fn,ms)=>{const id=++t.next;t.events.set(id,{at:t.t+Math.max(.1,ms-1.6),fn});return id;};
 const raw=await run(t,new FakeEndpoint(plan,t,{late:true}));assert.equal(raw.collectorFailure,null);for(const c of raw.clients)assert.ok(c.sentParent>=c.scheduledParent);const c=raw.clients.find(c=>c.status==='timeout'),q=raw.queries.find(q=>q.rootId===c.id);assert.ok(c.clientTerminalParent>=c.scheduledParent+1000);assert.ok(c.clientTerminalParent<c.scheduledParent+1002);assert.ok(c.clientTerminalParent<q.doneParent);assert.equal(t.events.size,0);
});
test('physical refusal variants leave endpoint, timers, signal and host untouched',async()=>{
 for(const options of [{},{kind:'synthetic',synthetic:false},{kind:'physical',synthetic:true}]){let effects=0;const endpoint={synthetic:options.synthetic??false,start(){effects++;}};const controller=new AbortController();controller.signal.addEventListener=()=>{effects++;};
 await assert.rejects(collectPgCell(plan,{kind:options.kind,endpoint,signal:controller.signal,setTimer(){effects++;},sampleHost(){effects++;}}),/CORRECTION_ENGINEERING_ONLY/);assert.equal(effects,0);assert.equal(endpoint.onMessage,undefined);}
});
test('corrected pool and collector compose valid evidence under advancing worker clock',async()=>{
 const t=new VirtualTime();let tick=0,instrument;const e={synthetic:true,options:{runId:'synthetic-pg',generation:'g1'},async start(){instrument=new PgDiagnosticPool({pool:new FakePool(),cell:plan.cell,runId:'synthetic-pg',generation:'g1',now:()=>t.now()+2000+(++tick)*.000001,emit:m=>e.onMessage(m)});return {prewarm:await instrument.prewarm(),timeOrigin:2};},async begin(){},async memory(){return {rssMiB:32};},send(job){instrument.accept(job);},async close(){return instrument.close();},async terminate(){}};
 const raw=await run(t,e);const v=validateCell(raw,plan);assert.deepEqual(v.reasons,[]);assert.equal(v.valid,true);assert.equal(raw.queries.length,plan.roots.length);assert.equal(t.events.size,0);
});
