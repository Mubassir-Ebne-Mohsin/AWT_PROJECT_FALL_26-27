import test from 'node:test';
import assert from 'node:assert/strict';
import {compilePgCpu1AcquisitionPlan,inspectAcquisitionPlan,encodeAcquisitionDto as enc,decodeAcquisitionDto as dec,qpc} from '../../lib/pgcpu1-acquisition-plan-v1.mjs';
import {createAcquisitionJournal,inspectAcquisitionJournal} from '../../lib/pgcpu1-acquisition-journal-v1.mjs';
import {proposal,planData,plan,frames} from './fixture.mjs';
test('plan binds exact approved method without future PostgreSQL identity or execution authority',()=>{const p=plan();assert.equal(p.executionAuthorized,false);assert.equal(p.physicalOriginVerified,false);assert.equal(inspectAcquisitionPlan(p).cluster.pid,undefined);assert.throws(()=>inspectAcquisitionPlan({...p}),/PRIVATE_PLAN/);assert.ok(Object.isFrozen(inspectAcquisitionPlan(p).profiles[0]));});
test('method drift rejected',()=>assert.throws(()=>compilePgCpu1AcquisitionPlan({proposalBytes:Buffer.concat([proposal,Buffer.from(' ')]),planBytes:enc(planData())}),/METHOD_PIN/));
test('canonical DTO rejects duplicates, trailing bytes and invalid UTF8',()=>{for(const b of [Buffer.from('{"x":1,"x":2}\n'),Buffer.from('{"x":1}\n '),Buffer.from([255])])assert.throws(()=>dec(b));assert.deepEqual(dec(enc({x:1})),{x:1});assert.throws(()=>dec(Buffer.alloc(16385)));});
test('QPC preserves integer precision and refuses overflow',()=>{assert.equal(qpc('9007199254740993'),9007199254740993n);assert.throws(()=>qpc('9223372036854775808'));assert.throws(()=>qpc('01'));});
test('plan rejects unknown profiles and copy drift',()=>{assert.throws(()=>plan(p=>p.profiles[0].id='arbitrary'));assert.throws(()=>plan(p=>p.profiles[4].sha256='c'.repeat(64)),/EMERGENCY_COPY/);assert.throws(()=>plan(p=>p.cluster.dataDir='C:/owned-foreign/data'),/CLUSTER/);assert.throws(()=>plan(p=>p.profiles[0].path='C:/tools/../bad.exe'));});
test('ordered root handshake records metadata but never native completeness',()=>{const p=plan(),j=createAcquisitionJournal(p);for(const f of frames(p)){const r=j.append(enc(f));assert.equal(r.complete,false);assert.equal(r.nativePending,true);}const s=j.snapshot();assert.equal(s.invalid,false);assert.equal(s.roots[0].index,5);assert.equal(s.physicalQualified,false);s.roots[0].index=0;assert.equal(j.snapshot().roots[0].index,5);assert.throws(()=>inspectAcquisitionJournal({snapshot:()=>s}),/PRIVATE_JOURNAL/);});
for(const [name,index,change,reason] of [
 ['scope',0,f=>f.context={...f.context,generation:'foreign'},/FRAME_SCOPE/],
 ['containment',1,f=>f.payload.creationTimeJobList=false,/CONTAINMENT/],
 ['parent',1,f=>f.payload.parent={...f.payload.parent,pid:999},/ROOT_PARENT/],
 ['image',1,f=>f.payload.identity={...f.payload.identity,imageSha256:'c'.repeat(64)},/ROOT_IMAGE/],
 ['held identity',2,f=>f.payload.identity={...f.payload.identity,creationFileTime:'5'},/HELD_IDENTITY/],
 ['pending readiness',3,f=>f.payload.complete=true,/READY_PENDING/],
 ['resume count',4,f=>f.payload.resumeCount=2,/RESUME_ONCE/],
 ['held exit',5,f=>f.payload.heldHandleSignaled=false,/HELD_EXIT/],
 ['QPC order',2,f=>f.qpc='1',/QPC_ORDER/],
 ['observation order',2,f=>f.observedMs=1,/FRAME_ORDER/]
])test('refuses '+name+' and remains sticky invalid',()=>{const p=plan(),j=createAcquisitionJournal(p),fs=frames(p);for(let i=0;i<index;i++)j.append(enc(fs[i]));change(fs[index]);assert.throws(()=>j.append(enc(fs[index])),reason);assert.equal(j.snapshot().invalid,true);assert.throws(()=>j.append(enc(frames(p)[index])),/JOURNAL_CLOSED/);});
test('out of order resume and duplicate resume refused',()=>{for(const skip of [true,false]){const p=plan(),j=createAcquisitionJournal(p),fs=frames(p);for(let i=0;i<(skip?1:5);i++)j.append(enc(fs[i]));const f=fs[4];f.sequence=skip?2:6;assert.throws(()=>j.append(enc(f)),/ROOT_TRANSITION/);}});
test('cleanup retains exact cutoff, blocks late exit and cannot relock',()=>{const p=plan(),j=createAcquisitionJournal(p),fs=frames(p);for(let i=0;i<5;i++)j.append(enc(fs[i]));assert.equal(j.lockCleanup({nowMs:14,cutoffMs:15}),15);assert.throws(()=>j.append(enc(fs[5])),/DEADLINE/);assert.equal(j.snapshot().cutoff,15);const k=createAcquisitionJournal(plan());k.lockCleanup({nowMs:0,cutoffMs:5000});assert.throws(()=>k.lockCleanup({nowMs:1,cutoffMs:5001}),/CLEANUP_LOCK/);assert.equal(k.snapshot().cutoff,5000);});
test('plan rejects Windows alternate streams and ambiguous owned path segments',()=>{for(const path of ['C:/owned/data:stream','C:/owned /data','C:/owned/data.','C:/owned//data'])assert.throws(()=>plan(p=>p.cluster.dataDir=path));});
test('first refusal retains bounded rejected bytes without changing accepted sequence',()=>{const p=plan(),j=createAcquisitionJournal(p),f=frames(p)[0];f.sequence=2;const b=enc(f);assert.throws(()=>j.append(b));assert.equal(j.snapshot().sequence,0);assert.equal(j.snapshot().rejectedFrameBase64,b.toString('base64'));});
test('active PID and held lease reuse refuse a second root',()=>{const p=plan(),j=createAcquisitionJournal(p),fs=frames(p);j.append(enc(fs[0]));j.append(enc(fs[1]));const second=frames(p).slice(0,2).map((f,i)=>({...f,launchKey:'power-1',profile:'power-helper',sequence:3+i,qpc:String(110+i),observedMs:20+i}));second[1].payload.identity={...second[1].payload.identity,imageFileId:'file-power-helper'};j.append(enc(second[0]));assert.throws(()=>j.append(enc(second[1])),/ROOT_IDENTITY_REUSE/);});
test('one-shot profile cannot be launched twice',()=>{const p=plan(),j=createAcquisitionJournal(p);for(const f of frames(p))j.append(enc(f));const f={...frames(p)[0],launchKey:'initdb-2',sequence:7,qpc:'110',observedMs:20};assert.throws(()=>j.append(enc(f)),/ROOT_COUNT/);});
test('extra scope fields and forged plan are refused',()=>{assert.throws(()=>createAcquisitionJournal({...plan()}),/PRIVATE_PLAN/);const p=plan(),j=createAcquisitionJournal(p),f=frames(p)[0];f.context={...f.context,unexpected:true};assert.throws(()=>j.append(enc(f)),/FIELDS/);});
test('cleanup fence rejects a previously prepared ordinary resume',()=>{const p=plan(),j=createAcquisitionJournal(p),fs=frames(p);for(let i=0;i<4;i++)j.append(enc(fs[i]));j.lockCleanup({nowMs:13,cutoffMs:5000});assert.throws(()=>j.append(enc(fs[4])),/CLEANUP_FENCED/);});
test('exit occurrence cannot precede its held resume',()=>{const p=plan(),j=createAcquisitionJournal(p),fs=frames(p);for(let i=0;i<5;i++)j.append(enc(fs[i]));fs[5].payload.exitQpc='103';assert.throws(()=>j.append(enc(fs[5])),/HELD_EXIT/);});
