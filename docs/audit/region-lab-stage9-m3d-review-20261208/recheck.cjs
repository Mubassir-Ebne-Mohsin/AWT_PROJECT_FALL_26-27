const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=process.cwd(),backend=path.join(root,'nest-boilerplate/nest-boilerplate'),base=path.join(backend,'src/modules/region-lab'),local=Module.createRequire(path.join(backend,'package.json')),ts=local('typescript');
const resolve=Module._resolveFilename;Module._resolveFilename=function(name,...args){return resolve.call(this,name.startsWith('@/')?path.join(backend,'src',name.slice(2)):name,...args)};
const compile=(s,f)=>ts.transpileModule(s,{fileName:f,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true,experimentalDecorators:true,emitDecoratorMetadata:true}}).outputText;
require.extensions['.ts']=(m,f)=>m._compile(compile(fs.readFileSync(f,'utf8'),f),f);
const spec=path.join(base,'engine/v2/autoscale-controller.spec.ts'),source=fs.readFileSync(spec,'utf8'),cut=source.indexOf("describe('M3d");assert(cut>0);const helper=new Module(spec,module);helper.filename=spec;helper.paths=Module._nodeModulePaths(path.dirname(spec));helper._compile(compile(source.slice(0,cut)+'\nexport {scenario,config,wire,frozenSnapshot,validateRegionResult};',spec),spec);
const {scenario,config,wire,frozenSnapshot,validateRegionResult}=helper.exports;
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const audit='docs/audit/region-lab-stage9-m3d-20261208',prior=JSON.parse(fs.readFileSync(path.join(audit,'m3d-verification.json')));
const report={method:'Separate solo source/offline review pass by implementation author; independently constructed counterexamples, no second reviewer or independence claim',sourcePins:[],historicalArtifacts:[],corruptions:[],validMatrix:[]};
for(const group of Object.values(prior.files))for(const pin of group){if(!process.env.M3D_CORRECTION)assert.equal(hash(pin.path),pin.sha256,pin.path);report.sourcePins.push({...pin,currentSha256:hash(pin.path)})}
for(const pin of JSON.parse(fs.readFileSync(path.join(audit,'artifact-hashes.json')))){assert.equal(hash(path.join(audit,pin.file)),pin.sha256,pin.file);report.historicalArtifacts.push(pin)}
const s=scenario(),snapshot=frozenSnapshot(s),raw=wire(s);validateRegionResult(snapshot,raw);report.originalTelemetry=raw.repetitions[0].baseline.extensions.autoscaleControllers[0];
for(const [name,mutate] of [
 ['two-million-ready',a=>a.replicasReady=2000000],['two-million-clean-drains',a=>a.replicasDrainedClean=2000000],['two-million-force-terminations',a=>a.replicasForceTerminated=2000000],['two-million-aborted-calls',a=>a.callsAbortedOnForceDrain=2000000],
 ['zero-evaluations',a=>{a.evaluations=0;a.scaleUpDecisions=0;a.scaleDownDecisions=0;a.replicasStarted=0;}],
 ['false-maximum-ready',a=>{a.minReadyReplicas=0;a.maxReadyReplicas=0;}],
 ]){const bad=structuredClone(raw),a=bad.repetitions[0].baseline.extensions.autoscaleControllers[0];mutate(a);let accepted=true,error=null;try{validateRegionResult(snapshot,bad)}catch(e){accepted=false;error=e.message}report.corruptions.push({name,accepted,error,telemetry:a});}
for(const warmup of [0,2])for(const startup of [0,1000,30000])for(const initial of [1,3])for(const outage of [false,true]){
 const s=scenario();s.workload.warmupSeconds=warmup;s.graph.nodes.find(n=>n.id==='app').replicas=initial;Object.assign(s.extensions.autoscaleControllers[0],{maxReplicas:4,startupReadinessMs:{kind:'constant',valueMs:startup},targetUtilization:initial===3?.95:.5,drainGraceMs:100});
 if(outage){s.runOptions.mode='paired';s.outage={id:'down',scope:'application_deployment',region:'us-east',affectedNodeIds:['app'],startSeconds:2,durationSeconds:3,inFlightPolicy:'abort_at_failed_node'};}
 let accepted=true,error=null,sides=[];try{const r=wire(s);validateRegionResult(frozenSnapshot(s),r);sides=Object.values(r.repetitions[0]).filter(v=>v&&v.extensions).map(v=>v.extensions.autoscaleControllers[0])}catch(e){accepted=false;error=e.stack}
 report.validMatrix.push({warmup,startup,initial,outage,accepted,error,sides});
}
report.sourceUnchanged=report.sourcePins.every(pin=>hash(pin.path)===pin.currentSha256);report.changedFromOriginal=report.sourcePins.filter(p=>p.sha256!==p.currentSha256).map(p=>p.path);
if(process.env.M3D_CORRECTION){assert.equal(report.changedFromOriginal.length,2);assert(report.corruptions.every(c=>!c.accepted));assert(report.validMatrix.every(c=>c.accepted));}
fs.writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({pins:report.sourcePins.length,artifacts:report.historicalArtifacts.length,corruptions:report.corruptions.map(({name,accepted})=>({name,accepted})),validMatrix:report.validMatrix.length,matrixFailures:report.validMatrix.filter(c=>!c.accepted).map(({sides,...c})=>c),sourceUnchanged:report.sourceUnchanged}));
