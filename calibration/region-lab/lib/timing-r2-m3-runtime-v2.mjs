// V2 (additive) derived from frozen lib/timing-r2-m3-runtime.mjs; see docs/REGION-LAB-M3-CLEANUP-PROOF-V2-2026-12-03.md. Only the listed identity/import lines differ.
import os from 'node:os';import {performance} from 'node:perf_hooks';
import {M3BrokerSession} from './timing-r2-m3-session-v2.mjs';
import {getM3Context} from './timing-r2-m3-binding-v2.mjs';
import {NodeWorkerEndpointV3} from './timing-r2-m3-workers.mjs';
import {collectTimingCellV3,countRawRecordsV3} from './timing-r2-m3-collector.mjs';
import {packetR2,ensureR2 as ensure} from './timing-r2-core.mjs';
export const hostM3=()=>({availableMiB:os.freemem()/1048576,logicalCpus:os.availableParallelism?.()??os.cpus().length});
export async function preflightM3(binding,{signal,cleanupDeadlineEpochMs}={}){
 const session=new M3BrokerSession(binding,{generation:'m3-preflight'}),sampler=session.sampler({role:'parent',generation:'m3-preflight-host',readMemory:hostM3});let sample,closed,broker;
 session.trackEndpoints([sampler],['sampler']);
 try{ensure(!signal?.aborted,'M3_ABORT_BEFORE_PREFLIGHT');await session.start();ensure(!signal?.aborted&&!session.closing,'M3_PREFLIGHT_FENCED');sample=await sampler.sample({tickOffsetMs:0,preflight:true});}
 finally{const cutoff=session.cutoff??performance.timeOrigin+performance.now()+5000;try{await session.beginCleanup(cutoff);closed=await sampler.close({cleanupDeadlineEpochMs:cutoff});}finally{broker=await session.close(cutoff);}}
 return {...sample,cleanupComplete:Boolean(sample?.cleanupComplete&&closed?.cleanupComplete&&broker?.cleanupComplete),broker};
}
export async function collectM3Cell(binding,plan,{runId,signal,sharedCleanupDeadlineEpochMs}={}){
 const c=getM3Context(binding);ensure(!c.testOnly,'M3_PRODUCTION_RUNTIME_ONLY');
 const suffix=`${runId}-${plan.cell.position}`,resourceGeneration=`resource-${suffix}`,echoGeneration=`echo-${suffix}`;
 const session=new M3BrokerSession(binding,{generation:`m3-cell-${plan.cell.position}`,resourceGeneration});
 const workers={resource:new NodeWorkerEndpointV3({role:'resource',generation:resourceGeneration,receipt:c.receipt,workerScriptUrl:new URL('./timing-r2-m3-resource-worker.mjs',import.meta.url),containmentCoordinator:session.coordinator}),echo:new NodeWorkerEndpointV3({role:'echo',generation:echoGeneration,receipt:c.receipt,workerScriptUrl:new URL('./timing-r2-m3-echo-worker.mjs',import.meta.url)}),parentTimeOrigin:performance.timeOrigin};
 const parentSampler=plan.cell.mode==='baseline'?null:session.sampler({role:'parent',generation:'parent-'+suffix,readMemory:hostM3});
 const endpoints=[workers.resource,workers.echo,...(parentSampler?[parentSampler]:[])],restore=[];session.trackEndpoints(endpoints,['resource-thread','echo-thread',...(parentSampler?['sampler']:[])]);let raw,broker;
 for(const e of endpoints){const original=e.close;restore.push(()=>{e.close=original;});e.close=async opts=>{try{await session.beginCleanup(opts.cleanupDeadlineEpochMs);}catch(error){session.recordFault(error.message);}return original.call(e,opts);};}
 try{ensure(!signal?.aborted,'M3_CELL_ABORTED_BEFORE_START');await session.start();ensure(!signal?.aborted&&!session.closing,'M3_CELL_ABORT_FENCE');raw=await collectTimingCellV3(plan,{runId,receipt:c.receipt,kind:'physical',workers,parentSampler,containmentCoordinator:session.coordinator,signal,sharedCleanupDeadlineEpochMs});}
 finally{
  const cutoff=session.cutoff??performance.timeOrigin+performance.now()+5000;
  if(!raw){await session.beginCleanup(cutoff).catch(()=>{});await Promise.allSettled(endpoints.map(e=>e.close({deadlineAt:cutoff-performance.timeOrigin,cleanupDeadlineEpochMs:cutoff,parentTimeOrigin:performance.timeOrigin})));}
  broker=await session.close(cutoff);for(const undo of restore)undo();
 }
 raw.broker=broker;const finished=performance.now();raw.cleanup.finishedParent=finished;raw.cleanup.durationMs=finished-raw.cleanup.startedParent;raw.cleanup.deadlineExceeded ||= finished>=raw.cleanup.deadlineParent;
 raw.cleanupComplete=Boolean(raw.cleanupComplete&&broker.cleanupComplete&&!raw.cleanup.deadlineExceeded&&countRawRecordsV3(raw)+1<=packetR2().limits.maxRecordsPerCell&&Buffer.byteLength(JSON.stringify(raw))<=packetR2().limits.maxRawBytesPerCell);
 if(!raw.cleanupComplete)raw.collectorFailure??='M3_BROKER_OR_BOUNDS';return raw;
}

export async function abortM3Resources(binding,{cleanupDeadlineEpochMs}){
 const c=getM3Context(binding);c.abortFence();const proofs=[];
 for(const session of [...c.sessions]){
  const epoch=Math.min(cleanupDeadlineEpochMs,session.cutoff??Infinity);
  try{await session.beginCleanup(epoch);}catch(error){session.recordFault(error.message);}
  await Promise.allSettled((session.endpoints??[]).map(e=>e.close({deadlineAt:epoch-session.timeOrigin,cleanupDeadlineEpochMs:epoch,parentTimeOrigin:session.timeOrigin})));
  proofs.push(await session.close(epoch));
 }
 return {cleanupComplete:proofs.every(p=>p.cleanupComplete),sessions:proofs,noOwnedResources:proofs.length===0,unresolvedContainers:proofs.reduce((n,p)=>n+(p.unresolvedContainers??1),0)};
}
