/** Truthful planned emergency proof. Metadata consistency never grants native acceptance. */
import {inspectAcquisitionPlan,decodeAcquisitionDto,encodeAcquisitionDto,acquisitionHash,fields,demand,validateContext,sameContext,isHash,isTime,pathKey,qpc} from './pgcpu1-acquisition-plan-v1.mjs';
import {createAcquisitionJournal,assertAcquisitionJournalPlan} from './pgcpu1-acquisition-journal-v1.mjs';
import {inspectAcquisitionDescendants} from './pgcpu1-descendants-v1.mjs';
const proofs=new WeakMap();const same=(a,b)=>encodeAcquisitionDto(a).equals(encodeAcquisitionDto(b));
export function validateAcquisitionEmergencyProof({plan,journal,descendants,window,proofBytes,proofSha256}){
 const p=inspectAcquisitionPlan(plan),j=assertAcquisitionJournalPlan(journal,plan),g=inspectAcquisitionDescendants(descendants,plan);
 fields(window,['trafficStartMs','fixedDrainMs','cleanupLockedMs','cutoffMs']);
 demand(Object.values(window).every(isTime)&&window.trafficStartMs<window.fixedDrainMs&&window.fixedDrainMs<=window.cleanupLockedMs&&window.cleanupLockedMs<window.cutoffMs&&window.cutoffMs<=window.cleanupLockedMs+5000&&window.cutoffMs===j.cutoff&&window.cleanupLockedMs===j.cleanupLockedMs&&!j.invalid,'EXERCISE_WINDOW');
 demand(isHash(proofSha256)&&acquisitionHash(proofBytes)===proofSha256,'EXERCISE_BYTES');const e=decodeAcquisitionDto(proofBytes,131072);
 fields(e,['format','context','planSha256','traceSha256','reason','originalFileUnavailable','original','copy','fence','cluster','emergencyFrames','result','accounting']);validateContext(e.context);
 demand(e.format==='pgcpu1-planned-emergency-exercise-proof-v2'&&sameContext(e.context,p.context)&&e.planSha256===p.planSha256&&e.traceSha256===g.traceSha256&&e.reason==='EXERCISE_NORMAL_CONTROL_CAPABILITY_FENCED'&&e.originalFileUnavailable===false,'EXERCISE_SCOPE');
 const normal=p.profiles.find(x=>x.id==='pgctl-start'),copy=p.profiles.find(x=>x.id==='emergency-stop');
 fields(e.original,['path','sha256','present','unchanged']);demand(pathKey(e.original.path)===pathKey(normal.path)&&e.original.sha256===normal.sha256&&e.original.present===true&&e.original.unchanged===true,'EXERCISE_ORIGINAL');
 fields(e.copy,['path','sha256','imageFileId','dependenciesSha256','preparedMs']);demand(pathKey(e.copy.path)===pathKey(copy.path)&&e.copy.sha256===copy.sha256&&e.copy.imageFileId===copy.imageFileId&&e.copy.dependenciesSha256===copy.dependenciesSha256&&isTime(e.copy.preparedMs)&&e.copy.preparedMs<window.trafficStartMs,'EXERCISE_PREARM');
 fields(e.fence,['atMs','normalCapabilityRevoked','deniedNormalRequestMs','normalNativeStopInvocationsAfterFence']);
 demand(isTime(e.fence.atMs)&&e.fence.atMs>=window.cleanupLockedMs&&e.fence.normalCapabilityRevoked===true&&isTime(e.fence.deniedNormalRequestMs)&&e.fence.deniedNormalRequestMs>=e.fence.atMs&&e.fence.normalNativeStopInvocationsAfterFence===0,'EXERCISE_FENCE');
 fields(e.cluster,['key','dataDir','markerSha256','postmaster']);demand(e.cluster.key===p.cluster.key&&pathKey(e.cluster.dataDir)===pathKey(p.cluster.dataDir)&&e.cluster.markerSha256===p.cluster.markerSha256&&same(e.cluster.postmaster,g.postmaster.identity),'EXERCISE_CLUSTER');
 demand(Array.isArray(e.emergencyFrames)&&e.emergencyFrames.length===6,'EXERCISE_ONCE');const emergency=createAcquisitionJournal(plan);
 for(const f of e.emergencyFrames){demand(f.profile==='emergency-stop'&&isTime(f.observedMs)&&f.observedMs>=e.fence.deniedNormalRequestMs&&f.observedMs<window.cutoffMs,'EXERCISE_CHILD_WINDOW');emergency.append(encodeAcquisitionDto(f));}
 const state=emergency.snapshot();demand(!state.invalid&&state.roots.length===1&&state.roots[0].index===5&&state.roots[0].exitCode===0,'EXERCISE_CHILD_EXIT');const child=state.roots[0];
 demand(!g.lifetimes.some(x=>x.identity.containerId===child.identity.containerId||x.identity.nonce===child.identity.nonce||x.identity.handleLeaseId===child.identity.handleLeaseId),'EXERCISE_IDENTITY_REUSE');
 demand(!g.lifetimes.some(x=>x.identity.pid===child.identity.pid&&qpc(x.exitQpc)+qpc(x.exitUncertaintyQpc??'0')>=qpc(child.createdQpc)),'EXERCISE_PID_OVERLAP');
 fields(e.result,['exitCode','stopped','pidFileAbsent','listenerAbsent','completedMs']);
 demand(e.result.exitCode===0&&e.result.stopped===true&&e.result.pidFileAbsent===true&&e.result.listenerAbsent===true&&isTime(e.result.completedMs)&&e.result.completedMs>=child.lastObservedMs&&e.result.completedMs<=g.completedMs&&e.result.completedMs<window.cutoffMs&&qpc(child.exitQpc)<=qpc(g.sealQpc),'EXERCISE_STOPPED');
 demand(qpc(child.resumeQpc)<qpc(g.postmaster.exitQpc)-qpc(g.postmaster.exitUncertaintyQpc??'0'),'EXERCISE_POSTMASTER_LIVE');
 demand(qpc(g.postmaster.exitQpc)+qpc(g.postmaster.exitUncertaintyQpc??'0')<=qpc(child.exitQpc),'EXERCISE_POSTMASTER_EXIT');
 fields(e.accounting,['containerId','totalProcesses','activeProcesses','limitViolations']);demand(e.accounting.containerId===child.identity.containerId&&e.accounting.totalProcesses===1&&e.accounting.activeProcesses===0&&e.accounting.limitViolations===0,'EXERCISE_ACCOUNTING');
 const token=Object.freeze({format:'pgcpu1-emergency-proof-contract-v2',metadataConsistent:true,complete:false,nativePending:true,physicalQualified:false});proofs.set(token,{plan,descendants,proofSha256,child:JSON.parse(JSON.stringify(child)),completedMs:e.result.completedMs});return token;
}
export function assertAcquisitionEmergencyProof(token,plan,descendants){const s=proofs.get(token);demand(s&&s.plan===plan&&s.descendants===descendants,'PRIVATE_EMERGENCY_PROOF');return Object.freeze({proofSha256:s.proofSha256,completedMs:s.completedMs});}
