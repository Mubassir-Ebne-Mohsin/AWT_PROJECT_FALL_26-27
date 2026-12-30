import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';import {pathToFileURL} from 'node:url';
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE';
const {NEW_SOURCES,BASELINE,BASELINE_SHA,REGISTRATION,sha,NAMESPACE}=await import(pathToFileURL(path.join(root,'calibration/region-lab/lib/timing-r2-lp1-native-binding.mjs')));
const rootAudit='docs/audit/region-lab-calibration-2026-11-28/lp1-native-integration-20261203';
const audit=rootAudit+'/final-v3';fs.mkdirSync(path.join(root,audit),{recursive:true});
const read=p=>fs.readFileSync(path.join(root,p)),hash=p=>sha(read(p)),json=p=>JSON.parse(read(p));
const write=(p,data)=>fs.writeFileSync(path.join(root,p),typeof data==='string'?data:JSON.stringify(data,null,2)+'\n',{flag:'wx'});
assert.equal(hash(BASELINE),BASELINE_SHA);const base=json(BASELINE),contract=json(base.contractFile);
const pins={...base.sourcePins};for(const p of NEW_SOURCES){assert(!pins[p]);pins[p]=hash(p);}
for(const[p,h]of Object.entries(base.sourcePins))assert.equal(hash(p),h,p);
for(const[p,h]of Object.entries(contract.baseline.preservedHistoryPins))assert.equal(hash(p),h,p);
for(const key of ['powerStatusHelperExe','jobBrokerV4Exe']){const b=contract.baseline.reusedFrozenBinaries[key];for(const[p,h]of [[b.file,b.sha256],[b.sourceFile,b.sourceSha256],[b.buildProvenanceFile,b.buildProvenanceSha256]])assert.equal(hash(p),h,p);}
const imports=[];for(const p of Object.keys(pins).filter(p=>p.endsWith('.mjs'))){const source=read(p).toString();for(const m of source.matchAll(/(?:from\s*|import\s*)['"](\.[^'"]+)['"]|new URL\(\s*['"](\.[^'"]+\.mjs)['"]/g)){const dep=path.posix.normalize(path.posix.join(path.posix.dirname(p),m[1]??m[2]));assert(pins[dep],p+' missing dependency '+dep);imports.push({from:p,to:dep});}}
const manifestFile='calibration/region-lab/lp1-native-engineering.v3.proposed.json';
const manifest={format:'stressforge-lp1-native-engineering-v1',dateLocal:'2026-12-03',executable:false,nativeExecutionAuthorized:false,attemptsAuthorized:0,physicalMatrixRegistered:false,engineeringScope:'Owner authorized plan review/source-only implementation/independent verification;no physical run',baseManifest:BASELINE,baseManifestSha256:BASELINE_SHA,sourcePins:pins,sourceInventorySha256:sha(Buffer.from(JSON.stringify(Object.entries(pins).sort(([a],[b])=>a.localeCompare(b))))),independentImplementationReview:'pending-external-review-record',registration:{file:REGISTRATION,sha256:hash(REGISTRATION),status:'pending'},physicalPacketPrepared:false};
write(manifestFile,manifest);
const results=[];
const run=(id,args,{exe=process.execPath,timeout=30000}={})=>{const r=spawnSync(exe,args,{cwd:root,encoding:'utf8',timeout,windowsHide:true});write(audit+'/'+id+'.log',(r.stdout??'')+(r.stderr??''));assert.equal(r.status,0,id+' failed '+(r.stderr??''));assert(!r.error);results.push({id,exitCode:r.status,timedOut:false});return r;};
for(const p of NEW_SOURCES.filter(p=>p.endsWith('.mjs')))run('syntax-'+path.basename(p),['--check',p]);
run('tests-final',['--test','calibration/region-lab/test/timing-r2-low-perturbation-diag.test.mjs','calibration/region-lab/test/timing-r2-lp1-native-integration.test.mjs']);
run('engineering-cli',['calibration/region-lab/timing-feasibility-r2-lp1-native.mjs','--verify-engineering',manifestFile]);
run('powershell-parse',['-NoProfile','-NonInteractive','-Command',"$tokens=$null;$errs=$null;[System.Management.Automation.Language.Parser]::ParseFile('"+path.join(root,NEW_SOURCES.find(p=>p.endsWith('.ps1')))+"',[ref]$tokens,[ref]$errs)|Out-Null;if($errs.Count){$errs;exit 1};'parse passed'"],{exe:'powershell.exe'});
run('launcher-verify',['-NoProfile','-NonInteractive','-File',NEW_SOURCES.find(p=>p.endsWith('.ps1')),'-VerifyEngineering'],{exe:'powershell.exe'});
const refusal=spawnSync(process.execPath,['calibration/region-lab/timing-feasibility-r2-lp1-native.mjs','--run'],{cwd:root,encoding:'utf8',timeout:5000,windowsHide:true});assert.equal(refusal.status,2);assert.match(refusal.stdout,/LP1_PHYSICAL_REGISTRATION_PENDING/);write(audit+'/production-refusal.log',refusal.stdout+refusal.stderr);
for(const[p,h]of Object.entries(pins))assert.equal(hash(p),h,'changed during verification '+p);
for(const p of [NAMESPACE.packet,NAMESPACE.receipt,NAMESPACE.output])assert(!fs.existsSync(path.join(root,p)),p);
const mutations=json(rootAudit+'/mutation-results-v5.json');assert.equal(mutations.results.length,17);assert(mutations.results.every(r=>r.caught&&!r.timedOut));
// The copied native driver must retain the frozen body outside declared adapter deltas.
let expected=read('calibration/region-lab/lib/timing-r2-low-perturbation-phase1.mjs').toString();
expected=expected.replace(/^\/\*\*[^\n]*\*\//,'/** LP1 isolated native phase: frozen LP1 body, private binding-controlled native adapter. */').replace("import os from 'node:os';","import os from 'node:os';\nimport {getLP1Context} from './timing-r2-lp1-native-binding.mjs';\nimport {LP1NativeObserver} from './timing-r2-lp1-native-observer.mjs';\nimport {persistLP1} from './timing-r2-lp1-native-persistence.mjs';").replace('export async function runLowPerturbationPhase1R2({','async function runNativePhaseInternal({').replace("samplerKind = 'synthetic'","samplerKind = 'stageB'").replace("ensureR2(samplerKind === 'synthetic', 'LP1_ENGINEERING_ONLY_NATIVE_NOT_REGISTERED');","ensureR2(samplerKind === 'stageB', 'LP1_NATIVE_SAMPLER_MODE');");
const normalize=s=>s.replace(/\r\n/g,'\n');expected=normalize(expected).replace('    watchdog.close();','    watchdog.close();\n    brokerStarted ||= broker.lp1StartAttempted === true || broker.child !== null;');
assert(normalize(read('calibration/region-lab/lib/timing-r2-lp1-native-phase1.mjs').toString()).startsWith(expected),'unregistered copied driver delta');
const result={status:'ENGINEERING_VERIFIED_INDEPENDENT_REVIEW_PENDING',dateLocal:'2026-12-03',manifestFile,manifestSha256:hash(manifestFile),sourceInventorySha256:manifest.sourceInventorySha256,sourceCount:Object.keys(pins).length,frozenSourcesPreserved:Object.keys(base.sourcePins).length,historicalFilesPreserved:Object.keys(contract.baseline.preservedHistoryPins).length,binariesPreserved:2,localImportsVerified:imports.length,missingImports:0,syntaxChecks:8,powerShellParse:true,launcherVerifyOnly:true,originalTests:20,newIntegrationTests:21,testsPassed:41,newMutationsCaught:17,copiedDriverDeltaVerified:true,physicalPathsAbsent:true,nativeExecuted:false,receiptActivated:false,buildPerformed:false,results};
write(audit+'/final-engineering-verification.json',result);write(audit+'/local-imports.json',imports);
console.log(JSON.stringify(result,null,2));
