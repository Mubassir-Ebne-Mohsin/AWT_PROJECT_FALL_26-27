/**
 * M3 cleanup-evidence validator (V2, additive). Wraps the frozen V1 whole-cell validator and independently
 * reconciles raw.cleanupComplete / cleanup timing with the DETAILED proofs the collectors actually emit:
 * endpoint (resource/echo worker), sampler, containment and (physical only) parent-broker cleanup.
 * It never mutates or repairs raw records and only ever ADDS rejection reasons.
 */
import {validateTimingCellV3} from './timing-r2-m3-collector.mjs';
import {packetR2,hashR2} from './timing-r2-core.mjs';
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const isObj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const emptyArray=v=>Array.isArray(v)&&v.length===0;
const EPS=1e-6;
/** Returns an array of unique human-readable reasons; empty only when every detailed proof affirms cleanup. Never throws. */
export function cleanupProofReasonsV2(plan,raw){
 try{return cleanupProofReasonsUnsafeV2(plan,raw);}catch{return ['cleanup proof: malformed evidence'];}
}
function cleanupProofReasonsUnsafeV2(plan,raw){
 const reasons=[],fail=r=>{if(!reasons.includes(r))reasons.push(r);};
 const limits=packetR2().limits,c=raw?.cleanup;
 if(!isObj(raw)){return ['cleanup proof: raw missing'];}
 const physical=raw.kind==='physical-timing-feasibility-r2',synthetic=raw.kind==='synthetic-timing-feasibility-r2';
 if(!physical&&!synthetic)fail('cleanup proof: raw kind');
 if(!isObj(c)){fail('cleanup proof: cleanup record missing');return reasons;}
 // --- shared cutoff and budget ---------------------------------------------------------------------
 const timesOk=['startedParent','deadlineParent','cleanupDeadlineEpochMs','finishedParent','durationMs'].every(k=>finite(c[k]))&&finite(raw.parentTimeOrigin);
 if(!timesOk)fail('cleanup proof: cutoff fields');
 else{
  if(c.finishedParent<c.startedParent)fail('cleanup proof: finish before start');
  if(Math.abs(c.durationMs-(c.finishedParent-c.startedParent))>1e-3)fail('cleanup proof: duration mismatch');
  if(c.durationMs<0||c.durationMs>limits.ownedCleanupMs)fail('cleanup proof: duration budget');
  if(c.deadlineParent<=c.startedParent||c.deadlineParent>c.startedParent+limits.ownedCleanupMs+EPS)fail('cleanup proof: cutoff budget');
  if(Math.abs(raw.parentTimeOrigin+c.deadlineParent-c.cleanupDeadlineEpochMs)>EPS)fail('cleanup proof: cutoff epoch');
  if(c.finishedParent>c.deadlineParent+EPS)fail('cleanup proof: finished after cutoff');
 }
 if(c.deadlineExceeded!==false)fail('cleanup proof: deadline not affirmatively met');
 const cutoff=c.cleanupDeadlineEpochMs;
 // --- endpoint (worker thread) proofs ---------------------------------------------------------------
 const endpoint=(name,proof,generation,needsCleanup)=>{
  if(!isObj(proof)){fail(name+' cleanup proof missing');return;}
  if(proof.closed!==true)fail(name+' not closed');
  if(proof.exited!==true)fail(name+' did not exit');
  if(proof.timedOut!==false)fail(name+' close timed out or unverified');
  if(proof.unresolvedRpc!==0)fail(name+' unresolved rpc');
  if(proof.lateMessages!==0)fail(name+' late messages');
  if(proof.failure!==null&&proof.failure!==undefined)fail(name+' close failure');
  const reply=proof.reply;
  if(!isObj(reply)||reply.type!=='closed')fail(name+' close reply missing');
  else{
   if(typeof generation!=='string'||reply.generation!==generation)fail(name+' close reply generation');
   if(needsCleanup)samplerProof(name+' sampler',reply.cleanup);
  }
 };
 // --- sampler proofs (resource-worker inner sampler and parent sampler) ----------------------------
 const samplerProof=(name,p)=>{
  if(!isObj(p)){fail(name+' cleanup proof missing');return;}
  if(p.closed!==true)fail(name+' not closed');
  if(p.cleanupComplete!==true)fail(name+' cleanup incomplete');
  if(p.timedOut===true)fail(name+' timed out');
  if(p.expiredBeforeReceipt===true)fail(name+' expired before receipt');
  if(!emptyArray(p.faults))fail(name+' faults');
  if(p.unverifiedQueries!==0)fail(name+' unverified query');
  if(!emptyArray(p.unresolvedScopeIds))fail(name+' unresolved scopes');
 };
 endpoint('resource worker',c.resource,raw.resourceWorkerGeneration,true);
 endpoint('echo worker',c.echo,raw.echoWorkerGeneration,false);
 samplerProof('parent',c.parentSampler);
 // --- containment ------------------------------------------------------------------------------------
 const k=c.containment;
 if(!isObj(k))fail('containment cleanup proof missing');
 else{
  if(k.cleanupComplete!==true)fail('containment cleanup incomplete');
  if(k.timedOut!==false)fail('containment timed out');
  if(!emptyArray(k.unresolvedScopeIds))fail('containment unresolved scopes');
  if(!emptyArray(k.quarantined))fail('containment quarantined');
  if(!finite(k.cleanupDeadlineEpochMs)||Math.abs(k.cleanupDeadlineEpochMs-cutoff)>EPS)fail('containment cutoff mismatch');
 }
 // --- aggregate reconciliation ------------------------------------------------------------------------
 if(raw.unresolvedRpcCount!==0)fail('cleanup proof: unresolved rpc count');
 if(raw.lateMessagesAfterClose!==0)fail('cleanup proof: late messages');
 if(isObj(c.resource)&&isObj(c.echo)&&raw.unresolvedRpcCount!==(c.resource.unresolvedRpc??0)+(c.echo.unresolvedRpc??0))fail('cleanup proof: rpc count disagreement');
 // --- parent broker (physical) -------------------------------------------------------------------------
 const b=raw.broker;
 if(physical){
  if(!isObj(b)){fail('broker cleanup proof missing');return reasons;}
  if(b.cleanupComplete!==true)fail('broker cleanup incomplete');
  if(!finite(b.cutoffEpoch)||Math.abs(b.cutoffEpoch-cutoff)>EPS)fail('broker cutoff mismatch');
  const s=b.shutdown;
  if(!isObj(s))fail('broker shutdown proof missing');
  else{
   if(s.exited!==true||s.exitCode!==0)fail('broker did not exit cleanly');
   if(s.inBudgetVerified!==true)fail('broker shutdown not in budget');
   if(s.cleanupComplete!==true)fail('broker shutdown cleanup incomplete');
   if(!emptyArray(s.unresolvedJobIds))fail('broker unresolved jobs');
   if(s.protocolFault!==null&&s.protocolFault!==false&&s.protocolFault!==undefined)fail('broker protocol fault');
   const r=s.reply;
   if(!isObj(r)||r.ok!==true||r.shutdown!==true||r.expiredBeforeOrDuringShutdown!==false||r.inBudgetVerified!==true||r.allVerifiedEmpty!==true||r.unresolvedCount!==0)fail('broker shutdown reply not affirmative');
  }
  if(b.unresolvedContainers!==0)fail('broker ownership debt');
  if(b.pendingRequests!==0)fail('broker pending requests');
  if(!emptyArray(b.faults))fail('broker faults');
  const inv=b.processInventory;
  if(!isObj(inv)||inv.parentOwnedBrokerCount!==1||inv.resourceWorkerBrokerCount!==0)fail('broker process inventory');
  // Expected endpoints follow trackEndpoints order: resource worker, echo worker, then parent sampler (non-baseline).
  const expected=raw.mode==='baseline'?['resource-thread','echo-thread']:['resource-thread','echo-thread','sampler'];
  const list=b.endpointCleanup;
  if(!Array.isArray(list)||list.length!==expected.length||list.some((e,i)=>!isObj(e)||e.kind!==expected[i]))fail('broker endpoint inventory');
  else{
   const proofs=raw.mode==='baseline'?[c.resource,c.echo]:[c.resource,c.echo,c.parentSampler];
   list.forEach((e,i)=>{
    if(e.cleanupComplete!==true||(e.error!==null&&e.error!==undefined))fail('broker endpoint '+expected[i]+' incomplete');
    if(!isObj(e.proof)||!isObj(proofs[i])||hashR2(e.proof)!==hashR2(proofs[i]))fail('broker endpoint '+expected[i]+' proof disagreement');
   });
  }
 }else if(synthetic){
  if(b!==undefined&&b!==null)fail('synthetic raw must not carry broker proof');
 }
 return reasons;
}
/** Frozen V1 verdict plus independent cleanup-proof reconciliation. Same result shape as V1. */
export function validateTimingCellV3CleanupV2(plan,raw,options={}){
 const base=validateTimingCellV3(plan,raw,options);
 const extra=cleanupProofReasonsV2(plan,raw);
 if(extra.length===0)return {...base,cleanupProofV2:{valid:true,reasons:[]}};
 const lifecycleReasons=[...new Set([...base.lifecycleReasons,...extra])];
 return {
  ...base,
  lifecycleValid:false,
  lifecycleReasons,
  operationalValid:false,
  timingPass:false,
  reasons:[...new Set([...base.reasons,...extra])],
  cleanupProofV2:{valid:false,reasons:extra},
 };
}
