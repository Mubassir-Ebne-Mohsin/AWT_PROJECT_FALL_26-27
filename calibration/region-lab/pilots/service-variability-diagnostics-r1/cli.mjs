import fs from 'node:fs';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
import {ROOT,RUN,AUDIT,check,shaFile,readJson,verifyPreservation,verifySelf,verifyReport,ArtifactWriter,dependencySnapshot} from './io.mjs';
import {hash,retainOutcome} from './retention.mjs';
import {fitDiagnostics,queueDiagnostics,predictionGroups} from './diagnostics.mjs';
import {createBinding} from '../service-variability-r2/binding.mjs';
import {buildScenario,predict} from '../service-variability-r2/adapter.mjs';
import {compareMetrics} from '../service-variability-r2/analysis.mjs';
import {CELL_ORDER,PREDICTION_SEEDS,verifyGeneratedPlan} from '../service-variability-r2/plan.mjs';
import {RULES} from '../service-variability-r2/contract.mjs';
import {verifyPhysicalCollection,fitPhysicalService} from '../service-variability-campaign-r2/campaign-evaluator.mjs';

export function runOffline(){
 const started=performance.now(),method=readJson(new URL('./method.json',import.meta.url)),selfHash=verifySelf(),preservedBefore=verifyPreservation();
 check(hash(RULES)==='475226cd4881c90c97ff921abd71318a04dc5f9d9f173744768bd8418784e005','RULES_DRIFT');
 check(method.physicalExecutionAuthorized===false&&method.changeAcceptanceAuthorized===false&&method.replicates===256&&hash(method.rootBlockLengths)===hash([32,128,512]),'METHOD_DRIFT');
 const deadline=()=>check(performance.now()-started<method.maxTotalWallMs,'OFFLINE_TOTAL_BUDGET');
 const dir=path.join(ROOT,RUN),historical=readJson(path.join(dir,'campaign-report.json'));verifyReport(historical);
 const fits={C:readJson(path.join(dir,'fit-C.json')),V:readJson(path.join(dir,'fit-V.json'))};
 const packetPath=path.join(ROOT,'docs/audit/region-lab-service-variability-campaign-r2/packet.json'),packet=readJson(packetPath),nodeSha256=shaFile(process.execPath);check(nodeSha256===packet.runtime.nodeSha256,'NODE_RUNTIME_DRIFT');
 const binding=createBinding(),dependencies=dependencySnapshot();
 const provenance={origin:'OFFLINE_RECONSTRUCTION_NOT_ORIGINAL_CAPTURE',repositoryCheckpoint:'4892ec608d79f80f3f0fef5836905103616f0d34',campaignRunId:method.campaignRunId,campaignPacketSha256:shaFile(packetPath),historicalReportSha256:shaFile(path.join(dir,'campaign-report.json')),historicalReportHash:historical.reportHash,baselineHash:preservedBefore.baselineHash,sourcePinsHash:selfHash,methodHash:shaFile(new URL('./method.json',import.meta.url)),nodeVersion:process.version,nodeSha256,loadedDependencyHash:hash(dependencies),bindingIdentity:binding.identity,physicalExecutionPerformed:false};
 const writer=new ArtifactWriter(path.join(ROOT,AUDIT,'run1'),method.maxArtifactBytes),references=[],records=[],fitResults=[],queueResults=[],mismatches=[];
 let errorCount=0;
 try{
  writer.save('provenance.json',provenance);writer.save('method.json',method);writer.save('loaded-dependencies.json',{format:'RL_SV_RECONSTRUCTION_DEPENDENCIES_1',hash:hash(dependencies),files:dependencies,historicalOriginalDependencyBytesNotRetained:true});
  for(const cellId of CELL_ORDER){
   deadline();const folder=path.join(dir,cellId.replaceAll('/','_')),payload=readJson(path.join(folder,'plan.json')),plan=payload.plan,fit=fits[plan.family];verifyGeneratedPlan(plan,plan.phase==='heldout'?fit:null);
   const col=verifyPhysicalCollection(plan,readJson(path.join(folder,'collection.json')));check(col.failures.length===0,'HISTORICAL_ENGINEERING_FAILURE');
   if(plan.phase==='fit'){check(hash(fitPhysicalService(plan,col))===hash(fit),'FROZEN_FIT_REPLAY');fitResults.push(fitDiagnostics(plan,col,fit,method));continue;}
   const prior=historical.cells.find(c=>c.cellId===cellId);check(prior&&prior.captureHash===col.captureHash&&hash(prior.measured)===hash(col.metrics),'HISTORICAL_CAPTURE_BINDING');
   for(const candidate of ['M','D'])for(let index=0;index<PREDICTION_SEEDS.length;index++){
    deadline();const seed=PREDICTION_SEEDS[index],scenario=buildScenario(plan,fit,candidate,seed),expectedInputHash=hash(binding.load('v2/scenario-v2.ts').adaptRegionalScenarioV2(scenario).input),context={plan,fit,candidate,seed,scenario,measured:col.metrics,captureHash:col.captureHash,provenance,bindingIdentity:binding.identity,expectedInputHash};
    const ordinal=references.length,name='prediction-'+String(ordinal).padStart(3,'0')+'.json';
    const expected=prior['comparisons'+candidate][index],outcome=retainOutcome(context,()=>predict(binding,plan,fit,candidate,seed),compareMetrics,expected);
    writer.save(name,outcome.record);
    if(outcome.status==='SUCCESS'){records.push(outcome.record);if(!outcome.historicalComparisonMatches)mismatches.push({cellId,candidate,seed,comparison:outcome.comparison,expected});}else errorCount++;
    references.push({name,status:outcome.status,cellId,candidate,seed,recordHash:outcome.record.recordHash,comparison:outcome.comparison??null,historicalComparisonMatches:outcome.historicalComparisonMatches});
   }
   queueResults.push(queueDiagnostics(plan,col,fit,method));
  }
  deadline();const grouped=predictionGroups(records);writer.save('fit-stability.json',{format:'RL_SV_FIT_STABILITY_1',fits:fitResults,diagnosticOnly:true,acceptanceEffect:'NONE'});writer.save('queue-uncertainty.json',{format:'RL_SV_QUEUE_UNCERTAINTY_1',cells:queueResults,diagnosticOnly:true,acceptanceEffect:'NONE'});writer.save('prediction-index.json',{format:'RL_SV_PREDICTION_INDEX_1',records:references,grouping:grouped,errors:errorCount,mismatches});
  const preservedAfter=verifyPreservation();check(hash(preservedBefore)===hash(preservedAfter),'PRESERVATION_AFTER');check(hash(dependencySnapshot())===hash(dependencies),'LOADED_DEPENDENCY_DRIFT');
  const result={format:'RL_SV_DIAGNOSTIC_RESULT_1',status:errorCount||mismatches.length?'OFFLINE_REPLAY_FAILED':'OFFLINE_DIAGNOSTICS_COMPLETE',provenance,predictionRecords:references.length,successfulRecords:records.length,errors:errorCount,historicalComparisonMismatches:mismatches.length,uniqueScenarioCount:grouped.uniqueScenarios,fitFamilies:fitResults.length,queueCells:queueResults.length,protected:preservedAfter,historicalNumericalAccepted:false,releaseAccepted:false,productionCalibrated:false,physicalExecuted:false,nativeLoaded:false,elapsedMs:performance.now()-started,artifactsBeforeResult:[...writer.files],artifactBytesBeforeResult:writer.bytes,methodLimitations:method.limitations};writer.save('result.json',result);console.log(JSON.stringify({status:result.status,predictions:references.length,errors:errorCount,mismatches:mismatches.length,uniqueScenarios:grouped.uniqueScenarios,protectedFiles:preservedAfter.files,artifactBytes:writer.bytes,elapsedMs:result.elapsedMs,physicalExecuted:false}));return result;
 }catch(error){writer.save('failure.json',{status:'OFFLINE_DIAGNOSTIC_FAILURE',errorCode:typeof error?.message==='string'?error.message.slice(0,180):'UNKNOWN',completedRecords:references,physicalExecuted:false,acceptance:false});throw error;}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){check(process.argv.length===3&&process.argv[2]==='--offline','OFFLINE_FLAG_REQUIRED');const result=runOffline();if(result.status!=='OFFLINE_DIAGNOSTICS_COMPLETE')process.exitCode=1;}
