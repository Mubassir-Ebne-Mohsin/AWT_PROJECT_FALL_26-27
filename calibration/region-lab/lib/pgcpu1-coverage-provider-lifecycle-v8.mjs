import {collectHeldDescendantLedgerV1,inspectHeldDescendantLedgerV1} from './pgcpu1-held-descendant-ledger-v1.mjs';
/** Versioned private provider lifecycle v7: retains the declared pgctl-stop launch in leases,
 * joins its TDH start/exit/module events without hiding them, collects its raw Job evidence
 * BEFORE bootstrap-evidence and BEFORE handle release, and verifies every lease Job at seal. */
import {encodeAcquisitionDto as enc,decodeAcquisitionDto as dec,acquisitionHash as sha,fields,demand,inspectAcquisitionPlan,pathKey} from './pgcpu1-acquisition-plan-v1.mjs';
import {inspectCoveragePolicyV2} from './pgcpu1-coverage-policy-v2.mjs';
import {inspectNormalStopContractV1} from './pgcpu1-normal-stop-profile-v1.mjs';
import {acquisitionPipeBindingV8} from './pgcpu1-acquisition-private-pipe-v8.mjs';
import {createAcquisitionHostProviderV8} from './pgcpu1-acquisition-host-provider-v8.mjs';
import {createAcquisitionProcessDecoder} from './pgcpu1-acquisition-process-decoder-v1.mjs';
import {createCoverageCaptureV4,coverageAccountingV4} from './pgcpu1-coverage-capture-v4.mjs';
import {compileTdhCatalogV2,decodeTdhPropertiesV2} from './pgcpu1-tdh-schema-v2.mjs';

export function createCoverageProviderLifecycleV8({pipe,plan,policy,normalStop,journal,catalogBytes,catalogSha256,clock}){
 const binding=acquisitionPipeBindingV8(pipe,plan,policy,normalStop),p=inspectAcquisitionPlan(plan),coverage=inspectCoveragePolicyV2(policy),ns=inspectNormalStopContractV1(normalStop,plan);
 demand(coverage.basePlan===plan,'LIFECYCLE_POLICY');
 const capture=createCoverageCaptureV4({policy,normalStop,journal,catalogBytes,catalogSha256}),catalog=compileTdhCatalogV2({policy,catalogBytes,catalogSha256}),decoder=createAcquisitionProcessDecoder(plan),provider=createAcquisitionHostProviderV8({pipe,plan,policy,normalStop,decoder,clock});
 const leases=[],decoded=[],projected=new Set(),faults=[],jobs=[];
 let heldLedger=null;
 let fenced=false,cutoff=null,workloadCutoff=null,closing=null,closed=null,bootstrap=null,fenceEvidence=null,seal=null,sequence=0;
 const record=e=>{faults.push(String(e.message??e));};
 const guard=(allowAfterWorkloadLock=false)=>{demand(!fenced&&!faults.length,'LIFECYCLE_FENCED');if(!allowAfterWorkloadLock)demand(workloadCutoff===null,'LIFECYCLE_WORKLOAD_LOCKED');};
 const resolveProfile=id=>id==='pgctl-stop'?ns.profile:p.profiles.find(x=>x.id===id);

 function replay(){
  for(let n=0;n<decoded.length;n++){
   const d=decoded[n];if(projected.has(n)||!['start','exit'].includes(d.kind))continue;
   const root=leases.find(x=>x.identity?.pid===d.pid&&x.identity.creationFileTime===d.creationFileTime);if(!root)continue;
   if(d.kind==='start'){
    const profile=resolveProfile(root.request.profile);
    demand(profile&&d.parentPid===p.broker.pid&&(!Object.hasOwn(d,'parentCreationFileTime')||d.parentCreationFileTime===p.broker.creationFileTime)&&pathKey(d.imagePath)===pathKey(profile.path),'LIFECYCLE_ROOT_TDH');
   }
   decoder.feed(enc({format:'pgcpu1-acquisition-process-event-v1',context:p.context,planSha256:p.planSha256,schemaSha256:p.schemaSha256,sequence:++sequence,kind:d.kind,identity:root.identity,parent:d.kind==='start'?p.broker:null,qpc:d.qpc,uncertaintyQpc:d.uncertaintyQpc,osThreadId:d.osThreadId,imagePath:d.kind==='start'?d.imagePath:null}));
   projected.add(n);
  }
 }
 const invoke=(op,deadlineMs)=>pipe.invoke(op,{deadlineQpc:pipe.toQpc(deadlineMs)},{deadlineMs});

 function verifyRawProof(input){
  const e=dec(input.limitBytes,262144);
  const cleanupJobs=Array.isArray(input.cleanupJobs)?input.cleanupJobs:[];
  const allExpectedJobs=[...e.jobs,...cleanupJobs];
  demand(closed?.transportClosed===true&&!faults.length&&bootstrap&&fenceEvidence,'LIFECYCLE_CLOSE_PROOF');
  demand(e.policySha256===coverage.policySha256&&e.outerInspectionComplete===bootstrap.outerInspectionComplete&&e.unknownOuterJobs===bootstrap.unknownOuterJobs&&e.bootstrap.commandsFencedQpc===bootstrap.commandsFencedQpc,'LIFECYCLE_BOOTSTRAP_JOIN');
  demand(bootstrap.commandsFencedQpc===fenceEvidence.commandsFencedQpc,'LIFECYCLE_FENCE_JOIN');
  demand(Buffer.isBuffer(input.admissionBytes)&&input.admissionBytes.equals(enc(bootstrap.admission)),'LIFECYCLE_ADMISSION_JOIN');
  const history=jobs.concat(bootstrap.job);
  demand(allExpectedJobs.length===history.length&&input.histories.length===history.length,'LIFECYCLE_JOB_COUNT');
  const seen=new Set();
  for(const raw of history){
   fields(raw,['format','policySha256','containerId','history','accounting','beforeCreationQpc','accountingQpc','limitEvidencePending','complete','nativePending']);
   demand(raw.format==='pgcpu1-job-evidence-native-v2'&&raw.policySha256===coverage.policySha256&&raw.limitEvidencePending===true&&raw.complete===false&&raw.nativePending===true&&!seen.has(raw.containerId),'LIFECYCLE_RAW_SCOPE');
   seen.add(raw.containerId);
   const js=allExpectedJobs.filter(x=>x.containerId===raw.containerId);demand(js.length===1,'LIFECYCLE_RAW_JOB');
   const j=js[0],a=raw.accounting;
   demand(j.totalProcesses===a.totalProcesses&&j.activeProcesses===a.activeProcesses&&j.totalTerminatedProcesses===a.totalTerminatedProcesses&&a.containerId===raw.containerId&&j.beforeCreationQpc===raw.beforeCreationQpc&&j.accountingQpc===raw.accountingQpc&&j.limitHistorySha256===sha(enc(raw.history))&&input.histories.some(b=>Buffer.isBuffer(b)&&b.equals(enc(raw.history))),'LIFECYCLE_RAW_ACCOUNTING');
  }
 }

 const runOp=(fn,allowAfterWorkloadLock=false)=>async args=>{guard(allowAfterWorkloadLock);try{return await fn(args);}catch(e){record(e);throw e;}};
 return Object.freeze({
  engineeringOnly:binding.testOnly,
  physicalQualified:false,
  clockSample(){return provider.clockSample();},
  beginCreate(request){
   const isCleanupControl=request?.profile==='emergency-stop'||request?.profile==='pgctl-stop';
   guard(isCleanupControl);
   const lease=provider.beginCreate(request),slot={request:structuredClone(request),lease,identity:null};
   leases.push(slot);
   const wrap=fn=>async args=>{guard(isCleanupControl);try{return await fn(args);}catch(e){record(e);throw e;}};
   return Object.freeze({
    created:wrap(async args=>{const r=await lease.created(args);slot.identity=structuredClone(r.identity);replay();return r;}),
    readHeldIdentity:wrap(args=>lease.readHeldIdentity(args)),
    resume:wrap(args=>lease.resume(args)),
    exit:wrap(args=>lease.exit(args)),
    accounting(){throw Error('PGCPU1_LIFECYCLE_FINAL_ACCOUNTING_ONLY');},
    close(){throw Error('PGCPU1_LIFECYCLE_OWNS_RELEASE');}
   });
  },
  prepareOwnedDirectory:runOp(args=>provider.prepareOwnedDirectory(args),false),
  inspectOwnedPostgres:runOp(args=>provider.inspectOwnedPostgres(args),false),
  readHeldPowerOutput:runOp(args=>provider.readHeldPowerOutput(args),false),
  verifyHelperJob:runOp(args=>provider.verifyHelperJob(args),false),
  lockWorkloadCutoff:runOp(async args=>{
   if(workloadCutoff!==null)demand(workloadCutoff===args.cutoffParentMs,'LIFECYCLE_CUTOFF_RESET');
   workloadCutoff=args.cutoffParentMs;
   return provider.lockWorkloadCutoff(args);
  },true),
  fenceNormalControl:runOp(args=>provider.fenceNormalControl(args),true),
  stopOwnedPostgres:runOp(args=>provider.stopOwnedPostgres(args),true),
  feedTdhFrame(bytes){
   try{
    demand(!seal,'LIFECYCLE_SEALED');capture.feed(bytes);
    const f=dec(bytes),unhex=x=>Buffer.concat(x.map(v=>Buffer.from(v,'hex')));
    const d=decodeTdhPropertiesV2({policy,catalog,header:f.header,metadataBytes:unhex(f.metadataHex),propertyBytes:Object.fromEntries(Object.entries(f.propertiesHex).map(([k,v])=>[k,unhex(v)]))});
    decoded.push(d);replay();
   }catch(e){record(e);throw e;}
  },
  finalize({cutoffMs}){
   if(closing){demand(cutoffMs===cutoff,'LIFECYCLE_CUTOFF_RESET');return closing;}
   demand(Number.isFinite(cutoffMs)&&cutoffMs>clock.now()&&cutoffMs-clock.now()<=5000,'LIFECYCLE_CUTOFF');
   if(workloadCutoff!==null)demand(cutoffMs===workloadCutoff,'LIFECYCLE_CUTOFF_MISMATCH');
   cutoff=cutoffMs;fenced=true;
   closing=Promise.resolve().then(async()=>{
    try{fenceEvidence=structuredClone(await invoke('fence',cutoff));fields(fenceEvidence,['commandsFencedQpc']);}catch(e){record(e);}
    for(const x of leases){
     try{await x.lease.terminateJob({cutoffMs:cutoff});}catch(e){record(e);}
     try{const raw=structuredClone(await x.lease.rawJobEvidence({cutoffMs:cutoff}));demand(raw.containerId===x.identity?.containerId,'LIFECYCLE_LEASE_JOB');jobs.push(raw);}catch(e){record(e);}
    }
    try{heldLedger=await collectHeldDescendantLedgerV1({pipe,plan,policy,leases:leases.map(x=>({launchKey:x.request.launchKey,profile:x.request.profile,identity:x.identity})),clock,cutoffParentMs:cutoff});}catch(e){record(e);}
    try{bootstrap=structuredClone(await invoke('bootstrap-evidence',cutoff));fields(bootstrap,['admission','job','commandsFencedQpc','outerInspectionComplete','unknownOuterJobs']);}catch(e){record(e);}
    for(const x of leases){try{const r=await x.lease.close({cutoffMs:cutoff});demand(r?.handlesClosed===true,'LIFECYCLE_RELEASE');}catch(e){record(e);}}
    try{closed=await pipe.close({deadlineMs:cutoff});if(!closed.transportClosed)record(Error('PGCPU1_LIFECYCLE_PIPE_CLOSE'));}catch(e){record(e);}
    return {transportClosed:closed?.transportClosed===true,faults:[...faults],complete:false,nativePending:true,physicalQualified:false};
   });
   return closing;
  },
  sealEvidence(input){try{demand(closing&&closed&&!seal,'LIFECYCLE_FINALIZE_FIRST');verifyRawProof(input);seal=capture.seal(input);return seal;}catch(e){record(e);throw e;}},
  heldDescendants(){demand(heldLedger&&closed?.transportClosed&&!faults.length,'HELD_LEDGER_UNAVAILABLE');return heldLedger;},
  accounting(containerId){demand(seal&&!faults.length,'LIFECYCLE_UNSEALED');return coverageAccountingV4({capture,policy,containerId});},
  snapshot(){return {fenced,cutoff,workloadCutoff,finalized:!!closed,sealed:!!seal,faults:[...faults],leases:leases.map(x=>({launchKey:x.request.launchKey,profile:x.request.profile,identity:structuredClone(x.identity)})),provider:provider.snapshot(),heldDescendants:heldLedger?inspectHeldDescendantLedgerV1(heldLedger,{plan,policy,cutoffParentMs:cutoff}):null,rawJobs:structuredClone(jobs),fenceEvidence:structuredClone(fenceEvidence),bootstrap:structuredClone(bootstrap),capture:capture.snapshot(),decoder:decoder.snapshot(),complete:false,nativePending:true,physicalQualified:false};},
  raw(){return {frames:capture.raw(),seal:capture.sealEvidence(),pipe:pipe.transcript()};}
 });
}
