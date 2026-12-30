import test from 'node:test';
import assert from 'node:assert/strict';
import {PgCpu1FakeLifecycle} from '../lib/pgcpu1-lifecycle-v1.mjs';
import {PGCPU1_SETTINGS,PGCPU1_CHECKSUM,PGCPU1_SQL} from '../lib/pgcpu1-spec-v1.mjs';
const good=()=>({rowCount:1,rows:[{checksum:PGCPU1_CHECKSUM}]});
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
class Clock {
  value=0;next=0;timers=new Map();
  now=()=>{if(this.failOnce){this.failOnce=false;throw new Error('private clock callback');}return this.value;};
  set=(fn,ms)=>{const n=++this.next;this.timers.set(n,{fn,at:this.value+ms});return n;};
  clear=n=>this.timers.delete(n);
  async flush(){for(let i=0;i<200;i++)await Promise.resolve();}
  async advance(ms){const end=this.value+ms;await this.flush();for(let i=0;i<1000;i++){const due=[...this.timers].sort((a,b)=>a[1].at-b[1].at)[0];if(!due||due[1].at>end)break;this.value=due[1].at;this.timers.delete(due[0]);due[1].fn();await this.flush();}this.value=end;await this.flush();}
  async drive(p,maxMs=20000){let done=false,value,error;p.then(v=>{done=true;value=v;},e=>{done=true;error=e;});await this.flush();const end=this.value+maxMs;
    for(let i=0;!done&&i<1000;i++){const due=[...this.timers.values()].sort((a,b)=>a.at-b.at)[0];assert(due,'Bounded operation must have an injected timer');assert(due.at<=end,'Virtual budget exceeded');await this.advance(Math.max(0,due.at-this.value));}
    assert(done,'Operation failed to settle');if(error)throw error;return value;}
}
function rig(options={}){
  const clock=new Clock(),calls=[],clients=[];const runId='lifecycle-test';
  for(let i=0;i<2;i++){let work=0;clients.push({
    connect(){calls.push(`connect:c${i}`);if(options.connectFailure===i)throw new Error('private connection credentials');return options.connectGate?.[i]?.promise;},
    query(command){calls.push(`${command.text.startsWith('SET')?'set':command.text.startsWith('SELECT current_setting')?'settings':'work'}:c${i}`);
      if(command.text.startsWith('SET')){if(options.setFailure===i)return Promise.reject(new Error('private SQL'));return {command:'SET',rowCount:null,rows:[]};}
      if(command.text.startsWith('SELECT current_setting'))return {rowCount:1,rows:[{...PGCPU1_SETTINGS,...(options.badSettings===i?{jit:'on'}:{})}]};
      assert.equal(command.text,PGCPU1_SQL);assert.deepEqual(command.values,['200000']);work++;
      if(work===1)return options.badOracle===i?{rowCount:1,rows:[{checksum:'0'}]}:good();
      if(options.queryFailure===i)return Promise.reject(new Error('private SQL failure'));
      if(options.badQuery===i)return {rowCount:1,rows:[{checksum:'0'}]};
      return options.queryGate?.[i]?.promise??good();
    },
    end(){calls.push(`end:c${i}`);if(options.endFailure===i)throw new Error('private end');return options.endGate?.[i]?.promise;}
  });}
  const transport={kind:'synthetic-fake',
    createClient({id,signal}){calls.push(`create:${id}`);assert(signal instanceof AbortSignal);const index=Number(id[1]);if(options.factoryFailure===index)throw new Error('private factory');if(options.badInterface===index)return {};return options.factoryGate?.[index]?.promise??clients[index];},
    stopOwned({runId:r}){calls.push('stop-owned');assert.equal(r,runId);return options.stopGate?.promise??{runId,stopped:true};},
    verifyOwned({runId:r}){calls.push('verify-owned');assert.equal(r,runId);return options.verifyGate?.promise??{runId:options.wrongNamespace?'other':runId,workerStopped:true,clusterStopped:true,listenerAbsent:!options.listenerPresent,unresolvedContainers:0};}};
  const adapter=new PgCpu1FakeLifecycle({mode:'synthetic-injected-fakes',runId,now:clock.now,setTimer:clock.set,clearTimer:clock.clear,transport});return {adapter,clock,calls,clients};
}
test('startup creates two clients, verifies settings before oracle, and has no physical capability',async()=>{
 const r=rig();const a=r.adapter.start(),b=r.adapter.start();assert.equal(a,b);const s=await r.clock.drive(a);assert.equal(s.state,'READY');assert.equal(s.accepting,true);
 assert.equal(r.calls.filter(c=>c.startsWith('create')).length,2);assert.equal(r.calls.filter(c=>c.startsWith('set:')).length,8);
 assert(r.calls.lastIndexOf('settings:c1')<r.calls.indexOf('work:c0'));assert.equal(s.physicalExecutionAuthorized,false);assert.equal(s.fittingAuthorized,false);
 const out=await r.clock.drive(r.adapter.stop());assert.equal(out.cleanupComplete,true);assert.equal(out.physicalCleanupVerified,false);assert.equal(r.clock.timers.size,0);
});
test('wrong effective settings block oracle and clean up known clients',async()=>{
 const r=rig({badSettings:0});await assert.rejects(r.clock.drive(r.adapter.start()),/START_FAILED/);assert.equal(r.calls.filter(c=>c.startsWith('work')).length,0);
 assert(r.calls.includes('end:c0')&&r.calls.includes('end:c1'));assert.equal(r.adapter.snapshot().state,'STOPPED');
});
test('factory, connect, SET and oracle failures are sanitized, not retried',async()=>{
 for(const options of [{factoryFailure:0},{connectFailure:0},{setFailure:0},{badOracle:0}]){
  const r=rig(options);await assert.rejects(r.clock.drive(r.adapter.start()),/START_FAILED/);assert.equal(r.calls.filter(x=>x==='create:c0').length,1);
  assert(!JSON.stringify(r.adapter.snapshot()).includes('private'));assert.equal(r.adapter.snapshot().accepting,false);
 }
});
test('same-client concurrency and duplicate job identity are refused',async()=>{
 const gate=deferred(),r=rig({queryGate:[gate]});await r.clock.drive(r.adapter.start());const q=r.adapter.execute({clientId:'c0',jobId:'j1'});q.catch(()=>{});await r.clock.flush();
 await assert.rejects(r.adapter.execute({clientId:'c0',jobId:'j2'}),/QUERY_STATE/);await assert.rejects(r.adapter.execute({clientId:'c1',jobId:'j1'}),/QUERY_STATE/);
 gate.resolve(good());assert.equal((await r.clock.drive(q)).outcome,'success');await r.clock.drive(r.adapter.stop());
});
test('bad query result and rejection stop admission but known completed jobs release ownership',async()=>{
 for(const options of [{badQuery:0},{queryFailure:0}]){const r=rig(options);await r.clock.drive(r.adapter.start());await assert.rejects(r.clock.drive(r.adapter.execute({clientId:'c0',jobId:'j'})),/LIFECYCLE_/);
  const s=r.adapter.snapshot();assert.equal(s.accepting,false);assert.equal(s.jobs[0].sourceOutcome,'error');assert.equal(s.jobs[0].wrapperOutcome,'error');assert.deepEqual(s.busyClients,[]);
  assert.equal((await r.clock.drive(r.adapter.stop())).cleanupComplete,true);}
});
test('query timeout retains unresolved source until late completion; no new query or retry',async()=>{
 const gate=deferred(),r=rig({queryGate:[gate]});await r.clock.drive(r.adapter.start());const q=r.adapter.execute({clientId:'c0',jobId:'j'});await assert.rejects(r.clock.drive(q),/TIMEOUT/);assert.equal(r.clock.value,2500);
 let s=r.adapter.snapshot();assert.equal(s.pendingSources,1);assert.deepEqual(s.busyClients,['c0']);assert.equal(s.jobs[0].sourceOutcome,'pending');
 await assert.rejects(r.adapter.execute({clientId:'c1',jobId:'new'}),/QUERY_STATE/);gate.resolve(good());await r.clock.flush();s=r.adapter.snapshot();assert.equal(s.jobs[0].sourceOutcome,'success');assert.equal(s.jobs[0].wrapperOutcome,'error');assert(s.history.some(h=>h.kind==='query'&&h.late&&h.timedOut));
 assert.equal((await r.clock.drive(r.adapter.stop())).cleanupComplete,true);assert.equal(r.calls.filter(c=>c==='work:c0').length,2);
});
test('stop joins one cleanup attempt and drains pending work before closing',async()=>{
 const gate=deferred(),r=rig({queryGate:[gate]});await r.clock.drive(r.adapter.start());const q=r.adapter.execute({clientId:'c0',jobId:'j'});q.catch(()=>{});await r.clock.flush();
 const a=r.adapter.stop(),b=r.adapter.stop();assert.equal(a,b);await r.clock.flush();assert(!r.calls.includes('end:c0'));
 await r.clock.advance(1000);gate.resolve(good());await r.clock.flush();assert.equal((await r.clock.drive(a)).cleanupComplete,true);assert.equal(r.calls.filter(c=>c==='end:c0').length,1);assert.equal(r.calls.filter(c=>c==='stop-owned').length,1);
 await assert.rejects(r.adapter.start(),/START_STATE/);
});
test('never-settling query remains uncertain even when fake containment reports empty',async()=>{
 const r=rig({queryGate:[deferred()]});await r.clock.drive(r.adapter.start());r.adapter.execute({clientId:'c0',jobId:'j'}).catch(()=>{});await r.clock.flush();
 const out=await r.clock.drive(r.adapter.stop());assert.equal(out.cleanupComplete,false);assert.equal(out.state,'UNCERTAIN');assert(out.unresolvedSources>0);assert.equal(out.unresolvedJobs,1);assert.equal(out.elapsedMs,3000);assert(out.elapsedMs<=5000);
});
test('end/containment/verification cannot reset the shared5000ms cleanup deadline',async()=>{
 for(const options of [{endGate:[deferred()]},{stopGate:deferred()},{verifyGate:deferred()}]){const r=rig(options);await r.clock.drive(r.adapter.start());const out=await r.clock.drive(r.adapter.stop());
  assert.equal(out.cleanupComplete,false);assert(out.elapsedMs<=5000);assert.equal(out.state,'UNCERTAIN');assert.equal(r.clock.value,5000);}
});
test('late factory completion cannot connect or upgrade an uncertain cleanup',async()=>{
 const factory=deferred(),r=rig({factoryGate:[factory]});const start=r.adapter.start();start.catch(()=>{});await assert.rejects(r.clock.drive(start),/START_FAILED/);
 assert.equal(r.clock.value,8000);const before=r.adapter.snapshot();assert.equal(before.state,'UNCERTAIN');assert.equal(before.cleanup.cleanupComplete,false);factory.resolve(r.clients[0]);await r.clock.flush();
 const after=r.adapter.snapshot();assert.equal(after.state,'UNCERTAIN');assert.equal(after.cleanup.cleanupComplete,false);assert(after.issues.includes('LATE_CLIENT'));assert(!r.calls.includes('connect:c0'));
});
test('stop during startup prevents later stage work and joins shared cleanup',async()=>{
 const gate=deferred(),r=rig({connectGate:[gate]});const start=r.adapter.start();start.catch(()=>{});await r.clock.flush();const stop=r.adapter.stop();gate.resolve();await r.clock.flush();
 const out=await r.clock.drive(stop);await assert.rejects(start,/START_FAILED/);assert.equal(out.cleanupComplete,true);assert(!r.calls.includes('work:c0'));
});
test('invalid client interface remains uncertain; close failure and wrong proof never claim clean',async()=>{
 const a=rig({badInterface:0});await assert.rejects(a.clock.drive(a.adapter.start()),/START_FAILED/);assert.equal(a.adapter.snapshot().cleanup.cleanupComplete,false);
 for(const options of [{endFailure:0},{wrongNamespace:true},{listenerPresent:true}]){const r=rig(options);await r.clock.drive(r.adapter.start());assert.equal((await r.clock.drive(r.adapter.stop())).cleanupComplete,false);}
});
test('clock failure fails closed; physical/default transport rejected',async()=>{
 const r=rig();await r.clock.drive(r.adapter.start());r.clock.value=-1;await assert.rejects(r.adapter.execute({clientId:'c0',jobId:'j'}),/CLOCK/);assert.equal((await r.clock.drive(r.adapter.stop())).cleanupComplete,false);
 assert.throws(()=>new PgCpu1FakeLifecycle({mode:'physical'}),/CONFIG/);assert.throws(()=>new PgCpu1FakeLifecycle({mode:'synthetic-injected-fakes'}),/CONFIG/);
});
test('snapshots are detached; stopped adapter cannot execute or restart',async()=>{
 const r=rig();await r.clock.drive(r.adapter.start());const copy=r.adapter.snapshot();copy.clients[0].closed=true;assert.equal(r.adapter.snapshot().clients[0].closed,false);
 await r.clock.drive(r.adapter.stop());await assert.rejects(r.adapter.execute({clientId:'c0',jobId:'j'}),/QUERY_STATE/);await assert.rejects(r.adapter.start(),/START_STATE/);
});

test('early-fire timer exhaustion stops deterministically instead of rearming forever',async()=>{const r=rig({factoryGate:[deferred()]});const transport={kind:'synthetic-fake',createClient:()=>new Promise(()=>{}),stopOwned:()=>({runId:'early',stopped:true}),verifyOwned:()=>({runId:'early',workerStopped:true,clusterStopped:true,listenerAbsent:true,unresolvedContainers:0})};let n=0;const a=new PgCpu1FakeLifecycle({mode:'synthetic-injected-fakes',runId:'early',now:()=>0,setTimer:fn=>{Promise.resolve().then(fn);return ++n;},clearTimer:()=>{},transport});const p=a.start();p.catch(()=>{});for(let i=0;i<5;i++)await r.clock.flush();await assert.rejects(p,/START_FAILED/);assert(a.snapshot().issues.includes('EARLY_TIMER_EXHAUSTED'));assert(n<300);assert.equal(a.snapshot().cleanup.cleanupComplete,false);});
test('broken timer infrastructure cannot certify cleanup',async()=>{const r=rig();const a=new PgCpu1FakeLifecycle({mode:'synthetic-injected-fakes',runId:'broken-timer',now:r.clock.now,setTimer:()=>{throw new Error('private timer failure');},clearTimer:r.clock.clear,transport:{kind:'synthetic-fake',createClient:()=>r.clients[0],stopOwned:()=>({stopped:true}),verifyOwned:()=>({})}});await assert.rejects(r.clock.drive(a.start()),/START_FAILED/);assert(a.snapshot().issues.includes('TIMER_INFRA'));assert.equal(a.snapshot().cleanup.cleanupComplete,false);});

test('query verdict is pinned once at source settlement, not re-read from mutable raw results',async()=>{const gate=deferred(),r=rig({queryGate:[gate]});await r.clock.drive(r.adapter.start());const p=r.adapter.execute({clientId:'c0',jobId:'mutable'});p.catch(()=>{});await r.clock.flush();let reads=0;gate.resolve({rowCount:1,rows:[{get checksum(){return ++reads===1?'0':PGCPU1_CHECKSUM;}}]});await assert.rejects(r.clock.drive(p),/QUERY_RESULT/);const job=r.adapter.snapshot().jobs[0];assert.equal(job.sourceOutcome,'error');assert.equal(job.wrapperOutcome,'error');await r.clock.drive(r.adapter.stop());});
test('failure while rearming an early timer rejects boundedly instead of escaping callback',async()=>{let count=0;const a=new PgCpu1FakeLifecycle({mode:'synthetic-injected-fakes',runId:'rearm-failure',now:()=>0,setTimer:fn=>{if(++count===3)throw new Error('private rearm');Promise.resolve().then(fn);return count;},clearTimer:()=>{},transport:{kind:'synthetic-fake',createClient:()=>new Promise(()=>{}),stopOwned:()=>({runId:'rearm-failure',stopped:true}),verifyOwned:()=>({runId:'rearm-failure',workerStopped:true,clusterStopped:true,listenerAbsent:true,unresolvedContainers:0})}});const p=a.start();p.catch(()=>{});const c=new Clock();for(let i=0;i<5;i++)await c.flush();await assert.rejects(p,/START_FAILED/);assert(a.snapshot().issues.includes('TIMER_INFRA'));assert.equal(a.snapshot().cleanup.cleanupComplete,false);});

test('physical mode is rejected even with otherwise complete injected interfaces',()=>{const c=new Clock(),transport={kind:'synthetic-fake',createClient:()=>({}),stopOwned:()=>({}),verifyOwned:()=>({})};assert.throws(()=>new PgCpu1FakeLifecycle({mode:'physical',runId:'complete-physical',now:c.now,setTimer:c.set,clearTimer:c.clear,transport}),/CONFIG/);assert.throws(()=>new PgCpu1FakeLifecycle({mode:'synthetic-injected-fakes',runId:'bad-kind',now:c.now,setTimer:c.set,clearTimer:c.clear,transport:{...transport,kind:'physical'}}),/CONFIG/);});

test('throwing settlement clock retains late factory handle and forbids false clean',async()=>{const gate=deferred(),r=rig({factoryGate:[gate]});const start=r.adapter.start();start.catch(()=>{});await r.clock.flush();r.clock.failOnce=true;gate.resolve(r.clients[0]);await assert.rejects(r.clock.drive(start),/START_FAILED/);const s=r.adapter.snapshot();assert(s.issues.includes('CLOCK'));assert(r.calls.includes('end:c0'));assert.equal(s.clients.find(c=>c.id==='c0').closed,true);assert.equal(s.cleanup.cleanupComplete,false);assert.equal(s.state,'UNCERTAIN');});
test('shared stop result and nested arrays cannot be mutated into a clean proof',async()=>{const r=rig({listenerPresent:true});await r.clock.drive(r.adapter.start());const first=await r.clock.drive(r.adapter.stop());assert.equal(first.cleanupComplete,false);assert.throws(()=>{first.cleanupComplete=true;},TypeError);assert.throws(()=>{first.physicalCleanupVerified=true;},TypeError);assert.throws(()=>first.unclosedClients.push('forged'),TypeError);const second=await r.adapter.stop();assert.equal(first,second);assert.equal(second.cleanupComplete,false);assert.equal(second.physicalCleanupVerified,false);assert.equal(r.calls.filter(x=>x==='stop-owned').length,1);});
