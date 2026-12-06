import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const load=(env,name)=>import(process.env[env]??new URL('../../lib/'+name,import.meta.url));
const cellMod=await load('PGCPU1_DD_CELL_URL','pgcpu1-typed-campaign-cell-v7.mjs');
const entryMod=await load('PGCPU1_DD_ENTRY_URL','pgcpu1-typed-parent-entry-v6.mjs');
const resultMod=await load('PGCPU1_DD_RESULT_URL','pgcpu1-typed-campaign-result-v6.mjs');
const dag=await load('PGCPU1_DD_DAG_URL','pgcpu1-evidence-dag-v2.mjs');
import {PgCpu1ObservedQualificationCoordinatorV3} from '../../lib/pgcpu1-observed-coordinator-v3.mjs';
import {verifyPgCpu1SavedCellV2} from '../../lib/pgcpu1-saved-cell-verifier-v2.mjs';
const fixtureUrl=new URL('../pgcpu1-typed-host-v3/fixture.mjs',import.meta.url);let serial=0;
async function fixture(fault=null){
 let s=readFileSync(fixtureUrl,'utf8');
 const replace=(a,b)=>{assert.ok(s.includes(a),'fixture anchor: '+a.slice(0,60));s=s.replace(a,b);};
 replace("roles:['postgres'],required:false","roles:['postgres','native-control'],required:false");
 replace('preparationRules:[]',"preparationRules:[{kind:'preparation-postgres',requiredByBuild:true,requirementEvidenceSha256:H_BUILD,path:'C:/tools/postgres.exe',sha256:H_MODULE,imageFileId:'vol1:0000000000005200',commands:['postgres --boot'],maxInstances:1}]");
 replace('const frames=[],baselineCalls=[]','const heldRows=[];\n const frames=[],baselineCalls=[]');
 replace("    if(slot.profile==='pgctl-start'){\n     clock.advance(2);",`    if(slot.profile==='initdb'){
     const identity={pid:6100,creationFileTime:'130000000000006100',nonce:'prep-held-nonce',imageSha256:H_MODULE,imageFileId:'vol1:0000000000005200',containerId:slot.identity.containerId,handleLeaseId:'prep-held-lease'};
     pushFrame('start',identity.pid,identity.creationFileTime,{parentPid:slot.identity.pid,parentBirth:slot.identity.creationFileTime,imagePath:'C:/tools/postgres.exe',commandLine:'postgres --boot',qpc:String(baseQpc+1)});
     pushFrame('module',identity.pid,identity.creationFileTime,{imagePath:'C:/runtime/core.dll',qpc:String(baseQpc+1)});
     pushFrame('exit',identity.pid,identity.creationFileTime,{qpc:String(baseQpc+2)});
     heldRows.push({identity,parentPid:slot.identity.pid,imagePath:'C:/tools/postgres.exe',imageBytes:MODULE_BYTES.length,openedQpc:String(baseQpc+1),openedAlive:true,heldProcess:true,heldImage:true,jobMember:true,exited:true,exitCode:0});
    }
    if(slot.profile==='pgctl-start'){
     clock.advance(2);`);
 replace("     slot.activeProcesses=2;",`     heldRows.push({identity:structuredClone(postmasterIdentity),parentPid:slot.identity.pid,imagePath:'C:/tools/postgres.exe',imageBytes:MODULE_BYTES.length,openedQpc:String(baseQpc+2),openedAlive:true,heldProcess:true,heldImage:true,jobMember:true,exited:true,exitCode:0});
     const identity={pid:6200,creationFileTime:'130000000000006200',nonce:'backend-held-nonce',imageSha256:H_MODULE,imageFileId:'vol1:0000000000005200',containerId:slot.identity.containerId,handleLeaseId:'backend-held-lease'};
     pushFrame('start',identity.pid,identity.creationFileTime,{parentPid:postmasterIdentity.pid,parentBirth:postmasterIdentity.creationFileTime,imagePath:'C:/tools/postgres.exe',commandLine:'postgres --backend',qpc:String(baseQpc+3)});
     pushFrame('module',identity.pid,identity.creationFileTime,{imagePath:'C:/runtime/core.dll',qpc:String(baseQpc+4)});
     heldRows.push({identity,parentPid:postmasterIdentity.pid,imagePath:'C:/tools/postgres.exe',imageBytes:MODULE_BYTES.length,openedQpc:String(baseQpc+3),openedAlive:true,heldProcess:true,heldImage:true,jobMember:true,exited:true,exitCode:0});
     slot.activeProcesses=3;`);
 replace("       pushFrame('exit',postmasterIdentity.pid,postmasterIdentity.creationFileTime,{qpc:postmasterExitQpc});", "       pushFrame('exit',6200,'130000000000006200',{qpc:String(baseQpc+2)});\n       pushFrame('exit',postmasterIdentity.pid,postmasterIdentity.creationFileTime,{qpc:postmasterExitQpc});");
 replace("slot.profile==='pgctl-start'?2:1","slot.profile==='pgctl-start'?3:slot.profile==='initdb'?2:1");
 replace('totalProcesses:registry.length+2','totalProcesses:registry.length+4');
 replace("   }else if(m.op==='job-evidence'){",`   }else if(m.op==='descendant-page'){
    const slot=leases.get(v.launchKey),all=heldRows.filter(r=>r.identity.containerId===slot.identity.containerId),records=all.slice(v.offset,v.offset+v.max).map(r=>({...r,checkedQpc:qpcNow()}));
    data={format:'pgcpu1-held-descendant-page-v1',context:acqContext,planSha256:p.planSha256,policySha256:binding.policy.policySha256,launchKey:v.launchKey,rootIdentity:slot.identity,containerId:slot.identity.containerId,armedBeforeCreation:['initdb','pgctl-start'].includes(slot.profile),sealed:true,totalProcesses:all.length+1,activeProcesses:0,capturedDescendants:all.length,offset:v.offset,records,next:v.offset+records.length,done:v.offset+records.length===all.length,complete:false,physicalQualified:false};
   }else if(m.op==='job-evidence'){`);
 if(fault==='wide'){
  replace("const identity={pid:6200,creationFileTime:'130000000000006200',nonce:'backend-held-nonce'", "for(let k=0;k<9;k++){const identity={pid:6200+k,creationFileTime:String(130000000000006200n+BigInt(k)),nonce:'backend-held-nonce-'+k");
  replace("handleLeaseId:'backend-held-lease'", "handleLeaseId:'backend-held-lease-'+k");
  replace('slot.activeProcesses=3;', '}slot.activeProcesses=11;');
  replace("pushFrame('exit',6200,'130000000000006200',{qpc:String(baseQpc+2)});", "for(let k=0;k<9;k++)pushFrame('exit',6200+k,String(130000000000006200n+BigInt(k)),{qpc:String(baseQpc+2)});");
  replace("slot.profile==='pgctl-start'?3:slot.profile==='initdb'?2:1", "slot.profile==='pgctl-start'?11:slot.profile==='initdb'?2:1");
  replace('totalProcesses:registry.length+4','totalProcesses:registry.length+12');
  replace("roles:['postgres','native-control'],required:false}", "roles:['postgres','native-control'],required:false},...Array.from({length:8},(_,k)=>({path:'C:/runtime/extra'+k+'.dll',sha256:H_MODULE,bytes:MODULE_BYTES.length,kind:'native',roles:['native-control','postgres','power-helper','emergency-control'],required:false}))");
  replace("pushFrame('module',slot.identity.pid,slot.identity.creationFileTime,{imagePath:'C:/runtime/core.dll',qpc:String(baseQpc+1)});", "pushFrame('module',slot.identity.pid,slot.identity.creationFileTime,{imagePath:'C:/runtime/core.dll',qpc:String(baseQpc+1)});for(let k=0;k<8;k++)pushFrame('module',slot.identity.pid,slot.identity.creationFileTime,{imagePath:'C:/runtime/extra'+k+'.dll',qpc:String(baseQpc+1)});");
 }
 const before=s;
 if(fault==='capture-invalid')replace("data={format:'pgcpu1-held-descendant-page-v1'","data={format:'pgcpu1-held-descendant-invalid-v2'");
 if(fault==='missing')replace("const slot=leases.get(v.launchKey),all=heldRows.filter(r=>r.identity.containerId===slot.identity.containerId)","const slot=leases.get(v.launchKey),all=heldRows.filter(r=>r.identity.containerId===slot.identity.containerId&&r.identity.pid!==6200)");
 if(fault==='unheld')replace('openedAlive:true,heldProcess:true','openedAlive:false,heldProcess:true');
 if(fault==='membership')replace('jobMember:true,exited:true','jobMember:false,exited:true');
 if(fault==='late-check')replace('checkedQpc:qpcNow()', 'checkedQpc:v.deadlineQpc');
 if(fault==='parent')replace("parentPid:postmasterIdentity.pid,imagePath:'C:/tools/postgres.exe'","parentPid:99999,imagePath:'C:/tools/postgres.exe'");
 if(fault==='command')replace("commands:['postgres --boot']","commands:['postgres --wrong-command']");
 if(fault==='history')replace('after:{qpc:afterQpc,flags:8200,activeProcessLimit:1024}',"after:{qpc:afterQpc,flags:8200,activeProcessLimit:2048}");
 if(fault&&fault!=='wide')assert.notEqual(s,before,'injection must change source');
 s=s.replace(/(['"])(\.\.?\/[^'"\r\n]+)\1/g,(_,q,p)=>q+new URL(p,fixtureUrl).href+q).replaceAll('pgcpu1-acquisition-private-pipe-v7','pgcpu1-acquisition-private-pipe-v9').replaceAll('PipeForTestV7','PipeForTestV9').replaceAll('pgcpu1-typed-campaign-session-v4','pgcpu1-typed-campaign-session-v7').replaceAll('SessionForTestV4','SessionForTestV7').replaceAll('pgcpu1-typed-parent-entry-v3','pgcpu1-typed-parent-entry-v6').replaceAll('AcquisitionForTestV3','AcquisitionForTestV6').replaceAll('AcquisitionV3','AcquisitionV6').replaceAll('WorkloadForTestV3','WorkloadForTestV6').replaceAll('WorkloadV3','WorkloadV6').replace('clock.advance(2);await obs.armBroker','clock.advance(7);await obs.armBroker');
 for(const [name,env] of [['pgcpu1-typed-campaign-session-v7.mjs','PGCPU1_DD_SESSION_URL'],['pgcpu1-typed-parent-entry-v6.mjs','PGCPU1_DD_ENTRY_URL'],['pgcpu1-acquisition-private-pipe-v9.mjs','PGCPU1_DD_PIPE_URL']])if(process.env[env])s=s.replaceAll(new URL('../../lib/'+name,import.meta.url).href,process.env[env]);
 s+='\n// case '+(++serial);return (await import('data:text/javascript;base64,'+Buffer.from(s).toString('base64'))).createTypedHostV3Fixture();
}
async function replay(fault){
 const f=await fixture(fault),plan=Array.from({length:20},(_,i)=>({id:'r-'+(i+1),scheduledMs:i<4?2000+i*1500:15000+(i-4)*3000,cohort:i<4?'warmup':'measured'}));
 const cell=cellMod.createTypedCampaignCellV7({session:f.session,clock:f.clock,binding:f.sourceBinding,hardStopMs:150000,createWorkload:({runtime,runtimeHooks,clock})=>entryMod.createTypedPgCpu1WorkloadForTestV6({kind:'offline-test',binding:f.binding,runtime,runtimeHooks,clock,configuration:f.workloadConfig})});
 await cell.cluster.prepare({deadlineParentMs:f.clock.now()+15000});
 const coordinator=new PgCpu1ObservedQualificationCoordinatorV3({mode:'source-engineering',context:f.context,plan,binding:f.sourceBinding,dependencies:cell.createLaunch(),now:f.clock.now,setTimer:f.clock.setTimer,clearTimer:f.clock.clearTimer});
 let done=false,artifact,error;const p=coordinator.run().then(x=>{artifact=x;done=true;},e=>{error=e;done=true;});await f.clock.runUntil(120000,250,()=>done);await p;assert.equal(error,undefined);
 const runtime=cell.capture(),input={runtime,permit:{testOnly:true,cellId:'cell-1',context:f.context},artifact,cleanup:{complete:true,cutoffParentMs:artifact.cleanup.cutoffParentMs}};
 return {f,runtime,input,artifact,plan};
}

test('full held preparation and PostgreSQL backend tree seals, passes runtime/cell validation and deduplicates exact source recipes',async()=>{
 const r=await replay();assert.equal(r.runtime.metadataConsistent,true,JSON.stringify({faults:r.f.session.snapshot().faults,pipe:r.f.pipe.snapshot(),lifecycle:r.f.session.snapshot().bridge.lifecycle.faults,bridge:r.f.session.snapshot().bridge.faults}));
 assert.doesNotThrow(()=>resultMod.verifyTypedCampaignRuntimeV6(r.input));
 const p=dag.decodeEvidenceDagV2(r.runtime.evidenceBytes),runtime=JSON.parse(dag.verifyEvidenceJsonRecipeV2(p.sourceRuntime)),acquisition=JSON.parse(dag.verifyEvidenceJsonRecipeV2(p.sourceAcquisition));
 assert.ok(runtime.images.some(x=>x.identity.pid===6100&&x.identity.role==='native-control'));
 assert.ok(runtime.images.some(x=>x.identity.pid===6200&&x.identity.role==='postgres-descendant'));
 assert.equal(acquisition.sources.heldDescendants.rows.length,3);
 assert.ok(r.runtime.evidenceBytes.length<8976613,'more complete tree should use less storage than prior 1-DLL sidecar');
 assert.equal(verifyPgCpu1SavedCellV2(r.artifact,{format:'pgcpu1-windowed-cell-registration-v1',context:r.f.context,manifestSha256:r.f.sourceBinding.manifestSha256,cellId:'cell-1',seed:1,rps:20,plan:r.plan}).valid,true);
 assert.equal(resultMod.verifyTypedCampaignRuntimeV6(r.input).stage8Complete,false);
 console.log('DESCENDANT_SIDECAR_BYTES='+r.runtime.evidenceBytes.length);
});
for(const fault of ['capture-invalid','missing','unheld','membership','late-check','parent','command','history'])test('refuses '+fault+' descendant proof, retains evidence and releases owned handles',async()=>{
 const r=await replay(fault);assert.equal(r.runtime.savedEvidenceConsistent,false);
 assert.throws(()=>resultMod.verifyTypedCampaignRuntimeV6(r.input));
 assert.equal([...r.f.leases.values()].every(x=>x.disposed),true);
 const p=dag.decodeEvidenceDagV2(r.runtime.evidenceBytes);assert.equal(p.acquisitionSealConsistent,false);assert.ok(p.sourceAcquisition);
});

test('deduplicated recipes retain exact bytes and reject corruption and expansion bombs',()=>{
 const b=Buffer.from(JSON.stringify({data:{type:'Buffer',data:Array(4000).fill(91)},context:'example'})+'\n'),recipe=dag.evidenceJsonRecipeV2(b),value={a:recipe,b:recipe,c:recipe};
 const encoded=dag.encodeEvidenceDagV2(value),decoded=dag.decodeEvidenceDagV2(encoded);assert.ok(encoded.length<b.length*3);assert.deepEqual(dag.verifyEvidenceJsonRecipeV2(decoded.a),b);
 assert.throws(()=>dag.verifyEvidenceJsonRecipeV2({...recipe,sha256:'0'.repeat(64)}));
 const header=JSON.parse(encoded);header.plainSha256='0'.repeat(64);assert.throws(()=>dag.decodeEvidenceDagV2(Buffer.from(JSON.stringify(header)+'\n')));
 const bad=Buffer.from(encoded);bad[bad.length-10]^=1;assert.throws(()=>dag.decodeEvidenceDagV2(bad));
 let bomb='x'.repeat(2048);for(let i=0;i<20;i++)bomb=[bomb,bomb];assert.throws(()=>dag.encodeEvidenceDagV2(bomb));
});

test('new native capture source prearms empty Jobs, retains handles, refuses missing totals and avoids PID-only identity',()=>{
 const native=n=>readFileSync(process.env['PGCPU1_DD_NATIVE_'+n]??new URL('../../native/'+n,import.meta.url),'utf8');
 const capture=native('pgcpu1-held-descendant-capture-v2.cs'),kernel=native('pgcpu1-acquisition-kernel-v8.cs'),host=native('pgcpu1-acquisition-private-host-v8.cs');
 for(const marker of ['ARM_EMPTY_JOB','ASSOCIATE_BEFORE_CREATE','OpenProcess','GetProcessTimes','IsProcessInJob','GetProcessId','EXITED_BEFORE_HOLD','FILE_REPARSE_OR_ID','MISSING_OR_INVALID_CAPTURE','ROOT_EPOCH'])assert.ok(capture.includes(marker));
 assert.ok(kernel.indexOf('new HeldDescendantCaptureV2')>=0&&kernel.indexOf('new HeldDescendantCaptureV2')<kernel.indexOf('LaunchNative.CreateProcessW'));
 assert.ok(capture.includes('Need(r.OpenedAlive,"EXITED_BEFORE_HOLD");'));
 assert.ok(capture.includes('rows.Count==expectedTotal'));
 assert.ok(kernel.includes('closed = false; return;')); 
 assert.ok(host.includes('held.SealDescendants(deadline)'));
 assert.ok(capture.includes('pump.Join(left)'));assert.ok(kernel.includes('UNARMED_JOB_DESCENDANT'));
});

test('paginated held backend tree plus nine DLLs per root preserves all evidence under 16 MiB',async()=>{
 const r=await replay('wide');assert.equal(r.runtime.metadataConsistent,true,JSON.stringify(r.f.session.snapshot().faults));
 assert.doesNotThrow(()=>resultMod.verifyTypedCampaignRuntimeV6(r.input));
 const p=dag.decodeEvidenceDagV2(r.runtime.evidenceBytes),a=JSON.parse(dag.verifyEvidenceJsonRecipeV2(p.sourceAcquisition));
 assert.equal(a.sources.heldDescendants.rows.length,11);
 const pages=r.f.pipeRequests.filter(x=>x.op==='descendant-page'&&x.payload.offset===8);assert.equal(pages.length,1);
 assert.ok(r.runtime.evidenceBytes.length<16777216);console.log('WIDE_DESCENDANT_SIDECAR_BYTES='+r.runtime.evidenceBytes.length);
});

test('private combined result still requires complete cleanup and exact context after deduplication',async()=>{
 const r=await replay();assert.doesNotThrow(()=>resultMod.verifyTypedCampaignRuntimeV6(r.input));
 assert.throws(()=>resultMod.verifyTypedCampaignRuntimeV6({...r.input,cleanup:{...r.input.cleanup,complete:false}}),/CLEANUP_REQUIRED/);
 assert.throws(()=>resultMod.verifyTypedCampaignRuntimeV6({...r.input,permit:{...r.input.permit,cellId:'wrong'}}),/CONTEXT/);
});

test('actual V7 campaign rejects invalid held evidence, saves readable deduplicated sidecar and refuses retry',async()=>{
 const r=await replay('unheld');
 const {campaignFixture}=await import('../pgcpu1-live-campaign-fixture-v1.mjs');
 const {runPgCpu1ObservedCampaignV8}=await import('../../lib/pgcpu1-observed-campaign-v8.mjs');
 const cf=await campaignFixture({runner:runPgCpu1ObservedCampaignV8,prepareReject:true}),base=cf.options.createCell;
 cf.options.createCell=o=>({...base(o),runtimeHooks:{close:async()=>({closed:true})},capture:()=>r.runtime});
 const out=await cf.run();assert.equal(out.stopped,true);assert.equal(out.stage8Complete,false);assert.equal(out.cells.length,1);
 assert.ok(out.cells[0].issues.some(x=>/PGCPU1_TYPED_RESULT_V6_BYTES/.test(x)),JSON.stringify(out.cells[0].issues));
 const saved=[...cf.store.files].filter(([p])=>p.startsWith('runtime/'));assert.equal(saved.length,1);assert.equal(dag.decodeEvidenceDagV2(saved[0][1]).acquisitionSealConsistent,false);
 await assert.rejects(()=>runPgCpu1ObservedCampaignV8(cf.options),/ONCE/);
});

// Dedicated independent counterexamples from Antigravity D1-D5, on the new versioned APIs.
const {gzipSync}=await import('node:zlib');
const {acquisitionHash:hash}=await import('../../lib/pgcpu1-acquisition-plan-v1.mjs');
const closure=await import(process.env.PGCPU1_DD_CLOSURE_URL??new URL('../../lib/pgcpu1-native-descendant-closure-v1.mjs',import.meta.url));
function wireDag(rows,root,extra={}){
 const plain=Buffer.from(JSON.stringify({format:'pgcpu1-evidence-dag-v2',root,nodes:rows,...extra})+'\n');
 return Buffer.from(JSON.stringify({format:'pgcpu1-evidence-dag-gzip-v2',plainBytes:plain.length,plainSha256:hash(plain),chunks:gzipSync(plain).toString('base64').match(/.{1,4096}/g)})+'\n');
}
const node=(tag,data)=>{const row=[tag,data];return [hash(Buffer.from(JSON.stringify(row))),row];};
test('D3a decoder refuses the same >16 MiB unique content that the encoder refuses',()=>{
 const values=Array.from({length:18},(_,i)=>String(i)+':'+String.fromCharCode(65+i).repeat(1000000));
 assert.throws(()=>dag.encodeEvidenceDagV2(values),/UNIQUE_BUDGET/);
 const rows=values.map(v=>node('scalar',v)),root=node('array',rows.map(x=>x[0]));rows.push(root);
 const wire=wireDag(rows,root[0]);assert.ok(wire.length<100000);
 assert.throws(()=>dag.decodeEvidenceDagV2(wire),/UNIQUE_BUDGET/);
});
test('D3b decoder rejects a 15000-deep forged DAG before JSON.stringify can overflow',()=>{
 const rows=[node('scalar',0)];for(let i=0;i<15000;i++)rows.push(node('array',[rows.at(-1)[0]]));
 assert.throws(()=>dag.decodeEvidenceDagV2(wireDag(rows,rows.at(-1)[0])),/DEPTH/);
 let valid=0;for(let i=0;i<40;i++)valid=[valid];assert.deepEqual(dag.decodeEvidenceDagV2(dag.encodeEvidenceDagV2(valid)),valid);
 let invalid=[valid];assert.throws(()=>dag.encodeEvidenceDagV2(invalid),/DEPTH/);
});
test('D4a getters and proxies are rejected without executing input code',()=>{
 let invoked=0;const v={};Object.defineProperty(v,'type',{enumerable:true,get(){invoked++;return 'Buffer';}});
 assert.throws(()=>dag.encodeEvidenceDagV2(v),/ACCESSOR/);assert.equal(invoked,0);
 const a=[];Object.defineProperty(a,'0',{enumerable:true,get(){invoked++;return 1;}});
 assert.throws(()=>dag.encodeEvidenceDagV2(a),/ACCESSOR/);assert.equal(invoked,0);
 const p=new Proxy({},{ownKeys(){invoked++;return [];}});assert.throws(()=>dag.encodeEvidenceDagV2(p),/PROXY/);assert.equal(invoked,0);
});
test('D4b orphan nodes and extra or non-object envelope fields are refused',()=>{
 const root=node('scalar','root'),orphan=node('scalar','x'.repeat(500000));
 assert.throws(()=>dag.decodeEvidenceDagV2(wireDag([root,orphan],root[0])),/ORPHAN/);
 assert.throws(()=>dag.decodeEvidenceDagV2(wireDag([root],root[0],{extra:true})),/FIELDS/);
 const header=JSON.parse(dag.encodeEvidenceDagV2('valid'));header.extra=true;
 assert.throws(()=>dag.decodeEvidenceDagV2(Buffer.from(JSON.stringify(header))),/FIELDS/);
 for(const bad of ['null','[]','false','1'])assert.throws(()=>dag.decodeEvidenceDagV2(Buffer.from(bad)),/FORMAT/);
});
function closureFixture(){
 const inputs=Object.fromEntries(Object.entries(closure.PGCPU1_NATIVE_DESCENDANT_SOURCES_V1).map(([role,file])=>[role,{path:'calibration/region-lab/native/'+file,sha256:hash(Buffer.from(file)),bytes:100}]));
 const config={format:'pgcpu1-acquisition-host-config-v8',nativeSources:Object.entries(inputs).map(([role,p])=>({role,sha256:p.sha256})),rpcBudget:{total:16384,normal:8192}};return {inputs,config};
}
test('D1 exact three-source native closure accepts V8 and refuses stale, missing and mismatched pins',()=>{
 const f=closureFixture();assert.equal(closure.verifyNativeDescendantClosureV1(f).sourceConsistent,true);
 assert.equal(closure.verifyNativeDescendantClosureV1(f).executionAuthorized,false);
 for(const mutate of [x=>delete x.inputs['held-descendant-capture-source'],x=>x.inputs['acquisition-host-source'].path='native/pgcpu1-acquisition-private-host-v6.cs',x=>x.inputs['held-descendant-capture-source'].sha256='0'.repeat(64),x=>x.config.format='pgcpu1-acquisition-host-config-v6',x=>x.config.rpcBudget.total=2048]){
  const x=structuredClone(f);mutate(x);assert.throws(()=>closure.verifyNativeDescendantClosureV1(x));
 }
 const pipe=readFileSync(process.env.PGCPU1_DD_PIPE_PATH??new URL('../../lib/pgcpu1-acquisition-private-pipe-v9.mjs',import.meta.url),'utf8');
 assert.ok(pipe.includes("capture=input('held-descendant-capture-source')"));
 assert.ok(pipe.indexOf(' verifyNativeDescendantClosureV1(')>0&&pipe.indexOf(' verifyNativeDescendantClosureV1(')<pipe.indexOf('const child=spawn('));
 assert.ok(!pipe.includes("config.format==='pgcpu1-acquisition-host-config-v6'"));
});
test('D2 native TEXT contract propagates one cleanup cutoff, posts wake and never waits for missing counts',()=>{
 const capture=readFileSync(process.env.PGCPU1_DD_CAPTURE_PATH??new URL('../../native/pgcpu1-held-descendant-capture-v2.cs',import.meta.url),'utf8');
 const kernel=readFileSync(process.env.PGCPU1_DD_KERNEL_PATH??new URL('../../native/pgcpu1-acquisition-kernel-v8.cs',import.meta.url),'utf8');
 const host=readFileSync(process.env.PGCPU1_DD_HOST_PATH??new URL('../../native/pgcpu1-acquisition-private-host-v8.cs',import.meta.url),'utf8');
 assert.ok(capture.includes('PostQueuedCompletionStatus(port,WakeMessage,new UIntPtr(1),IntPtr.Zero)'));
 assert.ok(capture.includes('StopAndJoin(originalCutoffQpc,50)'));
 assert.ok(!capture.includes('while(Stopwatch.GetTimestamp()<originalCutoffQpc)'));
 assert.ok(capture.includes('BindCleanupCutoff(originalCutoffQpc);stop=true;'));
 assert.ok(capture.includes('StopAndJoin(originalCutoffQpc,5000)'));
 assert.ok(!capture.includes('public void Dispose()')&&!kernel.includes('public void Dispose()'));
 assert.ok(kernel.includes('owned.DisposeUntil(cutoffQpc)')&&kernel.includes('DisposeUntil(originalDeadlineQpc)')); 
 assert.ok(kernel.includes('descendants.DisposeUntil(cleanupCutoffQpc)'));
 assert.ok(host.includes('held.DisposeUntil(deadline)')&&host.includes('x.DisposeUntil(finalCutoff)'));
 assert.ok(host.includes('pgcpu1-held-descendant-invalid-v2'));
});
test('D5 finite common RPC budget reserves cleanup requests at both admission boundaries',()=>{
 assert.equal(closure.nextDescendantRpcIdV1({serial:8191,op:'clock'}),8192);
 assert.throws(()=>closure.nextDescendantRpcIdV1({serial:8192,op:'clock'}),/RESERVE/);
 for(const op of closure.PGCPU1_RPC_CLEANUP_V1)assert.equal(closure.nextDescendantRpcIdV1({serial:8192,op}),8193);
 assert.equal(closure.nextDescendantRpcIdV1({serial:16383,op:'shutdown'}),16384);
 assert.throws(()=>closure.nextDescendantRpcIdV1({serial:16384,op:'shutdown'}),/TOTAL/);
 const host=readFileSync(process.env.PGCPU1_DD_HOST_PATH??new URL('../../native/pgcpu1-acquisition-private-host-v8.cs',import.meta.url),'utf8');
 assert.ok(host.includes('RpcTotalLimit = 16384, RpcNormalLimit = 8192'));
 assert.ok(host.includes('serial < RpcTotalLimit && (CleanupOperation(S(m, "op")) || serial < RpcNormalLimit)'));
});
test('D5 actual in-memory pipe supports more than 1024 bounded RPCs and retains cleanup',async()=>{
 const f=await fixture();await f.startSession();
 for(let i=0;i<1100;i++){const r=await f.pipe.invoke('clock',{},{deadlineMs:f.clock.now()+1000});assert.equal(r.frequency,'1000');}
 assert.ok(f.pipeRequests.length>1024);await f.session.close({deadlineParentMs:f.clock.now()+4000});
 assert.ok(f.pipeRequests.some(x=>x.op==='shutdown'));assert.equal(f.pipe.snapshot().closed,true);
});

test('D3 malformed nested row data is rejected before recursive serialization',()=>{
 const nested='['.repeat(15000)+'0'+']'.repeat(15000),id='0'.repeat(64);
 const plain=Buffer.from('{"format":"pgcpu1-evidence-dag-v2","root":"'+id+'","nodes":[["'+id+'",["scalar",'+nested+']]]}');
 const wire=Buffer.from(JSON.stringify({format:'pgcpu1-evidence-dag-gzip-v2',plainBytes:plain.length,plainSha256:hash(plain),chunks:gzipSync(plain).toString('base64').match(/.{1,4096}/g)}));
 assert.throws(()=>dag.decodeEvidenceDagV2(wire),/SCALAR_SHAPE/);
});

test('D4 source recipe verification cannot execute getters on an unverified value',()=>{
 let called=0;const value={};Object.defineProperty(value,'field',{enumerable:true,get(){called++;return 1;}});
 assert.throws(()=>dag.verifyEvidenceJsonRecipeV2({format:'pgcpu1-json-source-recipe-v2',bytes:12,sha256:'0'.repeat(64),value}),/UNVERIFIED/);assert.equal(called,0);
 const recipe=dag.evidenceJsonRecipeV2(Buffer.from('{"field":1}\n'));assert.equal(Object.isFrozen(recipe.value),true);assert.deepEqual(dag.verifyEvidenceJsonRecipeV2(recipe),Buffer.from('{"field":1}\n'));
});
