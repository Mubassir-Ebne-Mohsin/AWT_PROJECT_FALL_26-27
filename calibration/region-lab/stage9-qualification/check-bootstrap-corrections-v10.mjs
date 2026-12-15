/** Baseline-gated JS behavior faults. Only disposable copies and injected test/model data execute. */
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';import {fileURLToPath,pathToFileURL} from 'node:url';import {createHash} from 'node:crypto';
const source=path.dirname(fileURLToPath(import.meta.url)),audit=process.argv[2];if(!audit||!path.isAbsolute(audit))throw Error('ABSOLUTE_AUDIT_DIRECTORY_REQUIRED');fs.mkdirSync(audit,{recursive:true});
const copy=fs.mkdtempSync(path.join(os.tmpdir(),'sf-bootstrap-v10-faults-'));
for(const n of fs.readdirSync(source))if(n.endsWith('.mjs'))fs.copyFileSync(path.join(source,n),path.join(copy,n));
const testName='bootstrap-corrections-v10.test.mjs',testPath=path.join(copy,testName);
fs.writeFileSync(testPath,fs.readFileSync(testPath,'utf8').replaceAll('import.meta.url',JSON.stringify(pathToFileURL(path.join(source,testName)).href)));
const permit=path.join(copy,'bootstrap-permit-v10.mjs'),needle="walk(fileURLToPath(new URL('./bootstrap-cli-v10.mjs',import.meta.url)));";
const permitText=fs.readFileSync(permit,'utf8');if(!permitText.includes(needle))throw Error('PINNED_ROOT_ANCHOR');fs.writeFileSync(permit,permitText.replace(needle,'walk('+JSON.stringify(path.join(source,'bootstrap-cli-v10.mjs'))+');'));
const run=pattern=>spawnSync(process.execPath,['--max-old-space-size=192','--test',...(pattern?['--test-name-pattern='+pattern]:[]),testPath],{encoding:'utf8',windowsHide:true,timeout:60000});
const baseline=run();fs.writeFileSync(path.join(audit,'baseline.log'),baseline.stdout+baseline.stderr);if(baseline.status!==0)throw Error('BASELINE_FAILED');console.log('Baseline: 29 offline checks passed.');
const faults=[
 ['power-microtask','bootstrap-runtime-v10.mjs','gate.assertResources();return powerQuery({assertResources:()=>gate.assertResources()});','return powerQuery({assertResources:()=>gate.assertResources()});','R1: a latched failure before the power microtask'],
 ['launch-boundary','private-spawner-v10.mjs','assertLaunch();\n      child=spawn','/* fault: guard absent */\n      child=spawn','R1: ownership callback'],
 ['latched-failure','bootstrap-host-gate-v10.mjs','if(failure)throw Error(failure);','if(false)throw Error(failure);','R1: ram during'],
 ['stale-power','bootstrap-host-gate-v10.mjs','if(!p||clock.now()-p.endParentMs>coverageLimitsV10.powerFreshnessMs)','if(false)','R1: stale power'],
 ['raw-identity','bootstrap-evidence-v10.mjs','ready.pid===spawn.pid&&ready.pid===e.identity?.pid','true','R2 rejects raw identity'],
 ['capture-digest','bootstrap-evidence-v10.mjs','&&hashV10(JSON.stringify(t.events))===t.sha256','','R2 rejects raw hash'],
 ['physical-provenance','bootstrap-evidence-v10.mjs',"need(d?.scope===expectedMode&&d.mapping?.source===(expectedMode==='PHYSICAL_CAPTURE_NOT_QUALIFIED'?'MEASURED_PROBES':'INJECTED_TEST'),'SESSION_PROVENANCE');","need(true,'SESSION_PROVENANCE');",'R2 rejects injected session diagnostics'],
 ['attempt-format','bootstrap-runtime-v10.mjs',"attempt.format!=='S9_M4_BOOTSTRAP_V10_ATTEMPT'||",'','R2 saved records reject synthetic attempt'],
 ['receipt-binding','bootstrap-runtime-v10.mjs','attempt.receiptSha256!==receiptHash||','','R2 saved records reject receipt mismatch'],
 ['timed-power-bracket','bootstrap-host-gate-v10.mjs','||post[0].startParentMs<b','','R2 rejects host coverage: identical power times'],
 ['real-close-event','bootstrap-evidence-v10.mjs','spawn&&exit&&close&&ends.stdout','spawn&&exit&&ends.stdout','R2 rejects process close']
];
const results=[];
for(const [id,name,a,b,pattern]of faults){
 const p=path.join(copy,name),original=fs.readFileSync(p,'utf8');if(!original.includes(a))throw Error('FAULT_ANCHOR:'+id);
 fs.writeFileSync(p,original.split(a).join(b));const syntax=spawnSync(process.execPath,['--check',p],{encoding:'utf8',windowsHide:true});const result=syntax.status===0?run(pattern):{status:null,stdout:'',stderr:syntax.stderr};const output=result.stdout+result.stderr;
 const assertionDetected=syntax.status===0&&result.status!==0&&/AssertionError|ERR_ASSERTION/.test(output);fs.writeFileSync(path.join(audit,id+'.log'),output);results.push({id,syntaxValid:syntax.status===0,exitCode:result.status,assertionDetected,sourceSha256:createHash('sha256').update(fs.readFileSync(path.join(source,name))).digest('hex')});fs.writeFileSync(p,original);console.log(JSON.stringify({id,assertionDetected}));
}
const summary={classification:'INJECTED_JS_BEHAVIOR_ONLY_NO_NATIVE_EXECUTION',baselinePassed:true,baselineChecks:29,copyBinding:'Only copied test URLs/verification closure root retargeted to original inactive packet/source pins; fault implementations execute from disposable copies.',count:results.length,detected:results.filter(x=>x.assertionDetected).length,results};fs.writeFileSync(path.join(audit,'summary.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify({count:summary.count,detected:summary.detected}));if(summary.detected!==summary.count)process.exitCode=2;
