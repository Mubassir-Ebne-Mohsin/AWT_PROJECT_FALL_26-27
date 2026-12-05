import fs from 'node:fs';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {workspace} from './protocol.mjs';
import {authorization,classifyCells,ensure,hash,makePlans,packet,resourceGate,TIMING_SHA} from './timing-r1-core.mjs';
import {assertRunRootInsideWorkspace,fileHash,GuardedHostSamplerV2,OwnedContainmentRegistry,ownedTimingDirectory,timingRuntimeMetadata,timingSourcesV2} from './timing-r1-native-v2.mjs';
import {createPhysicalWorkersV2} from './timing-r1-workers-v2.mjs';
import {collectTimingCellV2,validateTimingCellV2} from './timing-r1-collector-v2.mjs';

const writeExclusive=(file,value)=>fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export const LEDGER_FILENAME='timing-feasibility-r1-attempt-consumed.json';

/**
 * Inspect authoritative on-disk registration and attempt-consumption ledger so CLI/caller
 * exception paths never misreport started/attemptConsumed when failures happen mid-run or
 * during final artifact writes. Never deletes or modifies partial evidence.
 */
export function readAuthoritativeRunState({outputRoot=path.join(workspace,'timing-feasibility-runs'),runId=null}={}){
 const ledgerPath=path.join(outputRoot,LEDGER_FILENAME);
 let ledger=null;
 if(fs.existsSync(ledgerPath)){
  try{ledger=JSON.parse(fs.readFileSync(ledgerPath,'utf8'));}catch{ledger={unreadable:true};}
 }
 let runDirectory=null,registrationExists=false,reportExists=false,manifestExists=false;
 if(typeof runId==='string'&&/^timing-r1-[a-z0-9-]{1,50}$/.test(runId)){
  const candidate=path.resolve(outputRoot,runId);
  if(fs.existsSync(candidate)){
   runDirectory=candidate;
   registrationExists=fs.existsSync(path.join(candidate,'registration.json'));
   reportExists=fs.existsSync(path.join(candidate,'report.json'));
   manifestExists=fs.existsSync(path.join(candidate,'manifest.json'));
  }
 }
 const attemptConsumedByThisRun=Boolean(ledger&&(ledger.unreadable||!runId||ledger.runId===runId));
 return {
  ledgerExists:Boolean(ledger),
  ledgerRunId:ledger?.runId??null,
  started:registrationExists,
  attemptConsumed:attemptConsumedByThisRun,
  priorAttemptConsumed:Boolean(ledger&&runId&&ledger.runId&&ledger.runId!==runId),
  runDirectory,
  registrationExists,
  reportExists,
  manifestExists,
  partialEvidencePreserved:Boolean(runDirectory||ledger),
 };
}

async function physicalPreflightV2(receipt,{containment=null}={}){
 authorization(receipt,{physical:true});
 const sampler=new GuardedHostSamplerV2({kind:'physical',receipt,containment,role:'parent',generation:'preflight-host'});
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
 * Bounded 9-cell timing-feasibility-r1 campaign runner (V2).
 * - Enforces explicit physical authorization BEFORE any host query, directory write, ledger write or worker launch.
 * - Pins complete 17-file source/test/runner allowlist (plus optional immutable audit SHA).
 * - Preserves partial evidence and attaches authoritative started/attemptConsumed state on post-registration exceptions.
 */
export async function runTimingCampaignV2({runId,receipt,kind='physical',auditSha256=null,dependencies={}}){
 const spec=packet(),limits=spec.limits,synthetic=kind==='synthetic';
 ensure(synthetic||kind==='physical','CAMPAIGN_KIND');
 authorization(receipt,{physical:!synthetic});
 if(synthetic){
  for(const k of ['preflight','runtime','sources','createCellWorkers','createParentSampler','collect','pause','outputRoot','now']){
   ensure(dependencies[k],'SYNTHETIC_DEPENDENCY_REQUIRED_'+k);
  }
 }
 const d={
  preflight:()=>physicalPreflightV2(receipt,{containment:dependencies.containment??null}),
  runtime:timingRuntimeMetadata,
  sources:timingSourcesV2,
  createCellWorkers:cell=>createPhysicalWorkersV2({cell,runId,receipt}),
  createParentSampler:cell=>new GuardedHostSamplerV2({kind:'physical',receipt,containment:dependencies.containment??null,role:'parent',generation:`parent-${runId}-${cell.position}`}),
  createContainmentRegistry:()=>new OwnedContainmentRegistry(),
  collect:collectTimingCellV2,
  pause:sleep,
  outputRoot:path.join(workspace,'timing-feasibility-runs'),
  workspaceRoot:workspace,
  now:()=>performance.now(),
  writeArtifact:writeExclusive,
  ...dependencies,
 };

 const preHost=await d.preflight();
 const preGate=resourceGate(preHost,{during:false});
 if(preHost?.valid===false||preHost?.cleanupComplete===false||!preGate.allowed){
  const reasons=[...new Set([...(preHost?.reasons??[]),...preGate.reasons,...(preHost?.cleanupComplete===false?['preflight cleanup incomplete']:[])])];
  return {classification:'inconclusive',reasons,started:false,attemptConsumed:false,powerUnverified:preGate.powerUnverified,acceptance:false,productionCalibrated:false,stage8Complete:false};
 }

 if(!synthetic)assertRunRootInsideWorkspace(d.outputRoot,d.workspaceRoot);
 const ledgerPath=path.join(d.outputRoot,LEDGER_FILENAME);
 if(!synthetic)ensure(!fs.existsSync(ledgerPath),'ATTEMPT_ALREADY_CONSUMED');
 const dir=ownedTimingDirectory(d.outputRoot,runId);
 ensure(!fs.existsSync(dir),'RUN_ALREADY_EXISTS');
 fs.mkdirSync(dir);
 fs.mkdirSync(path.join(dir,'plans'));
 fs.mkdirSync(path.join(dir,'raw'));

 let started=false,attemptConsumed=false,registrationSha256=null;
 try{
  const sourceMap=await d.sources(),runtime=await d.runtime(),allPlans=makePlans(),planRefs=[];
  for(const p of allPlans){
   const file='plans/'+p.cell.cellId+'.json';
   d.writeArtifact(path.join(dir,file),p);
   planRefs.push({cellId:p.cell.cellId,file,sha256:fileHash(path.join(dir,file))});
  }
  const registration={
   kind:synthetic?'synthetic-timing-feasibility-registration-v2':'physical-timing-feasibility-registration-v2',
   proposalSha256:TIMING_SHA,
   auditSha256,
   runId,
   receipt,
   preflightHost:preHost,
   runtime,
   sources:sourceMap,
   plans:planRefs,
   createdAt:new Date().toISOString(),
  };
  d.writeArtifact(path.join(dir,'registration.json'),registration);
  registrationSha256=fileHash(path.join(dir,'registration.json'));
  started=true;
  if(!synthetic){
   d.writeArtifact(ledgerPath,{runId,proposalSha256:TIMING_SHA,registrationSha256,consumedAt:new Date().toISOString()});
   attemptConsumed=true;
  }

  let abortReason=null;
  const artifacts=[],summaries=[],cellClassInputs=[];
  const startedAt=d.now(),controller=new AbortController();
  const watchdog=setTimeout(()=>{abortReason='CAMPAIGN_WATCHDOG';controller.abort();},limits.campaignWatchdogMs);
  watchdog.unref?.();

  try{
   for(let i=0;i<allPlans.length;i++){
    const plan=allPlans[i];
    if(abortReason||d.now()-startedAt>limits.campaignWatchdogMs){abortReason??='CAMPAIGN_WATCHDOG';break;}
    const cellHost=await d.preflight();
    const cellGate=resourceGate(cellHost,{during:false});
    if(cellHost?.valid===false||cellHost?.cleanupComplete===false||!cellGate.allowed){abortReason='RESOURCE_PREFLIGHT';break;}
    if(hash(await d.sources())!==hash(sourceMap)){abortReason='SOURCE_DRIFT';break;}

    const containmentRegistry=d.createContainmentRegistry();
    const workers=await d.createCellWorkers(plan.cell,{containmentRegistry});
    const parentSampler=plan.cell.mode==='baseline'?null:await d.createParentSampler(plan.cell,{containmentRegistry});
    const raw=await d.collect(plan,{runId,receipt,kind,workers,parentSampler,containmentRegistry,signal:controller.signal});
    ensure(raw.runId===runId&&raw.cellId===plan.cell.cellId,'CELL_LINEAGE');
    ensure(raw.kind===(synthetic?'synthetic-timing-feasibility-r1':'physical-timing-feasibility-r1'),'CELL_KIND');

    const file='raw/'+plan.cell.cellId+'.json';
    d.writeArtifact(path.join(dir,file),raw);
    const postCellSourceStable=hash(await d.sources())===hash(sourceMap);
    const validation=validateTimingCellV2(plan,raw,{sourceStable:postCellSourceStable});
    summaries.push(validation);
    cellClassInputs.push(validation);
    artifacts.push({cellId:plan.cell.cellId,file,sha256:fileHash(path.join(dir,file)),operationalValid:validation.operationalValid,timingPass:validation.timingPass,reasons:validation.reasons});

    if(abortReason)break;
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
   kind:synthetic?'synthetic-timing-feasibility-report-v2':'physical-timing-feasibility-report-v2',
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
  d.writeArtifact(path.join(dir,'summaries.json'),summaries);
  d.writeArtifact(path.join(dir,'report.json'),report);
  const manifestFiles=['registration.json','summaries.json','report.json',...planRefs.map(p=>p.file),...artifacts.filter(a=>a.file).map(a=>a.file)];
  d.writeArtifact(path.join(dir,'manifest.json'),Object.fromEntries(manifestFiles.map(f=>[f,fileHash(path.join(dir,f))])));
  return {...report,runDirectory:dir};
 }catch(error){
  // Preserve partial evidence and attach authoritative on-disk state so CLI never lies.
  if(error&&typeof error==='object'){
   error.authoritativeState={
    started,
    attemptConsumed,
    runId,
    runDirectory:dir,
    registrationSha256,
    partialEvidencePreserved:true,
   };
  }
  throw error;
 }
}

export function verifySavedTimingRunV2(dir){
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
