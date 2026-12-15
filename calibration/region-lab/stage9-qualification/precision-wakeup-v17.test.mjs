import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createPrecisionWakeupV17,PRECISION_LIMITS_V17} from './precision-wakeup-v17.mjs';
import {collectHttpV17} from './real-workload-collector-v17.mjs';
function fixture({quantum=15.625,immediateStep=0.1,earlyTimers=false,limits={}}={}){
 let time=0,id=0;const queue=new Map(),history=[];
 const add=(kind,t,fn)=>{const h=++id;queue.set(h,{kind,t,fn});history.push({kind,t,fn});return h;};
 const io={now:()=>time,setTimer:(fn,delay)=>add('timer',earlyTimers?time+Math.max(0.1,delay-1):Math.max(time+0.1,Math.ceil((time+delay)/quantum)*quantum),fn),clearTimer:h=>queue.delete(h),setImmediate:fn=>add('immediate',time+immediateStep,fn),clearImmediate:h=>queue.delete(h)};
 const wake=createPrecisionWakeupV17(io,limits);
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
test('global polling budget is shared across simultaneous wake-ups',()=>{
 const f=fixture({limits:{totalPolls:3}});let calls=0;f.wake.at(10,()=>calls++);f.wake.at(12,()=>calls++);drain(f);assert.equal(calls,2);assert.equal(f.wake.diagnostics().immediatePolls,3);assert.ok(f.wake.diagnostics().fallbackWakeups>0);
});
test('frozen-clock callbacks stop explicitly at the hard per-wake bound',()=>{
 const f=fixture({immediateStep:0,limits:{pollsPerWake:2,callbacksPerWake:5}});f.io.now=()=>0;f.wake.at(10,()=>assert.fail('early completion'));assert.throws(()=>drain(f),/WAKEUP_CALLBACK_BUDGET/);assert.equal(f.wake.diagnostics().closed,true);assert.equal(f.queue.size,0);
});
test('global callback bound closes every active registration',()=>{
 const f=fixture({limits:{totalCallbacks:2}});f.wake.at(10,()=>{});f.wake.at(12,()=>{});assert.throws(()=>drain(f),/WAKEUP_CALLBACK_BUDGET/);assert.equal(f.queue.size,0);assert.equal(f.wake.diagnostics().active,0);
});
test('invalid limits, deadlines, backward clocks and capacity fail explicitly',()=>{
 const f=fixture({limits:{maxActive:1}});assert.throws(()=>createPrecisionWakeupV17(f.io,{totalPolls:PRECISION_LIMITS_V17.totalPolls+1}),/WAKEUP_LIMIT/);assert.throws(()=>createPrecisionWakeupV17(f.io,{unexpected:1}),/WAKEUP_LIMIT/);
 assert.throws(()=>f.wake.at(NaN,()=>{}),/WAKEUP_ARGUMENT/);assert.throws(()=>f.wake.at(30001,()=>{}),/WAKEUP_ARGUMENT/);f.wake.at(10,()=>{});assert.throws(()=>f.wake.at(12,()=>{}),/WAKEUP_ACTIVE_LIMIT/);f.io.now=()=>-1;assert.throws(()=>f.step(),/WAKEUP_CLOCK/);assert.equal(f.queue.size,0);
});
test('injected collector integration keeps absolute deadlines, successful roots and no pending handles',async()=>{
 const f=fixture();let closed=false,finished=false,result,error;const driver={request(id,done){return f.io.setImmediate(()=>done({status:200,bodyVerified:true}));},async close(){closed=true;},accounting:()=>({closed,requests:0,sockets:0})};
 // The injected response cancel is an actual cancellation function, as in the live provider.
 driver.request=(id,done)=>{const h=f.io.setImmediate(()=>done({status:200,bodyVerified:true}));return()=>f.io.clearImmediate(h);};
 collectHttpV17({clock:f.wake,driver,requests:12,emit(){}}).then(v=>{result=v;finished=true;},e=>{error=e;finished=true;});
 for(let i=0;i<3000&&!finished;i++){await Promise.resolve();if(!finished)f.step();}
 if(error)throw error;assert.equal(finished,true);assert.equal(result.roots.length,12);assert.ok(result.roots.every(x=>x.outcome==='success'&&x.sentMs>=x.scheduledMs&&x.sentMs-x.scheduledMs<0.11&&x.endMs<=x.scheduledMs+1000));assert.equal(f.queue.size,0);assert.equal(f.wake.diagnostics().active,0);f.wake.close();
});
test('live entry uses the bounded driver with finally cleanup and diagnostic capture',()=>{
 const text=fs.readFileSync(new URL('./real-workload-entry-v17.mjs',import.meta.url),'utf8');assert.match(text,/clock:wakeup/);assert.ok(text.includes('finally{wakeup.close();}'));assert.ok(text.includes('wakeups:wakeup.diagnostics()'));assert.ok(text.includes('assertChildAuthorityV17(authority)'));
});

test('failed timer registration closes the driver and cancels other handles',()=>{const f=fixture();f.wake.at(10,()=>{});f.io.setTimer=()=>{throw Error('INJECTED_TIMER_FAILURE');};assert.throws(()=>f.wake.at(100,()=>{}),/INJECTED_TIMER_FAILURE/);assert.equal(f.queue.size,0);assert.equal(f.wake.diagnostics().closed,true);assert.equal(f.wake.diagnostics().active,0);});
