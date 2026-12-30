import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const load=(env,name)=>import(process.env[env]??new URL('../../lib/'+name,import.meta.url));
const cellMod=await load('PGCPU1_DESC_CELL_URL','pgcpu1-typed-campaign-cell-v6.mjs');
const entryMod=await load('PGCPU1_DESC_ENTRY_URL','pgcpu1-typed-parent-entry-v5.mjs');
const resultMod=await load('PGCPU1_DESC_RESULT_URL','pgcpu1-typed-campaign-result-v5.mjs');
const dag=await load('PGCPU1_DESC_DAG_URL','pgcpu1-evidence-dag-v1.mjs');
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
 if(fault==='missing')replace("const slot=leases.get(v.launchKey),all=heldRows.filter(r=>r.identity.containerId===slot.identity.containerId)","const slot=leases.get(v.launchKey),all=heldRows.filter(r=>r.identity.containerId===slot.identity.containerId&&r.identity.pid!==6200)");
 if(fault==='unheld')replace('openedAlive:true,heldProcess:true','openedAlive:false,heldProcess:true');
 if(fault==='membership')replace('jobMember:true,exited:true','jobMember:false,exited:true');
 if(fault==='late-check')replace('checkedQpc:qpcNow()', 'checkedQpc:v.deadlineQpc');
 if(fault==='parent')replace("parentPid:postmasterIdentity.pid,imagePath:'C:/tools/postgres.exe'","parentPid:99999,imagePath:'C:/tools/postgres.exe'");
 if(fault==='command')replace("commands:['postgres --boot']","commands:['postgres --wrong-command']");
 if(fault==='history')replace('after:{qpc:afterQpc,flags:8200,activeProcessLimit:1024}',"after:{qpc:afterQpc,flags:8200,activeProcessLimit:2048}");
 if(fault&&fault!=='wide')assert.notEqual(s,before,'injection must change source');
 s=s.replace(/(['"])(\.\.?\/[^'"\r\n]+)\1/g,(_,q,p)=>q+new URL(p,fixtureUrl).href+q).replaceAll('pgcpu1-acquisition-private-pipe-v7','pgcpu1-acquisition-private-pipe-v8').replaceAll('PipeForTestV7','PipeForTestV8').replaceAll('pgcpu1-typed-campaign-session-v4','pgcpu1-typed-campaign-session-v6').replaceAll('SessionForTestV4','SessionForTestV6').replaceAll('pgcpu1-typed-parent-entry-v3','pgcpu1-typed-parent-entry-v5').replaceAll('AcquisitionForTestV3','AcquisitionForTestV5').replaceAll('AcquisitionV3','AcquisitionV5').replaceAll('WorkloadForTestV3','WorkloadForTestV5').replaceAll('WorkloadV3','WorkloadV5').replace('clock.advance(2);await obs.armBroker','clock.advance(7);await obs.armBroker');
 for(const [name,env] of [['pgcpu1-typed-campaign-session-v6.mjs','PGCPU1_DESC_SESSION_URL'],['pgcpu1-typed-parent-entry-v5.mjs','PGCPU1_DESC_ENTRY_URL'],['pgcpu1-acquisition-private-pipe-v8.mjs','PGCPU1_DESC_PIPE_URL']])if(process.env[env])s=s.replaceAll(new URL('../../lib/'+name,import.meta.url).href,process.env[env]);
 s+='\n// case '+(++serial);return (await import('data:text/javascript;base64,'+Buffer.from(s).toString('base64'))).createTypedHostV3Fixture();
}
async function replay(fault){
 const f=await fixture(fault),plan=Array.from({length:20},(_,i)=>({id:'r-'+(i+1),scheduledMs:i<4?2000+i*1500:15000+(i-4)*3000,cohort:i<4?'warmup':'measured'}));
 const cell=cellMod.createTypedCampaignCellV6({session:f.session,clock:f.clock,binding:f.sourceBinding,hardStopMs:150000,createWorkload:({runtime,runtimeHooks,clock})=>entryMod.createTypedPgCpu1WorkloadForTestV5({kind:'offline-test',binding:f.binding,runtime,runtimeHooks,clock,configuration:f.workloadConfig})});
 await cell.cluster.prepare({deadlineParentMs:f.clock.now()+15000});
 const coordinator=new PgCpu1ObservedQualificationCoordinatorV3({mode:'source-engineering',context:f.context,plan,binding:f.sourceBinding,dependencies:cell.createLaunch(),now:f.clock.now,setTimer:f.clock.setTimer,clearTimer:f.clock.clearTimer});
 let done=false,artifact,error;const p=coordinator.run().then(x=>{artifact=x;done=true;},e=>{error=e;done=true;});await f.clock.runUntil(120000,250,()=>done);await p;assert.equal(error,undefined);
 const runtime=cell.capture(),input={runtime,permit:{testOnly:true,cellId:'cell-1',context:f.context},artifact,cleanup:{complete:true,cutoffParentMs:artifact.cleanup.cutoffParentMs}};
 return {f,runtime,input,artifact,plan};
}

test('full held preparation and PostgreSQL backend tree seals, passes runtime/cell validation and deduplicates exact source recipes',async()=>{
 const r=await replay();assert.equal(r.runtime.metadataConsistent,true,JSON.stringify({faults:r.f.session.snapshot().faults,pipe:r.f.pipe.snapshot(),lifecycle:r.f.session.snapshot().bridge.lifecycle.faults,bridge:r.f.session.snapshot().bridge.faults}));
 assert.doesNotThrow(()=>resultMod.verifyTypedCampaignRuntimeV5(r.input));
 const p=dag.decodeEvidenceDagV1(r.runtime.evidenceBytes),runtime=JSON.parse(dag.verifyEvidenceJsonRecipeV1(p.sourceRuntime)),acquisition=JSON.parse(dag.verifyEvidenceJsonRecipeV1(p.sourceAcquisition));
 assert.ok(runtime.images.some(x=>x.identity.pid===6100&&x.identity.role==='native-control'));
 assert.ok(runtime.images.some(x=>x.identity.pid===6200&&x.identity.role==='postgres-descendant'));
 assert.equal(acquisition.sources.heldDescendants.rows.length,3);
 assert.ok(r.runtime.evidenceBytes.length<8976613,'more complete tree should use less storage than prior 1-DLL sidecar');
 assert.equal(verifyPgCpu1SavedCellV2(r.artifact,{format:'pgcpu1-windowed-cell-registration-v1',context:r.f.context,manifestSha256:r.f.sourceBinding.manifestSha256,cellId:'cell-1',seed:1,rps:20,plan:r.plan}).valid,true);
 assert.equal(resultMod.verifyTypedCampaignRuntimeV5(r.input).stage8Complete,false);
 console.log('DESCENDANT_SIDECAR_BYTES='+r.runtime.evidenceBytes.length);
});
for(const fault of ['missing','unheld','membership','late-check','parent','command','history'])test('refuses '+fault+' descendant proof, retains evidence and releases owned handles',async()=>{
 const r=await replay(fault);assert.equal(r.runtime.savedEvidenceConsistent,false);
 assert.throws(()=>resultMod.verifyTypedCampaignRuntimeV5(r.input));
 assert.equal([...r.f.leases.values()].every(x=>x.disposed),true);
 const p=dag.decodeEvidenceDagV1(r.runtime.evidenceBytes);assert.equal(p.acquisitionSealConsistent,false);assert.ok(p.sourceAcquisition);
});

test('deduplicated recipes retain exact bytes and reject corruption and expansion bombs',()=>{
 const b=Buffer.from(JSON.stringify({data:{type:'Buffer',data:Array(4000).fill(91)},context:'example'})+'\n'),recipe=dag.evidenceJsonRecipeV1(b),value={a:recipe,b:recipe,c:recipe};
 const encoded=dag.encodeEvidenceDagV1(value),decoded=dag.decodeEvidenceDagV1(encoded);assert.ok(encoded.length<b.length*3);assert.deepEqual(dag.verifyEvidenceJsonRecipeV1(decoded.a),b);
 assert.throws(()=>dag.verifyEvidenceJsonRecipeV1({...recipe,sha256:'0'.repeat(64)}));
 const header=JSON.parse(encoded);header.plainSha256='0'.repeat(64);assert.throws(()=>dag.decodeEvidenceDagV1(Buffer.from(JSON.stringify(header)+'\n')));
 const bad=Buffer.from(encoded);bad[bad.length-10]^=1;assert.throws(()=>dag.decodeEvidenceDagV1(bad));
 let bomb='x'.repeat(2048);for(let i=0;i<20;i++)bomb=[bomb,bomb];assert.throws(()=>dag.encodeEvidenceDagV1(bomb));
});

test('new native capture source prearms empty Jobs, retains handles, refuses missing totals and avoids PID-only identity',()=>{
 const native=n=>readFileSync(process.env['PGCPU1_DESC_NATIVE_'+n]??new URL('../../native/'+n,import.meta.url),'utf8');
 const capture=native('pgcpu1-held-descendant-capture-v1.cs'),kernel=native('pgcpu1-acquisition-kernel-v7.cs'),host=native('pgcpu1-acquisition-private-host-v7.cs');
 for(const marker of ['ARM_EMPTY_JOB','ASSOCIATE_BEFORE_CREATE','OpenProcess','GetProcessTimes','IsProcessInJob','GetProcessId','EXITED_BEFORE_HOLD','FILE_REPARSE_OR_ID','MISSING_OR_INVALID_CAPTURE','ROOT_EPOCH'])assert.ok(capture.includes(marker));
 assert.ok(kernel.indexOf('new HeldDescendantCaptureV1')>=0&&kernel.indexOf('new HeldDescendantCaptureV1')<kernel.indexOf('LaunchNative.CreateProcessW'));
 assert.ok(capture.includes('Need(r.OpenedAlive,"EXITED_BEFORE_HOLD");'));
 assert.ok(capture.includes('rows.Count==expectedTotal'));
 assert.ok(kernel.includes('closed = false; return;')); 
 assert.ok(host.includes('held.SealDescendants(deadline)'));
 assert.ok(capture.includes('pump.Join(left)'));assert.ok(kernel.includes('UNARMED_JOB_DESCENDANT'));
});

test('paginated held backend tree plus nine DLLs per root preserves all evidence under 16 MiB',async()=>{
 const r=await replay('wide');assert.equal(r.runtime.metadataConsistent,true,JSON.stringify(r.f.session.snapshot().faults));
 assert.doesNotThrow(()=>resultMod.verifyTypedCampaignRuntimeV5(r.input));
 const p=dag.decodeEvidenceDagV1(r.runtime.evidenceBytes),a=JSON.parse(dag.verifyEvidenceJsonRecipeV1(p.sourceAcquisition));
 assert.equal(a.sources.heldDescendants.rows.length,11);
 const pages=r.f.pipeRequests.filter(x=>x.op==='descendant-page'&&x.payload.offset===8);assert.equal(pages.length,1);
 assert.ok(r.runtime.evidenceBytes.length<16777216);console.log('WIDE_DESCENDANT_SIDECAR_BYTES='+r.runtime.evidenceBytes.length);
});

test('private combined result still requires complete cleanup and exact context after deduplication',async()=>{
 const r=await replay();assert.doesNotThrow(()=>resultMod.verifyTypedCampaignRuntimeV5(r.input));
 assert.throws(()=>resultMod.verifyTypedCampaignRuntimeV5({...r.input,cleanup:{...r.input.cleanup,complete:false}}),/CLEANUP_REQUIRED/);
 assert.throws(()=>resultMod.verifyTypedCampaignRuntimeV5({...r.input,permit:{...r.input.permit,cellId:'wrong'}}),/CONTEXT/);
});

test('actual V7 campaign rejects invalid held evidence, saves readable deduplicated sidecar and refuses retry',async()=>{
 const r=await replay('unheld');
 const {campaignFixture}=await import('../pgcpu1-live-campaign-fixture-v1.mjs');
 const {runPgCpu1ObservedCampaignV7}=await import('../../lib/pgcpu1-observed-campaign-v7.mjs');
 const cf=await campaignFixture({runner:runPgCpu1ObservedCampaignV7,prepareReject:true}),base=cf.options.createCell;
 cf.options.createCell=o=>({...base(o),runtimeHooks:{close:async()=>({closed:true})},capture:()=>r.runtime});
 const out=await cf.run();assert.equal(out.stopped,true);assert.equal(out.stage8Complete,false);assert.equal(out.cells.length,1);
 assert.ok(out.cells[0].issues.some(x=>/PGCPU1_TYPED_RESULT_V5_BYTES/.test(x)),JSON.stringify(out.cells[0].issues));
 const saved=[...cf.store.files].filter(([p])=>p.startsWith('runtime/'));assert.equal(saved.length,1);assert.equal(dag.decodeEvidenceDagV1(saved[0][1]).acquisitionSealConsistent,false);
 await assert.rejects(()=>runPgCpu1ObservedCampaignV7(cf.options),/ONCE/);
});
