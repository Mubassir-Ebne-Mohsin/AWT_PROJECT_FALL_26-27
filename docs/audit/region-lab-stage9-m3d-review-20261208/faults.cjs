const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const root=process.cwd(),backend=path.join(root,'nest-boilerplate/nest-boilerplate'),base=path.join(backend,'src/modules/region-lab/engine/v2'),local=Module.createRequire(path.join(backend,'package.json'));
const faults=[
 ['exact-evaluations','../../worker/region-result.ts','assert(a.evaluations === (def.enabled ? measuredTicks : 0));','void 0;'],
 ['timeline-conservation','../../worker/region-result.ts','assert(a.timeline.length + a.droppedTimelineEntries ===','assert(true || a.timeline.length + a.droppedTimelineEntries ==='],
 ['forced-abort-capacity','../../worker/region-result.ts','assert(a.callsAbortedOnForceDrain <= a.replicasForceTerminated *','assert(true || a.callsAbortedOnForceDrain <= a.replicasForceTerminated *'],

 ['startup','autoscale-controller.ts','const at = t + sample(', 'const at = t + 0 * sample('],
 ['force-priority','autoscale-controller.ts','this.schedule(at, 0, () => this.terminate(id, true))','this.schedule(at, 2, () => this.terminate(id, true))'],
 ['cooldown','autoscale-controller.ts','t - this.lastUp >= this.config.scaleUpStabilizationMs','true'],
 ['end-snapshot','autoscale-controller.ts','(this.endSnapshot === null && t >= this.end) || t === this.end','this.endSnapshot === null && t >= this.end'],
 ['event-admission','regional-engine-v2.ts','admission.breakerEventsPerSide + admission.autoscaleEventsPerSide','admission.breakerEventsPerSide + 0'],
 ['metric-observations','autoscale-controller.ts','this.observation(); this.history.push','void 0; this.history.push'],
];
if(process.argv[2]==='--child'){
 const fault=faults.find(f=>f[0]===process.argv[3]);const ts=local('typescript');
 const resolve=Module._resolveFilename;Module._resolveFilename=function(name,...args){return resolve.call(this,name.startsWith('@/')?path.join(backend,'src',name.slice(2)):name,...args)};
 require.extensions['.ts']=function(mod,file){let source=fs.readFileSync(file,'utf8');if(fault&&path.normalize(file)===path.join(base,fault[1])){assert(source.includes(fault[2]),'mutation anchor missing');source=source.replace(fault[2],fault[3]);const diagnostics=ts.transpileModule(source,{reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).diagnostics;assert(!diagnostics?.some(d=>d.category===ts.DiagnosticCategory.Error),'syntax-invalid mutant');}const out=ts.transpileModule(source,{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true,experimentalDecorators:true,emitDecoratorMetadata:true}});mod._compile(out.outputText,file);};
 const expectDir=fs.readdirSync(path.join(backend,'node_modules/.pnpm')).find(n=>n.startsWith('expect@'));global.expect=require(path.join(backend,'node_modules/.pnpm',expectDir,'node_modules/expect')).expect;const tests=[];global.describe=(_n,fn)=>fn();global.it=(name,fn)=>tests.push({name,fn});require(path.join(base,'autoscale-controller.spec.ts'));
 (async()=>{const failures=[];for(const {name,fn}of tests)try{await fn()}catch(e){failures.push({name,error:e.stack})}console.log(JSON.stringify({tests:tests.length,failures}));process.exitCode=failures.length?1:0;})().catch(e=>{console.error(e);process.exitCode=3});
}else{
 const pins=faults.map(f=>path.join(base,f[1])).filter((f,i,a)=>a.indexOf(f)===i).map(file=>({file,sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}));
 const results=[];for(const name of ['baseline',...faults.map(f=>f[0])]){const p=spawnSync(process.execPath,[__filename,'--child',name],{cwd:root,encoding:'utf8',timeout:60000});let result;try{result=JSON.parse(p.stdout.trim())}catch{throw Error(p.stderr||p.stdout)}const valid=name==='baseline'?p.status===0&&result.failures.length===0:p.status===1&&result.failures.length>0&&result.failures.every(f=>/expect\(|AssertionError/.test(f.error));results.push({name,exitCode:p.status,valid,...result});assert(valid,JSON.stringify(results.at(-1)));}
 for(const p of pins)assert.equal(crypto.createHash('sha256').update(fs.readFileSync(p.file)).digest('hex'),p.sha256);
 fs.writeFileSync(process.argv[2],JSON.stringify({method:'In-memory syntax-valid TS loader mutations; actual new M3d regression assertions; baseline first; no implementation/test file changes',allSourceBytesUnchanged:true,results},null,2)+'\n');console.log(JSON.stringify(results.map(r=>({name:r.name,exitCode:r.exitCode,detected:r.valid,failedAssertions:r.failures.length}))));
}
