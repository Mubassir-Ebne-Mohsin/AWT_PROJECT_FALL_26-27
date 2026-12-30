import fs from 'node:fs';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {workspace} from './protocol.mjs';
import {authorization,classifyCells,ensure,hash,makePlans,packet,resourceGate,TIMING_SHA} from './timing-r1-core.mjs';
import {assertRunRootInsideWorkspace,fileHash,GuardedHostSampler,ownedTimingDirectory,timingRuntimeMetadata,timingSources} from './timing-r1-native.mjs';
import {createPhysicalWorkers} from './timing-r1-workers.mjs';
import {collectTimingCell,validateTimingCell} from './timing-r1-collector.mjs';

const writeExclusive=(file,value)=>fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function physicalPreflight(receipt){
 authorization(receipt,{physical:true});
 const sampler=new GuardedHostSampler({kind:'physical',receipt,role:'parent',generation:'preflight-host'});
 try{
  const sample=await sampler.sample({tickOffsetMs:0,preflight:true});
  const closed=await sampler.close();
  return {...sample,cleanupComplete:sample.cleanupComplete&&closed.cleanupComplete};
 }catch(error){
  await sampler.close().catch(()=>{});
  throw error;
 }
}

/**
 * Bounded 9-cell timing-feasibility-r1 campaign runner.
 * Enforces explicit physical authorization BEFORE any host query, directory write, ledger write or worker launch.
 */
export async function runTimingCampaign({runId,receipt,kind='physical',dependencies={}}){
 const spec=packet(),limits=spec.limits,synthetic=kind==='synthetic';
 ensure(synthetic||kind==='physical','CAMPAIGN_KIND');
 authorization(receipt,{physical:!synthetic});
 if(synthetic){
  for(const k of ['preflight','runtime','sources','createCellWorkers','createParentSampler','collect','pause','outputRoot','now']){
   ensure(dependencies[k],'SYNTHETIC_DEPENDENCY_REQUIRED_'+k);
  }
 }
 const d={
  preflight:()=>physicalPreflight(receipt),
  runtime:timingRuntimeMetadata,
  sources:timingSources,
  createCellWorkers:cell=>createPhysicalWorkers({cell,runId,receipt}),
  createParentSampler:cell=>new GuardedHostSampler({kind:'physical',receipt,role:'parent',generation:`parent-${runId}-${cell.position}`}),
  collect:collectTimingCell,
  pause:sleep,
  outputRoot:path.join(workspace,'timing-feasibility-runs'),
  now:()=>performance.now(),
  ...dependencies,
 };

 const preHost=await d.preflight();
 const preGate=resourceGate(preHost,{during:false});
 if(preHost?.valid===false||preHost?.cleanupComplete===false||!preGate.allowed){
  const reasons=[...new Set([...(preHost?.reasons??[]),...preGate.reasons,...(preHost?.cleanupComplete===false?['preflight cleanup incomplete']:[])])];
  return {classification:'inconclusive',reasons,started:false,attemptConsumed:false,powerUnverified:preGate.powerUnverified,acceptance:false,productionCalibrated:false,stage8Complete:false};
 }

 if(!synthetic)assertRunRootInsideWorkspace(d.outputRoot);
 const ledgerPath=path.join(d.outputRoot,'timing-feasibility-r1-attempt-consumed.json');
 if(!synthetic)ensure(!fs.existsSync(ledgerPath),'ATTEMPT_ALREADY_CONSUMED');
 const dir=ownedTimingDirectory(d.outputRoot,runId);
 ensure(!fs.existsSync(dir),'RUN_ALREADY_EXISTS');
 fs.mkdirSync(dir);
 fs.mkdirSync(path.join(dir,'plans'));
 fs.mkdirSync(path.join(dir,'raw'));

 const sourceMap=await d.sources(),runtime=await d.runtime(),allPlans=makePlans(),planRefs=[];
 for(const p of allPlans){
  const file='plans/'+p.cell.cellId+'.json';
  writeExclusive(path.join(dir,file),p);
  planRefs.push({cellId:p.cell.cellId,file,sha256:fileHash(path.join(dir,file))});
 }
 const registration={
  kind:synthetic?'synthetic-timing-feasibility-registration':'physical-timing-feasibility-registration',
  proposalSha256:TIMING_SHA,
  runId,
  receipt,
  preflightHost:preHost,
  runtime,
  sources:sourceMap,
  plans:planRefs,
  createdAt:new Date().toISOString(),
 };
 writeExclusive(path.join(dir,'registration.json'),registration);
 const registrationSha256=fileHash(path.join(dir,'registration.json'));
 if(!synthetic){
  writeExclusive(ledgerPath,{runId,proposalSha256:TIMING_SHA,registrationSha256,consumedAt:new Date().toISOString()});
 }

 let abortReason=null;
 const artifacts=[],summaries=[],cellClassInputs=[];
 const started=d.now(),controller=new AbortController();
 const watchdog=setTimeout(()=>{abortReason='CAMPAIGN_WATCHDOG';controller.abort();},limits.campaignWatchdogMs);
 watchdog.unref?.();

 try{
  for(let i=0;i<allPlans.length;i++){
   const plan=allPlans[i];
   if(abortReason||d.now()-started>limits.campaignWatchdogMs){abortReason??='CAMPAIGN_WATCHDOG';break;}
   const cellHost=await d.preflight();
   const cellGate=resourceGate(cellHost,{during:false});
   if(cellHost?.valid===false||cellHost?.cleanupComplete===false||!cellGate.allowed){abortReason='RESOURCE_PREFLIGHT';break;}
   if(hash(await d.sources())!==hash(sourceMap)){abortReason='SOURCE_DRIFT';break;}

   const workers=await d.createCellWorkers(plan.cell);
   const parentSampler=plan.cell.mode==='baseline'?null:await d.createParentSampler(plan.cell);
   const raw=await d.collect(plan,{runId,receipt,kind,workers,parentSampler,signal:controller.signal});
   ensure(raw.runId===runId&&raw.cellId===plan.cell.cellId,'CELL_LINEAGE');
   ensure(raw.kind===(synthetic?'synthetic-timing-feasibility-r1':'physical-timing-feasibility-r1'),'CELL_KIND');

   const file='raw/'+plan.cell.cellId+'.json';
   writeExclusive(path.join(dir,file),raw);
   const postCellSourceStable=hash(await d.sources())===hash(sourceMap);
   const validation=validateTimingCell(plan,raw,{sourceStable:postCellSourceStable});
   summaries.push(validation);
   cellClassInputs.push(validation);
   artifacts.push({cellId:plan.cell.cellId,file,sha256:fileHash(path.join(dir,file)),operationalValid:validation.operationalValid,timingPass:validation.timingPass,reasons:validation.reasons});

   if(abortReason)break;
   // Operational invalidity stops later cells; valid p99-only misses continue the predeclared matrix.
   if(!validation.operationalValid){abortReason=postCellSourceStable?'INVALID_CELL':'SOURCE_DRIFT';break;}
   if(i<allPlans.length-1)await d.pause(spec.workload.cooldownMs);
  }
 }catch(error){
  abortReason??=error?.message??'EXECUTION_FAILED';
 }finally{
  clearTimeout(watchdog);
 }

 for(const p of allPlans){
  if(!artifacts.some(a=>a.cellId===p.cell.cellId)){
   const reason=abortReason??'NOT_EXECUTED';
   artifacts.push({cellId:p.cell.cellId,notExecuted:true,operationalValid:false,timingPass:false,reasons:[reason]});
   cellClassInputs.push({dispatch:{cell:p.cell,operationalValid:false,timingPass:false},notExecuted:true,lifecycleValid:false,resourcesValid:false,sourceStable:false});
  }
 }

 let sourceStable=false;
 try{sourceStable=hash(await d.sources())===hash(sourceMap);}catch{sourceStable=false;}
 const classified=classifyCells(cellClassInputs);
 const reasons=[...classified.reasons];
 if(abortReason&&!reasons.includes(abortReason))reasons.push(abortReason);
 if(!sourceStable&&!reasons.includes('source drift'))reasons.push('source drift');
 const classification=(abortReason||!sourceStable)?'inconclusive':classified.classification;

 const report={
  kind:synthetic?'synthetic-timing-feasibility-report':'physical-timing-feasibility-report',
  proposalSha256:TIMING_SHA,
  registrationSha256,
  runId,
  classification,
  reasons,
  sourceStable,
  abortReason,
  started:true,
  attemptConsumed:!synthetic,
  powerUnverified:summaries.some(s=>s.powerUnverified),
  artifacts,
  acceptance:false,
  productionCalibrated:false,
  stage8Complete:false,
 };
 ensure(Buffer.byteLength(JSON.stringify(report))<=limits.maxSummaryBytes,'REPORT_BYTES');
 ensure(Buffer.byteLength(JSON.stringify(summaries))<=limits.maxSummaryBytes,'SUMMARIES_BYTES');
 writeExclusive(path.join(dir,'summaries.json'),summaries);
 writeExclusive(path.join(dir,'report.json'),report);
 const manifestFiles=['registration.json','summaries.json','report.json',...planRefs.map(p=>p.file),...artifacts.filter(a=>a.file).map(a=>a.file)];
 writeExclusive(path.join(dir,'manifest.json'),Object.fromEntries(manifestFiles.map(f=>[f,fileHash(path.join(dir,f))])));
 return {...report,runDirectory:dir};
}

export function verifySavedTimingRun(dir){
 const manifestPath=path.join(dir,'manifest.json');
 ensure(fs.existsSync(manifestPath),'MANIFEST_MISSING');
 const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
 const realDir=fs.realpathSync(dir);
 for(const [file,expectedSha] of Object.entries(manifest)){
  ensure(/^(registration|summaries|report)\.json$|^(plans|raw)\/timer-r1-(baseline|monitoring|messaging)-(40|80|220)-seed9103\.json$/.test(file),'SAVED_FILE_ALLOWLIST');
  const full=path.resolve(realDir,file);
  ensure(full.startsWith(realDir+path.sep)&&fileHash(full)===expectedSha,'SAVED_HASH_OR_PATH');
 }
 return {files:Object.keys(manifest).length,verified:true,scope:'stored_byte_hashes_only'};
}
