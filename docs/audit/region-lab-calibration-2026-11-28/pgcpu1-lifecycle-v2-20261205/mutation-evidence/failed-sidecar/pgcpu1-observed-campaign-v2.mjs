/** Ordered campaign orchestration. No CLI, native defaults or receipt writer. */
import {consumePgCpu1Attempt,beginPgCpu1Cell,finishPgCpu1Cell,closePgCpu1Cell,inspectPgCpu1Authority,abortPgCpu1Authority,verifyPgCpu1CellSource,pgCpu1CellInput} from './pgcpu1-execution-authority-v1.mjs';
import {PgCpu1ObservedQualificationCoordinatorV2} from './pgcpu1-observed-coordinator-v2.mjs';
import {assertPgCpu1ParentClock} from './pgcpu1-parent-clock-v1.mjs';
import {verifyPgCpu1ArrivalSchedule} from './pgcpu1-arrival-scheduler-v1.mjs';
import {mapPgCpu1WindowedQualification} from './pgcpu1-windowed-qualification-map-v1.mjs';
import {verifyPgCpu1SavedCell} from './pgcpu1-saved-cell-verifier-v1.mjs';
import {analyzePgCpu1NineCellQualification} from './pgcpu1-nine-cell-analysis-v1.mjs';
import {pgCpu1Hash,PGCPU1_PROPOSAL_SHA256} from './pgcpu1-spec-v1.mjs';
const check=(v,c)=>{if(!v)throw Error(`PGCPU1_CAMPAIGN_${c}`);};
const json=x=>Buffer.from(JSON.stringify(x)+'\n');
const active=new WeakSet();
/** Factories are trusted, frozen package source, not a hostile-JS sandbox.
 * createCell must be synchronous and side-effect-free; all acquired resources
 * must be reachable in its returned cleanup handle before prepare is called.
 * The module does not supply native factories or grant them authorization. */
export async function runPgCpu1ObservedCampaignV2({authority,createClock,createCell,store,methodBytes,sourceManifestSha256}){
 check(authority&&typeof createClock==='function'&&typeof createCell==='function'&&store&&typeof store.writeExclusive==='function'&&typeof store.read==='function'&&Buffer.isBuffer(methodBytes)&&pgCpu1Hash(methodBytes)===PGCPU1_PROPOSAL_SHA256&&/^[a-f0-9]{64}$/.test(sourceManifestSha256),'CONFIG');
 const initial=inspectPgCpu1Authority(authority);check(!active.has(authority)&&!initial.attemptConsumed&&!initial.fenced,'ONCE');active.add(authority);
 // Consumption precedes embedded preflight, cluster preparation and factories.
 consumePgCpu1Attempt(authority);
 const manifest={format:'pgcpu1-nine-cell-analysis-manifest-v1',runId:initial.runId,methodSha256:PGCPU1_PROPOSAL_SHA256,sourceManifestSha256,cells:[]},cells=[],events=[];let stopped=false,saveFailed=false;
 const save=(name,bytes)=>{check(Buffer.isBuffer(bytes),'STORE_BYTES');store.writeExclusive(name,bytes);const saved=store.read(name);check(Buffer.isBuffer(saved)&&saved.length===bytes.length&&pgCpu1Hash(saved)===pgCpu1Hash(bytes),'SAVE_READBACK');return {path:name,sha256:pgCpu1Hash(bytes)};};
 for(let index=0;index<9;index++){
  if(stopped)break;let permit=null,clock=null,parts=null,coordinator=null,artifact=null,registration=null,runtimeResult=null,cutoff=null,cleanup=null;const issues=[],sources=[];
  const record=label=>events.push({cell:index,label});
  const bound=(label,fn,deadline)=>{let done=false,timer=null,rearms=0;const source={label,state:'pending',late:false};sources.push(source);return new Promise((resolve,reject)=>{
   const finish=(ok,value)=>{if(done)return;done=true;if(timer!==null){try{clock.clearTimer(timer);}catch(e){issues.push('TIMER_CANCEL:'+label);ok=false;value=Error('PGCPU1_CAMPAIGN_TIMER_CANCEL:'+label);}}ok?resolve(value):reject(value instanceof Error?value:Error(`PGCPU1_CAMPAIGN_${label}`));};
   const expire=()=>{try{const t=clock.now();if(t<deadline){check(++rearms<=32,'EARLY_TIMER');timer=clock.setTimer(expire,deadline-t);return;}}catch{}finish(false,Error(`PGCPU1_CAMPAIGN_TIMEOUT:${label}`));};
   try{check(clock.now()<deadline,'DEADLINE');timer=clock.setTimer(expire,deadline-clock.now());}catch(e){source.state='not-started';finish(false,e);return;}
   Promise.resolve().then(()=>{check(clock.now()<deadline,'DEADLINE');return fn();}).then(v=>{source.state='fulfilled';source.late=done;try{check(clock.now()<deadline,'LATE_RESULT');finish(true,v);}catch(e){finish(false,e);}},e=>{source.state='rejected';source.late=done;finish(false,e);});
  });};
  try{
   permit=beginPgCpu1Cell(authority,index);record('cell-begun');clock=createClock(permit);assertPgCpu1ParentClock(clock,{...clock,native:!permit.testOnly});
   parts=createCell({permit,clock});check(parts&&!parts.then&&parts.cluster&&typeof parts.cluster.prepare==='function'&&typeof parts.cleanup==='function'&&typeof parts.capture==='function'&&typeof parts.createLaunch==='function'&&typeof parts.runtimeHooks?.close==='function'&&parts.binding?.manifestSha256===sourceManifestSha256,'COMPONENTS');
   check(pgCpu1CellInput(permit,'source-closure').sha256===sourceManifestSha256,'MANIFEST_PIN');verifyPgCpu1CellSource(permit);
   record('preparing');await bound('prepare',()=>parts.cluster.prepare({deadlineParentMs:clock.now()+50000}),clock.now()+50000);record('prepared');verifyPgCpu1CellSource(permit);
   const dependencies=parts.createLaunch({permit,clock});check(dependencies.now===clock.now&&dependencies.setTimer===clock.setTimer&&dependencies.clearTimer===clock.clearTimer,'CLOCK_TUPLE');
   const Coordinator=parts.Coordinator??PgCpu1ObservedQualificationCoordinatorV2;check(permit.testOnly||Coordinator===PgCpu1ObservedQualificationCoordinatorV2,'NATIVE_COORDINATOR');
   coordinator=new Coordinator({mode:'source-engineering',context:permit.context,plan:permit.plan.roots,binding:parts.binding,dependencies,now:clock.now,setTimer:clock.setTimer,clearTimer:clock.clearTimer});
   record('collecting');artifact=await bound('collection',()=>coordinator.run(),clock.now()+93000);record('collected');
  }catch(e){issues.push(e.message);stopped=true;record('failed');}
  finally{
   if(permit){try{closePgCpu1Cell(permit);}catch(e){issues.push(e.message);stopped=true;}
    // The coordinator's existing cutoff wins. Never restart a cleanup budget.
    let snap=null;try{snap=coordinator?.snapshot();}catch(e){issues.push('SNAPSHOT:'+e.message);}
    if(clock){try{const declared=[snap?.cleanup?.cutoffParentMs,snap?.cutoffAck?.cutoffParentMs,snap?.lifecycle?.bridgeCutoffParentMs,snap?.ownership?.cutoffParentMs,snap?.launchState?.cutoffParentMs].filter(x=>Number.isFinite(x)&&x>=0);cutoff=declared.length?Math.min(...declared):clock.now()+5000;if(new Set(declared).size>1){issues.push('CUTOFF_DISAGREEMENT');stopped=true;}check(Number.isFinite(cutoff),'CUTOFF');const already=snap?.cleanup?.cleanupComplete===true;
      const jobs=[];if(coordinator&&!already)jobs.push(bound('coordinator-stop',()=>coordinator.stop(),cutoff));if(parts&&!already)jobs.push(bound('owned-cleanup',()=>parts.cleanup({permit,cutoffParentMs:cutoff,alreadyClean:already}),cutoff));
      const settled=await Promise.allSettled(jobs);let observerClosed=snap?.runtimeObserverCleanup?.closed===true;if(!observerClosed&&parts?.runtimeHooks){const result=await Promise.allSettled([bound('observer-close',()=>parts.runtimeHooks.close({deadlineParentMs:cutoff}),cutoff)]);settled.push(...result);observerClosed=result[0].status==='fulfilled'&&result[0].value?.closed===true;}cleanup={cutoffParentMs:cutoff,settled:settled.map(x=>({status:x.status,proof:x.status==='fulfilled'?x.value:null,error:x.status==='rejected'?x.reason?.message:null})),complete:observerClosed&&parts!==null&&(already||jobs.length>0)&&settled.every(x=>x.status==='fulfilled'&&(x.value?.cleanupComplete===true||x.value?.closed===true))&&sources.every(x=>x.state!=='pending')};
      check(cleanup.complete,'CLEANUP_UNCERTAIN');record('cleanup-joined');
     }catch(e){issues.push(e.message);stopped=true;}}
    else{issues.push('CLOCK_UNAVAILABLE_CLEANUP_UNCONFIRMED');stopped=true;}
   }
  }
  if(permit){
   try{
    artifact=coordinator?.snapshot()??artifact;check(artifact&&cleanup?.complete,'NO_COMPLETE_ARTIFACT');if(issues.length)artifact={...artifact,issues:[...(artifact.issues??[]),...issues]};
    registration={format:'pgcpu1-windowed-cell-registration-v1',context:permit.context,manifestSha256:sourceManifestSha256,cellId:permit.cellId,seed:permit.plan.seed,rps:permit.plan.rps,plan:permit.plan.roots};
    verifyPgCpu1ArrivalSchedule(permit.plan.roots,artifact.arrivalScheduler,artifact.exposureStartParentMs);
    const ab=json(artifact),rb=json(registration),mapped=mapPgCpu1WindowedQualification({artifactBytes:ab,artifactSha256:pgCpu1Hash(ab),registrationBytes:rb,registrationSha256:pgCpu1Hash(rb)});verifyPgCpu1SavedCell(artifact,registration);check(mapped.reasons.length===0,'CELL_INVALID');

   }catch(e){issues.push(e.message);stopped=true;}
   // Copy already-finalized evidence even when mapping/cleanup failed; never discard failed runtime sidecars.
   try{check(parts&&clock&&cleanup,'NO_CAPTURE_STATE');check(issues.length===0,'MAPPING_FIRST');const runtime=await bound('runtime-cached-copy',()=>parts.capture({permit,artifact,cleanup,cachedOnly:true}),clock.now()+5000);runtimeResult=runtime;check(runtime?.savedEvidenceConsistent===true&&runtime.complete===true&&Buffer.isBuffer(runtime.evidenceBytes)&&pgCpu1Hash(runtime.evidenceBytes)===runtime.evidenceSha256,'RUNTIME_INCOMPLETE');}catch(e){issues.push(e.message);stopped=true;}
   const entry={cellId:permit.cellId,seed:permit.plan.seed,rps:permit.plan.rps,repetition:permit.plan.repetition};
   try{
    if(artifact){const ab=json({...artifact,issues:[...(artifact.issues??[]),...issues],campaignIssues:[...issues],campaignCleanup:cleanup}),rb=json(registration??{context:permit.context});entry.artifact=save(`cells/${permit.cellId}.json`,ab);entry.registration=save(`registrations/${permit.cellId}.json`,rb);}else{entry.notExecuted=true;entry.reason=issues.join(';')||'No artifact';}
    if(runtimeResult?.evidenceBytes)entry.runtime=save(`runtime/${permit.cellId}.json`,runtimeResult.evidenceBytes);
    manifest.cells.push(entry);
   }catch(e){issues.push('SAVE:'+e.message);entry.saveFailure=e.message;if(!manifest.cells.some(x=>x.cellId===entry.cellId))manifest.cells.push(entry);stopped=true;saveFailed=true;}
   try{const result=artifact?{...artifact,issues:[...(artifact.issues??[]),...issues]}:{context:permit.context,state:'UNCERTAIN',issues};const finished=finishPgCpu1Cell(permit,result);if(finished.fenced)stopped=true;}catch(e){issues.push('FINISH:'+e.message);stopped=true;try{abortPgCpu1Authority(authority);}catch{}}
   cells.push({cellId:permit.cellId,issues,cleanup,sources:structuredClone(sources)});
  }else{stopped=true;try{abortPgCpu1Authority(authority);}catch{}}
 }
 const plans=JSON.parse(methodBytes).qualification.cells;for(const plan of plans)if(!manifest.cells.some(x=>x.cellId===plan.cellId))manifest.cells.push({...plan,notExecuted:true,reason:'Stopped after preceding failure; no retry'});manifest.cells.sort((a,b)=>plans.findIndex(x=>x.cellId===a.cellId)-plans.findIndex(x=>x.cellId===b.cellId));
 let analysis=null,manifestRef=null;try{manifestRef=save('manifest.json',json(manifest));analysis=analyzePgCpu1NineCellQualification({manifestBytes:store.read('manifest.json'),expectedManifestSha256:manifestRef.sha256,methodBytes,readBytes:p=>store.read(p)});if(analysis&&(saveFailed||cells.some(x=>x.issues.length))){analysis={...analysis,classification:'inconclusive',issues:[...(analysis.issues??[]),{reason:'CAMPAIGN_OPERATION_OR_SAVE_FAILURE'}]};}save('analysis.json',json(analysis));}catch(e){saveFailed=true;events.push({label:'FINAL_SAVE_OR_ANALYSIS_FAILED',reason:e.message});}
 if(analysis&&(saveFailed||cells.some(x=>x.issues.length))){analysis={...analysis,classification:'inconclusive',issues:[...(analysis.issues??[]),{reason:'CAMPAIGN_OPERATION_OR_SAVE_FAILURE'}]};}
 return {format:'pgcpu1-observed-campaign-v2',runId:initial.runId,stopped,saveFailed,cells,events,manifestRef,analysis,physicalQualificationAccepted:false,fittingAuthorized:false,stage8Complete:false};
}
