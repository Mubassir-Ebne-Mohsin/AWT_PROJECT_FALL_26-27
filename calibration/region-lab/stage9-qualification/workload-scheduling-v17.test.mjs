import test from 'node:test';
import assert from 'node:assert/strict';
import {collectHttpV17} from './real-workload-collector-v17.mjs';
import {fakeClock} from './held-job-fixture-v5.mjs';
import {driveV17} from './workload-fixture-v17.mjs';

async function capture({early=false,late=0,requests=12,responseDelay=0.1}={}) {
 const base=fakeClock();let callbacks=0,closed=false;const sent=[];
 const clock={now:base.now,step:base.step,at(t,fn){
   let actual=early?Math.max(base.now()+0.25,t-1):Math.max(base.now(),t)+late;
   return base.at(actual,()=>{callbacks++;fn();});
 }};
 const driver={request(id,done){sent.push({id,time:base.now()});const cancel=base.at(base.now()+responseDelay,()=>done({status:200,bodyVerified:true}));return cancel;},
 async close(){closed=true;},accounting:()=>({closed,requests:0,sockets:0})};
 const result=await driveV17(collectHttpV17({clock,driver,requests,emit(){}}),clock);
 return {result,sent,callbacks,base};
}
test('early wake-ups re-arm until the original scheduled time',async()=>{
 const {result}=await capture({early:true});
 assert.ok(result.roots.every(x=>x.sentMs>=x.scheduledMs));
});
test('coarse late wake-ups drain due work without accumulating one delay per request',async()=>{
 const {result,callbacks}=await capture({late:15.625,requests:100});
 assert.ok(result.roots.every(x=>x.outcome==='success'));
 assert.ok(Math.max(...result.roots.map(x=>x.sentMs-x.scheduledMs))<=15.625);
 assert.ok(callbacks<100);
});
test('a long stall preserves unsent outcomes and original deadlines',async()=>{
 const {result,sent}=await capture({late:1200,requests:4});
 assert.equal(sent.length,0);
 assert.ok(result.roots.every(x=>x.outcome==='unsent'&&x.sentMs===null));
 assert.deepEqual(result.roots.map(x=>x.scheduledMs),[0,10,20,30]);
});
test('early deadline timers cannot terminate a request before its deadline',async()=>{
 const {result}=await capture({early:true,requests:1,responseDelay:1000.1});
 assert.equal(result.roots[0].outcome,'timeout');
 assert.ok(result.roots[0].endMs>=1000);
});
test('a delayed callback preserves measured delay instead of clamping timestamps',async()=>{
 const {result}=await capture({late:60,requests:4});
 assert.equal(result.roots[0].sentMs,60);
 assert.equal(result.roots[0].scheduledMs,0);
 assert.ok(result.roots[0].sentMs-result.roots[0].scheduledMs>50);
});
