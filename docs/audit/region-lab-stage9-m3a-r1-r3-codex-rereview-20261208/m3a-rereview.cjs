const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=process.cwd();
// Fault checks change only text returned to the TS loader, never source bytes on disk.
if(process.env.M3A_REVIEW_MUTATION){
 const fault=process.env.M3A_REVIEW_MUTATION, originalRead=fs.readFileSync;
 fs.readFileSync=function(file,encoding,...args){const value=originalRead.call(this,file,encoding,...args);if(encoding!=='utf8')return value;const name=String(file).replaceAll('\\','/');let changed=value;
  if(fault==='R1'&&name.endsWith('/region.dto.ts'))changed=value.replace('scenario.schemaVersion !== 2 || !scenario.extensions','true');
  if(fault==='R2-duplicates'&&name.endsWith('/worker/region-result.ts'))changed=value.replace('!seenPoolIds.has(pt.poolId)','true').replace('assert(seenPoolIds.size === expectedPools.length);','assert(true);');
  if(fault==='R2-calls'&&name.endsWith('/worker/region-result.ts'))changed=value.replace(/assert\(\s*resolvedMeasured <= pt.calls &&\s*pt.calls - resolvedMeasured <= pd.waiting,\s*\);/,'assert(true);');
  if(fault==='R3'&&name.endsWith('/engine/v2/regional-engine-v2.ts'))changed=value.replace('observations += delta;','void delta;');
  return changed;
 };
}
const prior=path.join(root,'docs/audit/region-lab-stage9-m3a-codex-review-20261208');
const priorText=fs.readFileSync(path.join(prior,'m3a-review.cjs'),'utf8');
const helper=new Module(path.join(prior,'offline-helper.cjs'),module);
helper.filename=path.join(prior,'offline-helper.cjs');helper.paths=Module._nodeModulePaths(prior);
helper._compile(priorText.slice(0,priorText.indexOf('const record ='))+'\nmodule.exports={root,base,schema,engine,makeBaseV1Scenario,makePoolV2Scenario};',helper.filename);
const {base,schema,engine,makeBaseV1Scenario,makePoolV2Scenario}=helper.exports;
const resolve=Module._resolveFilename;
Module._resolveFilename=function(name,...args){return resolve.call(this,name.startsWith('@/common/')?path.join(root,'nest-boilerplate/nest-boilerplate/src',name.slice(2)):name,...args)};
const dto=require(path.join(base,'region.dto.ts'));
const {ZodValidationPipe}=Module.createRequire(path.join(base,'region.dto.ts'))('nestjs-zod');
const policy=require(path.join(base,'region-policy.ts'));
const {validateRegionResult}=require(path.join(base,'worker/region-result.ts'));
const {createCapture,RESULT_FORMAT_V3}=require(path.join(base,'results/result-codec.ts'));
const run=engine.simulateRegionLabScenarioV2;
const report={date:'2026-12-08',scope:'Independent narrow M3a R1-R3 source/offline re-review',pins:[],r1:[],r2:[],r3:[],validOutputMatrix:[]};
const inv=JSON.parse(fs.readFileSync(path.join(root,'docs/audit/region-lab-stage9-m3a-20261208/m3a-verification.json')));
for(const section of [inv.contractPins,inv.preservedPins,...Object.values(inv.m3aFiles)])for(const [file,pin]of Object.entries(section)){
 if(!pin?.sha256)continue;const b=fs.readFileSync(path.join(root,file));const sha256=crypto.createHash('sha256').update(b).digest('hex');assert.equal(sha256,pin.sha256,file);assert.equal(b.length,pin.bytes,file);report.pins.push({file,sha256,bytes:b.length});
}
const old=JSON.parse(fs.readFileSync(path.join(prior,'m3a-independent.json')));
report.changesFromPriorReview=[...old.pins,...old.additionalReviewPins].filter(pin=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,pin.file))).digest('hex')!==pin.sha256).map(p=>p.file);
const oldArtifactPins=JSON.parse(fs.readFileSync(path.join(prior,'artifact-hashes.json')));for(const p of oldArtifactPins)assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(prior,p.file))).digest('hex'),p.sha256,p.file);
report.priorAuditArtifactsUnchanged=oldArtifactPins.length;
function pipeAll(s){return[[dto.CreateRegionDto,{name:'review',scenario:s}],[dto.PatchRegionDto,{expectedRevision:1,scenario:s}],[dto.ValidateRegionDto,s]].map(([Dto,payload])=>{try{new ZodValidationPipe().transform(payload,{type:'body',metatype:Dto});return 200}catch(e){return e.getStatus?.()||500}});}
for(const s of[makeBaseV1Scenario(),makePoolV2Scenario()]){const statuses=pipeAll(s);assert.deepEqual(statuses,[200,200,200]);report.r1.push({schemaVersion:s.schemaVersion,statuses});}
for(const [key,value]of Object.entries({circuitBreakers:[{id:'cb'}],retryBudgets:[{id:'rb'}],autoscaleControllers:[{id:'as'}],dnsFailover:{id:'dns'}})){
 const s=makePoolV2Scenario();s.extensions={[key]:value};const statuses=pipeAll(s);assert.deepEqual(statuses,[400,400,400]);report.r1.push({rejectedExtension:key,statuses});
}
for(const s of[{...makePoolV2Scenario(),engineContract:'region-lab-event-v1-draft'},{...makeBaseV1Scenario(),extensions:{}}]){assert.deepEqual(pipeAll(s),[400,400,400]);}
function wire(s){const capture=createCapture(s.workload.durationSeconds*1000,RESULT_FORMAT_V3);return{...run(s,{onSamples:capture.onSamples,onRootEvent:capture.onRootEvent}),wireVersion:RESULT_FORMAT_V3,telemetry:{executions:capture.executions}};}
const s=makePoolV2Scenario(),snap=policy.frozenSnapshot(s),clean=wire(s);validateRegionResult(snap,clean);
const faults=[['calls',p=>p.calls=0],['peakInUse',p=>p.peakInUse=513],['negative wait',p=>p.acquireWaitMs.p95Ms=-1],['missing endState',p=>delete p.endState],['negative lease',p=>p.leaseDurationMs.meanMs=-50],['extra field',p=>p.unknown=true],['missing percentile',p=>delete p.acquireWaitMs.maxMs],['impossible endState',p=>p.endState.inUse=513]];
for(const[name,mutate]of faults){const raw=structuredClone(clean);mutate(raw.repetitions[0].baseline.extensions.connectionPools[0]);assert.throws(()=>validateRegionResult(snap,raw),undefined,name);report.r2.push({name,rejected:true});}
const two=makePoolV2Scenario({},s=>{s.graph.nodes.push({...s.graph.nodes.find(n=>n.type==='connection_pool'),id:'other_pool'});s.graph.edges.push({id:'other_pool_db',from:'other_pool',to:'primary',operationIds:['read'],mode:'sync',dispatch:'all',weight:1},{id:'other_pool_app',from:'us_app',to:'other_pool',operationIds:['read'],mode:'sync',dispatch:'all',weight:1});});
const twoRaw=wire(two),twoSnap=policy.frozenSnapshot(two);validateRegionResult(twoSnap,twoRaw);twoRaw.repetitions[0].baseline.extensions.connectionPools[1]=structuredClone(twoRaw.repetitions[0].baseline.extensions.connectionPools[0]);assert.throws(()=>validateRegionResult(twoSnap,twoRaw));report.r2.push({name:'duplicate IDs',rejected:true});
const failed=makePoolV2Scenario({maxConnections:16,initialReadyConnections:16},s=>{s.workload.operations[0].deadlineMs=5;});
for(const reps of[1,2])for(const cap of[1,199,200,250,399,400]){
 const c=structuredClone(failed);c.runOptions.repetitions=reps;const expected=200*reps;let error=null,result=null;try{result=run(c,{limits:{maxObservations:cap}})}catch(e){error=e.code;}
 if(cap<expected)assert.equal(error,'BUDGET_EXCEEDED');else{assert.equal(error,null);assert.equal(result.repetitions.reduce((a,r)=>a+r.baseline.regional.storedObservations,0),expected);}
 report.r3.push({reps,cap,expectedObservations:expected,error});
}
// Valid output coverage exercises the new result validator across warmup, contention, cold setup, and unfinished leases.
for(const warmup of[0,2])for(const dbMs of[10,20000])for(const ready of[0,1])for(const setupMs of[0,50])for(const idle of[null,1000]){
 const c=makePoolV2Scenario({maxConnections:2,initialReadyConnections:ready,connectionSetupTime:{kind:'constant',valueMs:setupMs},idleEvictionMs:idle},s=>{s.workload.warmupSeconds=warmup;s.workload.baselineRps=2;s.workload.drainSeconds=1;s.workload.operations[0].deadlineMs=1000;s.profiles[1].properties.readServiceTime={kind:'constant',valueMs:dbMs};});
 const raw=wire(c);validateRegionResult(policy.frozenSnapshot(c),raw);report.validOutputMatrix.push({warmup,dbMs,ready,setupMs,idle,accepted:true});
}
fs.writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({pins:report.pins.length,changedFiles:report.changesFromPriorReview,r1:report.r1.length,r2Rejected:report.r2.length,r3BudgetCases:report.r3.length,validOutputMatrix:report.validOutputMatrix.length,priorAuditArtifactsUnchanged:report.priorAuditArtifactsUnchanged}));
