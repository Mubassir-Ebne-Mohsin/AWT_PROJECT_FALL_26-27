const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=process.cwd();require(path.join(root,'web/tests/register.cjs'));
const orig=Module._resolveFilename;Module._resolveFilename=function(name,...args){return orig.call(this,/^@\/(modules|common)\//.test(name)?path.join(root,'nest-boilerplate/nest-boilerplate/src',name.slice(2)):name,...args)};
const base=path.join(root,'nest-boilerplate/nest-boilerplate/src/modules/region-lab');
const schema=require(path.join(base,'engine/v2/scenario-v2.ts')),engine=require(path.join(base,'engine/v2/regional-engine-v2.ts'));
const ts=require(path.join(root,'web/node_modules/typescript'));
const spec=path.join(base,'engine/v2/circuit-breaker.spec.ts'),text=fs.readFileSync(spec,'utf8');
const helper=new Module(spec,module);helper.filename=spec;helper.paths=Module._nodeModulePaths(path.dirname(spec));
const constants=['DEFAULT_CIRCUIT_BREAKER','DEFAULT_CONNECTION_POOL_PROPERTIES','BREAKER_COUNTABLE_FAILURES'].map(k=>'const '+k+'='+JSON.stringify(schema[k])+';').join('\n');
helper._compile(ts.transpileModule(constants+text.slice(text.indexOf('function makeBreakerDraft('),text.indexOf('describe('))+'\nmodule.exports={makeBreakerDraft,makeBreakerV2Scenario};',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,spec);
const {makeBreakerDraft,makeBreakerV2Scenario}=helper.exports;
const report={date:'2026-12-08',pins:[],findings:{}};
report.preservedPriorAuditFiles=[];
for(const folder of ['region-lab-stage9-m3a-codex-review-20261208','region-lab-stage9-m3a-r1-r3-codex-rereview-20261208']){const dir=path.join(root,'docs/audit',folder);const entries=JSON.parse(fs.readFileSync(path.join(dir,'artifact-hashes.json')));for(const entry of entries){assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(dir,entry.file))).digest('hex'),entry.sha256);report.preservedPriorAuditFiles.push(folder+'/'+entry.file);}}
const inv=JSON.parse(fs.readFileSync(path.join(root,'docs/audit/region-lab-stage9-m3b-20261208/m3b-verification.json')));
for(const [file,expected]of Object.entries(inv.sourceAndTestPins)){const sha256=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex');assert.equal(sha256,expected,file);report.pins.push({file,sha256});}
for(const p of Object.values(inv.contractPins)){if(!p?.path)continue;assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,p.path))).digest('hex'),p.sha256);report.pins.push({file:p.path,sha256:p.sha256});}
for(const [file,key]of [['nest-boilerplate/nest-boilerplate/dist/modules/region-lab/engine/regional-engine.js','distRegionalEngineJsSha256'],['nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/regional-engine.ts','v1RegionalEngineTsSha256'],['nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/connection-pool.ts','m3aConnectionPoolTsSha256']]){const sha256=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex');assert.equal(sha256,inv.stage8Preserved[key]);report.pins.push({file,sha256});}
{
 const {CircuitBreakerResource}=require(path.join(base,'engine/v2/circuit-breaker.ts'));let now=0;const events=[];
 const cb=new CircuitBreakerResource(makeBreakerDraft({minimumSamples:1,failureRateThreshold:1,openDurationMs:500,halfOpenMaxProbes:1,halfOpenSuccessesToClose:1}),1000,2000,3000,()=>now,(time,priority,run)=>events.push({time,priority,run}));
 const advance=t=>{while(events.some(e=>e.time<=t)){events.sort((a,b)=>a.time-b.time||a.priority-b.priority);const e=events.shift();now=e.time;e.run()}now=t};
 advance(100);cb.admit(false).complete('UNAVAILABLE');advance(600);cb.admit(false).complete('UNAVAILABLE');advance(1101);cb.admit(true).complete(null);const result=cb.finalize(3000);
 assert.deepEqual(result.stateTimeline,[[1100,2],[1101,0]]);assert.equal(result.transitionsToOpen,0);assert.equal(result.timeOpenMs,100);assert.equal(result.timeHalfOpenMs,1);report.ud05Control={passed:true,telemetry:result};
}
const run=engine.simulateRegionLabScenarioV2;
const trap=makeBreakerV2Scenario(s=>{
 s.regions.push('eu-west');s.graph.nodes.find(n=>n.id==='us_mid').region='eu-west';
 s.graph.nodes.push({id:'eu_clients',label:'EU clients',type:'client',region:'eu-west',x:0,y:500});s.workload.regionalShares=[{region:'us-east',shareBps:9999},{region:'eu-west',shareBps:1}];s.routing.push({...structuredClone(s.routing[0]),originRegion:'eu-west'});
 s.network=['us-east','eu-west'].flatMap(from=>['us-east','eu-west'].map(to=>({from,to,oneWayDelay:{kind:'constant',valueMs:from===to?0:10},bandwidthMbps:10000,provenance:'Controlled analytical link'})));
 Object.assign(s.profiles.find(p=>p.id==='cache_p').properties,{serviceTime:{kind:'constant',valueMs:100},serviceSlotsPerReplica:1,waitingCapacity:0});
 s.profiles.push({id:'ext_p',version:1,label:'Rate limited sibling',origin:'custom',provenance:'Analytical cancellation fixture',component:'external',properties:{serviceTime:{kind:'constant',valueMs:1},serviceSlotsPerReplica:64,waitingCapacity:0,rateLimitRps:1,rateLimitBurstRequests:2}});
 s.graph.nodes.push({id:'sibling_ext',label:'Sibling external',type:'external',region:'us-east',x:400,y:300,profileId:'ext_p',profileVersion:1,replicas:1});
 s.graph.edges.push({id:'z_sibling_edge',from:'us_app',to:'sibling_ext',operationIds:['read'],mode:'sync',dispatch:'all',weight:1});
 s.workload.baselineRps=100;s.workload.schedule=[{atSeconds:0,multiplier:1},{atSeconds:2,multiplier:0.01},{atSeconds:10,multiplier:0.01}];s.workload.operations[0].retry.maxAttempts=1;
 Object.assign(s.extensions.circuitBreakers[0],{minimumSamples:1,failureRateThreshold:1,openDurationMs:500,halfOpenMaxProbes:1,halfOpenSuccessesToClose:1});
});
try{
 const {CircuitBreakerResource}=require(path.join(base,'engine/v2/circuit-breaker.ts'));
 const originalAdmit=CircuitBreakerResource.prototype.admit,detachedProbes=[];
 CircuitBreakerResource.prototype.admit=function(...args){const h=originalAdmit.apply(this,args);if(h?.isProbe){const detach=h.detach;h.detach=()=>{detachedProbes.push({breakerId:this.breakerId,atMs:this.now(),epoch:h.epoch});return detach()}}return h};
 const activeOutcomes=[],controlOutcomes=[];
 const a=run(trap,{onRootEvent:e=>{if(e.kind==='outcome')activeOutcomes.push(e)}});CircuitBreakerResource.prototype.admit=originalAdmit;
 const control=structuredClone(trap);control.extensions.circuitBreakers[0].enabled=false;const b=run(control,{onRootEvent:e=>{if(e.kind==='outcome')controlOutcomes.push(e)}});
 report.findings.halfOpenCancellation={summary:a.repetitions[0].baseline.summary,telemetry:a.repetitions[0].baseline.extensions.circuitBreakers,detachedProbes,successesAfter2000Ms:{enabled:activeOutcomes.filter(e=>e.arrivedMs>=2000&&!e.error).length,disabled:controlOutcomes.filter(e=>e.arrivedMs>=2000&&!e.error).length},disabledControl:b.repetitions[0].baseline.summary};
 const policy=require(path.join(base,'region-policy.ts')),{validateRegionResult}=require(path.join(base,'worker/region-result.ts'));
 const {createCapture,RESULT_FORMAT_V3}=require(path.join(base,'results/result-codec.ts'));
 const capture=createCapture(trap.workload.durationSeconds*1000,RESULT_FORMAT_V3);
 const wired={...run(trap,{onSamples:capture.onSamples,onRootEvent:capture.onRootEvent}),wireVersion:RESULT_FORMAT_V3,telemetry:{executions:capture.executions}};
 const snap=policy.frozenSnapshot(trap);validateRegionResult(snap,wired);
 const tampered=structuredClone(wired),cb=tampered.repetitions[0].baseline.extensions.circuitBreakers[0];
 cb.stateTimeline=cb.stateTimeline.map(([t])=>[t,0]);let accepted=true;try{validateRegionResult(snap,tampered)}catch{accepted=false}
 report.findings.timelineValidation={cleanAccepted:true,tamperedAccepted:accepted,transitions:{open:cb.transitionsToOpen,halfOpen:cb.transitionsToHalfOpen,closed:cb.transitionsToClosed},tamperedTimeline:cb.stateTimeline};
}catch(e){report.findings.halfOpenCancellation={error:e.message,code:e.code};}
assert.equal(report.findings.halfOpenCancellation.detachedProbes.length,1,'cancellation reproducer must reach actual detached probe');
assert.equal(report.findings.halfOpenCancellation.successesAfter2000Ms.enabled,0);assert.equal(report.findings.halfOpenCancellation.successesAfter2000Ms.disabled,8);
assert.equal(report.findings.timelineValidation.tamperedAccepted,true,'timeline counterexample must reproduce');
if(process.env.M3B_EXTRA)require(process.env.M3B_EXTRA)({report,root,base,schema,engine,makeBreakerDraft,makeBreakerV2Scenario});
fs.writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({pins:report.pins.length,findings:report.findings},null,2));
