/** One-shot R2 campaign coordinator. Physical use requires a separately reviewed packet/receipt. */
import fs from 'node:fs';import path from 'node:path';import {performance} from 'node:perf_hooks';
import {getM3Context,M3_NAMESPACE,safeM3Path} from './timing-r2-m3-binding.mjs';
import {preflightM3,collectM3Cell,hostM3} from './timing-r2-m3-runtime.mjs';
import {makePlansR2,packetR2,hashR2,ensureR2 as ensure,classifyCellsR2} from './timing-r2-core.mjs';
import {validateTimingCellV3} from './timing-r2-m3-collector.mjs';
const write=(file,data,cap)=>{const bytes=Buffer.from(JSON.stringify(data));ensure(bytes.length<=cap,'M3_ARTIFACT_CAP');fs.writeFileSync(file,bytes,{flag:'wx'});};
export async function runM3Campaign(binding,{dependencies=null}={}){
 const c=getM3Context(binding);ensure(c.testOnly||dependencies===null,'M3_NO_PHYSICAL_INJECTION');
 const spec=packetR2(),plans=makePlansR2(),d=c.testOnly?dependencies:{output:c.output,root:c.root,runId:c.pkg.runId,packageSha:c.packageSha,inventory:c.pkg.inventorySha256,readHost:hostM3,now:()=>performance.now(),preflight:()=>preflightM3(binding),collect:(p,o)=>collectM3Cell(binding,p,o),sourceStable:()=>{c.assertPins();return true;},pause:ms=>new Promise(r=>setTimeout(r,ms))};
 ensure(d&&typeof d.collect==='function'&&typeof d.preflight==='function'&&typeof d.sourceStable==='function','M3_TEST_DEPENDENCIES');
 const host=d.readHost();if(host.availableMiB<2048||host.logicalCpus<4||!Number.isFinite(host.availableMiB))return {classification:'inconclusive',reason:'HOST_BEFORE_NATIVE',attemptConsumed:false,stage8Complete:false};
 ensure(d.sourceStable()===true,'M3_SOURCE_DRIFT_BEFORE_START');const output=d.output;ensure(!fs.existsSync(path.join(output,M3_NAMESPACE.ledger)),'M3_ATTEMPT_ALREADY_CONSUMED');
 ensure(/^timing-r2-[a-z0-9-]{1,50}$/.test(d.runId),'M3_RUN_ID');const dir=safeM3Path(output,d.runId,{missing:true});ensure(!fs.existsSync(dir),'M3_RUN_EXISTS');
 fs.mkdirSync(dir);fs.mkdirSync(path.join(dir,'plans'));fs.mkdirSync(path.join(dir,'raw'));
 // Consumption precedes even the single native host preflight. Never remove this ledger.
 write(path.join(output,M3_NAMESPACE.ledger),{runId:d.runId,packageSha256:d.packageSha,inventorySha256:d.inventory,startedAtUtc:new Date().toISOString(),testOnly:c.testOnly},spec.limits.maxSummaryBytes);
 const artifacts=[],cells=[];let preflight=null,reason=null;const controller=new AbortController(),started=d.now();let wake;
 const timedOut=new Promise(r=>wake=r),timer=setTimeout(()=>{reason??='M3_CAMPAIGN_WATCHDOG';controller.abort();wake();},spec.limits.campaignWatchdogMs);timer.unref?.();
 const within=()=>ensure(!controller.signal.aborted&&d.now()-started<spec.limits.campaignWatchdogMs,'M3_CAMPAIGN_ABORTED');
 try{
  within();preflight=await d.preflight();ensure(preflight.valid===true&&preflight.acPower===true&&preflight.cleanupComplete===true,'M3_PREFLIGHT_INVALID');write(path.join(dir,'preflight.json'),preflight,spec.limits.maxRawBytesPerCell);
  for(const p of plans){within();ensure(d.sourceStable()===true,'M3_SOURCE_DRIFT');write(path.join(dir,'plans',p.cell.cellId+'.json'),p,spec.limits.maxSummaryBytes);
   const raw=await d.collect(p,{runId:d.runId,signal:controller.signal});
   write(path.join(dir,'raw',p.cell.cellId+'.json'),raw,spec.limits.maxRawBytesPerCell);
   const stable=d.sourceStable()===true,validation=validateTimingCellV3(p,raw,{sourceStable:stable});cells.push(validation);artifacts.push({cellId:p.cell.cellId,file:'raw/'+p.cell.cellId+'.json',sha256:hashR2(fs.readFileSync(path.join(dir,'raw',p.cell.cellId+'.json'))),operationalValid:validation.operationalValid});
   within();ensure(stable&&validation.operationalValid,'M3_INVALID_CELL');if(p.cell.position<9)await d.pause(spec.workload.cooldownMs);
  }
 }catch(e){reason??=e.message;controller.abort();}finally{clearTimeout(timer);}
 for(const p of plans)if(!artifacts.some(x=>x.cellId===p.cell.cellId)){artifacts.push({cellId:p.cell.cellId,notExecuted:true,reasons:[reason??'NOT_EXECUTED']});cells.push({dispatch:{cell:p.cell},notExecuted:true});}
 const classified=classifyCellsR2(cells),report={...classified,classification:reason?'inconclusive':classified.classification,runId:d.runId,packageSha256:d.packageSha,attemptConsumed:true,testOnly:c.testOnly,reason,preflight,artifacts,acceptance:false,productionCalibrated:false,stage8Complete:false};
 write(path.join(dir,'summaries.json'),cells,spec.limits.maxSummaryBytes);write(path.join(dir,'report.json'),report,spec.limits.maxSummaryBytes);
 const files=['report.json','summaries.json',...(fs.existsSync(path.join(dir,'preflight.json'))?['preflight.json']:[]),...fs.readdirSync(path.join(dir,'plans')).map(f=>'plans/'+f),...artifacts.filter(x=>x.file).map(x=>x.file)];write(path.join(dir,'manifest.json'),{runId:d.runId,packageSha256:d.packageSha,files:Object.fromEntries(files.map(f=>[f,hashR2(fs.readFileSync(path.join(dir,f)))]))},spec.limits.maxSummaryBytes);
 return {...report,runDirectory:dir};
}
