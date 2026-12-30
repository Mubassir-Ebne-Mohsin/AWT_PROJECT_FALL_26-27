/** Concrete parent orchestration v4: launches the prospectively declared pgctl-stop helper
 * through the full ordered acquisition handshake (arm -> create -> identity -> registerNative ->
 * bind -> image-start -> resume -> exit -> image-end -> stop-postgres -> retained Job evidence)
 * and enforces identity-bound observed transport v2 cleanup proof alongside F1/F3/F5 guarantees. */
import {compilePgCpu1AcquisitionPlan,inspectAcquisitionPlan,encodeAcquisitionDto as enc,decodeAcquisitionDto as dec,acquisitionHash as sha,fields,validateContext,validateIdentity,sameContext,qpc,isHash,isPath,pathKey} from './pgcpu1-acquisition-plan-v1.mjs';
import {compileCoveragePolicyV2,COVERAGE_V2_SHA256} from './pgcpu1-coverage-policy-v2.mjs';
import {compileNormalStopContractV1,inspectNormalStopContractV1,validateNormalStopJournalV1} from './pgcpu1-normal-stop-profile-v1.mjs';
import {createAcquisitionJournal,assertAcquisitionJournalPlan} from './pgcpu1-acquisition-journal-v1.mjs';
import {validateAcquisitionEmergencyProof,assertAcquisitionEmergencyProof} from './pgcpu1-emergency-proof-v2.mjs';
import {assertPgCpu1CellPermit,verifyPgCpu1CellSource,pgCpu1CellInput} from './pgcpu1-execution-authority-v1.mjs';
import {readPgCpu1PinnedRuntimeFile} from './pgcpu1-runtime-capture-v1.mjs';
import {assertTypedCampaignSessionV7} from './pgcpu1-typed-campaign-session-v7.mjs';
import {assertPgCpu1ParentClock} from './pgcpu1-parent-clock-v1.mjs';
import {attachPgCpu1PowerService} from './pgcpu1-power-port-v1.mjs';
import {isPgCpu1SourceClosure} from './pgcpu1-source-closure-v1.mjs';
import {TYPED_OWNERSHIP_PROTOCOL} from './pgcpu1-typed-ownership-v2.mjs';

const check=(v,c)=>{if(!v)throw Error('PGCPU1_TYPED_PARENT_V6_'+c);};
const bindings=new WeakMap(),permits=new WeakMap();
const same=(a,b)=>{try{return enc(a).equals(enc(b));}catch{return false;}};
const nativeInput=(permit,role)=>{const pin=pgCpu1CellInput(permit,role);return readPgCpu1PinnedRuntimeFile({...pin,path:pin.absolutePath});};
const fixedDatabase=Object.freeze({host:'127.0.0.1',port:55470,user:'sf_pgcpu1',database:'sf_pgcpu1'});
const HELD_EXEC_BASELINE='held-executable-plus-prearmed-lifetime-trace';
const methods=Object.freeze([
 'beginCreate','acquisitionArm','acquisitionBind','acquisitionClockSample',
 'registerNative','checkpointNative','startWorker','prepareOwnedDirectory',
 'inspectOwnedPostgres','readHeldPowerOutput','verifyHelperJob','lockWorkloadCutoff',
 'stopOwnedPostgres','verifyWorkloadScope','verifyWorkloadBinding','fenceNormalControl'
]);

export const TYPED_PARENT_HOST_REQUIREMENTS_V5=Object.freeze({
 format:'pgcpu1-typed-parent-host-v1',
 methods,
 coordinatorOwnership:TYPED_OWNERSHIP_PROTOCOL,
 sourceOnly:true,
 complete:false,
 physicalQualified:false
});

function bind({startup,profiles,normalStop,context,configurationBytes,proposalBytes,revisionBytes,testOnly}){
 validateContext(context);validateIdentity(startup?.broker);check(startup.complete===false&&startup.nativePending===true,'STARTUP');
 const config=dec(configurationBytes,262144);fields(config,['format','packageSha256','schemaSha256','ownedRoot','postgresImage','cluster','coverage']);
 check(config.format==='pgcpu1-typed-parent-configuration-v1','CONFIGURATION');
 check(Array.isArray(profiles)&&profiles.length===6&&new Set(profiles.map(p=>p.id)).size===6,'PROFILES');
 const pins=profiles.map(p=>{
  fields(p,['id','image','commandLine','commandSha256','environmentBlock','environmentSha256','directory','imageSha256','imageFileId','imageBytes','dependenciesSha256']);
  check(isPath(p.image)&&isPath(p.directory)&&typeof p.commandLine==='string'&&p.commandLine.startsWith('"'+p.image+'"')&&!p.commandLine.includes('\0')&&sha(Buffer.from(p.commandLine))===p.commandSha256,'COMMAND_PIN');
  check(typeof p.environmentBlock==='string'&&p.environmentBlock.endsWith('\0\0')&&sha(Buffer.from(p.environmentBlock,'utf16le'))===p.environmentSha256,'ENVIRONMENT_PIN');
  check(typeof p.imageBytes==='string'&&/^[1-9][0-9]*$/.test(p.imageBytes),'PROFILE_BYTES');
  return {id:p.id,path:p.image,sha256:p.imageSha256,bytes:Number(p.imageBytes),imageFileId:p.imageFileId,argumentsSha256:p.commandSha256,dependenciesSha256:p.dependenciesSha256,maxInstances:['power-helper','safety-control'].includes(p.id)?1024:1};
 });
 const plan=compilePgCpu1AcquisitionPlan({proposalBytes,planBytes:enc({format:'pgcpu1-acquisition-plan-v1',context,...Object.fromEntries(['packageSha256','schemaSha256','ownedRoot','postgresImage','cluster'].map(k=>[k,config[k]])),broker:startup.broker,profiles:pins})});
 fields(config.coverage,['trafficStartQpc','buildSha256','catalogSha256','preparationRules']);
 const policy=compileCoveragePolicyV2({revisionBytes,basePlan:plan,policyBytes:enc({format:'pgcpu1-preparation-policy-v2',basePlanSha256:plan.planSha256,revisionSha256:COVERAGE_V2_SHA256,...config.coverage})});
 const normalStopContract=compileNormalStopContractV1({plan,normalStop});
 const journal=createAcquisitionJournal(plan),binding=Object.freeze({plan,policy,normalStop:normalStopContract,journal});
 bindings.set(binding,{testOnly,context:structuredClone(context),config:dec(configurationBytes,262144),configurationSha256:sha(configurationBytes)});
 return binding;
}

export function bindTypedPgCpu1AcquisitionV6({startup,profiles,normalStop,context,executionPermit}){
 assertPgCpu1CellPermit(executionPermit,{action:'verify',native:true});verifyPgCpu1CellSource(executionPermit);
 check(!permits.has(executionPermit),'BIND_ONCE');
 check(['runId','generation','scopeToken'].every(k=>context?.[k]===executionPermit.context[k])&&context.cellId===executionPermit.cellId,'PERMIT_CONTEXT');
 const binding=bind({startup,profiles,normalStop,context,configurationBytes:nativeInput(executionPermit,'typed-parent-configuration'),proposalBytes:nativeInput(executionPermit,'acquisition-method'),revisionBytes:nativeInput(executionPermit,'coverage-revision'),testOnly:false});
 permits.set(executionPermit,binding);return binding;
}
export function bindTypedPgCpu1AcquisitionForTestV6(options){check(options.kind==='offline-test','TEST_ONLY');return bind({...options,testOnly:true});}

export function inspectTypedParentHostReadinessV5(runtime,binding,clock){
 const state=bindings.get(binding);check(state,'PRIVATE_BINDING');
 const p=inspectAcquisitionPlan(binding.plan),missing=methods.filter(k=>typeof runtime?.[k]!=='function');
 inspectNormalStopContractV1(binding.normalStop,binding.plan);
 let descriptor=null;
 try{descriptor=runtime?.typedWorkloadDescriptor?.();}catch{missing.push('descriptor-read');}
 if(!descriptor||descriptor.format!=='pgcpu1-typed-parent-host-v1'||descriptor.plan!==binding.plan||descriptor.policy!==binding.policy||descriptor.normalStop!==binding.normalStop||descriptor.journal!==binding.journal||descriptor.clock!==clock||!sameContext(descriptor.context,p.context)||!same(descriptor.broker,p.broker)||descriptor.parentOwnedBrokerCount!==1||descriptor.resourceWorkerBrokerCount!==0)missing.push('same-private-host-binding');
 if(descriptor?.coordinatorOwnership!==TYPED_OWNERSHIP_PROTOCOL)missing.push('typed-coordinator-ownership');
 return {sourceReady:missing.length===0,missing,complete:false,physicalQualified:false};
}

function workload({binding,runtime,runtimeHooks,clock,configuration,assertActive}){
 const state=bindings.get(binding);check(state,'PRIVATE_BINDING');
 const p=inspectAcquisitionPlan(binding.plan),ns=inspectNormalStopContractV1(binding.normalStop,binding.plan);
 assertAcquisitionJournalPlan(binding.journal,binding.plan);
 const readiness=inspectTypedParentHostReadinessV5(runtime,binding,clock);
 check(readiness.sourceReady,'HOST_CAPABILITIES:'+readiness.missing.join(','));
 check(['now','setTimer','clearTimer'].every(k=>typeof clock?.[k]==='function')&&runtimeHooks&&['beforeExposure','afterDrain','close'].every(k=>typeof runtimeHooks[k]==='function'),'CLOCK_HOOKS');
 check(configuration&&Number.isSafeInteger(configuration.ownerPid)&&configuration.ownerPid>0&&typeof configuration.launchToken==='string'&&/^[a-z0-9-]{16,80}$/.test(configuration.launchToken)&&Buffer.isBuffer(configuration.inventoryBytes)&&sha(configuration.inventoryBytes)===configuration.inventorySha256&&isPgCpu1SourceClosure(configuration.binding)&&configuration.binding.manifestSha256===configuration.manifestSha256&&isHash(configuration.helperSha256)&&Array.isArray(configuration.rootIds)&&configuration.rootIds.length>0&&configuration.rootIds.length<=50000&&new Set(configuration.rootIds).size===configuration.rootIds.length&&configuration.rootIds.every(x=>typeof x==='string'&&x.length>0&&x.length<=128),'WORKLOAD_CONFIGURATION');
 check(configuration.helperSha256===p.profiles.find(x=>x.id==='power-helper').sha256,'HELPER_PIN');
 const config={...structuredClone({...configuration,binding:undefined}),binding:configuration.binding,inventoryBytes:Buffer.from(configuration.inventoryBytes)};
 let phase='new',preparing=null,launching=null,cleaning=null,locking=null,cutoff=null,cleanupLockedMs=null,cluster=null,meta=null,serial=0,lastNow=0,lastQpc=0n,rootBusy=false,emergencyFence=null,emergencyRun=null,normalStopRun=null;
 const operations=[],roots=[],workers=new Map(),powerServices=[],powerRequests=new Set(),faults=[];
 const now=()=>{const n=clock.now();check(Number.isFinite(n)&&n>=lastNow&&n<=1e9,'CLOCK_ORDER');lastNow=n;return n;};
 const active=(allowCleanup=false)=>{assertActive();if(!allowCleanup)check(cutoff===null&&!faults.length,'FENCED');else check(!faults.length,'FENCED');};
 function bounded(label,fn,deadline,cleanup=false){
  const op={label,state:'pending',late:false};operations.push(op);check(operations.length<=8192,'OPERATION_CAP');
  return new Promise((resolve,reject)=>{
   let done=false,timer,rearms=0;
   const end=(error,value)=>{if(done)return;done=true;if(timer!==undefined)try{clock.clearTimer(timer);}catch(e){error??=e;}if(error){faults.push(error.message);reject(error);}else resolve(value);};
   const expire=()=>{let left;try{left=deadline-now();if(left>0&&++rearms<=32){timer=clock.setTimer(expire,left);return;}}catch(e){end(e);return;}end(Error('PGCPU1_TYPED_PARENT_V6_TIMEOUT:'+label));};
   Promise.resolve().then(()=>{check(now()<deadline,'DEADLINE');if(!cleanup)active();return fn();}).then(value=>{op.state='fulfilled';try{op.late=done||now()>=deadline;check(!op.late,'LATE:'+label);if(!cleanup)active();end(null,value);}catch(e){end(e);}},e=>{op.state='rejected';end(e);});
   try{check(Number.isFinite(deadline)&&deadline>now(),'DEADLINE');timer=clock.setTimer(expire,deadline-now());}catch(e){end(e);}
  });
 }
 function record(profile,launchKey,transition,payload,commitQpc=null,targetArray=null){
  const sample=runtime.acquisitionClockSample();fields(sample,['qpc','observedMs']);
  const n=qpc(sample.qpc);check(n>=lastQpc&&sample.observedMs>=lastNow&&sample.observedMs<=now(),'CLOCK_SAMPLE');
  if(commitQpc!==null)check(qpc(commitQpc)>=lastQpc&&qpc(commitQpc)<=n,'COMMIT_CLOCK');
  lastQpc=commitQpc===null?n:qpc(commitQpc);
  const seq=targetArray?targetArray.length+1:binding.journal.snapshot().sequence+1;
  const frame={context:p.context,planSha256:p.planSha256,sequence:seq,qpc:commitQpc??sample.qpc,observedMs:sample.observedMs,launchKey,profile,state:transition,payload};
  if(targetArray)targetArray.push(structuredClone(frame));
  else binding.journal.append(enc(frame));
 }
 const ack=(value,launchKey,identity=null)=>{check(value&&sameContext(value.context,p.context)&&value.planSha256===p.planSha256&&value.launchKey===launchKey&&value.complete===false&&value.nativePending===true&&(!identity||same(value.identity,identity)),'OBSERVATION_ACK');};

 async function root(profile,deadlineParentMs,{allowEmergency=false,allowNormalStop=false,exitDeadlineMs=null,tolerateExitTimeout=false,tolerateNonZero=false,onIdentity=null,frameCollector=null}={}){
  const allowCleanup=allowEmergency||allowNormalStop;
  active(allowCleanup);check(!rootBusy,'ROOT_BUSY');rootBusy=true;
  try{
   const allowed=allowEmergency?['emergency-stop']:(allowNormalStop?['pgctl-stop']:['initdb','pgctl-start','createdb','power-helper']);
   check(allowed.includes(profile),'PROFILE');
   if(profile==='emergency-stop')check(emergencyFence?.normalCapabilityRevoked===true,'EMERGENCY_UNFENCED');
   if(profile==='pgctl-stop')check(!emergencyFence,'NORMAL_STOP_FENCED');
   const profilePin=profile==='pgctl-stop'?ns.profile:p.profiles.find(x=>x.id===profile);
   const launchKey=profile+'-'+(++serial),request={context:p.context,planSha256:p.planSha256,launchKey,profile,deadlineMs:deadlineParentMs};
   const armed=await bounded('arm:'+launchKey,()=>runtime.acquisitionArm(request),deadlineParentMs,allowCleanup);ack(armed,launchKey);
   record(profile,launchKey,'PLAN_ARMED',{acquisitionArmed:true,complete:false,nativePending:true},null,frameCollector);
   active(allowCleanup);
   const lease=runtime.beginCreate(request);check(lease&&!lease.then&&['created','readHeldIdentity','resume','exit'].every(k=>typeof lease[k]==='function'),'OWNED_SYNCHRONOUS_LEASE');
   const entry={launchKey,profile,lease,identity:null,exit:null,exitTimedOut:false};roots.push(entry);
   const created=await bounded('created:'+launchKey,()=>lease.created({deadlineMs:deadlineParentMs}),deadlineParentMs,allowCleanup);
   record(profile,launchKey,'CREATED_SUSPENDED_CONTAINED',created,null,frameCollector);entry.identity=structuredClone(created.identity);
   const identity=await bounded('identity:'+launchKey,()=>lease.readHeldIdentity({deadlineMs:deadlineParentMs}),deadlineParentMs,allowCleanup);
   validateIdentity(identity);check(same(identity,entry.identity),'HELD_IDENTITY');
   record(profile,launchKey,'IDENTITY_BOUND',{identity,heldHandles:true},null,frameCollector);
   if(onIdentity)onIdentity(identity);
   const imageId=launchKey,image={imageId,role:profilePin.role,pid:identity.pid,threadId:0,creationToken:identity.creationFileTime,nonce:identity.nonce,scopeToken:p.context.scopeToken};
   await bounded('baseline:'+launchKey,()=>runtime.registerNative(image,{deadlineParentMs,executablePath:profilePin.path,executableSha256:profilePin.sha256,baselineKind:HELD_EXEC_BASELINE,allowCleanupControl:allowNormalStop}),deadlineParentMs,allowCleanup);
   const boundAck=await bounded('bind:'+launchKey,()=>runtime.acquisitionBind({...request,identity}),deadlineParentMs,allowCleanup);ack(boundAck,launchKey,identity);
   record(profile,launchKey,'OWNERSHIP_READY',{complete:false,nativePending:true,baselineKind:HELD_EXEC_BASELINE},null,frameCollector);
   await bounded('image-start:'+launchKey,()=>runtime.checkpointNative(imageId,'image-start',{deadlineParentMs,allowCleanupControl:allowNormalStop}),deadlineParentMs,allowCleanup);
   const resumed=await bounded('resume:'+launchKey,()=>lease.resume({identity,deadlineMs:deadlineParentMs}),deadlineParentMs,allowCleanup);check(resumed?.previousSuspendCount===1,'RESUME_COUNT');
   record(profile,launchKey,'RESUME_COMMITTED',{handleLeaseId:identity.handleLeaseId,resumeCount:1},resumed.commitQpc,frameCollector);
   const waitLimit=exitDeadlineMs??deadlineParentMs;
   let exit=null;
   if(tolerateExitTimeout&&allowNormalStop){
    // Keep the outer deadline as the original cutoff so grace timeout returns cleanly without fencing
    // the session/bridge before bounded fallback StopUntil(cutoff) runs in stop-postgres.
    exit=await bounded('exit:'+launchKey,()=>lease.exit({deadlineMs:waitLimit,allowGraceTimeout:true}),deadlineParentMs,allowCleanup);
    if(exit?.timedOut===true){
     entry.exitTimedOut=true;
     return entry;
    }
   }else{
    exit=await bounded('exit:'+launchKey,()=>lease.exit({deadlineMs:waitLimit}),waitLimit,allowCleanup);
   }
   check(same(exit.identity,identity),'EXIT_IDENTITY');
   record(profile,launchKey,'EXIT_OBSERVED',{handleLeaseId:identity.handleLeaseId,heldHandleSignaled:exit.heldHandleSignaled,exitCode:exit.exitCode,exitQpc:exit.exitQpc},null,frameCollector);
   entry.exit=structuredClone(exit);
   if(!tolerateNonZero)check(exit.exitCode===0,'ROOT_EXIT');
   await bounded('image-end:'+launchKey,()=>runtime.checkpointNative(imageId,'image-end',{deadlineParentMs,allowCleanupControl:allowNormalStop}),deadlineParentMs,allowCleanup);
   return entry;
  }catch(e){faults.push(e.message);throw e;}finally{rootBusy=false;}
 }

 async function runPower(request){
  try{
   active();
   check(meta&&Number.isSafeInteger(request.requestId)&&request.requestId>0&&!powerRequests.has(request.requestId)&&powerRequests.size<1024&&request.deadlineParentMs>now()&&request.deadlineParentMs<=now()+1500,'POWER_REQUEST');
   powerRequests.add(request.requestId);
   check(!roots.some(x=>!x.exit),'ROOT_BUSY');
   let helperBinding=null;
   const entry=await root('power-helper',request.deadlineParentMs,{
    onIdentity(identity){
     helperBinding={state:'suspended',preExecutionBound:true,generation:p.context.generation,role:'parent',scopeId:`helper-${request.requestId}-${identity.nonce.slice(0,16)}`,containerId:identity.containerId,identityToken:identity.nonce,pid:identity.pid};
     if(typeof meta.registerHelper==='function')meta.registerHelper(request.requestId,helperBinding);
    }
   });
   const identity=entry.identity;
   const result=await bounded('power-output',()=>runtime.readHeldPowerOutput({launchKey:entry.launchKey,identity,maxBytes:1024,deadlineParentMs:request.deadlineParentMs}),request.deadlineParentMs);
   check(result&&same(result.identity,identity)&&typeof result.stdout==='string'&&typeof result.stderr==='string'&&Buffer.byteLength(result.stdout)+Buffer.byteLength(result.stderr)<=1024&&/^Online(?:\r?\n)?$/.test(result.stdout)&&result.stderr==='','POWER_OUTPUT');
   const proof=await bounded('power-job',()=>runtime.verifyHelperJob({launchKey:entry.launchKey,identity,deadlineParentMs:request.deadlineParentMs}),request.deadlineParentMs);
   check(proof&&same(proof.identity,identity)&&proof.rootExited===true&&proof.verified===true&&proof.activeProcesses===0&&proof.limitViolations===0&&Array.isArray(proof.remainingPids)&&proof.remainingPids.length===0,'POWER_JOB');
   const ledgerProof={pid:identity.pid,containerId:identity.containerId,identityToken:identity.nonce,ok:true,exited:true,verified:true,rootExited:true,descendantsChecked:true,assignedCount:0,inBudget:true,reason:null,remainingPids:[]};
   if(typeof meta.finishHelper==='function')meta.finishHelper(request.requestId,helperBinding.scopeId,ledgerProof);
   return {acPower:'Online',helperSha256:config.helperSha256,proof:structuredClone(proof),nativeEvidence:{binding:helperBinding,proof:ledgerProof},stdout:result.stdout,stderr:result.stderr,parentDomain:config.parentDomain,observedParentMs:now(),complete:false,physicalQualified:false};
  }catch(e){faults.push(e.message);throw e;}
 }

 function lock({cutoffParentMs}){
  if(locking){check(cutoff===cutoffParentMs,'CUTOFF_RESET');return locking;}
  check(Number.isFinite(cutoffParentMs)&&cutoffParentMs>now()&&cutoffParentMs<=now()+5000&&(cutoff===null||cutoff===cutoffParentMs),'CUTOFF');
  if(cutoff===null){cutoff=cutoffParentMs;cleanupLockedMs=now();phase='closing';binding.journal.lockCleanup({nowMs:cleanupLockedMs,cutoffMs:cutoff});}
  locking=bounded('cutoff',()=>runtime.lockWorkloadCutoff({context:p.context,cutoffParentMs:cutoff}),cutoff,true).then(value=>{
   check(value?.cutoffParentMs===cutoff&&value.parentDomain===config.parentDomain&&value.nativeCutoffParentMs<=cutoff&&value.nativeCutoffParentMs>now(),'CUTOFF_ACK');
   return value;
  });
  locking.catch(e=>{faults.push(e.message);});
  return locking;
 }

 function cleanup({cutoffParentMs,plannedEmergency=false,emergency=null}){
  if(cleaning){check(cutoff===cutoffParentMs,'CUTOFF_RESET');return cleaning;}
  const locked=cutoff===null?lock({cutoffParentMs}):locking;check(cutoff===cutoffParentMs,'CUTOFF_RESET');
  const closes=[...workers.values()].map(worker=>{try{return Promise.resolve(worker.close({deadlineParentMs:cutoff}));}catch(e){return Promise.reject(e);}});
  closes.forEach(x=>x.catch(()=>{}));
  cleaning=Promise.resolve().then(async()=>{
   const results=[];
   const join=async(label,fn)=>{try{const value=await bounded(label,fn,cutoff,true);results.push({label,value});return value;}catch{return null;}};
   let stopped=null,emergencyProofSummary=null,normalStopProof=null;
   await join('lock-join',()=>locked);
   if(preparing)await join('prepare-join',()=>preparing.then(()=>({joined:true}),()=>({joined:true})));
   if(launching)await join('launch-join',()=>launching.then(()=>({joined:true}),()=>({joined:true})));
   if(plannedEmergency){
    const fenceAtMs=now();
    emergencyFence=await join('fence-normal',()=>runtime.fenceNormalControl({deadlineParentMs:cutoff}));
    check(emergencyFence?.normalCapabilityRevoked===true&&emergencyFence.originalFileUnavailable===false&&emergencyFence.original?.present===true&&emergencyFence.original?.unchanged===true,'EMERGENCY_FENCE');
    const deniedNormalRequestMs=now();
    const emergencyFrames=[];
    const emergencyRoot=await root('emergency-stop',cutoff,{allowEmergency:true,frameCollector:emergencyFrames});
    stopped=await join('postgres-emergency-stop',()=>runtime.stopOwnedPostgres({context:p.context,cluster:cluster?structuredClone(cluster):null,mode:'emergency',cutoffParentMs:cutoff}));
    const completedMs=now();
    emergencyRun={fenceAtMs,deniedNormalRequestMs,completedMs,fence:structuredClone(emergencyFence),frames:emergencyFrames,root:{launchKey:emergencyRoot.launchKey,profile:emergencyRoot.profile,identity:structuredClone(emergencyRoot.identity),exit:structuredClone(emergencyRoot.exit)},stopped:structuredClone(stopped)};
    const resolvedEmergency=typeof emergency?.resolveEvidence==='function'?await join('emergency-evidence',()=>emergency.resolveEvidence({emergencyRun:structuredClone(emergencyRun),journal:binding.journal,cluster:structuredClone(cluster)})):emergency;
    const hasAllEmergencyInputs=Boolean(
     resolvedEmergency&&
     resolvedEmergency.descendants&&
     resolvedEmergency.window&&
     typeof resolvedEmergency.traceSha256==='string'&&
     Number.isFinite(resolvedEmergency.preparedMs)&&
     resolvedEmergency.accounting&&typeof resolvedEmergency.accounting==='object'
    );
    if(hasAllEmergencyInputs){
     const copyProfile=p.profiles.find(x=>x.id==='emergency-stop');
     const proofObj={
      format:'pgcpu1-planned-emergency-exercise-proof-v2',
      context:p.context,planSha256:p.planSha256,traceSha256:resolvedEmergency.traceSha256,
      reason:'EXERCISE_NORMAL_CONTROL_CAPABILITY_FENCED',originalFileUnavailable:false,
      original:structuredClone(emergencyFence.original),
      copy:{path:copyProfile.path,sha256:copyProfile.sha256,imageFileId:copyProfile.imageFileId,dependenciesSha256:copyProfile.dependenciesSha256,preparedMs:resolvedEmergency.preparedMs},
      fence:{atMs:fenceAtMs,normalCapabilityRevoked:true,deniedNormalRequestMs,normalNativeStopInvocationsAfterFence:0},
      cluster:{key:p.cluster.key,dataDir:p.cluster.dataDir,markerSha256:p.cluster.markerSha256,postmaster:cluster.identity},
      emergencyFrames,
      result:{exitCode:emergencyRoot.exit.exitCode,stopped:stopped?.stopped===true,pidFileAbsent:stopped?.pidFileAbsent===true,listenerAbsent:stopped?.listenerAbsent===true,completedMs},
      accounting:structuredClone(resolvedEmergency.accounting)
     };
     const proofBytes=enc(proofObj),proofSha256=sha(proofBytes);
     try{
      const token=validateAcquisitionEmergencyProof({plan:binding.plan,journal:binding.journal,descendants:resolvedEmergency.descendants,window:resolvedEmergency.window,proofBytes,proofSha256});
      const verifiedToken=assertAcquisitionEmergencyProof(token,binding.plan,resolvedEmergency.descendants);
      emergencyProofSummary={verified:token.metadataConsistent===true&&verifiedToken.proofSha256===proofSha256,pending:false,originalFileUnavailable:false,normalCapabilityRevoked:true,proofSha256:verifiedToken.proofSha256,completedMs:verifiedToken.completedMs};
     }catch(e){
      faults.push(e.message);
      emergencyProofSummary={verified:false,pending:false,reason:e.message,originalFileUnavailable:false,normalCapabilityRevoked:true,proofSha256:null,completedMs};
     }
    }else{
     emergencyProofSummary={verified:false,pending:true,reason:'EMERGENCY_EVIDENCE_PENDING',originalFileUnavailable:false,normalCapabilityRevoked:true,proofSha256:null,completedMs};
    }
   }else if(cluster){
    // Normal PostgreSQL shutdown: run the prospectively declared pgctl-stop profile through the full
    // ordered acquisition handshake (arm -> create -> identity -> registerNative -> bind -> resume -> exit)
    // within graceCutoff < original cutoff, then verify/fallback via stop-postgres while keeping handles open.
    const normalStopFrames=[];
    const remainingMs=cutoff-now();
    const graceCutoffMs=Math.max(now()+1,Math.min(cutoff-1,now()+Math.floor(remainingMs*3/4)));
    let normalStopRoot=null;
    try{
     normalStopRoot=await root('pgctl-stop',cutoff,{allowNormalStop:true,exitDeadlineMs:graceCutoffMs,tolerateExitTimeout:true,tolerateNonZero:true,frameCollector:normalStopFrames});
    }catch{
     normalStopRoot=null;
    }
    if(normalStopRoot){
     stopped=await join('postgres-stop',()=>runtime.stopOwnedPostgres({context:p.context,cluster:structuredClone(cluster),mode:'normal',normalStopLaunchKey:normalStopRoot.launchKey,cutoffParentMs:cutoff}));
     if(normalStopRoot.exitTimedOut){
      try{await bounded('image-end:'+normalStopRoot.launchKey,()=>runtime.checkpointNative(normalStopRoot.launchKey,'image-end',{deadlineParentMs:cutoff,allowCleanupControl:true}),cutoff,true);}catch{}
     }
     normalStopRun={
      launchKey:normalStopRoot.launchKey,
      profile:normalStopRoot.profile,
      identity:structuredClone(normalStopRoot.identity),
      exit:structuredClone(normalStopRoot.exit),
      exitTimedOut:normalStopRoot.exitTimedOut,
      frames:normalStopFrames,
      stopped:structuredClone(stopped)
     };
     if(!normalStopRoot.exitTimedOut&&stopped?.stopped===true){
      try{
       normalStopProof=validateNormalStopJournalV1({plan:binding.plan,normalStop:binding.normalStop,journal:binding.journal,frames:normalStopFrames,cleanupLockedMs,cutoffMs:cutoff});
      }catch(e){faults.push(e.message);}
     }
    }
   }
   const exits=await Promise.all(closes.map((v,i)=>join('thread-stop:'+i,()=>v)));
   for(const service of powerServices)try{service.close();}catch(e){faults.push(e.message);}
   const scope=await join('scope',()=>runtime.verifyWorkloadScope({context:p.context,cutoffParentMs:cutoff,launchToken:config.launchToken,emergencyProof:emergencyProofSummary}));
   check(scope===null||scope.coordinatorOwnership===TYPED_OWNERSHIP_PROTOCOL,'NO_LEGACY_COERCION');
   const threadProofs=Array.isArray(scope?.threads)&&scope.threads.length===workers.size&&new Set(scope.threads.map(x=>x.role)).size===workers.size&&[...workers.values()].every(worker=>scope.threads.some(x=>x.role===worker.identity.role&&x.threadId===worker.identity.threadId&&x.exitThreadId===worker.identity.threadId&&x.ownerPid===config.ownerPid&&x.exitObserved===true&&[0,1].includes(x.exitCode)&&x.unresolvedRpc===0&&x.transportEvidenceVerified===true&&x.transportFailed===false&&x.portClosed===true));
   const emergencyOk=!plannedEmergency||Boolean(emergencyProofSummary?.verified===true&&emergencyProofSummary.pending===false&&typeof emergencyProofSummary.proofSha256==='string');
   const normalStopOk=plannedEmergency||Boolean(normalStopProof?.metadataConsistent===true&&stopped?.normalShutdownInvoked===true&&stopped.normalShutdownExitCode===0&&stopped.fallbackJobTerminated===false&&stopped.normalStopLaunchKey===normalStopProof.launchKey&&same(stopped.normalStopIdentity,normalStopProof.identity));
   const cleanupComplete=!!(emergencyOk&&normalStopOk&&stopped?.stopped===true&&stopped.pidFileAbsent===true&&stopped.listenerAbsent===true&&scope?.heldWorkloadEvidenceConsistent===true&&same(scope.hostIdentity,p.broker)&&scope.unresolvedContainers===0&&scope.context&&sameContext(scope.context,p.context)&&scope.cutoffParentMs===cutoff&&threadProofs&&exits.every(x=>x?.cleanupComplete===true)&&operations.every(x=>x.state!=='pending')&&!faults.length&&now()<cutoff);
   phase=cleanupComplete?'closed':'uncertain';
   return {cleanupComplete,cutoffParentMs:cutoff,scope,normalStopRun:normalStopRun?structuredClone(normalStopRun):null,normalStopProof:normalStopProof?structuredClone(normalStopProof):null,emergencyRun:emergencyRun?structuredClone(emergencyRun):null,results,complete:false,physicalQualified:false,faults:[...faults]};
  }).catch(e=>{faults.push(e.message);phase='uncertain';throw e;});
  return cleaning;
 }

 const api=Object.freeze({
  cluster:{
   get identity(){check(cluster&&phase!=='new','NOT_PREPARED');return structuredClone(cluster);},
   prepare({deadlineParentMs}){
    check(!preparing&&phase==='new'&&deadlineParentMs>now()&&deadlineParentMs<=now()+60000,'PREPARE_ONCE');
    phase='preparing';
    preparing=Promise.resolve().then(async()=>{
     const stepDeadline=()=>Math.min(deadlineParentMs,now()+5000);
     const owned=await bounded('owned-directory',()=>runtime.prepareOwnedDirectory({context:p.context,cluster:p.cluster,ownedRoot:p.ownedRoot,database:fixedDatabase,deadlineParentMs:stepDeadline()}),stepDeadline());
     check(owned?.ownerMarkerVerified===true&&owned.ownerSha256===p.cluster.markerSha256&&pathKey(owned.dataDir)===pathKey(p.cluster.dataDir)&&owned.portFree===true,'OWNED_DIRECTORY');
     await root('initdb',stepDeadline());
     const started=await root('pgctl-start',stepDeadline());
     const observed=await bounded('postgres-identity',()=>runtime.inspectOwnedPostgres({context:p.context,ancestor:started.identity,expectedImage:p.postgresImage,cluster:p.cluster,deadlineParentMs:stepDeadline()}),stepDeadline());
     validateIdentity(observed?.identity);
     check(observed.identity.imageSha256===p.postgresImage.sha256&&observed.identity.imageFileId===p.postgresImage.imageFileId&&observed.ownerSha256===p.cluster.markerSha256&&pathKey(observed.dataDir)===pathKey(p.cluster.dataDir)&&same(observed.database,fixedDatabase)&&observed.heldDescendantVerified===true&&same(observed.ancestor,started.identity),'POSTGRES_OWNERSHIP');
     cluster=structuredClone(observed);
     await bounded('postgres-baseline',()=>runtime.registerNative({imageId:'postgres',role:'postgres',pid:cluster.identity.pid,threadId:0,creationToken:cluster.identity.creationFileTime,nonce:cluster.identity.nonce,scopeToken:p.context.scopeToken},{deadlineParentMs:stepDeadline()}),stepDeadline());
     await root('createdb',stepDeadline());
     active();phase='prepared';return structuredClone(cluster);
    }).catch(e=>{phase=cutoff===null?'failed':phase;faults.push(e.message);throw e;});
    return preparing;
   }
  },
  createLaunch(){
   check(phase==='prepared','PREPARED_REQUIRED');
   return {
    now:clock.now,setTimer:clock.setTimer,clearTimer:clock.clearTimer,runtimeHooks,
    ownershipProtocol:TYPED_OWNERSHIP_PROTOCOL,ownerPid:config.ownerPid,
    verifyBinding:()=>runtime.verifyWorkloadBinding(config.binding),
    lockCutoff:lock,
    stopScope:async o=>{const value=await cleanup(o);return {stopped:value.cleanupComplete,scopeToken:p.context.scopeToken,cutoffParentMs:cutoff};},
    verifyScope:async()=>{check(cleaning,'CLEANUP_REQUIRED');return (await cleaning).scope;},
    launch(options){
     check(!launching&&phase==='prepared','LAUNCH_ONCE');
     check(options?.context&&['runId','generation','scopeToken'].every(k=>options.context[k]===p.context[k]),'LAUNCH_CONTEXT');
     check(options.ownershipProtocol===TYPED_OWNERSHIP_PROTOCOL,'COORDINATOR_TYPED_OWNERSHIP_REQUIRED');
     meta=options;phase='launching';const launchDeadline=now()+5000;
     launching=Promise.resolve().then(async()=>{
      if(typeof options.registerPersistent==='function'){
       options.registerPersistent('typed-host',{
        kind:'typed-acquisition-host-v1',ownershipProtocol:TYPED_OWNERSHIP_PROTOCOL,
        generation:p.context.generation,scopeToken:p.context.scopeToken,
        pid:p.broker.pid,creationFileTime:p.broker.creationFileTime,nonce:p.broker.nonce,
        imageSha256:p.broker.imageSha256,imageFileId:p.broker.imageFileId,
        containerId:p.broker.containerId,handleLeaseId:p.broker.handleLeaseId,
        planSha256:p.planSha256,launchToken:config.launchToken
       });
       options.registerPersistent('postgres',{
        kind:'typed-managed-postgres-v1',
        generation:p.context.generation,scopeToken:p.context.scopeToken,
        runId:p.context.runId,launchToken:config.launchToken,
        postmasterPid:cluster.identity.pid,creationFileTime:cluster.identity.creationFileTime,
        imageSha256:cluster.identity.imageSha256,imageFileId:cluster.identity.imageFileId,
        containerId:cluster.identity.containerId,heldDescendantVerified:true,
        ownerSha256:cluster.ownerSha256,dataDir:cluster.dataDir,database:structuredClone(cluster.database)
       });
      }
      for(const role of ['worker','sampler']){
       active();
       await bounded('start-worker:'+role,()=>Promise.resolve(runtime.startWorker({
        role,configuration:{...config,inventoryBytes:Buffer.from(config.inventoryBytes)},
        configurePower:role==='sampler'?opts=>{const service=attachPgCpu1PowerService({...opts,runPower});powerServices.push(service);return service;}:undefined,
        deadlineParentMs:launchDeadline
       })).then(worker=>{
        workers.set(role,worker);
        if(cutoff!==null){const lateClose=Promise.resolve(worker.close({deadlineParentMs:cutoff}));lateClose.catch(e=>faults.push(e.message));}
        return worker;
       }),launchDeadline);
       active();
       const identity=workers.get(role).identity;
       check(identity?.pid===config.ownerPid&&Number.isSafeInteger(identity.threadId)&&identity.threadId>0&&identity.role===(role==='worker'?'sql-worker':'resource-worker')&&![...workers].some(([other,w])=>other!==role&&w.identity.threadId===identity.threadId),'WORKER_IDENTITY');
       if(typeof options.registerPersistent==='function'){
        options.registerPersistent(identity.role,{
         kind:'node-thread',generation:p.context.generation,scopeToken:p.context.scopeToken,
         ownerPid:config.ownerPid,threadId:identity.threadId,
         launchToken:config.launchToken,entrySha256:identity.entrySha256??config.manifestSha256
        });
       }
      }
      phase='running';
      return {
       manifestSha256:config.manifestSha256,parentOwnedBrokerCount:1,resourceWorkerBrokerCount:0,
       ownershipProtocol:TYPED_OWNERSHIP_PROTOCOL,
       workerSend:r=>workers.get('worker').transport.send(r),
       samplerSend:r=>workers.get('sampler').transport.send(r),
       stopOwned:async o=>{const result=await cleanup({cutoffParentMs:cutoff});return {runId:o.runId,cutoffParentMs:cutoff,stopped:result.cleanupComplete};},
       verifyOwned:async()=>{check(cleaning,'CLEANUP_REQUIRED');return (await cleaning).scope;}
      };
     }).catch(e=>{faults.push(e.message);throw e;});
     return launching;
    },
    snapshot:()=>api.snapshot()
   };
  },
  cleanup,
  runPowerForTest:state.testOnly?runPower:undefined,
  snapshot:()=>({phase,cutoffParentMs:cutoff,cleanupLockedMs,rootCount:roots.length,workerCount:workers.size,emergencyFenced:!!emergencyFence,normalStopExecuted:!!normalStopRun,operations:structuredClone(operations),faults:[...faults],journal:binding.journal.snapshot(),complete:false,physicalQualified:false})
 });
 return api;
}

export function createTypedPgCpu1WorkloadV6({executionPermit,runtime,runtimeHooks,clock}){
 assertPgCpu1CellPermit(executionPermit,{action:'verify',native:true});verifyPgCpu1CellSource(executionPermit);
 assertPgCpu1ParentClock(clock,{...clock,native:true});assertTypedCampaignSessionV7(runtime,{native:true});
 const binding=permits.get(executionPermit);check(binding,'BINDING_REQUIRED');
 const ready=inspectTypedParentHostReadinessV5(runtime,binding,clock);
 check(ready.sourceReady,'HOST_CAPABILITIES:'+ready.missing.join(','));
 const inventoryBytes=nativeInput(executionPermit,'native-inventory'),source=runtime.typedWorkloadDescriptor().sourceBinding;
 check(isPgCpu1SourceClosure(source)&&source.manifestSha256===pgCpu1CellInput(executionPermit,'source-closure').sha256,'SOURCE_BINDING');
 return workload({binding,runtime,runtimeHooks,clock,configuration:{ownerPid:executionPermit.ownerPid,launchToken:executionPermit.launchToken,parentDomain:executionPermit.context.parentDomain,inventoryBytes,inventorySha256:sha(inventoryBytes),manifestSha256:source.manifestSha256,helperSha256:pgCpu1CellInput(executionPermit,'helper-binary').sha256,binding:source,rootIds:executionPermit.plan.roots.map(x=>x.id)},assertActive:()=>{assertPgCpu1CellPermit(executionPermit,{action:'verify',native:true});verifyPgCpu1CellSource(executionPermit);}});
}
export function createTypedPgCpu1WorkloadForTestV6(options){check(options.kind==='offline-test'&&bindings.get(options.binding)?.testOnly===true,'TEST_ONLY');return workload({...options,assertActive:()=>{}});}
