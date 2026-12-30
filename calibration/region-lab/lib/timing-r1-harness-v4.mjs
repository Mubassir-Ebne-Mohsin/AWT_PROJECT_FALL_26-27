import fs from 'node:fs';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {repository,workspace} from './protocol.mjs';
import {authorization,ensure,packet} from './timing-r1-core.mjs';
import {TIMING_SOURCE_ALLOWLIST_V3,GuardedHostSamplerV3,assertRunRootInsideWorkspace,fileHash,timingRuntimeMetadata} from './timing-r1-native-v3.mjs';
import {NodeWorkerEndpointV3} from './timing-r1-workers-v3.mjs';
import {collectTimingCellV3,countRawRecordsV3} from './timing-r1-collector-v3.mjs';
import {runTimingCampaignV3} from './timing-r1-campaign-v3.mjs';
import {TimingBrokerSessionV4} from './timing-r1-integration-v4.mjs';
import {verifyApprovedTimingPackageV4} from './timing-r1-package-binding-v4.mjs';

export const TIMING_SOURCE_ALLOWLIST_V4=Object.freeze([...TIMING_SOURCE_ALLOWLIST_V3,
 'calibration/region-lab/timing-feasibility-v4.mjs',
 'calibration/region-lab/lib/timing-r1-integration-v4.mjs',
 'calibration/region-lab/lib/timing-r1-package-binding-v4.mjs',
 'calibration/region-lab/lib/timing-r1-harness-v4.mjs',
 'calibration/region-lab/lib/timing-r1-resource-worker-v4.mjs',
 'calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs',
 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.cs',
 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe',
 'calibration/region-lab/timing-feasibility-r1-win32-containment-v4.proposed.json',
 'calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json',
 'docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/broker-v2-build-provenance.json',
 'calibration/region-lab/test/timing-r1-integration-v4.test.mjs',
 'calibration/region-lab/test/timing-r1-integration-v4-correction.test.mjs',
 'calibration/region-lab/test/timing-r1-integration-v4-r1-fix.test.mjs',
 'calibration/region-lab/test/timing-r1-package-binding-v4.test.mjs',
 'calibration/region-lab/test/timing-r1-win32-broker-v2.test.mjs',
 'calibration/region-lab/test/timing-r1-win32-broker-v2-native.test.mjs',
 'calibration/region-lab/test/timing-r1-win32-positive-budget.test.mjs',
 'docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-integration-20261201/mutant-loader.mjs',
 'docs/audit/region-lab-calibration-2026-11-28/v4-integration-correction-20261201/run-checks.cjs',
 'docs/audit/region-lab-calibration-2026-11-28/v4-integration-correction-20261201/mutant-loader.mjs',
 'docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-integration-20261201/run-checks.cjs',
 'docs/audit/stage8-antigravity-takeover/v4-integration-r1-fix-20261201/run-r1-fix-checks.cjs',
 'docs/audit/stage8-antigravity-takeover/v4-integration-r1-fix-20261201/mutant-loader.mjs',
 'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/build-v2-package.mjs',
 'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/run-checkpoint2-v2-checks.cjs',
 'docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/mutant-loader.mjs',
]);
export function timingSourcesV4(root=repository){return Object.fromEntries(TIMING_SOURCE_ALLOWLIST_V4.map(f=>[f,fileHash(path.join(root,f))]));}
export function verifyApprovedTimingPackageForHarnessV4(opts={}){
 return verifyApprovedTimingPackageV4({allowlist:TIMING_SOURCE_ALLOWLIST_V4,sources:timingSourcesV4,...opts});
}

export async function closeAfterBrokerLockV4(session,endpoint,opts){
 try{await session.beginCleanup(opts.cleanupDeadlineEpochMs);}catch(error){if(!session.faults.includes(error.message))session.faults.push(error.message);}
 return endpoint.close(opts);
}

export async function physicalPreflightV4(receipt,{containmentReceipt,runId=null,allowActiveRunLedger=false,root=repository,outputRoot=path.join(workspace,'timing-feasibility-runs')}={}){
 verifyApprovedTimingPackageForHarnessV4({receipt,containmentReceipt,runId,requireRunId:false,allowActiveRunLedger,root,outputRoot});
 assertRunRootInsideWorkspace(outputRoot,workspace);
 const session=new TimingBrokerSessionV4({receipt,containmentReceipt,generation:'preflight-v4'});
 const sampler=new GuardedHostSamplerV3({kind:'physical',receipt,containment:session.backend,coordinator:session.coordinator,role:'parent',generation:'preflight-v4'});
 let sample,closed,broker;
 try{await session.start();sample=await sampler.sample({tickOffsetMs:0,preflight:true});}
 finally{
  const epoch=session.cutoffEpoch??performance.timeOrigin+performance.now()+packet().limits.ownedCleanupMs;
  try{closed=await closeAfterBrokerLockV4(session,sampler,{cleanupDeadlineEpochMs:epoch});}catch(error){session.faults.push(error.message);}
  try{if(session.coordinator.hasActiveContainers())await session.coordinator.terminateAndVerifyAll({cleanupDeadlineEpochMs:epoch,setTimer:setTimeout,clearTimer:clearTimeout});}catch(error){session.faults.push(error.message);}
  broker=await session.close(epoch);session.coordinator.closePorts();
 }
 return {...sample,cleanupComplete:Boolean(sample.cleanupComplete&&closed?.cleanupComplete&&broker.cleanupComplete),broker};
}

export function makeWorkersV4({cell,runId,receipt,session}){
 authorization(receipt,{physical:true});
 const suffix=`${runId}-${cell.position}`;
 return {resource:new NodeWorkerEndpointV3({role:'resource',generation:`resource-${suffix}`,receipt,
  workerScriptUrl:new URL('./timing-r1-resource-worker-v4.mjs',import.meta.url),containmentCoordinator:session.coordinator}),
 echo:new NodeWorkerEndpointV3({role:'echo',generation:`echo-${suffix}`,receipt,
  workerScriptUrl:new URL('./timing-r1-echo-worker-v3.mjs',import.meta.url)}),parentTimeOrigin:performance.timeOrigin};
}

export function includeBrokerCleanupV4(raw,broker,finishedParent){
 raw.broker=broker;
 if(raw.cleanup){
  raw.cleanup.broker=broker;raw.cleanup.finishedParent=finishedParent;
  raw.cleanup.durationMs=finishedParent-raw.cleanup.startedParent;
  if(finishedParent>=raw.cleanup.deadlineParent)raw.cleanup.deadlineExceeded=true;
 }
 const bounded=Buffer.byteLength(JSON.stringify(raw),'utf8')<=packet().limits.maxRawBytesPerCell&&countRawRecordsV3(raw)+1<=packet().limits.maxRecordsPerCell;
 raw.cleanupComplete=Boolean(raw.cleanupComplete&&broker.cleanupComplete&&raw.cleanup&&finishedParent<raw.cleanup.deadlineParent&&bounded);
 if(!raw.cleanupComplete)raw.collectorFailure??='BROKER_CLEANUP_OR_BOUNDS_INCOMPLETE';
 return raw;
}

export async function collectTimingCellV4(plan,options,{collect=collectTimingCellV3}={}){
 const session=options.containmentCoordinator?.brokerSessionV4;
 ensure(session instanceof TimingBrokerSessionV4,'V4_SESSION_REQUIRED');
 // All close entry points await the same parent-established broker cutoff lock.
 const wrap=endpoint=>{
  const original=endpoint.close;
  return {endpoint,original,replacement:async opts=>closeAfterBrokerLockV4(session,{close:o=>original.call(endpoint,o)},opts)};
 };
 const hooks=[wrap(options.workers.resource),wrap(options.workers.echo),...(options.parentSampler?[wrap(options.parentSampler)]:[])];
 for(const h of hooks)h.endpoint.close=h.replacement;
 let raw;
 try{
  raw=await collect(plan,options);
  const broker=await session.close(raw.cleanup.cleanupDeadlineEpochMs);
  return includeBrokerCleanupV4(raw,broker,(options.now??(()=>performance.now()))());
 }finally{
  if(!raw){
   const epoch=session.cutoffEpoch??performance.timeOrigin+performance.now()+packet().limits.ownedCleanupMs;
   await Promise.all(hooks.map(h=>closeAfterBrokerLockV4(session,{close:o=>h.original.call(h.endpoint,o)},{cleanupDeadlineEpochMs:epoch}).catch(error=>session.faults.push(error.message))));
  }
  for(const h of hooks)h.endpoint.close=h.original;
  await session.close().catch(()=>session.broker.destroyStdinForEof());
 }
}

/** Execution retains the approved V3 scheduler/validator; additional failures remain failures. */
export async function runTimingCampaignV4({runId,receipt,containmentReceipt,auditSha256=null,root=repository,outputRoot=path.join(workspace,'timing-feasibility-runs')}={}){
 const binding=verifyApprovedTimingPackageForHarnessV4({receipt,containmentReceipt,runId,requireRunId:true,allowActiveRunLedger:false,root,outputRoot});
 assertRunRootInsideWorkspace(outputRoot,workspace);
 let sessionNumber=0;
 let activeRunRegistered=false;
 const dependencies={
  preflight:()=>physicalPreflightV4(receipt,{containmentReceipt,runId,allowActiveRunLedger:activeRunRegistered,root,outputRoot}),
  sources:()=>timingSourcesV4(root),
  outputRoot,
  runtime:()=>({...timingRuntimeMetadata(),containment:'win32-job-broker-v2',inventory:{parentOwnedBrokerPerPreflightOrCell:1,resourceWorkerOwnedBrokers:0}}),
  createContainmentCoordinator:()=>new TimingBrokerSessionV4({receipt,containmentReceipt,generation:'cell-'+(++sessionNumber)+'-'+runId.slice(-40)}).coordinator,
  createCellWorkers:async(cell,{containmentCoordinator})=>{
   const session=containmentCoordinator.brokerSessionV4;
   try{await session.start();return makeWorkersV4({cell,runId,receipt,session});}catch(error){await session.close().catch(()=>session.broker.destroyStdinForEof());throw error;}
  },
  createParentSampler:async(cell,{containmentCoordinator})=>{
   const session=containmentCoordinator.brokerSessionV4;
   try{return new GuardedHostSamplerV3({kind:'physical',receipt,containment:session.backend,coordinator:containmentCoordinator,role:'parent',generation:'parent-'+runId+'-'+cell.position});}
   catch(error){await session.close().catch(()=>session.broker.destroyStdinForEof());throw error;}
  },
  collect:collectTimingCellV4,
  writeArtifact:(file,value)=>{
   const output=value&&typeof value==='object'&&!Array.isArray(value)&&typeof value.kind==='string'&&value.kind.includes('timing-feasibility-')
    ?{...value,integrationVersion:4,containmentProposalSha256:containmentReceipt.proposalSha256,approvedPackageSha256:binding.packageSha256,approvedSourceInventorySha256:binding.finalSourceInventorySha256,approvedRunId:binding.approvedRunId}:value;
   fs.writeFileSync(file,JSON.stringify(output,null,2)+'\n',{flag:'wx'});
   if(path.basename(file)==='registration.json')activeRunRegistered=true;
  },
 };
 return runTimingCampaignV3({runId,receipt,auditSha256:auditSha256??binding.packageSha256,dependencies});
}
