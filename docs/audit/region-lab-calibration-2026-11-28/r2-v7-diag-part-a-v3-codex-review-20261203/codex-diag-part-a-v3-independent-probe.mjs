import fs from 'node:fs'; import assert from 'node:assert/strict'; import {registerHooks} from 'node:module'; import {pathToFileURL} from 'node:url';
const file='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/test/timing-r2-diag-part-a.test.mjs',url=pathToFileURL(file).href;
registerHooks({load(u,c,next){if(u===url){const orig=fs.readFileSync(file,'utf8');assert(orig.includes("import test from 'node:test';"));return {format:'module',source:orig.replace("import test from 'node:test';","const test=()=>{};")+'\nexport {runSyntheticPhase1};\n',shortCircuit:true};}return next(u,c);}});
const {runSyntheticPhase1}=await import(url); const cases=[];
for(const cfg of [
 {name:'online-control',expected:30,classification:'INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES',sampleBehavior:()=>({stdout:'Online\n'})},
 {name:'unknown-first',expected:1,classification:'HOST_POWER_OVERLAP_OR_WATCHDOG_STOP',sampleBehavior:()=>({stdout:'Unknown\n'})},
 {name:'offline-first',expected:1,classification:'HOST_POWER_OVERLAP_OR_WATCHDOG_STOP',sampleBehavior:()=>({stdout:'Offline\n'})},
 {name:'online-to-unknown-at-index-7',expected:8,classification:'HOST_POWER_OVERLAP_OR_WATCHDOG_STOP',sampleBehavior:i=>({stdout:i<7?'Online\n':'Unknown\n'})},
 {name:'budget-only',expected:1,classification:'INVALID_OR_INCOMPLETE_DIAGNOSTIC',maxDiagnosticWireLogBytes:900,sampleBehavior:()=>({stdout:'Online\n'})},
 {name:'budget-direct-fence',classification:'INVALID_OR_INCOMPLETE_DIAGNOSTIC',maxDiagnosticWireLogBytes:900,useDirectRunnerWithoutAbortSignal:true,sampleBehavior:()=>({stdout:'Online\n'})}
]){
 const r=await runSyntheticPhase1({captureOn:true,...cfg}); const p=r.phase1Result,t=r.diag.sessionTelemetry;
 if(cfg.expected!==undefined)assert.equal(p.completedCount,cfg.expected,cfg.name);
 assert.equal(r.diag.classification.classification,cfg.classification,cfg.name);assert.equal(p.unresolvedContainers,0,cfg.name); assert.equal(p.cleanupProof.cleanupComplete,true,cfg.name);assert.equal(p.brokerShutdown.exitCode,0,cfg.name);
 if(cfg.name==='budget-direct-fence'){assert.equal(t.totalLaunchRpcs,1);assert.equal(t.diagnosticStop.rejectedPostStopLaunches,1);}else assert.equal(t.totalLaunchRpcs,cfg.expected);
 if(cfg.name==='unknown-first')assert.equal(p.samples[0].acPower,null);
 cases.push({name:cfg.name,completed:p.completedCount,launches:t.totalLaunchRpcs,power:p.samples.map(s=>s.acPower),classification:r.diag.classification.classification,diagnosticStop:t.diagnosticStop,budgetFault:t.diagnosticBudgetFault,cleanupProof:p.cleanupProof,brokerExitCode:p.brokerShutdown.exitCode});
}
const evidence={nativeExecutions:0,allAssertionsPassed:true,cases};fs.writeFileSync(new URL('./codex-diag-part-a-v3-independent-evidence.json',import.meta.url),JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({allAssertionsPassed:true,cases:cases.map(({name,completed,launches,classification})=>({name,completed,launches,classification}))},null,2));
