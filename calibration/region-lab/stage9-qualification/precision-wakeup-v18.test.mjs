import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createPrecisionWakeupV18,PRECISION_LIMITS_V18} from './precision-wakeup-v18.mjs';
import {collectHttpV18} from './real-workload-collector-v18.mjs';
function fixture({quantum=15.625,immediateStep=0.1,earlyTimers=false,limits={}}={}){
 let time=0,id=0;const queue=new Map(),history=[];
 const add=(kind,t,fn)=>{const h=++id;queue.set(h,{kind,t,fn});history.push({kind,t,fn});return h;};
 const io={now:()=>time,setTimer:(fn,delay)=>add('timer',earlyTimers?time+Math.max(0.1,delay-1):Math.max(time+0.1,Math.ceil((time+delay)/quantum)*quantum),fn),clearTimer:h=>queue.delete(h),setImmediate:fn=>add('immediate',time+immediateStep,fn),clearImmediate:h=>queue.delete(h)};
 const wake=createPrecisionWakeupV18(io,limits);
 const step=()=>{const next=[...queue].sort((a,b)=>a[1].t-b[1].t||a[0]-b[0])[0];if(!next)return false;queue.delete(next[0]);time=Math.max(time,next[1].t);next[1].fn();return true;};
 return {wake,io,queue,history,step,set:t=>{time=t;},now:()=>time};
}
function drain(f,max=10000){let count=0;while(f.step())assert.ok(++count<=max,'bounded fake schedule');}
test('coarse-timer model yields precise guarded wake-ups without an early callback',()=>{
 const f=fixture();const sends=[];for(const t of [0,10,31,100])f.wake.at(t,()=>sends.push({t,actual:f.now()}));drain(f);
 assert.equal(sends.length,4);assert.ok(sends.every(x=>x.actual>=x.t&&x.actual-x.t<0.11));assert.equal(f.wake.diagnostics().active,0);assert.ok(f.wake.diagnostics().immediatePolls>0);
});
test('even early coarse timers re-arm against the original deadline',()=>{
 const f=fixture({earlyTimers:true});let actual;f.wake.at(100,()=>{actual=f.now();});drain(f);assert.ok(actual>=100);assert.ok(actual<100.11);
});
test('overdue wake-up is asynchronous and keeps actual late time',()=>{
 const f=fixture();f.set(80);let actual;f.wake.at(10,()=>{actual=f.now();});assert.equal(actual,undefined);f.step();assert.ok(actual>=80);
});
test('cancellation removes a far timer and blocks stale callbacks',()=>{
 const f=fixture();let calls=0;const cancel=f.wake.at(100,()=>calls++),stale=f.history[0].fn;cancel();stale();drain(f);assert.equal(calls,0);assert.equal(f.queue.size,0);assert.equal(f.wake.diagnostics().active,0);
});
test('cancellation removes near polling and close cancels all tasks',()=>{
 const f=fixture();let calls=0;const cancel=f.wake.at(10,()=>calls++);f.step();cancel();f.wake.at(100,()=>calls++);f.wake.at(5,()=>calls++);f.wake.close();drain(f);assert.equal(calls,0);assert.equal(f.queue.size,0);assert.equal(f.wake.diagnostics().active,0);assert.throws(()=>f.wake.at(1,()=>{}),/WAKEUP_CLOSED/);
});
test('duplicate timer callbacks cannot create multiple polling chains or fire twice',()=>{
 const f=fixture();let calls=0;f.wake.at(100,()=>calls++);const stale=f.history[0].fn;f.step();const size=f.queue.size;stale();assert.equal(f.queue.size,size);drain(f);stale();assert.equal(calls,1);
});
test('per-wake polling budget falls back to guarded timers and preserves lateness',()=>{
 const f=fixture({limits:{pollsPerWake:2}});let actual;f.wake.at(10,()=>{actual=f.now();});drain(f);const diag=f.wake.diagnostics();assert.equal(diag.immediatePolls,2);assert.ok(diag.fallbackWakeups>0);assert.equal(actual,15.625);assert.ok(actual>10);
});
test('each wake keeps its allowance after earlier wake-ups consume theirs',()=>{
 const f=fixture({limits:{pollsPerWake:200}});let calls=0;
 const next=()=>{if(++calls<6)f.wake.at(f.now()+10,next);};f.wake.at(10,next);drain(f);
 assert.equal(calls,6);assert.ok(f.wake.diagnostics().immediatePolls>200);assert.equal(f.wake.diagnostics().fallbackWakeups,0);
});
test('frozen-clock callbacks stop explicitly at the hard per-wake bound',()=>{
 const f=fixture({immediateStep:0,limits:{pollsPerWake:2,callbacksPerWake:5}});f.io.now=()=>0;f.wake.at(10,()=>assert.fail('early completion'));assert.throws(()=>drain(f),/WAKEUP_CALLBACK_BUDGET/);assert.equal(f.wake.diagnostics().closed,true);assert.equal(f.queue.size,0);
});
test('lifetime registration bound includes cancelled registrations and derived work stays finite',()=>{
 const f=fixture({limits:{maxRegistrations:3,pollsPerWake:2,callbacksPerWake:5}});
 for(let i=0;i<3;i++)f.wake.at(10,()=>{})();
 assert.throws(()=>f.wake.at(10,()=>{}),/WAKEUP_REGISTRATION_LIMIT/);
 const diag=f.wake.diagnostics();assert.equal(diag.registrations,3);assert.equal(diag.maximumLifetimePolls,6);assert.equal(diag.maximumLifetimeCallbacks,18);assert.equal(diag.active,0);
});
test('invalid limits, deadlines, backward clocks and capacity fail explicitly',()=>{
 const f=fixture({limits:{maxActive:1}});assert.throws(()=>createPrecisionWakeupV18(f.io,{maxRegistrations:PRECISION_LIMITS_V18.maxRegistrations+1}),/WAKEUP_LIMIT/);assert.throws(()=>createPrecisionWakeupV18(f.io,{unexpected:1}),/WAKEUP_LIMIT/);
 assert.throws(()=>f.wake.at(NaN,()=>{}),/WAKEUP_ARGUMENT/);assert.throws(()=>f.wake.at(30001,()=>{}),/WAKEUP_ARGUMENT/);f.wake.at(10,()=>{});assert.throws(()=>f.wake.at(12,()=>{}),/WAKEUP_ACTIVE_LIMIT/);f.io.now=()=>-1;assert.throws(()=>f.step(),/WAKEUP_CLOCK/);assert.equal(f.queue.size,0);
});
test('injected collector integration keeps absolute deadlines, successful roots and no pending handles',async()=>{
 const f=fixture();let closed=false,finished=false,result,error;const driver={request(id,done){return f.io.setImmediate(()=>done({status:200,bodyVerified:true}));},async close(){closed=true;},accounting:()=>({closed,requests:0,sockets:0})};
 // The injected response cancel is an actual cancellation function, as in the live provider.
 driver.request=(id,done)=>{const h=f.io.setImmediate(()=>done({status:200,bodyVerified:true}));return()=>f.io.clearImmediate(h);};
 collectHttpV18({clock:f.wake,driver,requests:12,emit(){}}).then(v=>{result=v;finished=true;},e=>{error=e;finished=true;});
 for(let i=0;i<3000&&!finished;i++){await Promise.resolve();if(!finished)f.step();}
 if(error)throw error;assert.equal(finished,true);assert.equal(result.roots.length,12);assert.ok(result.roots.every(x=>x.outcome==='success'&&x.sentMs>=x.scheduledMs&&x.sentMs-x.scheduledMs<0.11&&x.endMs<=x.scheduledMs+1000));assert.equal(f.queue.size,0);assert.equal(f.wake.diagnostics().active,0);f.wake.close();
});
test('live entry uses the bounded driver with finally cleanup and diagnostic capture',()=>{
 const text=fs.readFileSync(new URL('./real-workload-entry-v18.mjs',import.meta.url),'utf8');assert.match(text,/clock:wakeup/);assert.ok(text.includes('finally{wakeup.close();}'));assert.ok(text.includes('wakeups:wakeup.diagnostics()'));assert.ok(text.includes('assertChildAuthorityV18(authority)'));
});

test('failed timer registration closes the driver and cancels other handles',()=>{const f=fixture();f.wake.at(10,()=>{});f.io.setTimer=()=>{throw Error('INJECTED_TIMER_FAILURE');};assert.throws(()=>f.wake.at(100,()=>{}),/INJECTED_TIMER_FAILURE/);assert.equal(f.queue.size,0);assert.equal(f.wake.diagnostics().closed,true);assert.equal(f.wake.diagnostics().active,0);});

test('fallback diagnostics timestamp the original deadline and exhaustion without clamping',()=>{
 const f=fixture({limits:{pollsPerWake:2}});f.wake.at(10,()=>{});drain(f);const diag=f.wake.diagnostics();
 assert.equal(diag.firstFallback.reason,'PER_WAKE_POLL_LIMIT');assert.equal(diag.firstFallback.registration,1);assert.equal(diag.firstFallback.localPolls,2);assert.equal(diag.firstFallback.totalPolls,2);assert.ok(diag.firstFallback.observedMs>0&&diag.firstFallback.observedMs<10);assert.equal(diag.firstFallback.deadlineMs,10);assert.equal(diag.lastFallback.deadlineMs,10);assert.equal(Object.isFrozen(diag.firstFallback),true);
});
function sustainedFixture(stepMs){
 let time=0,id=0;const queue=new Map();
 const add=(t,fn)=>{const handle=++id;queue.set(handle,{t,fn});return handle;};
 const io={now:()=>time,setTimer:(fn,delay)=>add(Math.max(time+stepMs,Math.ceil((time+delay)/15.625)*15.625),fn),clearTimer:h=>queue.delete(h),setImmediate:fn=>add(time+stepMs,fn),clearImmediate:h=>queue.delete(h)};
 const wake=createPrecisionWakeupV18(io);
 const step=()=>{let selected=null,when=Infinity;for(const [handle,row]of queue)if(row.t<when){selected=handle;when=row.t;}if(selected===null)return false;const row=queue.get(selected);queue.delete(selected);time=when;row.fn();return true;};
 return {wake,step,now:()=>time,pending:()=>queue.size,rawAt:add,rawCancel:h=>queue.delete(h)};
}
test('full-duration high-rate: 4001 registrations cover 2000 dispatches and 22 seconds beyond the old ten-million ceiling',t=>{
 const f=sustainedFixture(1/1024);let sent=0,responses=0,finished=false,maxLag=0,steps=0;
 const dispatch=()=>{const scheduled=sent*10;maxLag=Math.max(maxLag,f.now()-scheduled);assert.ok(f.now()>=scheduled);sent++;
  const cancelDeadline=f.wake.at(scheduled+1000,()=>assert.fail('deadline fired before injected successful response'));
  f.rawAt(f.now()+0.25,()=>{cancelDeadline();responses++;});
  if(sent<2000)f.wake.at(sent*10,dispatch);
 };
 f.wake.at(22000,()=>{finished=true;f.wake.close();});f.wake.at(0,dispatch);
 while(!finished&&f.step())if(++steps>23000000)assert.fail('unexpected schedule expansion');
 const diag=f.wake.diagnostics();assert.equal(finished,true);assert.equal(sent,2000);assert.equal(responses,2000);assert.ok(maxLag<=1/1024);assert.equal(f.now(),22000);assert.equal(diag.registrations,4001);assert.ok(diag.immediatePolls>10000000);assert.ok(diag.immediatePolls<=diag.maximumLifetimePolls);assert.ok(diag.callbacks<=diag.maximumLifetimeCallbacks);assert.equal(diag.fallbackWakeups,0);assert.equal(diag.active,0);assert.equal(f.pending(),0);t.diagnostic(JSON.stringify({scope:'INJECTED_ONLY',...diag,scheduledRequests:sent,successfulResponses:responses,maxLagMs:maxLag,virtualElapsedMs:f.now(),heapLimitMiB:96}));
});
test('full-duration collector integration covers all 2000 roots with original deadlines and no timer/resource leaks',async()=>{
 const f=sustainedFixture(1);let closed=false,finished=false,result,error;
 const driver={request(id,done){const h=f.rawAt(f.now()+0.25,()=>done({status:200,bodyVerified:true}));return()=>f.rawCancel(h);},async close(){closed=true;},accounting:()=>({closed,requests:0,sockets:0})};
 collectHttpV18({clock:f.wake,driver,emit(){}}).then(v=>{result=v;finished=true;},e=>{error=e;finished=true;});
 for(let i=0;i<30000&&!finished;i++){await Promise.resolve();if(!finished)f.step();}
 if(error)throw error;assert.equal(finished,true);assert.equal(result.requests,2000);assert.equal(result.roots.length,2000);assert.ok(result.roots.every(x=>x.outcome==='success'&&x.sentMs>=x.scheduledMs&&x.sentMs-x.scheduledMs<=1&&x.endMs<=x.scheduledMs+1000));assert.equal(f.wake.diagnostics().registrations,4001);assert.equal(f.wake.diagnostics().fallbackWakeups,0);assert.equal(f.pending(),0);f.wake.close();
});
