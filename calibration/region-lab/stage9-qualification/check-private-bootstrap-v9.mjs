/** Baseline-gated JS behavior faults in disposable source copies; never invokes a native binary. */
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
const source=path.dirname(fileURLToPath(import.meta.url));
const destination=process.argv[2];if(!destination||!path.isAbsolute(destination))throw Error('ABSOLUTE_AUDIT_DIRECTORY_REQUIRED');fs.mkdirSync(destination,{recursive:true});
const copy=fs.mkdtempSync(path.join(os.tmpdir(),'sf-private-bootstrap-faults-'));
for(const n of fs.readdirSync(source))if(n.endsWith('.mjs'))fs.copyFileSync(path.join(source,n),path.join(copy,n));
const pattern='private session refuses|identity is refused|no ready is refused|bootstrap write gate|snapshot survivor|negative duplicate|single-use spawner|complete injected';
const run=()=>spawnSync(process.execPath,['--max-old-space-size=192','--test','--test-name-pattern='+pattern,path.join(copy,'private-bootstrap-v9.test.mjs')],{encoding:'utf8',windowsHide:true,timeout:20000});
const baseline=run();fs.writeFileSync(path.join(destination,'baseline.log'),baseline.stdout+baseline.stderr);if(baseline.status!==0)throw Error('FAULT_BASELINE_FAILED');
const faults=[
 ['clone-brand','private-spawner-v9.mjs',"if(privateSpawners.get(s)!==profile)throw Error('PRIVATE_SPAWNER_BRAND');",'if(false)throw Error(\'PRIVATE_SPAWNER_BRAND\');'],
 ['identity-pid','private-spawner-v9.mjs','f.pid!==child?.pid','false'],
 ['held-termination','private-spawner-v9.mjs',"child?.kill('SIGKILL')",'true'],
 ['forbidden-workload','private-spawner-v9.mjs',"'createJob','configure','fence'","'createSuspended','createJob','configure','fence'"],
 ['single-use','private-spawner-v9.mjs',"if(used||q?.scope", "if(false||q?.scope"],
 ['snapshot-proof','bootstrap-qualification-v9.mjs','snapshot.activeProcesses===0','true'],
 ['native-refusal-exit','bootstrap-qualification-v9.mjs',"{'duplicate-json':2,'parent-eof':3,emergency:4}[name]","{'duplicate-json':0,'parent-eof':3,emergency:4}[name]"],
 ['clock-evidence','managed-wire-session-v9.mjs','clockSamples=structuredClone(samples);','clockSamples=[];'],
 ['analysis-recheck','bootstrap-qualification-v9.mjs','!snapshot||snapshot.activeProcesses!==0','!snapshot||false']
];
const results=[];
for(const [id,name,needle,replacement] of faults){
 const p=path.join(copy,name),original=fs.readFileSync(p,'utf8');if(!original.includes(needle))throw Error('FAULT_ANCHOR:'+id);
 fs.writeFileSync(p,original.replace(needle,replacement));
 const syntax=spawnSync(process.execPath,['--check',p],{encoding:'utf8',windowsHide:true});
 const result=syntax.status===0?run():{status:null,stdout:'',stderr:syntax.stderr};
 const log=result.stdout+result.stderr,detected=syntax.status===0&&result.status!==0&&/AssertionError|ERR_ASSERTION/.test(log);
 fs.writeFileSync(path.join(destination,id+'.log'),log);results.push({id,syntaxValid:syntax.status===0,exitCode:result.status,assertionDetected:detected});fs.writeFileSync(p,original);
}
const summary={baselinePassed:true,classification:'JS_BEHAVIOR_FAULTS_ONLY_NOT_NATIVE_EXECUTION',count:results.length,detected:results.filter(r=>r.assertionDetected).length,results};
fs.writeFileSync(path.join(destination,'summary.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary));if(summary.detected!==summary.count)process.exitCode=2;
