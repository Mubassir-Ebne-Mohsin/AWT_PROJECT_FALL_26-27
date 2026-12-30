/** Bound control provider v6: same single typed host for leases, owned directory,
 * held PostgreSQL descendant adoption, bounded power output, helper Job proof, cutoff lock, and emergency fence. */
import {inspectAcquisitionPlan,encodeAcquisitionDto as enc,acquisitionHash as sha,fields,demand,validateIdentity,sameContext,pathKey,qpc} from './pgcpu1-acquisition-plan-v1.mjs';
import {acquisitionPipeBindingV6} from './pgcpu1-acquisition-private-pipe-v6.mjs';
import {assertAcquisitionProcessDecoder} from './pgcpu1-acquisition-process-decoder-v1.mjs';

const same=(a,b)=>enc(a).equals(enc(b));

/** Non-self-referential canonical ownership-marker bytes and SHA-256 (never embeds markerSha256). */
export function computePgCpu1OwnershipMarkerV1({context,clusterKey,dataDir,port=55470}){
 demand(context&&typeof clusterKey==='string'&&clusterKey.length>0&&typeof dataDir==='string'&&dataDir.length>0&&port===55470,'PROVIDER_MARKER_INPUT');
 const bytes=enc({format:'pgcpu1-owned-cluster-marker-v1',context,clusterKey,dataDir:pathKey(dataDir),port});
 return Object.freeze({bytes,sha256:sha(bytes)});
}

export function createAcquisitionHostProviderV6({pipe,plan,policy,decoder,clock}){
 const state=acquisitionPipeBindingV6(pipe,plan,policy);
 const p=inspectAcquisitionPlan(plan);
 assertAcquisitionProcessDecoder(decoder,plan);
 const keys=new Map(),leases=[];
 let dirPrepared=false,preparedMarkerFileId=null,adoptedPostgres=null,cutoffLocked=null,normalFenced=null;
 const delay=(deadlineMs)=>new Promise((resolve,reject)=>{
  const left=deadlineMs-clock.now();
  if(left<=0){reject(Error('PGCPU1_ACQUISITION_PROVIDER_TIMEOUT'));return;}
  clock.setTimer(resolve,Math.min(10,left));
 });
 return Object.freeze({
  engineeringOnly:state.testOnly,
  clockSample(){return pipe.clockSample();},
  beginCreate(request){
   acquisitionPipeBindingV6(pipe,plan,policy);
   demand(request.planSha256===p.planSha256&&!keys.has(request.launchKey),'PROVIDER_REQUEST');
   const profile=p.profiles.find(x=>x.id===request.profile);
   demand(!!profile,'PROVIDER_PROFILE');
   if(request.profile==='emergency-stop')demand(normalFenced?.normalCapabilityRevoked===true,'PROVIDER_EMERGENCY_UNFENCED');
   if(request.profile==='pgctl-start')demand(!normalFenced,'PROVIDER_NORMAL_FENCED');
   const meta={launchKey:request.launchKey,profile:request.profile,identity:null};
   keys.set(request.launchKey,meta);
   let created=null,identity=null,resumeQpc=null,fenced=false,closed=false;
   const invoke=(op,data,deadlineMs)=>pipe.invoke(op,{launchKey:request.launchKey,deadlineQpc:pipe.toQpc(deadlineMs),...data},{deadlineMs});
   const lease=Object.freeze({
    created({deadlineMs}){
     demand(!fenced&&!closed,'PROVIDER_FENCED');
     if(!created)created=invoke('create',{profile:request.profile},deadlineMs).then(r=>{
      identity=structuredClone(r.identity);meta.identity=structuredClone(r.identity);
      decoder.registerRoot(request.launchKey,identity);return r;
     });
     return created;
    },
    readHeldIdentity({deadlineMs}){demand(identity&&!fenced&&!closed,'PROVIDER_UNCREATED');return invoke('identity',{},deadlineMs);},
    async resume({identity:held,deadlineMs}){
     demand(identity&&!resumeQpc&&!fenced&&!closed&&same(held,identity),'PROVIDER_RESUME_ONCE');
     resumeQpc='pending';
     const r=await invoke('resume',{identity,ownershipReady:true},deadlineMs);
     resumeQpc=r.commitQpc;return r;
    },
    async exit({deadlineMs}){
     demand(identity&&resumeQpc&&resumeQpc!=='pending','PROVIDER_UNRESUMED');
     while(clock.now()<deadlineMs){
      demand(!fenced&&!closed,'PROVIDER_FENCED');
      const held=await invoke('poll',{},deadlineMs);
      fields(held,['identity','heldHandleSignaled','exitCode','exitObservedQpc']);
      demand(same(held.identity,identity),'PROVIDER_EXIT_IDENTITY');
      const event=decoder.lookupExit(identity,resumeQpc);
      if(held.heldHandleSignaled===true&&event)return {identity:structuredClone(identity),heldHandleSignaled:true,exitCode:held.exitCode,exitQpc:event.exitQpc};
      await delay(deadlineMs);
     }
     throw Error('PGCPU1_ACQUISITION_PROVIDER_EXIT_PENDING');
    },
    rawJobEvidence({cutoffMs}){demand(identity,'PROVIDER_ACCOUNTING_IDENTITY');return invoke('job-evidence',{},cutoffMs);},
    terminateJob({cutoffMs}){fenced=true;return created?invoke('terminate',{},cutoffMs):Promise.resolve();},
    async accounting({cutoffMs}){
     demand(identity,'PROVIDER_ACCOUNTING_IDENTITY');
     const a=await invoke('accounting',{},cutoffMs);
     fields(a,['containerId','totalProcesses','activeProcesses','totalTerminatedProcesses','limitEvidencePending']);
     demand(a.limitEvidencePending===false,'PROVIDER_LIMIT_EVIDENCE_PENDING');
     throw Error('PGCPU1_ACQUISITION_PROVIDER_REQUIRES_LIMIT_EVENT_JOIN');
    },
    close({cutoffMs}){fenced=true;closed=true;return created?invoke('release',{},cutoffMs):Promise.resolve({handlesClosed:true});}
   });
   leases.push(lease);return lease;
  },
  async prepareOwnedDirectory({context,cluster,ownedRoot,database,deadlineParentMs}){
   acquisitionPipeBindingV6(pipe,plan,policy);
   demand(!dirPrepared&&sameContext(context,p.context)&&pathKey(ownedRoot)===pathKey(p.ownedRoot)&&pathKey(cluster.dataDir)===pathKey(p.cluster.dataDir)&&cluster.markerSha256===p.cluster.markerSha256&&database?.host==='127.0.0.1'&&database?.port===55470,'PROVIDER_DIR_INPUT');
   const expectedMarker=computePgCpu1OwnershipMarkerV1({context:p.context,clusterKey:p.cluster.key,dataDir:p.cluster.dataDir,port:database.port});
   demand(expectedMarker.sha256===p.cluster.markerSha256,'PROVIDER_MARKER_PIN');
   const r=await pipe.invoke('prepare-dir',{ownedRoot,dataDir:cluster.dataDir,markerSha256:cluster.markerSha256,port:database.port,deadlineQpc:pipe.toQpc(deadlineParentMs)},{deadlineMs:deadlineParentMs});
   fields(r,['dataDir','ownerSha256','markerFileId','markerBytesSha256','ownerMarkerVerified','portFree','observedQpc']);
   qpc(r.observedQpc);
   demand(r.ownerMarkerVerified===true&&typeof r.markerFileId==='string'&&r.markerFileId.length>0&&r.markerFileId.length<=128&&r.markerBytesSha256===expectedMarker.sha256&&r.ownerSha256===expectedMarker.sha256&&pathKey(r.dataDir)===pathKey(p.cluster.dataDir)&&r.portFree===true,'PROVIDER_DIR_PROOF');
   dirPrepared=true;
   preparedMarkerFileId=r.markerFileId;
   return structuredClone(r);
  },
  async inspectOwnedPostgres({context,ancestor,expectedImage,cluster,deadlineParentMs}){
   acquisitionPipeBindingV6(pipe,plan,policy);
   demand(dirPrepared&&preparedMarkerFileId&&!adoptedPostgres&&sameContext(context,p.context)&&pathKey(cluster.dataDir)===pathKey(p.cluster.dataDir)&&cluster.markerSha256===p.cluster.markerSha256&&expectedImage?.sha256===p.postgresImage.sha256&&expectedImage?.imageFileId===p.postgresImage.imageFileId,'PROVIDER_PG_INPUT');
   const slot=[...keys.values()].find(x=>x.profile==='pgctl-start'&&x.identity&&same(x.identity,ancestor));
   demand(!!slot,'PROVIDER_PG_ANCESTOR');
   const r=await pipe.invoke('adopt-postgres',{launchKey:slot.launchKey,ancestor,expectedImagePath:p.postgresImage.path,expectedImageSha256:p.postgresImage.sha256,expectedImageFileId:p.postgresImage.imageFileId,deadlineQpc:pipe.toQpc(deadlineParentMs)},{deadlineMs:deadlineParentMs});
   fields(r,['identity','ancestor','dataDir','ownerSha256','markerFileId','database','heldDescendantVerified','observedQpc']);
   validateIdentity(r.identity);validateIdentity(r.ancestor);qpc(r.observedQpc);
   demand(same(r.ancestor,ancestor)&&r.heldDescendantVerified===true&&r.markerFileId===preparedMarkerFileId&&r.identity.imageSha256===p.postgresImage.sha256&&r.identity.imageFileId===p.postgresImage.imageFileId&&r.identity.containerId===ancestor.containerId&&r.ownerSha256===p.cluster.markerSha256&&pathKey(r.dataDir)===pathKey(p.cluster.dataDir)&&r.database?.host==='127.0.0.1'&&r.database.port===55470&&r.database.user==='sf_pgcpu1'&&r.database.database==='sf_pgcpu1','PROVIDER_PG_PROOF');
   adoptedPostgres=structuredClone(r);
   return structuredClone(r);
  },
  async readHeldPowerOutput({launchKey,identity,maxBytes,deadlineParentMs}){
   acquisitionPipeBindingV6(pipe,plan,policy);
   demand(Number.isSafeInteger(maxBytes)&&maxBytes>0&&maxBytes<=1024,'PROVIDER_POWER_CAP');
   const slot=keys.get(launchKey);
   demand(slot&&slot.profile==='power-helper'&&slot.identity&&same(slot.identity,identity),'PROVIDER_POWER_LEASE');
   const r=await pipe.invoke('power-output',{launchKey,maxBytes,deadlineQpc:pipe.toQpc(deadlineParentMs)},{deadlineMs:deadlineParentMs});
   fields(r,['identity','stdout','stderr','bytes','truncated','observedQpc']);
   validateIdentity(r.identity);qpc(r.observedQpc);
   demand(same(r.identity,identity)&&typeof r.stdout==='string'&&typeof r.stderr==='string'&&r.truncated===false&&Number.isSafeInteger(r.bytes)&&r.bytes===Buffer.byteLength(r.stdout)+Buffer.byteLength(r.stderr)&&r.bytes<=maxBytes,'PROVIDER_POWER_OUTPUT');
   return structuredClone(r);
  },
  async verifyHelperJob({launchKey,identity,deadlineParentMs}){
   acquisitionPipeBindingV6(pipe,plan,policy);
   const slot=keys.get(launchKey);
   demand(slot&&slot.profile==='power-helper'&&slot.identity&&same(slot.identity,identity),'PROVIDER_HELPER_LEASE');
   const r=await pipe.invoke('verify-helper-job',{launchKey,deadlineQpc:pipe.toQpc(deadlineParentMs)},{deadlineMs:deadlineParentMs});
   fields(r,['identity','rootExited','exitCode','verified','activeProcesses','totalProcesses','totalTerminatedProcesses','limitViolations','remainingPids','observedQpc']);
   validateIdentity(r.identity);qpc(r.observedQpc);
   demand(same(r.identity,identity)&&r.rootExited===true&&r.exitCode===0&&r.verified===true&&r.activeProcesses===0&&r.limitViolations===0&&Array.isArray(r.remainingPids)&&r.remainingPids.length===0&&Number.isSafeInteger(r.totalProcesses)&&r.totalProcesses>=1,'PROVIDER_HELPER_JOB');
   return structuredClone(r);
  },
  async lockWorkloadCutoff({context,cutoffParentMs,parentDomain}){
   acquisitionPipeBindingV6(pipe,plan,policy);
   demand(sameContext(context,p.context)&&Number.isFinite(cutoffParentMs)&&cutoffParentMs>clock.now()&&cutoffParentMs-clock.now()<=5000,'PROVIDER_CUTOFF_INPUT');
   if(cutoffLocked!==null)demand(cutoffLocked.cutoffParentMs===cutoffParentMs,'PROVIDER_CUTOFF_RESET');
   const cutoffQpc=pipe.toQpc(cutoffParentMs);
   const r=await pipe.invoke('lock-cutoff',{cutoffQpc,deadlineQpc:cutoffQpc},{deadlineMs:cutoffParentMs});
   fields(r,['cutoffQpc','observedQpc','locked']);
   qpc(r.observedQpc);demand(r.locked===true&&r.cutoffQpc===cutoffQpc,'PROVIDER_CUTOFF_PROOF');
   const nativeCutoffParentMs=Math.min(cutoffParentMs,pipe.fromQpc(r.cutoffQpc));
   demand(Number.isFinite(nativeCutoffParentMs)&&nativeCutoffParentMs<=cutoffParentMs&&nativeCutoffParentMs>clock.now(),'PROVIDER_CUTOFF_TIME');
   cutoffLocked={parentDomain,cutoffParentMs,nativeCutoffParentMs,cutoffQpc:r.cutoffQpc,observedQpc:r.observedQpc,locked:true};
   return structuredClone(cutoffLocked);
  },
  async fenceNormalControl({deadlineParentMs}){
   acquisitionPipeBindingV6(pipe,plan,policy);
   demand(cutoffLocked!==null,'PROVIDER_FENCE_CUTOFF_REQUIRED');
   const r=await pipe.invoke('fence-normal',{deadlineQpc:pipe.toQpc(deadlineParentMs)},{deadlineMs:deadlineParentMs});
   fields(r,['normalCapabilityRevoked','originalFileUnavailable','original','fencedQpc','deniedNormalStopCount']);
   qpc(r.fencedQpc);
   fields(r.original,['path','sha256','present','unchanged']);
   const normal=p.profiles.find(x=>x.id==='pgctl-start');
   demand(r.normalCapabilityRevoked===true&&r.originalFileUnavailable===false&&pathKey(r.original.path)===pathKey(normal.path)&&r.original.sha256===normal.sha256&&r.original.present===true&&r.original.unchanged===true&&r.deniedNormalStopCount===0,'PROVIDER_FENCE_PROOF');
   normalFenced=structuredClone(r);
   return structuredClone(r);
  },
  async stopOwnedPostgres({context,mode='normal',cutoffParentMs}){
   acquisitionPipeBindingV6(pipe,plan,policy);
   demand(sameContext(context,p.context)&&(mode==='normal'||mode==='emergency')&&Number.isFinite(cutoffParentMs)&&cutoffParentMs>clock.now(),'PROVIDER_STOP_INPUT');
   if(mode==='normal')demand(!normalFenced,'PROVIDER_NORMAL_STOP_FENCED');
   if(mode==='emergency')demand(normalFenced?.normalCapabilityRevoked===true,'PROVIDER_EMERGENCY_NOT_FENCED');
   const r=await pipe.invoke('stop-postgres',{mode,deadlineQpc:pipe.toQpc(cutoffParentMs)},{deadlineMs:cutoffParentMs});
   fields(r,['mode','normalShutdownInvoked','normalShutdownExitCode','fallbackJobTerminated','markerVerified','markerFileId','ownerSha256','stopped','pidFileAbsent','listenerAbsent','postmasterExited','observedQpc']);
   qpc(r.observedQpc);
   const normalOk=mode==='normal'?(r.normalShutdownInvoked===true&&r.normalShutdownExitCode===0):(r.normalShutdownInvoked===false&&r.normalShutdownExitCode===null);
   const markerOk=r.markerVerified===true&&r.markerFileId===preparedMarkerFileId&&r.ownerSha256===p.cluster.markerSha256;
   demand(r.mode===mode&&normalOk&&markerOk&&r.fallbackJobTerminated===false&&r.stopped===true&&r.pidFileAbsent===true&&r.listenerAbsent===true&&r.postmasterExited===true,'PROVIDER_STOP_PROOF');
   return structuredClone(r);
  },
  snapshot(){
   return {leases:leases.length,dirPrepared,adoptedPostgres:!!adoptedPostgres,cutoffLocked:structuredClone(cutoffLocked),normalFenced:structuredClone(normalFenced),engineeringOnly:state.testOnly,complete:false,nativePending:true};
  }
 });
}
