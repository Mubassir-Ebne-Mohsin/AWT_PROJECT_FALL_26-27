import fs from 'node:fs';import path from 'node:path';import {performance} from 'node:perf_hooks';
import {ensure,loadPacket,plans,hash,gate,summarizeCell,analyze,PG_STABILITY_SHA} from './pg-stability-core.mjs';
import {workspace} from './protocol.mjs';
import {readHost,diagnosticSources,nativeRuntime,startPgDiagnosticCluster,fileHash,ownedRuntimeDirectory} from './pg-stability-native.mjs';
import {collectPgCell,PgWorkerEndpoint} from './pg-stability-collector.mjs';
const write=(f,v)=>fs.writeFileSync(f,JSON.stringify(v,null,2)+'\n',{flag:'wx'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function runPgDiagnostic({runId,receipt,kind='physical',dependencies={}}){
 const packet=loadPacket(),synthetic=kind==='synthetic';ensure(synthetic||kind==='physical','CAMPAIGN_KIND');
 if(synthetic)for(const k of['host','runtime','sources','cluster','collect','pause','outputRoot'])ensure(dependencies[k],'SYNTHETIC_INJECTION_REQUIRED');
 const d={host:readHost,runtime:nativeRuntime,sources:diagnosticSources,cluster:startPgDiagnosticCluster,collect:collectPgCell,pause:sleep,outputRoot:path.join(workspace,'pg-stability-runs'),...dependencies};
 const host=await d.host(),pre=gate(receipt,host,{packet});
 if(!synthetic&&!pre.allowed)return{classification:'inconclusive',reasons:pre.reasons,started:false,acceptance:false,productionCalibrated:false};
 if(!synthetic){fs.mkdirSync(d.outputRoot,{recursive:true});ensure(fs.realpathSync(d.outputRoot).toLowerCase().startsWith(fs.realpathSync(workspace).toLowerCase()+path.sep),'RUN_ROOT_LINK_ESCAPE');}
 const dir=ownedRuntimeDirectory(d.outputRoot,runId);ensure(!fs.existsSync(dir),'RUN_ALREADY_EXISTS');fs.mkdirSync(dir);fs.mkdirSync(path.join(dir,'plans'));fs.mkdirSync(path.join(dir,'raw'));
 const sourceMap=await d.sources(),runtime=await d.runtime(),all=plans(packet),planRefs=[];
 for(const p of all){const file='plans/'+p.cell.cellId+'.json';write(path.join(dir,file),p);planRefs.push({cellId:p.cell.cellId,file,sha256:fileHash(path.join(dir,file))});}
 const registration={kind:synthetic?'synthetic-pg-stability-registration':'measured-pg-stability-registration',proposalSha256:PG_STABILITY_SHA,runId,receipt,host,runtime,sources:sourceMap,plans:planRefs,createdAt:new Date().toISOString()};
 write(path.join(dir,'registration.json'),registration);
 if(!synthetic)write(path.join(d.outputRoot,'postgres-stability-r1-attempt-consumed.json'),{runId,proposalSha256:PG_STABILITY_SHA,registrationSha256:fileHash(path.join(dir,'registration.json'))});
 let cluster,abortReason=null,cleanup={stopped:false},artifacts=[],summaries=[];const started=performance.now(),controller=new AbortController();const watchdog=setTimeout(()=>{abortReason='DIAGNOSTIC_WATCHDOG';controller.abort();},900000);watchdog.unref();
 try{
  cluster=await d.cluster(runId,receipt);
  for(let i=0;i<all.length;i++){
   if(performance.now()-started>900000){abortReason='DIAGNOSTIC_WATCHDOG';break;}
   const cellHost=await d.host();if(!synthetic&&!gate(receipt,cellHost,{packet}).allowed){abortReason='RESOURCE_PREFLIGHT';break;}
   ensure(hash(await d.sources())===hash(sourceMap),'SOURCE_CHANGED');
   const endpoint=synthetic?undefined:new PgWorkerEndpoint({cell:all[i].cell,runId,database:cluster.config,authorization:receipt});
   const raw=await d.collect(all[i],{endpoint,receipt,host:cellHost,sampleHost:d.host,kind,packet,signal:controller.signal});
   ensure(raw.runId===runId,'RUN_LINEAGE');
   ensure(raw.kind===(synthetic?'synthetic-pg-stability-r1':'physical-pg-stability-r1'),'EVIDENCE_KIND');
   const file='raw/'+all[i].cell.cellId+'.json';write(path.join(dir,file),raw);const artifact={cellId:all[i].cell.cellId,file,sha256:fileHash(path.join(dir,file)),validity:{valid:false,reasons:['ANALYSIS_NOT_COMPLETED']}};artifacts.push(artifact);let summary;try{summary=summarizeCell(raw,all[i],packet);}catch{summary={cell:all[i].cell,validity:{valid:false,reasons:['MALFORMED_RAW']},statistics:{},correlations:{global:{status:'unavailable',r:null},connections:{}},acceptance:false,productionCalibrated:false};}summaries.push(summary);artifact.validity=summary.validity;
   if(abortReason)break;if(!summary.validity.valid){abortReason='INVALID_CELL';break;}if(i<all.length-1)await d.pause(5000);
  }
 }catch{abortReason??='EXECUTION_FAILED';}
 finally{clearTimeout(watchdog);if(cluster)try{cleanup=await cluster.stop();}catch{cleanup={stopped:false,error:'OWNED_CLEANUP_FAILED'};abortReason??='OWNED_CLEANUP_FAILED';}}
 for(const p of all)if(!artifacts.some(a=>a.cellId===p.cell.cellId))artifacts.push({cellId:p.cell.cellId,notExecuted:true,validity:{valid:false,reasons:[abortReason??'NOT_EXECUTED']}});
 let sourceStable=false;try{sourceStable=hash(await d.sources())===hash(sourceMap);}catch{sourceStable=false;}
 const report=analyze(summaries,packet);if(abortReason||cleanup.stopped!==true||cleanup.listenerAbsent!==true||!sourceStable){report.classification='inconclusive';report.issues.push(abortReason??'cleanup/source verification incomplete');}
 const output={...report,kind:synthetic?'synthetic-pg-stability-report':'measured-pg-stability-report',proposalSha256:PG_STABILITY_SHA,registrationSha256:fileHash(path.join(dir,'registration.json')),artifacts,cleanup,sourceStable,abortReason,started:true};
 ensure(Buffer.byteLength(JSON.stringify(output))<=packet.transport.maxResultBytes,'RESULT_BYTES');
 write(path.join(dir,'summaries.json'),summaries);write(path.join(dir,'report.json'),output);
 write(path.join(dir,'manifest.json'),Object.fromEntries(['registration.json','summaries.json','report.json',...planRefs.map(p=>p.file),...artifacts.filter(a=>a.file).map(a=>a.file)].map(f=>[f,fileHash(path.join(dir,f))])));
 return{...output,runDirectory:dir};
}
export function verifySavedDiagnostic(dir){const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json')));for(const[file,sha]of Object.entries(manifest)){ensure(/^(registration|summaries|report)\.json$|^(plans|raw)\/pg-stability-r1-[a-z0-9-]+\.json$/.test(file),'SAVED_FILE_ALLOWLIST');const full=path.resolve(dir,file);ensure(full.startsWith(path.resolve(dir)+path.sep)&&fileHash(full)===sha,'SAVED_HASH_OR_PATH');}return{files:Object.keys(manifest).length,verified:true,scope:'stored_byte_hashes_only'};}
