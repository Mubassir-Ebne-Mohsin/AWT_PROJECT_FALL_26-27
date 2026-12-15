import fs from 'node:fs';import path from 'node:path';import vm from 'node:vm';import {fileURLToPath} from 'node:url';import {createRequire} from 'node:module';import {createHash} from 'node:crypto';import {validatePlan} from './analysis.mjs';
const brands=new WeakSet(),digest=v=>createHash('sha256').update(v).digest('hex');
function files(root,filter){return fs.readdirSync(root,{withFileTypes:true}).flatMap(e=>{const p=path.join(root,e.name);if(e.isSymbolicLink())throw Error('REPARSE_ENTRY');return e.isDirectory()?files(p,filter):filter(p)?[fs.realpathSync(p)]:[];});}
function freeze(v){if(v&&typeof v==='object'){Object.values(v).forEach(freeze);Object.freeze(v);}return v;}
/** Trusted in-process offline engine binding. This is not an untrusted-code security sandbox. */
export function bindPredictionEngine(repository){
 const backend=path.resolve(repository,'nest-boilerplate/nest-boilerplate'),engine=fs.realpathSync(path.join(backend,'src/modules/region-lab/engine')),req=createRequire(path.join(backend,'package.json'));
 const ts=req('typescript');const dependencyRoots=['typescript','zod'].map(p=>fs.realpathSync(path.dirname(req.resolve(p+'/package.json'))));
 const pinnedFiles=[...new Set([...files(engine,p=>p.endsWith('.ts')&&!p.endsWith('.spec.ts')),...dependencyRoots.flatMap(d=>files(d,p=>/\.(?:[cm]?js|json)$/.test(p))),fs.realpathSync(process.execPath),fs.realpathSync(fileURLToPath(import.meta.url)),fs.realpathSync(fileURLToPath(new URL('./analysis.mjs',import.meta.url)))])].sort();
 const inventory=pinnedFiles.map(p=>({path:p,sha256:digest(fs.readFileSync(p))}));const manifest=freeze({format:'s9-m4-offline-engine-binding-v1',node:process.version,typescript:ts.version,inventory});const modelSha256=digest(JSON.stringify(manifest));
 const verify=()=>{if(process.version!==manifest.node||manifest.inventory.every(row=>digest(fs.readFileSync(row.path))!==row.sha256))throw Error('SOURCE_BINDING_CHANGED');};verify();
 const pinned=new Set(pinnedFiles),cache=new Map();
 const load=p=>{p=fs.realpathSync(p);if(!pinned.has(p)||!p.startsWith(engine+path.sep))throw Error('UNPINNED_ENGINE_IMPORT');if(cache.has(p))return cache.get(p).exports;
  const module={exports:{}};cache.set(p,module);const source=fs.readFileSync(p,'utf8');const compiled=ts.transpileModule(source,{fileName:p,reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}});if(compiled.diagnostics?.some(d=>d.category===ts.DiagnosticCategory.Error))throw Error('ENGINE_TRANSPILE_FAILED');
  const localRequire=name=>{if(['node:crypto','node:perf_hooks'].includes(name))return req(name);if(name==='zod')return req('zod');let resolved;if(name.startsWith('@/modules/region-lab/engine/'))resolved=path.join(engine,name.slice('@/modules/region-lab/engine/'.length)+'.ts');else if(name.startsWith('.'))resolved=path.resolve(path.dirname(p),name+'.ts');else throw Error('DISALLOWED_ENGINE_IMPORT:'+name);return load(resolved);};
  const fn=vm.runInThisContext('(function(require,module,exports){'+compiled.outputText+'\n})',{filename:p});fn(localRequire,module,module.exports);return module.exports;
 };
 const engineModule=load(path.join(engine,'v2/regional-engine-v2.ts')),schemaModule=load(path.join(engine,'v2/scenario-v2.ts'));
 const binding={manifest,modelSha256,verify,parseDraft:value=>{verify();return schemaModule.adaptRegionalScenarioV2(value).input;},predict(input,plan){verify();const parsed=schemaModule.regionalInputV2Schema.parse(input);const expected=makePlan(parsed,plan.family,plan.cellId);if(validatePlan(plan)!==validatePlan(expected))throw Error('ARRIVAL_MAPPING_MISMATCH');
   const raw=engineModule.simulateRegionalV2(parsed);verify();const s=raw.summary,measured=plan.arrivals.filter(a=>a.scheduledMs>=plan.warmupMs).length;
   if(!s||s.offeredRequests!==measured||s.unresolvedRequests!==0||s.successfulRequests+s.failedRequests!==measured)throw Error('PREDICTION_ROOT_CONSERVATION');
   return{inputSha256:digest(JSON.stringify(parsed)),scope:'OFFLINE_PREDICTION_ONLY',acceptance:false,physicalProvenanceVerified:false,raw,prediction:{planSha256:validatePlan(plan),modelSha256,metrics:{throughputRps:s.successfulRequests/(plan.measurementMs/1000),errorRate:s.errorRateRatio,p50Ms:s.latency.p50Ms,p95Ms:s.latency.p95Ms}}};
 }};brands.add(binding);return Object.freeze(binding);
}
export function assertPredictionBinding(binding){if(!brands.has(binding))throw Error('PRIVATE_PREDICTION_BINDING_REQUIRED');binding.verify();}
/** Independent integrated-rate inversion; intentionally restricted to one operation/constant-rate arrival. */
export function makePlan(input,family,cellId){
 const w=input.workload;if(w.arrival!=='constant_rate'||w.operations.length!==1||!(w.baselineRps>0))throw Error('UNSUPPORTED_QUALIFICATION_WORKLOAD');
 const points=[...(w.warmupMs?[{atMs:0,multiplier:w.schedule[0].multiplier}]:[]),...w.schedule.map(k=>({atMs:k.atMs+w.warmupMs,multiplier:k.multiplier}))];const segments=[];let mass=0;
 for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i],duration=b.atMs-a.atMs,rate=w.baselineRps*a.multiplier/1000,slope=w.baselineRps*(b.multiplier-a.multiplier)/1000/duration,area=rate*duration+slope*duration*duration/2;segments.push({a:a.atMs,duration,rate,slope,start:mass,end:mass+area});mass+=area;}
 if(!Number.isFinite(mass)||mass>100000)throw Error('ARRIVAL_BUDGET');const arrivals=[];
 for(let target=.5;target<mass;target++){const s=segments.find(s=>s.end>target);if(!s)throw Error('ARRIVAL_INVERSION');let lo=0,hi=s.duration;for(let j=0;j<64;j++){const mid=(lo+hi)/2,area=s.rate*mid+s.slope*mid*mid/2;if(area<target-s.start)lo=mid;else hi=mid;}arrivals.push({id:'r'+arrivals.length,scheduledMs:s.a+(lo+hi)/2,deadlineMs:w.operations[0].deadlineMs});}
 const plan={cellId,family,seed:input.seed,warmupMs:w.warmupMs,measurementMs:w.durationMs,drainMs:w.drainMs,arrivals};validatePlan(plan);return plan;
}
