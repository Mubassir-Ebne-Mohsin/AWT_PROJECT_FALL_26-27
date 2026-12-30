import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {captureTypedCampaignRuntimeV4,verifyTypedCampaignRuntimeV4}=await import(process.env.PGCPU1_R3_RESULT_URL??new URL('../../lib/pgcpu1-typed-campaign-result-v4.mjs',import.meta.url));
const {createTypedCampaignCellV5}=await import(process.env.PGCPU1_R3_CELL_URL??new URL('../../lib/pgcpu1-typed-campaign-cell-v5.mjs',import.meta.url));
const {createTypedPgCpu1WorkloadForTestV4}=await import(process.env.PGCPU1_R3_ENTRY_URL??new URL('../../lib/pgcpu1-typed-parent-entry-v4.mjs',import.meta.url));
import {PgCpu1ObservedQualificationCoordinatorV3} from '../../lib/pgcpu1-observed-coordinator-v3.mjs';
import {verifyPgCpu1SavedCellV2} from '../../lib/pgcpu1-saved-cell-verifier-v2.mjs';

// Reuse the exact frozen fixture via in-memory import rewriting; no frozen test edit or real Worker.
const fixtureUrl=new URL('../pgcpu1-typed-host-v3/fixture.mjs',import.meta.url);
let serial=0;
async function fixture(fault=null){
 let source=readFileSync(fixtureUrl,'utf8').replace(/(['"])(\.\.?\/[^'"\r\n]+)\1/g,(_,quote,p)=>quote+new URL(p,fixtureUrl).href+quote);
 source=source.replaceAll('pgcpu1-typed-campaign-session-v4','pgcpu1-typed-campaign-session-v5').replaceAll('SessionForTestV4','SessionForTestV5').replaceAll('pgcpu1-typed-parent-entry-v3','pgcpu1-typed-parent-entry-v4').replaceAll('AcquisitionForTestV3','AcquisitionForTestV4').replaceAll('AcquisitionV3','AcquisitionV4').replaceAll('WorkloadForTestV3','WorkloadForTestV4').replaceAll('WorkloadV3','WorkloadV4');
 const beforeFault=source;
 if(fault==='count')source=source.replace("slot.profile==='pgctl-start'?2:1","slot.profile==='pgctl-start'?2:slot.profile==='pgctl-stop'?2:1");
 if(fault==='cap')source=source.replace('after:{qpc:afterQpc,flags:8200,activeProcessLimit:1024}',"after:{qpc:afterQpc,flags:8200,activeProcessLimit:slot.profile==='pgctl-stop'?2048:1024}");
 if(fault==='missing-job')source=source.replace(/format:'pgcpu1-job-evidence-native-v2',\s*policySha256:binding.policy.policySha256,\s*containerId:slot.identity.containerId,/, "format:'pgcpu1-job-evidence-native-v2',policySha256:'0'.repeat(64),containerId:slot.identity.containerId,");
 if(fault==='loss')source=source.replace('sourceComplete:true,sourceInvalid:false','sourceComplete:false,sourceInvalid:true');
 if(fault==='unknown-child')source=source.replace("if(slot.profile==='pgctl-start'){\n     clock.advance(2);", "if(slot.profile==='pgctl-start'){\n     pushFrame('start',99999,'130000000000099999',{parentPid:slot.identity.pid,parentBirth:slot.identity.creationFileTime,imagePath:'C:/tools/postgres.exe',commandLine:'postgres'});\n     clock.advance(2);");
 if(fault)assert.notEqual(source,beforeFault,'fault injection must change source: '+fault);
 for(const [needle,override] of [['pgcpu1-typed-campaign-session-v5.mjs',process.env.PGCPU1_R3_SESSION_URL],['pgcpu1-typed-parent-entry-v4.mjs',process.env.PGCPU1_R3_ENTRY_URL]])if(override)source=source.replaceAll(new URL('../../lib/'+needle,import.meta.url).href,override);

 source=source.replace('clock.advance(2);await obs.armBroker','clock.advance(7);await obs.armBroker');
 source+='\n// unique offline fixture '+(++serial)+'\n';
 const module=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 return module.createTypedHostV3Fixture();
}

async function replay(fault=null){
 const f=await fixture(fault);

 const plan=Array.from({length:20},(_,i)=>({id:`r-${i+1}`,scheduledMs:i<4?2000+i*1500:15000+(i-4)*3000,cohort:i<4?'warmup':'measured'}));
 const cell=createTypedCampaignCellV5({session:f.session,clock:f.clock,binding:f.sourceBinding,hardStopMs:150000,createWorkload:({runtime,runtimeHooks,clock})=>createTypedPgCpu1WorkloadForTestV4({kind:'offline-test',binding:f.binding,runtime,runtimeHooks,clock,configuration:f.workloadConfig})});
 await cell.cluster.prepare({deadlineParentMs:f.clock.now()+15000});
 const coordinator=new PgCpu1ObservedQualificationCoordinatorV3({mode:'source-engineering',context:f.context,plan,binding:f.sourceBinding,dependencies:cell.createLaunch(),now:f.clock.now,setTimer:f.clock.setTimer,clearTimer:f.clock.clearTimer});
 let done=false,artifact,error;
 const running=coordinator.run().then(v=>{artifact=v;done=true;},e=>{error=e;done=true;});
 await f.clock.runUntil(120000,250,()=>done);await running;
 assert.equal(error,undefined);
 const runtime=cell.capture();
 const input={runtime,permit:{testOnly:true,cellId:'cell-1',context:f.context},artifact,cleanup:{complete:true,cutoffParentMs:artifact.cleanup.cutoffParentMs}};
 return {f,cell,artifact,runtime,input,plan};
}

test('mandatory acquisition seal is joined to the actual full coordinator/cell result and exact source bytes',async()=>{
 const r=await replay();
 assert.equal(r.f.session.snapshot().acquisitionSealConsistent,true,JSON.stringify(r.f.session.snapshot().faults));
 assert.equal(r.f.session.snapshot().bridge.lifecycle.sealed,true);
 assert.doesNotThrow(()=>verifyTypedCampaignRuntimeV4(r.input));
 assert.equal(verifyTypedCampaignRuntimeV4(r.input).savedEvidenceConsistent,true);
 const p=JSON.parse(r.runtime.evidenceBytes),a=JSON.parse(Buffer.from(p.sourceAcquisitionBytes.join(''),'base64'));
 assert.equal(a.cutoffParentMs,r.artifact.cleanup.cutoffParentMs);
 assert.equal(a.seal.cleanupRoots,1);assert.equal(a.metadataConsistent,true);
 assert.ok(a.sources.rawJobs.length>0);assert.ok(a.boundSealInput.admissionTraceBytes.sha256);
 const reg={format:'pgcpu1-windowed-cell-registration-v1',context:r.f.context,manifestSha256:r.f.sourceBinding.manifestSha256,cellId:'cell-1',seed:1,rps:20,plan:r.plan};
 assert.equal(verifyPgCpu1SavedCellV2(r.artifact,reg).valid,true);
 assert.equal(verifyTypedCampaignRuntimeV4(r.input).stage8Complete,false);
});

for(const [fault,reason] of [['count',/CAPTURE_CLEANUP_JOB/],['cap',/CAPTURE_HISTORY_LIMIT/]])test(`R3 ${fault}: contradictory retained native Job evidence rejects actual result after cleanup`,async()=>{
 const r=await replay(fault),s=r.f.session.snapshot();
 assert.equal(s.acquisitionSealConsistent,false);
 assert.equal(r.runtime.savedEvidenceConsistent,false);
 assert.throws(()=>verifyTypedCampaignRuntimeV4(r.input),/BYTES/);
 assert.ok(s.faults.some(x=>reason.test(x)),JSON.stringify(s.faults));
 assert.equal([...r.f.leases.values()].every(x=>x.disposed),true,'invalid proof must not prevent native-handle cleanup');
 assert.ok(s.bridge.lifecycle.rawJobs.length>0,'contradictory raw evidence remains available');
 const payload=JSON.parse(r.runtime.evidenceBytes),retained=JSON.parse(Buffer.from(payload.sourceAcquisitionBytes.join(''),'base64'));
 assert.equal(retained.metadataConsistent,false);assert.ok(retained.sources.lifecycle&&Array.isArray(retained.sources.lifecycle.rawJobs)&&retained.sources.lifecycle.rawJobs.length>0);

});

test('missing/cross-cell/changed/copy-only acquisition results are not accepted',async()=>{
 const r=await replay();
 assert.throws(()=>verifyTypedCampaignRuntimeV4({...r.input,runtime:{...r.runtime}}),/PRIVATE_RESULT/);
 assert.throws(()=>verifyTypedCampaignRuntimeV4({...r.input,permit:{...r.input.permit,cellId:'other'}}),/CONTEXT/);
 assert.throws(()=>verifyTypedCampaignRuntimeV4({...r.input,cleanup:{complete:true,cutoffParentMs:r.input.cleanup.cutoffParentMs+1}}),/WINDOW/);
 const before=Buffer.from(r.runtime.evidenceBytes);r.runtime.evidenceBytes[10]^=1;
 assert.throws(()=>verifyTypedCampaignRuntimeV4(r.input),/BYTES/);r.runtime.evidenceBytes=before;
 const legacy=await import('../../lib/pgcpu1-typed-campaign-result-v3.mjs');
 assert.throws(()=>legacy.captureTypedCampaignRuntimeV3(r.f.session),/PRIVATE_SESSION/);
 assert.throws(()=>r.f.session.sealBridgeEvidence({metadataConsistent:true}),/AUTOMATIC_SEAL_ONLY/);
});

for(const fault of ['missing-job','loss','unknown-child'])test('missing/lost/unjoined acquisition evidence '+fault+' remains invalid and retains failed bytes',async()=>{
 const r=await replay(fault);
 assert.equal(r.runtime.savedEvidenceConsistent,false);
 assert.throws(()=>verifyTypedCampaignRuntimeV4(r.input));
 const p=JSON.parse(r.runtime.evidenceBytes);
 assert.equal(p.acquisitionSealConsistent,false);
 assert.ok(p.sourceAcquisitionBytes.length>0);
 assert.equal([...r.f.leases.values()].every(x=>x.disposed),true);
});

test('complete cleanup is mandatory; repeated close cannot reset the original cutoff',async()=>{
 const r=await replay();
 assert.throws(()=>verifyTypedCampaignRuntimeV4({...r.input,cleanup:{...r.input.cleanup,complete:false}}),/CLEANUP_REQUIRED/);
 assert.equal(r.f.session.typedWorkloadDescriptor().sourceBinding,r.f.sourceBinding);
 assert.throws(()=>r.f.session.close({deadlineParentMs:r.input.cleanup.cutoffParentMs+1}),/CUTOFF_RESET/);
 const c=await r.f.session.close({deadlineParentMs:r.input.cleanup.cutoffParentMs});
 assert.equal(c.metadataConsistent,true);
});

test('actual campaign invokes the required verifier, retains failed sidecar and stops without retry',async()=>{
 const {campaignFixture}=await import('../pgcpu1-live-campaign-fixture-v1.mjs');
 const {runPgCpu1ObservedCampaignV6}=await import(process.env.PGCPU1_R3_CAMPAIGN_URL??new URL('../../lib/pgcpu1-observed-campaign-v6.mjs',import.meta.url));
 for(const fault of ['count','cap']){
  const r=await replay(fault),cf=await campaignFixture({runner:runPgCpu1ObservedCampaignV6,prepareReject:true}),base=cf.options.createCell;
  cf.options.createCell=o=>({...base(o),runtimeHooks:{close:async()=>({closed:true})},capture:()=>r.runtime});
  const out=await cf.run();
  assert.equal(out.stopped,true);assert.equal(out.stage8Complete,false);
  assert.ok(out.cells[0].issues.some(x=>/PGCPU1_TYPED_RESULT_V4_BYTES/.test(x)),JSON.stringify(out.cells[0].issues));
  assert.equal(out.cells.length,1);
  assert.equal([...cf.store.files].filter(([p])=>p.startsWith('runtime/')).length,1);
  await assert.rejects(()=>runPgCpu1ObservedCampaignV6(cf.options),/ONCE/);
 }
});
