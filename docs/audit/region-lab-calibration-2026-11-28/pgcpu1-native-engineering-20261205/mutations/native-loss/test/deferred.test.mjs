import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {PgCpu1DeferredNativeJournal} from '../lib/pgcpu1-deferred-native-journal-v2.mjs';
import {replayPgCpu1DeferredNative,reconcilePgCpu1DeferredRuntime,PGCPU1_NATIVE_COMPLETION_METHOD} from '../lib/pgcpu1-deferred-runtime-v2.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const context={runId:'engineering-only',cellId:'cell-one',generation:'generation-one',scopeToken:'scope-one'},sourceId=hash('not-a-native-source'),sessionId='00000000-0000-4000-8000-000000000001';
const roles=['parent','sql-worker','resource-worker','postgres','broker','power-helper','emergency-control'];
function fixture({all=false,control=false,uncertainty=0,finish=true,proofChange={},eventChange=x=>x,finishTime=98}={}){
 let time=8;const records=[],mapping={qpcOrigin:'0',parentOriginMs:0,frequency:1000,uncertaintyMs:uncertainty};
 const journal=new PgCpu1DeferredNativeJournal({context,sourceId,sessionId,now:()=>time,clockMapping:mapping});
 const image=(role,pid,threadId=0)=>({imageId:role,role,pid,threadId,creationToken:String(pid*10),nonce:role+'-nonce',scopeToken:context.scopeToken});
 const images=all?[image('parent',10),image('sql-worker',10,1),image('resource-worker',10,2),image('postgres',20),image('broker',30),image('power-helper',40),image('emergency-control',50)]:[image('parent',10)];
 if(control)images.push(image('native-control',60));
 const persistent=images.filter(i=>!['power-helper','emergency-control','native-control'].includes(i.role));
 const register=(i,baseline)=>journal.registerImage(i,{sourceId,sessionId,acquisitionArmed:true,armedParentMs:0,baselineComplete:true,baselineThroughParentMs:baseline,baselinePaths:['C:/owned/base.dll'],armedBeforePhase:true,armedBeforeCreate:i.role!=='parent',preexistingProcess:['parent','sql-worker','resource-worker'].includes(i.role)});
 const checkpoint=(i,stage,boundary)=>{time=boundary;journal.checkpoint(i.imageId,stage,{boundaryParentMs:boundary,deadlineParentMs:boundary+1});};
 for(const i of persistent)register(i,7);
 if(control){const i=images.at(-1);register(i,4);checkpoint(i,'image-start',8);checkpoint(i,'image-end',9);}
 for(const i of persistent)checkpoint(i,'before-exposure',10);
 if(all){const helper=images[5];time=19;register(helper,19);checkpoint(helper,'image-start',20);checkpoint(helper,'image-end',30);}
 for(const i of persistent)checkpoint(i,'after-drain',80);
 if(all){const emergency=images[6];time=89;register(emergency,89);checkpoint(emergency,'image-start',90);checkpoint(emergency,'image-end',95);}
 const event=(pid,kind,qpc,path)=>({ ...context,sourceId,sessionId,sequence:records.length+1,pid,creationToken:String(pid*10),osThreadId:9812,kind,qpc:String(qpc),...(path?{path}:{}) });
 const emit=(pid,kind,qpc,path)=>{records.push(event(pid,kind,qpc,path));};
 if(control){emit(60,'start',3);emit(60,'exit',9);}
 if(all){emit(20,'start',4);emit(30,'start',5);emit(40,'start',18);emit(40,'module',22,'C:/owned/extra.dll');emit(40,'exit',29);}
 emit(10,'module',50,'C:/owned/extra.dll');
 if(all){emit(50,'start',88);emit(20,'exit',91);emit(30,'exit',92);emit(50,'module',93,'C:/owned/extra.dll');emit(50,'exit',94);}
 journal.beginSeal({cleanupCutoffParentMs:100});time=finishTime;
 const frames=eventChange(records).map(r=>Buffer.from(JSON.stringify(r)));
 for(const b of frames)journal.ingest(b);
 const digest=createHash('sha256');for(const b of frames){digest.update(b);digest.update('\n');}
 const proof={...context,sourceId,sessionId,sourceComplete:true,sourceFaults:[],controllerStopped:true,consumerEof:true,consumerClosed:true,consumerStatus:0,eventsLost:0,logBuffersLost:0,realtimeBuffersLost:0,bufferEventsLost:0,finalSequence:frames.length,transcriptSha256:digest.digest('hex'),completedParentMs:Math.min(98,finishTime),...proofChange};
 if(finish)journal.finishSeal(proof);
 return {journal,images,proof,frames,setTime:v=>{time=v;},get time(){return time;}};
}
function runtimeFixture({control=false}={}){
 const f=fixture({all:true,control}),content=new Map([['C:/owned/base.dll',Buffer.from('base')],['C:/owned/extra.dll',Buffer.from('tail')],['C:/owned/entry.mjs',Buffer.from('export {};')],['C:/owned/package.json',Buffer.from('{}')]]);
 const modules=[...content].map(([path,bytes])=>({path,sha256:hash(bytes),bytes:bytes.length,kind:path.endsWith('.dll')?'native':path.endsWith('.json')?'package':'js',roles:path.endsWith('.dll')?[...roles,...(control?['native-control']:[])]:roles.slice(0,3),required:path!=='C:/owned/extra.dll'}));
 const images=structuredClone(f.images.filter(i=>i.role!=='native-control'));const nativeControlImages=structuredClone(f.images.filter(i=>i.role==='native-control')).map(i=>({...i,startParentMs:8,endParentMs:9}));Object.assign(images[5],{startParentMs:20,endParentMs:30});Object.assign(images[6],{startParentMs:90,endParentMs:95});
 const trust={...context,packageSha256:hash('package'),manifestSha256:hash('manifest'),observerSha256:hash('observer'),approvedNativeCompletionMethod:PGCPU1_NATIVE_COMPLETION_METHOD,nativeSourceId:sourceId,nativeSessionId:sessionId,images,nativeControlImages,modules,exposureStartParentMs:15,exposureEndParentMs:75,cleanupCutoffParentMs:100};
 const timelyObservations=f.journal.snapshot().checkpoints.filter(c=>c.imageId!=='native-control').map(c=>{const i=images.find(x=>x.imageId===c.imageId);return {...Object.fromEntries(['imageId','role','pid','threadId','creationToken','nonce'].map(k=>[k,i[k]])),stage:c.stage,requestParentMs:c.boundaryParentMs,observedParentMs:c.boundaryParentMs,validationCompletedParentMs:c.boundaryParentMs+0.2,originalDeadlineParentMs:c.originalDeadlineParentMs,ready:true,complete:false,nativePending:true,coverage:{native:false,javascript:true,packageResolution:true},modules:modules.filter(p=>p.kind!=='native'&&p.roles.includes(i.role)),issues:[]};});
 const e={format:'pgcpu1-runtime-observations-v2',...Object.fromEntries(['runId','cellId','generation','scopeToken','packageSha256','manifestSha256','observerSha256','approvedNativeCompletionMethod'].map(k=>[k,trust[k]])),timelyObservations,nativeHistory:f.journal.snapshot(),emergencyControl:{scopeToken:context.scopeToken,pid:50,originalUnavailable:true,command:'owned-disposable-status-and-stop',exitCode:0,ownedClusterStopped:true,unresolvedContainers:0,completedParentMs:96}};
 const run=(edit=()=>{},read=p=>content.get(p),now=()=>99)=>{const input=structuredClone(e);edit(input);const b=Buffer.from(JSON.stringify(input));return reconcilePgCpu1DeferredRuntime({evidenceBytes:b,evidenceSha256:hash(b),trust,readBytes:read,now});};
 return {f,trust,e,run,content};
}

test('before exposure is ready/pending and only final loss-free EOF resolves history',()=>{
 const f=fixture({finish:false});const pending=f.journal.snapshot();assert.equal(pending.complete,false);assert(pending.checkpoints.every(r=>r.ready&&r.nativePending&&!r.complete));
 assert.throws(()=>f.journal.resolve('parent','before-exposure'),/NOT_COMPLETE/);
 assert.equal(f.journal.finishSeal(f.proof).complete,true);
 const before=f.journal.resolve('parent','before-exposure'),after=f.journal.resolve('parent','after-drain');
 assert.equal(before.boundaryParentMs,10);assert.equal(after.boundaryParentMs,80);assert.equal(before.nativeValidationCompletedParentMs,98);assert(!before.paths.includes('C:/owned/extra.dll'));assert(after.paths.includes('C:/owned/extra.dll'));
});
test('final-drain delivery is accepted before sealing and rejected after seal',()=>{
 const f=fixture();assert.equal(f.journal.snapshot().state,'sealed');assert.equal(f.journal.snapshot().events.length,1);
 const late=JSON.parse(f.frames[0]);late.sequence=2;late.qpc='90';assert.equal(f.journal.ingest(Buffer.from(JSON.stringify(late))),false);assert.equal(f.journal.snapshot().complete,false);assert.throws(()=>f.journal.resolve('parent','after-drain'),/NOT_COMPLETE/);
});
test('controller stop, consumer EOF/close, status and all loss counters are mandatory',()=>{
 for(const change of [{sourceComplete:false},{sourceFaults:['UNKNOWN_SCHEMA']},{controllerStopped:false},{consumerEof:false},{consumerClosed:false},{consumerStatus:1223},{eventsLost:1},{logBuffersLost:1},{realtimeBuffersLost:1},{bufferEventsLost:1}]){
  const f=fixture({proofChange:change});assert.equal(f.journal.snapshot().complete,false,JSON.stringify(change));
 }
});
test('original cutoff is strict and cannot be reset or extended',()=>{
 const f=fixture({finishTime:100});assert.equal(f.journal.snapshot().complete,false);assert(f.journal.snapshot().failures.some(x=>x.includes('DEADLINE')));
 assert.throws(()=>f.journal.beginSeal({cleanupCutoffParentMs:200}),/CUTOFF/);
});
test('a transcript hash, sequence gap, bad scope or unmapped QPC never seals successfully',()=>{
 assert.equal(fixture({proofChange:{transcriptSha256:hash('wrong')}}).journal.snapshot().complete,false);
 assert.equal(fixture({eventChange:rows=>rows.map(r=>({...r,sequence:2})),proofChange:{finalSequence:2}}).journal.snapshot().complete,false);
 for(const change of [r=>({...r,sequence:2}),r=>({...r,scopeToken:'foreign'}),r=>({...r,qpc:'not-a-clock'})])assert.equal(fixture({eventChange:rows=>rows.map(change)}).journal.snapshot().complete,false);
});
test('clock uncertainty crossing an original checkpoint is inconclusive',()=>{
 const f=fixture({uncertainty:1,eventChange:rows=>rows.map(r=>({...r,qpc:'80'}))});assert.equal(f.journal.snapshot().complete,false);assert(f.journal.snapshot().failures.some(x=>x.includes('BOUNDARY_UNCERTAINTY')));
});
test('process-wide native events join all three Node roles without overwriting worker IDs',()=>{
 const f=fixture({all:true});assert.equal(f.journal.snapshot().complete,true);
 for(const [role,id] of [['parent',0],['sql-worker',1],['resource-worker',2]]){const r=f.journal.resolve(role,'after-drain');assert.equal(r.identity.threadId,id);assert(r.paths.includes('C:/owned/extra.dll'));}
 assert(f.journal.snapshot().events.every(r=>r.event.osThreadId===9812));
});
test('missing birth, exit, unknown ordinary control lifetime and post-exit modules invalidate',()=>{
 for(const edit of [rows=>rows.filter(r=>!(r.pid===40&&r.kind==='start')),rows=>rows.filter(r=>!(r.pid===40&&r.kind==='exit')),rows=>[...rows,{...rows[0],pid:99,creationToken:'990',qpc:'96'}],rows=>[...rows,{...rows[0],pid:40,creationToken:'400',kind:'module',path:'C:/owned/extra.dll',qpc:'96'}]]){
  const f=fixture({all:true,eventChange:rows=>edit(rows).map((r,i)=>({...r,sequence:i+1}))});assert.equal(f.journal.snapshot().complete,false);
 }
});
test('saved transcript replays and tampered derived event timestamps or paths are refused',()=>{
 const f=fixture({all:true}),trust={sourceId,sessionId,context,images:f.images,cleanupCutoffParentMs:100};
 assert(replayPgCpu1DeferredNative(f.journal.snapshot(),trust));
 for(const edit of [s=>{s.events[0].mapped.center=900;},s=>{s.checkpoints[0].paths.push('C:/owned/forged.dll');},s=>{s.checkpoints[0].nativeValidationCompletedParentMs=100;}]){const s=f.journal.snapshot();edit(s);assert.throws(()=>replayPgCpu1DeferredNative(s,trust));}
});
test('all fourteen runtime observations reconcile without changing timely source records',()=>{
 const f=runtimeFixture(),before=JSON.stringify(f.e.timelyObservations),r=f.run();assert.equal(r.savedEvidenceConsistent,true);assert.equal(r.observations.length,14);assert.equal(JSON.stringify(f.e.timelyObservations),before);assert.equal(r.originalObservationsPreserved,true);assert.equal(r.physicalOriginVerified,false);assert.equal(r.executionAuthorized,false);
 for(const row of r.observations){const old=f.e.timelyObservations.find(x=>x.imageId===row.imageId&&x.stage===row.stage);assert.equal(row.observedParentMs,old.observedParentMs);assert.equal(row.requestParentMs,old.requestParentMs);assert(row.complete&&!row.nativePending);}
});
test('late JS, altered boundary and incomplete early package coverage are never repaired by native seal',()=>{
 const f=runtimeFixture();for(const edit of [e=>{e.timelyObservations[0].validationCompletedParentMs=11;},e=>{e.timelyObservations[0].requestParentMs=9;},e=>{e.timelyObservations[0].coverage.packageResolution=false;}])assert.throws(()=>f.run(edit));
});
test('native files still require exact pins and required module coverage',()=>{
 const f=runtimeFixture();assert.throws(()=>f.run(()=>{},p=>p.endsWith('base.dll')?Buffer.from('xxxx'):f.content.get(p)),/READ_BYTES/);
 assert.throws(()=>f.run(e=>{e.timelyObservations[0].modules=[];}),/MISSING_MODULE/);
});
test('reconciliation IO cannot pass at or after the original cleanup cutoff',()=>{
 const f=runtimeFixture();let time=99;assert.throws(()=>f.run(()=>{},p=>{time=100;return f.content.get(p);},()=>time),/READ_BYTES/);
 assert.throws(()=>f.run(()=>{},p=>f.content.get(p),()=>100),/CUTOFF/);
});
test('wrong method and incomplete native history cannot enter the existing semantic verifier',()=>{
 const f=runtimeFixture();assert.throws(()=>f.run(e=>{e.approvedNativeCompletionMethod=hash('other');}),/CONTEXT/);assert.throws(()=>f.run(e=>{e.nativeHistory.complete=false;}),/NATIVE_CONTEXT/);
});

test('native seal cannot predate the checkpoints it is supposed to cover',()=>{
 const f=fixture({proofChange:{completedParentMs:60}});assert.equal(f.journal.snapshot().complete,false);assert(f.journal.snapshot().failures.some(x=>x.includes('SEAL_TIME')));
});
test('native acquisition rejects a regressing delivery clock and post-birth baseline fabrication',()=>{
 const f=fixture({finish:false});f.setTime(97);assert.throws(()=>f.journal.finishSeal(f.proof),/CLOCK_ORDER/);
 const wrong=fixture({all:true,eventChange:rows=>rows.map(r=>r.pid===20&&r.kind==='start'?{...r,qpc:'8'}:r)});assert.equal(wrong.journal.snapshot().complete,false);
});
test('JavaScript validation must finish before exposure and every native event must be pinned',()=>{
 const f=runtimeFixture();assert.throws(()=>f.run(e=>{e.timelyObservations[0].validationCompletedParentMs=16;e.timelyObservations[0].originalDeadlineParentMs=20;e.nativeHistory.checkpoints[0].originalDeadlineParentMs=20;},p=>f.content.get(p)),/PRE_EXPOSURE_VALIDATION|NATIVE_JOIN/);
 // A saved native-history mutation with changed transcript would still need
 // replay consistency. Build a real engineering transcript containing a module
 // loaded during cleanup, outside both persistent checkpoint slices.
 const late=fixture({all:true,eventChange:rows=>[...rows,{...rows[0],pid:10,creationToken:'100',sequence:rows.length+1,kind:'module',qpc:'96',path:'C:/owned/unpinned.dll'}]});assert.equal(late.journal.snapshot().complete,true);
 assert.throws(()=>f.run(e=>{e.nativeHistory=late.journal.snapshot();}),/EVENT_NATIVE_PIN/);
});

test('shared-process aliases cannot invent another birth or reuse the same Node thread ID',()=>{
 const make=()=>new PgCpu1DeferredNativeJournal({context,sourceId,sessionId,now:()=>8,clockMapping:{qpcOrigin:'0',parentOriginMs:0,frequency:1000,uncertaintyMs:0}});
 const image={imageId:'parent',role:'parent',pid:10,threadId:0,creationToken:'100',nonce:'one',scopeToken:context.scopeToken};
 const ready={sourceId,sessionId,acquisitionArmed:true,armedParentMs:0,baselineComplete:true,baselineThroughParentMs:7,baselinePaths:['C:/owned/base.dll'],armedBeforePhase:true,armedBeforeCreate:true,preexistingProcess:true};
 for(const edit of [{threadId:0,creationToken:'100'},{threadId:1,creationToken:'101'}]){const journal=make();journal.registerImage(image,ready);assert.throws(()=>journal.registerImage({...image,imageId:'sql-worker',role:'sql-worker',nonce:'two',...edit},ready),/SHARED_PROCESS/);}
});
test('oversized or unexpected-schema source frames remain sticky invalid evidence',()=>{
 for(const bytes of [Buffer.alloc(16385,65),Buffer.from(JSON.stringify({...context,sourceId,sessionId,sequence:2,pid:10,creationToken:'100',kind:'module',qpc:'90',osThreadId:1,path:'C:/owned/base.dll',unexpected:true}))]){
  const f=fixture({finish:false});assert.equal(f.journal.ingest(bytes),false);assert.equal(f.journal.finishSeal(f.proof).complete,false);
 }
});


test('ordinary native controls have separately verified full lifetimes without emergency relabeling',()=>{
 const f=runtimeFixture({control:true}),r=f.run();assert.equal(r.savedEvidenceConsistent,true);assert.equal(r.observations.length,14);assert.equal(r.nativeControlObservations.length,2);assert(r.nativeControlObservations.every(x=>x.identity.role==='native-control'));assert(r.observations.filter(x=>x.role==='emergency-control').every(x=>x.pid===50));
 const changed=structuredClone(f.trust);changed.nativeControlImages=[];const b=Buffer.from(JSON.stringify(f.e));assert.throws(()=>reconcilePgCpu1DeferredRuntime({evidenceBytes:b,evidenceSha256:hash(b),trust:changed,readBytes:p=>f.content.get(p),now:()=>99}),/NATIVE_INVENTORY/);
});


test('generation and unique ETW session identifiers are bound in every frame and seal',()=>{
 for(const change of [r=>({...r,generation:'another'}),r=>({...r,sessionId:'00000000-0000-4000-8000-000000000002'})])assert.equal(fixture({eventChange:rows=>rows.map(change)}).journal.snapshot().complete,false);
 assert.equal(fixture({proofChange:{sessionId:'00000000-0000-4000-8000-000000000002'}}).journal.snapshot().complete,false);
 const f=runtimeFixture();assert.throws(()=>f.run(e=>{e.generation='other';}),/CONTEXT/);
});
