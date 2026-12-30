import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {loadPgCpu1Specification,PGCPU1_SQL,PGCPU1_CHECKSUM,PGCPU1_SETTINGS,pgCpu1QueryCommand,isPgCpu1QueryResult,verifyPgCpu1SyntheticSetup} from '../lib/pgcpu1-spec-v1.mjs';
import {PgCpu1SyntheticAllocator,inspectPgCpu1Evidence} from '../lib/pgcpu1-allocator-v1.mjs';
const good=()=>({rowCount:1,rows:[{checksum:PGCPU1_CHECKSUM}]});
const plan=n=>Array.from({length:n},(_,i)=>({id:`r${i}`,scheduledMs:0}));
function rig(n=1,{step=.001,rootPlan=plan(n)}={}){const clock={value:0,step};const pool=new PgCpu1SyntheticAllocator({mode:'synthetic-engineering',runId:'pgcpu1-test',clockDomain:'synthetic-1',plan:rootPlan,now:()=>{const t=clock.value;clock.value+=clock.step;return t;}});return {pool,clock};}
function finish(pool,command,result=good()){const next=pool.complete({...command,result});pool.observeClient(command.rootId);return next;}
const valid=()=>{const {pool}=rig();finish(pool,pool.offer('r0').commands[0]);pool.stopAccepting();return pool.snapshot();};

test('pinned query specification descriptions have no execution capability',()=>{
 const p=fs.readFileSync(new URL('../m4-postgres-cpu1-method.proposed.json',import.meta.url));const spec=loadPgCpu1Specification(p);
 assert.equal(spec.liveSqlAuthorized,false);assert.equal(spec.physicalExecutionAuthorized,false);assert.equal(spec.clients,2);
 assert.equal(spec.sql,PGCPU1_SQL);assert.equal(spec.checksum,'202810434377360');assert.equal(spec.waitingCapacity,128);
 assert.throws(()=>loadPgCpu1Specification(Buffer.concat([p,Buffer.from(' ')])),/SPEC_HASH/);
 const c=pgCpu1QueryCommand();assert.deepEqual(c,{text:PGCPU1_SQL,values:['200000']});assert.equal('name'in c,false);c.values[0]='1';assert.deepEqual(pgCpu1QueryCommand().values,['200000']);
});
test('two-client setup guards verify exact effective settings and checksum',()=>{
 const clients=[0,1].map(i=>({id:`c${i}`,settings:{...PGCPU1_SETTINGS},oracleResult:good()}));assert.equal(verifyPgCpu1SyntheticSetup(clients).valid,true);
 clients[0].settings.statement_timeout='2s';assert.equal(verifyPgCpu1SyntheticSetup(clients).valid,true);
 for(const edit of [c=>c[0].settings.jit='on',c=>c[1].id='c0',c=>c[0].settings.work_mem='4MB',c=>c[0].settings.statement_timeout='0',c=>c[1].oracleResult=good().rows]){const x=structuredClone(clients);edit(x);assert.throws(()=>verifyPgCpu1SyntheticSetup(x),/SETUP/);}
});
test('normalized query results reject errors, extra/missing fields, wrong rows/checksum',()=>{
 assert.equal(isPgCpu1QueryResult(good()),true);
 for(const x of [null,{}, {rowCount:0,rows:[]},{rowCount:1,rows:[{checksum:'wrong'}]},{...good(),error:'failed'},{rowCount:1,rows:[{checksum:PGCPU1_CHECKSUM,extra:1}]}])assert.equal(isPgCpu1QueryResult(x),false);
});
test('FIFO two-client dispatch and round-robin selection',()=>{
 const {pool}=rig(4);const a=pool.offer('r0').commands[0],b=pool.offer('r1').commands[0];assert.equal(a.clientId,'c0');assert.equal(b.clientId,'c1');
 assert.deepEqual(pool.offer('r2').commands,[]);pool.offer('r3');const c=finish(pool,b)[0];assert.equal(c.rootId,'r2');assert.equal(c.clientId,'c1');
 const d=finish(pool,a)[0];assert.equal(d.rootId,'r3');assert.equal(d.clientId,'c0');finish(pool,c);finish(pool,d);assert.equal(inspectPgCpu1Evidence(pool.stopAccepting()).valid,true);
});
test('idle client choices rotate instead of starving one connection at low load',()=>{
 const {pool}=rig(3);const clients=[];for(let i=0;i<3;i++){const c=pool.offer(`r${i}`).commands[0];clients.push(c.clientId);finish(pool,c);}assert.deepEqual(clients,['c0','c1','c0']);
});
test('bounded queue admits two active plus128waiting; next root rejected and retained',()=>{
 const {pool}=rig(131);for(let i=0;i<131;i++)pool.offer(`r${i}`);const s=pool.snapshot();assert.equal(s.active,2);assert.equal(s.waiting,128);assert.equal(s.admissions.length,130);assert.equal(s.roots[130].status,'rejected');assert.equal(s.roots.length,131);
 assert.equal(inspectPgCpu1Evidence(s).valid,false);
});
test('busy lease includes reservation/query/completion/release, excludes queued wait',()=>{
 const {pool,clock}=rig(3);const a=pool.offer('r0').commands[0],b=pool.offer('r1').commands[0];pool.offer('r2');clock.value=20;const c=finish(pool,a)[0];clock.value=30;finish(pool,b);clock.value=40;finish(pool,c);
 const s=pool.stopAccepting(),out=inspectPgCpu1Evidence(s);assert.equal(out.valid,true);const l=s.leases[2];assert(l.reserveBeginMs-l.enqueuedMs>19);assert.equal(out.leaseBounds[2].upperMs,l.releaseEndMs-l.reserveBeginMs);assert(out.leaseBounds[2].upperMs<21);
 assert(out.leaseBounds.every(b=>b.lowerMs<=b.upperMs&&b.queryMs<=b.upperMs));
});
test('timeouts remain immutable and do not release active or queued admitted work',()=>{
 const {pool,clock}=rig(3);const a=pool.offer('r0').commands[0],b=pool.offer('r1').commands[0];pool.offer('r2');clock.value=1000;let s=pool.advance();assert(s.roots.every(r=>r.status==='timeout'&&r.terminalMs===1000));assert.equal(s.active,2);assert.equal(s.waiting,1);
 clock.value=1100;const c=finish(pool,a)[0];finish(pool,b);clock.value=1200;finish(pool,c);s=pool.stopAccepting();const out=inspectPgCpu1Evidence(s);assert.equal(out.valid,true);assert.equal(out.lateCompletedLeases,3);assert(s.roots.every(r=>r.status==='timeout'&&r.terminalMs===1000));assert.equal(s.leases.length,3);
});
test('return-only response delay cannot hold a freed client',()=>{
 const {pool,clock}=rig(2);const a=pool.offer('r0').commands[0];clock.value=10;pool.complete({...a,result:good()});const b=pool.offer('r1').commands[0];assert.equal(b.clientId,'c1');finish(pool,b);clock.value=100;const response=pool.observeClient('r0');assert.equal(response.status,'success');assert(response.terminalMs>=100);assert(pool.snapshot().leases[0].releaseEndMs<11);
});
test('client deadline equality wins; SQL errors are distinct and cannot retry',()=>{
 const {pool,clock}=rig(1);const c=pool.offer('r0').commands[0];clock.value=1000;pool.complete({...c,result:{errorCode:'57014'}});assert.equal(pool.observeClient('r0').status,'timeout');const s=pool.stopAccepting();assert.equal(s.leases[0].outcome,'error');assert(s.issues.includes('SQL_OR_CHECKSUM_ERROR'));assert.equal(inspectPgCpu1Evidence(s).valid,false);assert.throws(()=>pool.complete({...c,result:good()}),/COMPLETION_IDENTITY/);
});
test('checksum failure closes admission but already admitted queue still drains',()=>{
 const {pool}=rig(4);const a=pool.offer('r0').commands[0],b=pool.offer('r1').commands[0];pool.offer('r2');const c=finish(pool,a,{rowCount:1,rows:[{checksum:'0'}]})[0];assert.equal(c.rootId,'r2');assert.throws(()=>pool.offer('r3'),/NOT_ACCEPTING/);finish(pool,b);finish(pool,c);const s=pool.snapshot();assert.equal(s.waiting,0);assert.equal(s.active,0);assert.equal(s.roots[0].status,'error');assert.equal(inspectPgCpu1Evidence(s).valid,false);
});
test('transition widths over.25ms make evidence invalid, never silently tightened',()=>{
 const {pool,clock}=rig(1,{step:.3});const c=pool.offer('r0').commands[0];assert(pool.snapshot().issues.includes('RESERVATION_BRACKET'));clock.step=.001;finish(pool,c);assert.equal(inspectPgCpu1Evidence(pool.stopAccepting()).valid,false);
 const x=rig();const a=x.pool.offer('r0').commands[0];x.clock.step=.3;finish(x.pool,a);assert(x.pool.snapshot().issues.includes('RELEASE_BRACKET'));
});
test('clock regression/nonfinite, physical mode and invalid plans refused',()=>{
 const {pool,clock}=rig();pool.offer('r0');clock.value=-1;assert.throws(()=>pool.advance(),/CLOCK/);assert(pool.snapshot().issues.includes('CLOCK'));
 assert.throws(()=>new PgCpu1SyntheticAllocator({mode:'physical',runId:'a',clockDomain:'x',plan:[],now:()=>0}),/SYNTHETIC_CONFIG/);
 assert.throws(()=>rig(2,{rootPlan:[{id:'same',scheduledMs:0},{id:'same',scheduledMs:1}]}),/PLAN/);
 const x=rig();x.clock.value=NaN;assert.throws(()=>x.pool.advance(),/CLOCK/);
});
test('offered plan identities/order and scheduled time cannot be forged',()=>{
 const {pool}=rig(2);assert.throws(()=>pool.offer('r1'),/OFFER_ORDER/);pool.offer('r0');assert.throws(()=>pool.offer('r0'),/OFFER_ORDER/);
 const x=rig(1,{rootPlan:[{id:'future',scheduledMs:10}]});assert.throws(()=>x.pool.offer('future'),/OFFER_ORDER/);
});
test('expired scheduled root is retained as not_sent and invalidates collection',()=>{
 const {pool,clock}=rig();clock.value=1000;assert.equal(pool.offer('r0').admitted,false);const s=pool.snapshot();assert.equal(s.roots[0].status,'not_sent');assert.equal(s.roots[0].terminalMs,1000);assert(s.issues.includes('EXPIRED_SCHEDULE'));assert.equal(inspectPgCpu1Evidence(s).valid,false);
});
test('response before query completion and duplicate observations rejected',()=>{
 const {pool}=rig();const c=pool.offer('r0').commands[0];assert.throws(()=>pool.observeClient('r0'),/RESPONSE_BEFORE_WORK/);finish(pool,c);assert.throws(()=>pool.observeClient('r0'),/OBSERVATION_IDENTITY/);
});
test('incomplete collection/drain cannot be verified valid',()=>{
 const {pool}=rig(2);pool.offer('r0');const out=inspectPgCpu1Evidence(pool.snapshot());assert.equal(out.valid,false);assert(out.reasons.includes('MISSING_OFFERED_ROOTS'));assert(out.reasons.includes('INCOMPLETE_DRAIN'));assert(out.reasons.includes('PENDING_CLIENT'));
});
test('missing/duplicate/relabelled lease and acquisition/client/clock drift rejected',()=>{
 const s=valid();for(const edit of [b=>b.leases=[],b=>b.leases.push({...b.leases[0]}),b=>b.leases[0].rootId='other',b=>b.leases[0].clockDomain='foreign',b=>b.leases[0].sequence=2,b=>b.leases[0].checksum='0',b=>b.leases[0].releaseEndMs=NaN,b=>b.roots[0].deadlineAtMs=999]){const b=structuredClone(s);edit(b);assert.throws(()=>inspectPgCpu1Evidence(b),/PGCPU1_/);}
});
test('forged client success, terminal chronology, timeout and active counters rejected',()=>{
 const s=valid();for(const edit of [b=>b.roots[0].admitted=false,b=>b.roots[0].terminalMs=2000,b=>b.roots[0].status='timeout',b=>b.roots[0].responseObserved=false,b=>b.active=1,b=>b.waiting=1,b=>b.physicalExecutionAuthorized=true]){const b=structuredClone(s);edit(b);assert.throws(()=>inspectPgCpu1Evidence(b),/PGCPU1_/);}
});
test('evidence does not allow overlapping same-client intervals or duplicate admission',()=>{
 const {pool}=rig(2);const a=pool.offer('r0').commands[0],c=pool.offer('r1').commands[0];finish(pool,a);finish(pool,c);const s=pool.stopAccepting();const b=structuredClone(s);b.leases[1].clientId='c0';b.leases[1].sequence=2;assert.throws(()=>inspectPgCpu1Evidence(b),/LEASE_OVERLAP/);
 const d=structuredClone(s);d.admissions.push({...d.admissions[0]});assert.throws(()=>inspectPgCpu1Evidence(d),/ADMISSION_LINEAGE/);
});
test('outputs are detached, deterministic and never authorize fitting or physical work',()=>{
 const s=valid();assert.equal(inspectPgCpu1Evidence(s).activationEligible,false);assert.equal(inspectPgCpu1Evidence(s).physicalExecutionAuthorized,false);
 const {pool}=rig();const c=pool.offer('r0').commands[0];c.values[0]='0';assert.equal(pgCpu1QueryCommand().values[0],'200000');const copy=pool.snapshot();copy.leases[0].clientId='forged';assert.equal(pool.snapshot().leases[0].clientId,'c0');
 assert.deepEqual(inspectPgCpu1Evidence(s),inspectPgCpu1Evidence(structuredClone(s)));
});

test('sparse setup cannot masquerade as two configured clients',()=>{assert.throws(()=>verifyPgCpu1SyntheticSetup(Array(2)),/SETUP/);});
test('saved evidence recomputes expired-schedule invalidity even if declared issues are removed',()=>{const {pool,clock}=rig();clock.value=1000;pool.offer('r0');const s=pool.snapshot();s.issues=[];const out=inspectPgCpu1Evidence(s);assert.equal(out.valid,false);assert(out.reasons.includes('EXPIRED_SCHEDULE'));});

test('transition replay rejects wrong first-client and reversed FIFO evidence',()=>{const a=valid();a.leases[0].clientId='c1';assert.throws(()=>inspectPgCpu1Evidence(a),/DISPATCH_DISCIPLINE/);const {pool}=rig(2);const c=pool.offer('r0').commands[0],d=pool.offer('r1').commands[0];finish(pool,c);finish(pool,d);const b=pool.stopAccepting();b.admissions.reverse();b.leases.reverse();assert.throws(()=>inspectPgCpu1Evidence(b),/RESERVATION_SEQUENCE|ADMISSION_ORDER/);});
test('a fabricated rejection without saturation cannot verify valid',()=>{const s=valid();Object.assign(s.roots[0],{status:'rejected',admitted:false,responseObserved:false,enqueuedMs:null,terminalMs:s.roots[0].offeredMs});s.admissions=[];s.leases=[];s.active=0;s.waiting=0;s.eventCount=1;s.issues=[];assert.throws(()=>inspectPgCpu1Evidence(s),/UNSUPPORTED_REJECTION/);});
test('missing/duplicate transition ordinals rejected',()=>{for(const edit of [s=>s.eventCount--,s=>s.leases[0].reservationSequence=s.roots[0].offerSequence,s=>s.leases[0].releaseSequence=500]){const s=valid();edit(s);assert.throws(()=>inspectPgCpu1Evidence(s),/EVENT_COUNT|EVENT_ORDER/);}});
test('zero-width timestamp ties retain correct logical event order',()=>{const {pool}=rig(2,{step:0});const a=pool.offer('r0').commands[0],b=pool.offer('r1').commands[0];finish(pool,b);finish(pool,a);assert.equal(inspectPgCpu1Evidence(pool.stopAccepting()).valid,true);});

test('replay refuses deferred dispatch past another client release',()=>{const {pool}=rig(3);const a=pool.offer('r0').commands[0],b=pool.offer('r1').commands[0];pool.offer('r2');const c=finish(pool,b)[0];finish(pool,a);finish(pool,c);const s=pool.stopAccepting(),first=s.leases[0],third=s.leases[2];const release=first.releaseSequence;first.releaseSequence=third.reservationSequence;third.reservationSequence=release;third.clientId='c0';third.sequence=2;third.reserveBeginMs=first.releaseEndMs;third.reserveEndMs=first.releaseEndMs;third.queryBeginMs=first.releaseEndMs;assert.throws(()=>inspectPgCpu1Evidence(s),/DISPATCH_GAP/);});
