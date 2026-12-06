import {encodeEvidenceDagV2,evidenceJsonRecipeV2} from './pgcpu1-evidence-dag-v2.mjs';
import {buildRequiredAcquisitionSealV2,encodeRequiredAcquisitionSealV2,encodeFailedAcquisitionSealV2,sealChunks} from './pgcpu1-required-acquisition-seal-v2.mjs';
/** Typed runtime session v5 (mandatory acquisition sealing): wires pipe-v7, bridge-v4, worker-v2 (observed real transport),
 * and prospectively declared pgctl-stop normal-stop contract while preserving F1/F3/F5 guarantees. */
import {createNativeObserverRpcV3,assertPrivateObserverRpcV3,closeOwnedObserverRpcsV3} from './pgcpu1-private-observer-rpc-v3.mjs';
import {createNativeAcquisitionPipeV9,closeNativeAcquisitionHostsV9} from './pgcpu1-acquisition-private-pipe-v9.mjs';
import {createObserverProviderBridgeV6} from './pgcpu1-observer-provider-bridge-v6.mjs';
import {createTypedRuntimeCollectorV3} from './pgcpu1-typed-runtime-collector-v3.mjs';
import {createPgCpu1OwnedParentBootstrapV3,assertOwnedParentBootstrapV3} from './pgcpu1-owned-parent-bootstrap-v3.mjs';
import {createNativeTypedRuntimeWorkerV2} from './pgcpu1-typed-runtime-worker-v2.mjs';
import {createParentRuntimeThreadProbeV1} from './pgcpu1-runtime-thread-channel-v1.mjs';
import {assertPgCpu1CellPermit,verifyPgCpu1CellSource,pgCpu1CellInput} from './pgcpu1-execution-authority-v1.mjs';
import {verifyPgCpu1ObservationGrant} from './pgcpu1-observation-authority-v1.mjs';
import {assertPgCpu1ParentClock} from './pgcpu1-parent-clock-v1.mjs';
import {inspectAcquisitionPlan,sameContext,acquisitionHash as hash,encodeAcquisitionDto as enc} from './pgcpu1-acquisition-plan-v1.mjs';
import {inspectCoveragePolicyV2} from './pgcpu1-coverage-policy-v2.mjs';
import {inspectNormalStopContractV1} from './pgcpu1-normal-stop-profile-v1.mjs';
import {isPgCpu1SourceClosure} from './pgcpu1-source-closure-v1.mjs';

const check=(v,c)=>{if(!v)throw Error('PGCPU1_TYPED_SESSION_V7_'+c);};
const sessions=new WeakMap();
const persistent=['parent','sql-worker','resource-worker','postgres','broker','native-observer'];
const ephemeral=['native-control','emergency-control','power-helper'];
const HELD_EXEC_BASELINE='held-executable-plus-prearmed-lifetime-trace';

function create({context,ownerPid,grant,plan,policy,normalStop,journal,makeBinding,sourceBinding=null,verifyBinding=null,catalogBytes,catalogSha256,trust,clock,assertActive,openObserver,openControl,makeParent,makeParentProbe,makeWorker,closeOwned,readPinned,testOnly}){
 check(hash(catalogBytes)===catalogSha256,'CATALOG_PIN');
 if(sourceBinding!==null)check(isPgCpu1SourceClosure(sourceBinding),'SOURCE_BINDING');
 let p=null,ns=null,boundPlan=plan??null,boundPolicy=policy??null,boundNormalStop=normalStop??null,boundJournal=journal??null;
 context=structuredClone(context);trust=structuredClone(trust);
 let phase='new',starting=null,observer=null,control=null,bridge=null,parent=null,parentProbe=null,collector=null,closing=null,cutoff=null,workloadCutoff=null,closed=null,cached=null,before=false,after=false;
 let acquisition=null;
 let adoptedPostgres=null,postgresStop=null,normalFenced=null,emergencySummary=null;
 const identities=new Map(),workers=new Map(),workerStopsMeta=new Map(),ops=[],faults=[];
 const fault=e=>{if(faults.length<1024)faults.push(String(e.message??e));};
 const guard=(allowWorkloadLock=false)=>{assertActive();check(!closing&&!faults.length,'FENCED');if(!allowWorkloadLock)check(workloadCutoff===null,'WORKLOAD_LOCKED');};

 function bound(source,deadline,label){
  const row={label,state:'pending',late:false};ops.push(row);
  return new Promise((resolve,reject)=>{
   let done=false,timer,rearms=0;
   const end=(e,v)=>{if(done)return;done=true;if(timer!==undefined)clock.clearTimer(timer);e?reject(e):resolve(v);};
   const expire=()=>{const left=deadline-clock.now();if(left>0&&++rearms<=32){timer=clock.setTimer(expire,left);return;}end(Error('PGCPU1_TYPED_SESSION_V7_TIMEOUT:'+label));};
   Promise.resolve(source).then(v=>{row.state='fulfilled';row.late=done||clock.now()>=deadline;end(row.late?Error('PGCPU1_TYPED_SESSION_V7_LATE:'+label):null,v);},e=>{row.state='rejected';row.late=done;end(e);});
   if(clock.now()>=deadline)expire();else timer=clock.setTimer(expire,deadline-clock.now());
  });
 }
 async function step(label,fn,deadline,allowWorkloadLock=false){
  guard(allowWorkloadLock);check(Number.isFinite(deadline)&&deadline>clock.now()&&deadline-clock.now()<=5000,'DEADLINE');
  try{const value=await bound(Promise.resolve().then(()=>{guard(allowWorkloadLock);return fn();}),deadline,label);guard(allowWorkloadLock);return value;}
  catch(e){fault(e);throw e;}
 }
 async function register(identity,deadline,extra={}){
  check(!identities.has(identity.imageId),'IMAGE_ONCE');
  identities.set(identity.imageId,structuredClone(identity));
  const allowLock=identity.role==='emergency-control'||extra.allowCleanupControl===true;
  const {allowCleanupControl:_,...collectorExtra}=extra;
  return step('baseline:'+identity.imageId,()=>collector.registerImage(identity,{deadlineParentMs:deadline,...collectorExtra}),deadline,allowLock);
 }
 const ready=(allowWorkloadLock=false)=>{guard(allowWorkloadLock);check(phase==='ready','NOT_READY');};
 function resolveExecutableForNative(identity,options={}){
  if(options.executablePath&&options.executableSha256)return {executablePath:options.executablePath,executableSha256:options.executableSha256};
  const profile=p?.profiles?.find(x=>x.role===identity.role&&(identity.imageSha256?x.sha256===identity.imageSha256:true));
  if(profile)return {executablePath:profile.path,executableSha256:profile.sha256};
  if(ns&&ns.profile.role===identity.role&&(!identity.imageSha256||ns.profile.sha256===identity.imageSha256))return {executablePath:ns.profile.path,executableSha256:ns.profile.sha256};
  return {executablePath:identity.executablePath??null,executableSha256:identity.executableSha256??null};
 }
 const isCleanupProfile=profile=>profile==='emergency-stop'||(profile==='pgctl-stop'&&normalFenced===null&&workloadCutoff!==null);

 const api=Object.freeze({
  start({deadlineParentMs,hardStopMs}){
   check(phase==='new'&&!starting,'START_ONCE');check(hardStopMs>=deadlineParentMs,'HARD_STOP');phase='starting';
   starting=(async()=>{
    try{
     observer=await step('observer-open',()=>openObserver({deadlineParentMs,hardStopMs}),deadlineParentMs);
     assertPrivateObserverRpcV3(observer,grant);
     collector=createTypedRuntimeCollectorV3({observer,grant,context,clock,trust,...(readPinned?{readPinned}:{})});
     parent=makeParent({observer});assertOwnedParentBootstrapV3(parent,{native:!testOnly});
     await step('parent-bootstrap',()=>parent.start(),deadlineParentMs);
     parentProbe=makeParentProbe({identity:parent.identity});
     await step('parent-probe-warmup',()=>parentProbe.request({deadlineParentMs}),deadlineParentMs);
     await register(parent.identity,deadlineParentMs);
     const d=observer.runtimeDescriptor();
     await register({imageId:'native-observer',role:'native-observer',pid:d.hello.pid,threadId:0,creationToken:d.hello.birth,nonce:'observer-'+context.scopeToken,scopeToken:context.scopeToken},deadlineParentMs);
     control=await step('control-open',()=>openControl({observer,deadlineParentMs}),deadlineParentMs);
     if(makeBinding){
      const binding=await step('runtime-plan-bind',()=>makeBinding({control,parentEntry:parent.entry,context}),deadlineParentMs);
      check(binding&&!binding.then,'PLAN_FACTORY');
      ({plan:boundPlan,policy:boundPolicy,normalStop:boundNormalStop,journal:boundJournal}=binding);
     }
     p=inspectAcquisitionPlan(boundPlan);const coverage=inspectCoveragePolicyV2(boundPolicy);ns=inspectNormalStopContractV1(boundNormalStop,boundPlan);
     check(sameContext(context,p.context)&&coverage.basePlan===boundPlan&&coverage.catalogSha256===catalogSha256,'PLAN_SCOPE');
     await step('control-bind',()=>control.pipe.bindPlan({value:boundPlan,policy:boundPolicy,normalStop:boundNormalStop,profiles:control.profiles,deadlineMs:deadlineParentMs,hardStopMs}),deadlineParentMs);
     bridge=await step('bridge-bind',()=>createObserverProviderBridgeV6({observer,grant,pipe:control.pipe,plan:boundPlan,policy:boundPolicy,normalStop:boundNormalStop,journal:boundJournal,catalogBytes,catalogSha256,clock,deadlineParentMs}),deadlineParentMs);
     await register({imageId:'broker',role:'broker',pid:p.broker.pid,threadId:0,creationToken:p.broker.creationFileTime,nonce:p.broker.nonce,scopeToken:context.scopeToken},deadlineParentMs);
     phase='ready';return {ready:true,complete:false,physicalQualified:false};
    }catch(e){phase=closing?'closing':'failed';throw e;}
   })();
   return starting;
  },
  typedWorkloadDescriptor(){
   check(phase==='ready'||phase==='closing'||phase==='closed','DESCRIPTOR_NOT_READY');
   return Object.freeze({
    format:'pgcpu1-typed-parent-host-v1',
    plan:boundPlan,policy:boundPolicy,normalStop:boundNormalStop,journal:boundJournal,clock,
    context:structuredClone(p.context),broker:structuredClone(p.broker),
    parentOwnedBrokerCount:1,resourceWorkerBrokerCount:0,
    coordinatorOwnership:'typed-acquisition-v1',
    sourceBinding:sourceBinding??null
   });
  },
  get parentEntry(){ready();return parent.entry;},
  parentIdentity(){ready();return structuredClone(parent.identity);},
  async startWorker({role,configuration,configurePower,deadlineParentMs}){
   ready();check(!workers.has(role)&&['worker','sampler'].includes(role),'WORKER_ONCE');
   const worker=makeWorker({role,configuration,configurePower,parentIdentity:parent.identity});
   const wrapped=Object.freeze({
    get identity(){return worker.identity;},
    get transport(){return worker.transport;},
    get threadProbe(){return worker.threadProbe;},
    get loader(){return worker.loader;},
    start:o=>worker.start(o),
    snapshot:()=>worker.snapshot(),
    async close(o){
     const res=await worker.close(o);
     const snap=worker.snapshot?.()??null;
     const exitRec=res?.exit??snap?.exit??null;
     const hasValidExit=Boolean(
      res?.threadExited===true&&
      exitRec&&
      exitRec.threadId===worker.identity.threadId&&
      Number.isSafeInteger(exitRec.code)&&
      Number.isFinite(exitRec.observedParentMs)&&
      exitRec.observedParentMs>=0&&
      (!Number.isFinite(o?.deadlineParentMs)||exitRec.observedParentMs<o.deadlineParentMs)
     );
     const tSnap=res?.transportSnapshot??(typeof worker.transport?.snapshot==='function'?worker.transport.snapshot():null);
     const isObservedV2=tSnap?.format==='pgcpu1-observed-transport-snapshot-v2';
     const hasValidTransport=isObservedV2
      ?Boolean(
       Array.isArray(tSnap.pendingIds)&&
       Array.isArray(tSnap.records)&&
       typeof tSnap.closed==='boolean'&&
       typeof tSnap.portClosed==='boolean'&&
       typeof tSnap.rawTransportFailed==='boolean'&&
       typeof tSnap.failed==='boolean'&&
       typeof tSnap.genuineFailure==='boolean'&&
       typeof tSnap.unexpectedClose==='boolean'&&
       typeof tSnap.protocolFailure==='boolean'&&
       typeof tSnap.preCloseFailure==='boolean'&&
       typeof tSnap.portCloseJoinTimedOut==='boolean'&&
       typeof tSnap.expectedCloseArmed==='boolean'&&
       typeof tSnap.exitObserved==='boolean'&&
       typeof tSnap.exitIdentityMatched==='boolean'&&
       typeof tSnap.closeClassification==='string'
      )
      :Boolean(
       tSnap&&
       Array.isArray(tSnap.pendingIds)&&
       Array.isArray(tSnap.records)&&
       typeof tSnap.failed==='boolean'&&
       typeof tSnap.closed==='boolean'
      );
     let unresolvedRpc=null;
     if(hasValidTransport){
      const unresolvedIds=new Set(tSnap.pendingIds);
      for(const rec of tSnap.records){
       if(rec&&(rec.status==='unconfirmed'||rec.status==='worker-exited'))unresolvedIds.add(rec.requestId);
      }
      unresolvedRpc=unresolvedIds.size;
     }
     const transportFailed=hasValidTransport
      ?(isObservedV2
       ?Boolean(
        tSnap.failed||
        tSnap.genuineFailure||
        tSnap.unexpectedClose||
        tSnap.protocolFailure||
        tSnap.preCloseFailure||
        tSnap.portCloseJoinTimedOut||
        !tSnap.expectedCloseArmed||
        !tSnap.portClosed||
        !tSnap.exitObserved||
        !tSnap.exitIdentityMatched||
        tSnap.closeClassification!=='expected-close'
       )
       :Boolean(tSnap.failed||!tSnap.closed))
      :null;
     const portClosed=hasValidTransport?(isObservedV2?tSnap.portClosed:tSnap.closed):null;
     const issues=Array.isArray(res?.issues)?[...res.issues]:[];
     workerStopsMeta.set(role,{
      kind:'node-thread-exit',
      role:worker.identity.role,
      workerSlot:role,
      threadId:worker.identity.threadId,
      exitThreadId:hasValidExit?exitRec.threadId:null,
      ownerPid:worker.identity.pid,
      launchToken:configuration.launchToken,
      exitObserved:hasValidExit,
      exitCode:exitRec&&exitRec.threadId===worker.identity.threadId&&Number.isSafeInteger(exitRec.code)?exitRec.code:null,
      exitObservedParentMs:hasValidExit?exitRec.observedParentMs:null,
      unresolvedRpc,
      transportEvidenceVerified:hasValidTransport,
      transportFailed,
      portClosed,
      rawTransportFailed:hasValidTransport?(isObservedV2?tSnap.rawTransportFailed:tSnap.failed):null,
      transportCloseClassification:hasValidTransport&&isObservedV2?tSnap.closeClassification:null,
      issues
     });
     return res;
    }
   });
   workers.set(role,wrapped);
   await step('worker-start:'+role,()=>worker.start({deadlineParentMs}),deadlineParentMs);
   await step('worker-probe-warmup:'+role,()=>worker.threadProbe.request({deadlineParentMs}),deadlineParentMs);
   await register(worker.identity,deadlineParentMs);
   return wrapped;
  },
  registerNative(identity,{deadlineParentMs,executablePath=null,executableSha256=null,baselineKind=null,allowCleanupControl=false}={}){
   const allowCleanup=identity?.role==='emergency-control'||(allowCleanupControl===true&&identity?.role==='native-control'&&normalFenced===null&&workloadCutoff!==null);
   ready(allowCleanup);
   check(['postgres','power-helper','emergency-control','native-control'].includes(identity.role),'NATIVE_ROLE');
   if(ephemeral.includes(identity.role)){
    const resolved=resolveExecutableForNative(identity,{executablePath,executableSha256});
    return register(identity,deadlineParentMs,{...resolved,baselineKind:baselineKind??HELD_EXEC_BASELINE,allowCleanupControl:allowCleanup});
   }
   return register(identity,deadlineParentMs);
  },
  checkpointNative(imageId,stage,{deadlineParentMs,allowCleanupControl=false}){
   const role=identities.get(imageId)?.role;
   const allowCleanup=role==='emergency-control'||(allowCleanupControl===true&&role==='native-control'&&normalFenced===null&&workloadCutoff!==null);
   ready(allowCleanup);
   check(identities.has(imageId)&&!['parent','sql-worker','resource-worker'].includes(role),'NATIVE_IMAGE');
   return step('native-checkpoint:'+imageId+':'+stage,()=>collector.checkpoint(imageId,stage,{deadlineParentMs}),deadlineParentMs,allowCleanup);
  },
  async beforeExposure({deadlineParentMs}){
   ready();check(!before&&!after,'BEFORE_ONCE');before=true;
   for(const role of persistent)check([...identities.values()].filter(i=>i.role===role).length===1,'PERSISTENT_INVENTORY');
   for(const identity of identities.values())if(!ephemeral.includes(identity.role)){
    const worker=identity.role==='sql-worker'?workers.get('worker'):identity.role==='resource-worker'?workers.get('sampler'):null;
    await step('before:'+identity.imageId,()=>collector.checkpoint(identity.imageId,'before-exposure',{deadlineParentMs,threadProbe:worker?.threadProbe??(identity.role==='parent'?parentProbe:null),loader:worker?.loader??(identity.role==='parent'?parent.client:null)}),deadlineParentMs);
   }
   return {ready:true,nativePending:true,complete:false};
  },
  async afterDrain({deadlineParentMs}){
   ready(true);check(before&&!after,'AFTER_ONCE');after=true;
   for(const identity of identities.values())if(!ephemeral.includes(identity.role)){
    const worker=identity.role==='sql-worker'?workers.get('worker'):identity.role==='resource-worker'?workers.get('sampler'):null;
    await step('after:'+identity.imageId,()=>collector.checkpoint(identity.imageId,'after-drain',{deadlineParentMs,threadProbe:worker?.threadProbe??(identity.role==='parent'?parentProbe:null),loader:worker?.loader??(identity.role==='parent'?parent.client:null)}),deadlineParentMs,true);
   }
   return {ready:true,nativePending:true,complete:false};
  },
  // Same-host typed parent facade (all 15 methods + fenceNormalControl + sealBridgeEvidence)
  beginCreate(request){ready(isCleanupProfile(request?.profile));return bridge.beginCreate(request);},
  acquisitionArm(request){const allow=isCleanupProfile(request?.profile);ready(allow);return step('arm:'+request.launchKey,()=>bridge.acquisitionArm(request),request.deadlineMs,allow);},
  acquisitionBind(request){const allow=isCleanupProfile(request?.profile);ready(allow);return step('bind:'+request.launchKey,()=>bridge.acquisitionBind(request),request.deadlineMs,allow);},
  acquisitionClockSample(){ready(true);return bridge.acquisitionClockSample();},
  prepareOwnedDirectory(args){ready();return step('prepare-dir',()=>bridge.prepareOwnedDirectory(args),args.deadlineParentMs);},
  async inspectOwnedPostgres(args){
   ready();
   const res=await step('inspect-postgres',()=>bridge.inspectOwnedPostgres(args),args.deadlineParentMs);
   adoptedPostgres=structuredClone(res);
   return res;
  },
  readHeldPowerOutput(args){ready();return step('power-output',()=>bridge.readHeldPowerOutput(args),args.deadlineParentMs);},
  verifyHelperJob(args){ready();return step('verify-helper-job',()=>bridge.verifyHelperJob(args),args.deadlineParentMs);},
  async lockWorkloadCutoff({context:reqCtx,cutoffParentMs}){
   ready(true);
   check(sameContext(reqCtx,p.context)&&Number.isFinite(cutoffParentMs),'CUTOFF_INPUT');
   if(workloadCutoff!==null)check(workloadCutoff===cutoffParentMs,'CUTOFF_RESET');
   const ack=await step('lock-cutoff',()=>bridge.lockWorkloadCutoff({context:reqCtx,cutoffParentMs,parentDomain:context.parentDomain}),cutoffParentMs,true);
   workloadCutoff=cutoffParentMs;
   return ack;
  },
  async fenceNormalControl({deadlineParentMs}){
   ready(true);
   const res=await step('fence-normal',()=>bridge.fenceNormalControl({deadlineParentMs}),deadlineParentMs,true);
   normalFenced=structuredClone(res);
   return res;
  },
  async stopOwnedPostgres({context:reqCtx,cluster=null,mode='normal',normalStopLaunchKey=null,cutoffParentMs,emergencyMeta=null}){
   ready(true);
   const res=await step('stop-postgres',()=>bridge.stopOwnedPostgres({context:reqCtx,cluster,mode,normalStopLaunchKey,cutoffParentMs}),cutoffParentMs,true);
   postgresStop=structuredClone(res);
   if(mode==='emergency'&&emergencyMeta)emergencySummary=structuredClone(emergencyMeta);
   return res;
  },
  verifyWorkloadScope({context:reqCtx,cutoffParentMs,launchToken=null,emergencyProof=null}){
   ready(true);
   check(sameContext(reqCtx,p.context)&&workloadCutoff!==null&&cutoffParentMs===workloadCutoff,'SCOPE_CUTOFF');
   const observedParentMs=clock.now();
   check(observedParentMs>=0&&observedParentMs<cutoffParentMs,'SCOPE_TIME');
   const threads=[...workerStopsMeta.values()].map(x=>structuredClone(x));
   const pgClean=!!(postgresStop?.stopped===true&&postgresStop.pidFileAbsent===true&&postgresStop.listenerAbsent===true&&postgresStop.postmasterExited===true);
   const workersClean=threads.length===workers.size&&threads.every(t=>t.exitObserved===true&&t.exitThreadId===t.threadId&&[0,1].includes(t.exitCode)&&t.unresolvedRpc===0&&t.transportEvidenceVerified===true&&t.transportFailed===false&&t.portClosed===true&&Array.isArray(t.issues)&&t.issues.length===0);
   const hostProof={
    kind:'typed-acquisition-host-v1',
    ownershipProtocol:'typed-acquisition-v1',
    pid:p.broker.pid,
    creationFileTime:p.broker.creationFileTime,
    nonce:p.broker.nonce,
    imageSha256:p.broker.imageSha256,
    imageFileId:p.broker.imageFileId,
    containerId:p.broker.containerId,
    handleLeaseId:p.broker.handleLeaseId,
    planSha256:p.planSha256
   };
   const pgProof=adoptedPostgres?{
    kind:'typed-pg-stop-v1',
    runId:p.context.runId,
    launchToken:launchToken??threads[0]?.launchToken??null,
    ownerSha256:p.cluster.markerSha256,
    dataDir:p.cluster.dataDir,
    postmasterPid:adoptedPostgres.identity.pid,
    postmasterIdentity:structuredClone(adoptedPostgres.identity),
    ownerMarkerVerified:true,
    startupConfirmed:true,
    stopped:postgresStop?.stopped===true,
    pidFileAbsent:postgresStop?.pidFileAbsent===true,
    listenerAbsent:postgresStop?.listenerAbsent===true,
    postmasterExited:postgresStop?.postmasterExited===true,
    normalShutdownInvoked:postgresStop?.normalShutdownInvoked===true,
    normalStopLaunchKey:postgresStop?.normalStopLaunchKey??null,
    normalStopIdentity:postgresStop?.normalStopIdentity?structuredClone(postgresStop.normalStopIdentity):null,
    fallbackJobTerminated:postgresStop?.fallbackJobTerminated===true,
    mode:postgresStop?.mode??'normal'
   }:null;
   const effectiveEmergency=emergencyProof?structuredClone(emergencyProof):(emergencySummary?structuredClone(emergencySummary):null);
   const emergencyClean=postgresStop?.mode!=='emergency'||Boolean(effectiveEmergency?.verified===true&&effectiveEmergency.pending===false&&effectiveEmergency.originalFileUnavailable===false&&effectiveEmergency.normalCapabilityRevoked===true&&typeof effectiveEmergency.proofSha256==='string'&&/^[a-f0-9]{64}$/.test(effectiveEmergency.proofSha256));
   const scopeHealthy=pgClean&&workersClean&&emergencyClean&&!faults.length;
   return Object.freeze({
    coordinatorOwnership:'typed-acquisition-v1',
    runId:context.runId,
    generation:context.generation,
    scopeToken:context.scopeToken,
    parentDomain:context.parentDomain,
    context:structuredClone(p.context),
    cutoffParentMs,
    observedParentMs,
    unresolvedContainers:scopeHealthy?0:1,
    heldWorkloadEvidenceConsistent:scopeHealthy,
    hostIdentity:structuredClone(p.broker),
    host:hostProof,
    postgres:pgProof,
    threads,
    emergency:effectiveEmergency,
    complete:false,
    physicalQualified:false
   });
  },
  verifyWorkloadBinding(binding){
   assertActive();
   check(phase!=='new'&&!faults.length,'BINDING_NOT_READY');
   if(verifyBinding)return verifyBinding(binding);
   check(isPgCpu1SourceClosure(binding)&&(!sourceBinding||binding.manifestSha256===sourceBinding.manifestSha256),'SOURCE_BINDING');
   return {stable:true,manifestSha256:binding.manifestSha256};
  },
  pump(options){ready(true);return bridge.pump(options);},
  sealBridgeEvidence(){throw Error('PGCPU1_TYPED_SESSION_V7_AUTOMATIC_SEAL_ONLY');},
  close({deadlineParentMs,exposureStartParentMs=null,exposureEndParentMs=null}){
   if(closing){check(cutoff===deadlineParentMs,'CUTOFF_RESET');return closing;}
   check(Number.isFinite(deadlineParentMs)&&deadlineParentMs>=0&&deadlineParentMs<=clock.now()+5000,'CUTOFF');
   if(workloadCutoff!==null)check(deadlineParentMs===workloadCutoff,'CLOSE_CUTOFF_MISMATCH');
   cutoff=deadlineParentMs;phase='closing';
   const workerStops=[...workers.values()].map(worker=>{try{return worker.close({deadlineParentMs:cutoff});}catch(e){return Promise.reject(e);}});
   if(parent?.snapshot().pendingImport)try{parent.close();}catch(e){fault(e);}
   closing=Promise.resolve().then(async()=>{
    const releases=[];let controlClosed=false;
    const join=async(label,promise)=>{try{const value=await bound(promise,cutoff,label);releases.push({label,ok:(value?.cleanupComplete===true||value?.closed===true||value?.evidenceConsistent===true||value?.transportClosed===true)&&(!value.issues||value.issues.length===0)&&(!value.faults||value.faults.length===0),value});return value;}catch(e){fault(e);releases.push({label,ok:false,error:e.message});return null;}};
    const workerJoin=Promise.all(workerStops.map((v,i)=>join('worker-stop:'+i,v)));
    if(starting)await join('startup-join',starting.then(()=>({closed:true}),e=>({closed:true,startError:e.message})));
    await workerJoin;
    if(bridge){const v=await join('bridge-close',bridge.finalize({cutoffMs:cutoff}));controlClosed=v?.evidenceConsistent===true;}
    try{
     check(clock.now()<cutoff,'ACQUISITION_CUTOFF');
     const built=buildRequiredAcquisitionSealV2({plan:boundPlan,policy:boundPolicy,journal:boundJournal,catalogBytes,catalogSha256,observer,bridge,pipe:control.pipe,adoptedPostgres,clock,cutoffParentMs:cutoff});
     const seal=await bound(bridge.sealEvidence(built.input),cutoff,'acquisition-seal');
     check(clock.now()<cutoff&&seal.metadataConsistent===true,'ACQUISITION_SEAL');
     collector.registerHeldDescendants({ledger:built.ledger,plan:boundPlan,policy:boundPolicy,graph:built.graph,cutoffParentMs:cutoff});
     const evidenceBytes=encodeRequiredAcquisitionSealV2({context,cutoffParentMs:cutoff,input:built.input,bridge,seal,sources:built.sources});
     check(evidenceBytes.length<=16777216&&clock.now()<cutoff,'ACQUISITION_BUDGET_OR_DEADLINE');
     acquisition={evidenceBytes,evidenceSha256:hash(evidenceBytes),metadataConsistent:true};
    }catch(e){
     fault(e);acquisition=null;
     try{const evidenceBytes=encodeFailedAcquisitionSealV2({context,cutoffParentMs:cutoff,bridge,observer,pipe:control?.pipe,journal:boundJournal,faults});check(evidenceBytes.length<=16777216,'ACQUISITION_FAILURE_BUDGET');acquisition={evidenceBytes,evidenceSha256:hash(evidenceBytes),metadataConsistent:false};}catch(retainError){fault(retainError);}
    }
    let runtime=null;
    if(collector){try{runtime=await bound(collector.finalize({deadlineParentMs:cutoff,exposureStartParentMs,exposureEndParentMs}),cutoff,'runtime-finalize');}catch(e){fault(e);}}
    try{const residual=closeOwned({deadlineParentMs:cutoff});await Promise.all(residual.map((v,i)=>join('owned-close:'+i,Promise.resolve(v).then(values=>{const list=Array.isArray(values)?values:[values];return {closed:list.every(x=>x?.evidenceConsistent===true||x?.transportClosed===true)};}))));}catch(e){fault(e);}
    try{const proof=parent?.close();if(proof)releases.push({label:'parent-close',ok:proof.closed===true,value:proof});}catch(e){fault(e);releases.push({label:'parent-close',ok:false,error:e.message});}
    const settled=ops.every(o=>o.state!=='pending'),cleanupComplete=settled&&releases.length>0&&releases.every(r=>r.ok)&&clock.now()<cutoff;
    closed={closed:cleanupComplete,metadataConsistent:acquisition?.metadataConsistent===true&&cleanupComplete&&controlClosed&&before&&after&&faults.length===0&&runtime?.savedEvidenceConsistent===true&&runtime.metadataConsistent===true,cutoffParentMs:cutoff,exposureStartParentMs,exposureEndParentMs,finalizedBeforeCooldown:clock.now()<cutoff,runtime,releases,complete:false,physicalQualified:false,faults:[...faults]};
    phase='closed';
    return {...structuredClone(closed),runtime:runtime?{...runtime,evidenceBytes:Buffer.from(runtime.evidenceBytes)}:null};
   });
   return closing;
  },
  capture(){
   check(closed&&closing,'CAPTURE_BEFORE_CLOSE');
   if(!cached){
    const payload={format:'pgcpu1-typed-campaign-runtime-v6',context,cutoffParentMs:cutoff,exposureStartParentMs:closed.exposureStartParentMs,exposureEndParentMs:closed.exposureEndParentMs,metadataConsistent:closed.metadataConsistent,cleanupComplete:closed.closed,sourceRuntime:closed.runtime?evidenceJsonRecipeV2(closed.runtime.evidenceBytes):null,sourceRuntimeSha256:closed.runtime?.evidenceSha256??null,acquisitionSealConsistent:acquisition?.metadataConsistent===true,sourceAcquisition:acquisition?evidenceJsonRecipeV2(acquisition.evidenceBytes):null,sourceAcquisitionSha256:acquisition?.evidenceSha256??null,releases:closed.releases,operations:ops,faults,complete:false,physicalQualified:false};
    const evidenceBytes=encodeEvidenceDagV2(payload);check(evidenceBytes.length<=16777216,'CAPTURE_BUDGET');
    cached={evidenceBytes,evidenceSha256:hash(evidenceBytes),savedEvidenceConsistent:closed.metadataConsistent,metadataConsistent:closed.metadataConsistent,complete:false,physicalQualified:false};
   }
   return {...cached,evidenceBytes:Buffer.from(cached.evidenceBytes)};
  },
  snapshot(){return {phase,before,after,context:structuredClone(context),cutoffParentMs:cutoff,workloadCutoffParentMs:workloadCutoff,normalFenced:structuredClone(normalFenced),identities:structuredClone([...identities.values()]),workers:[...workers.values()].map(w=>w.snapshot()),parent:parent?.snapshot()??null,bridge:bridge?.snapshot()??null,collector:collector?.snapshot()??null,operations:structuredClone(ops),faults:[...faults],closed:closed?.closed??false,metadataConsistent:closed?.metadataConsistent??false,acquisitionSealConsistent:acquisition?.metadataConsistent===true,physicalQualified:false};},
  raw(){return {observer:observer?.raw()??null,bridge:bridge?.raw()??null};}
 });
 sessions.set(api,{testOnly,context});
 return api;
}

export function createTypedCampaignSessionForTestV7(options){
 check(options.kind==='offline-test','TEST_ONLY');
 return create({...options,testOnly:true,grant:null,assertActive:()=>{}});
}
export function createNativeTypedCampaignSessionV7({executionPermit,observationGrant,sourceBinding,catalogBytes,catalogSha256,trust,clock}){
 assertPgCpu1CellPermit(executionPermit,{action:'verify',native:true});verifyPgCpu1CellSource(executionPermit);
 const s=verifyPgCpu1ObservationGrant(observationGrant,{native:true,parentOnly:true});
 assertPgCpu1ParentClock(clock,{...clock,native:true});
 check(pgCpu1CellInput(executionPermit,'tdh-catalog').sha256===catalogSha256,'CATALOG_PIN');
 check(isPgCpu1SourceClosure(sourceBinding)&&sourceBinding.manifestSha256===pgCpu1CellInput(executionPermit,'source-closure').sha256,'SOURCE_BINDING');
 const context={...s.context,sessionId:observationGrant.sessionId};
 return create({
  context,ownerPid:executionPermit.ownerPid,grant:observationGrant,sourceBinding,catalogBytes,catalogSha256,trust,clock,testOnly:false,
  assertActive:()=>{assertPgCpu1CellPermit(executionPermit,{action:'sample',native:true});verifyPgCpu1CellSource(executionPermit);},
  verifyBinding:binding=>{verifyPgCpu1CellSource(executionPermit);check(isPgCpu1SourceClosure(binding)&&binding.manifestSha256===sourceBinding.manifestSha256,'SOURCE_BINDING');return {stable:true,manifestSha256:binding.manifestSha256};},
  openObserver:o=>createNativeObserverRpcV3({executionPermit,observationGrant,clock,...o}),
  openControl:({observer,deadlineParentMs})=>createNativeAcquisitionPipeV9({executionPermit,observationGrant,observationTransport:observer,clock,deadlineMs:deadlineParentMs}),
  makeParent:({observer})=>createPgCpu1OwnedParentBootstrapV3({grant:observationGrant,nativeTransport:observer,clock}),
  makeParentProbe:({identity})=>createParentRuntimeThreadProbeV1({executionPermit,identity,context,clock}),
  makeWorker:o=>createNativeTypedRuntimeWorkerV2({executionPermit,observationGrant,clock,...o}),
  makeBinding:({control,parentEntry})=>{
   const fn=parentEntry.bindTypedPgCpu1AcquisitionV6;
   check(typeof fn==='function','BINDING_ENTRY');
   return fn({startup:control.startup,profiles:control.profiles,normalStop:control.normalStop,context,executionPermit});
  },
  closeOwned:({deadlineParentMs})=>[closeNativeAcquisitionHostsV9({executionPermit,deadlineMs:deadlineParentMs}),closeOwnedObserverRpcsV3({executionPermit,deadlineParentMs})]
 });
}
export function assertTypedCampaignSessionV7(session,{native=false}={}){
 const s=sessions.get(session);check(s&&(!native||!s.testOnly),'PRIVATE_SESSION');return s;
}
