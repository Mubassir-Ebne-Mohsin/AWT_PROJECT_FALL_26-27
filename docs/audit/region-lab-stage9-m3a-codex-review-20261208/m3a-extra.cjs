module.exports=({record,run,makePoolV2Scenario,makeBaseV1Scenario,schema,base,root})=>{
 const path=require('node:path'), Module=require('node:module');
 const resolve=Module._resolveFilename;
 Module._resolveFilename=function(name,...args){return resolve.call(this,name.startsWith('@/common/')?path.join(root,'nest-boilerplate/nest-boilerplate/src',name.slice(2)):name,...args)};
 const dto=require(path.join(base,'region.dto.ts'));
 const {ZodValidationPipe}=Module.createRequire(path.join(base,'region.dto.ts'))('nestjs-zod');
 const valid=makePoolV2Scenario();
 record.findings.httpDto={v2AdapterAccepted:!!schema.adaptRegionalScenarioV2(valid),checks:[]};
 for(const [kind,value] of [['CreateRegionDto',{name:'Pool review',scenario:valid}],['PatchRegionDto',{expectedRevision:1,scenario:valid}],['ValidateRegionDto',valid]]){
  const parsed=dto[kind].schema.safeParse(value);
  let pipeStatus=200;try{new ZodValidationPipe().transform(value,{type:'body',metatype:dto[kind]})}catch(e){pipeStatus=e.getStatus?.()??e.message}
  record.findings.httpDto.checks.push({kind,accepted:parsed.success,actualZodPipeStatus:pipeStatus,issues:parsed.success?[]:parsed.error.issues.slice(0,5).map(x=>({path:x.path,message:x.message}))});
 }
 const v1=makeBaseV1Scenario();
 record.findings.httpDto.v1Controls={create:dto.CreateRegionDto.schema.safeParse({name:'V1',scenario:v1}).success,patch:dto.PatchRegionDto.schema.safeParse({expectedRevision:1,scenario:v1}).success,validate:dto.ValidateRegionDto.schema.safeParse(v1).success};
 const policy=require(path.join(base,'region-policy.ts'));
 const {validateRegionResult}=require(path.join(base,'worker/region-result.ts'));
 const {createCapture,RESULT_FORMAT_V3}=require(path.join(base,'results/result-codec.ts'));
 function wire(s){const capture=createCapture(s.workload.durationSeconds*1000,RESULT_FORMAT_V3);return {...run(s,{onSamples:capture.onSamples,onRootEvent:capture.onRootEvent}),wireVersion:RESULT_FORMAT_V3,telemetry:{executions:capture.executions}};}
 const snap=policy.frozenSnapshot(valid), clean=wire(valid);
 validateRegionResult(snap,clean);
 record.findings.workerTelemetry={cleanAccepted:true,corruptions:[]};
 const probes=[['call conservation',p=>p.calls=0],['impossible peak occupancy',p=>p.peakInUse=513],['negative wait percentile',p=>p.acquireWaitMs.p95Ms=-1],['missing end state',p=>delete p.endState],['negative lease duration',p=>p.leaseDurationMs.meanMs=-50]];
 for(const [name,mutate] of probes){const changed=structuredClone(clean);mutate(changed.repetitions[0].baseline.extensions.connectionPools[0]);let accepted=true;try{validateRegionResult(snap,changed)}catch{accepted=false}record.findings.workerTelemetry.corruptions.push({name,accepted});}
 // Two expected IDs, but duplicate telemetry reports for the first pool replace the second.
 const two=makePoolV2Scenario({},s=>{s.graph.nodes.push({...s.graph.nodes.find(n=>n.type==='connection_pool'),id:'other_pool'});s.graph.edges.push({id:'other_pool_db',from:'other_pool',to:'primary',operationIds:['read'],mode:'sync',dispatch:'all',weight:1});s.graph.edges.push({id:'other_pool_app',from:'us_app',to:'other_pool',operationIds:['read'],mode:'sync',dispatch:'all',weight:1});});
 const twoSnap=policy.frozenSnapshot(two), twoWire=wire(two);
 validateRegionResult(twoSnap,twoWire);
 const pt=twoWire.repetitions[0].baseline.extensions.connectionPools;
 pt[1]=structuredClone(pt[0]);
 let accepted=true;try{validateRegionResult(twoSnap,twoWire)}catch{accepted=false}
 record.findings.workerTelemetry.duplicateIds={expected:two.graph.nodes.filter(n=>n.type==='connection_pool').map(n=>n.id),received:pt.map(p=>p.poolId),accepted};
};
