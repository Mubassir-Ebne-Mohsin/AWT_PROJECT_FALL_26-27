/** Baseline-gated behavioral source faults. Only disposable source copies and Node test processes. */
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
const directory=path.dirname(fileURLToPath(import.meta.url)),test='workload-v11.test.mjs';
const run=dir=>spawnSync(process.execPath,['--test',test],{cwd:dir,encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:8*1024*1024});
const baseline=run(directory);if(baseline.status!==0){console.error(baseline.stdout+baseline.stderr);throw Error('FAULT_BASELINE_NOT_GREEN');}
const faults=[
 ['F1-digest','workload-session-v11.mjs',"m.digest===dataHash.copy().digest('hex')",'true'],
 ['F2-held-root-pid','workload-session-v11.mjs','m.pid===root?.pid','true'],
 ['F3-durable-intent','workload-session-v11.mjs',"persist=async()=>{throw Error('DURABLE_PERSIST_REQUIRED');}",'persist=async()=>({durable:true})'],
 ['F4-HTTP-closure','real-workload-collector-v11.mjs','proof.closed!==true||proof.requests!==0||proof.sockets!==0','false'],
 ['F5-power-AC','real-workload-collector-v11.mjs','!row.ac||row.exitCode!==0','false||row.exitCode!==0'],
 ['F6-raw-snapshot','workload-evaluation-v11.mjs',"equal(rawSnapshots,r.snapshots.map(x=>x.body))",'true'],
 ['F7-parent-arrival','workload-evaluation-v11.mjs',"r.controls[ci++]?.receivedParentMs===arrival",'(ci++,true)'],
 ['F8-root-exit-unknown','workload-evaluation-v11.mjs','r.rootExitCode===null','true'],
];
const results=[];for(const [id,file,before,after]of faults){const temp=fs.mkdtempSync(path.join(os.tmpdir(),'sf-s9-v11-fault-'));for(const f of fs.readdirSync(directory).filter(x=>x.endsWith('.mjs')))fs.copyFileSync(path.join(directory,f),path.join(temp,f));const target=path.join(temp,file),source=fs.readFileSync(target,'utf8');if(source.split(before).length!==2)throw Error('FAULT_ANCHOR:'+id);fs.writeFileSync(target,source.replace(before,after));const syntax=spawnSync(process.execPath,['--check',target],{encoding:'utf8',windowsHide:true});if(syntax.status!==0)throw Error('FAULT_NOT_SYNTAX_VALID:'+id);const result=run(temp),output=result.stdout+result.stderr,detected=result.status!==0&&/AssertionError|ERR_ASSERTION/.test(output);results.push({id,file,syntaxValid:true,exitCode:result.status,assertionDetected:detected});if(!detected)throw Error('FAULT_NOT_ASSERTION_DETECTED:'+id+'\n'+output);if(!path.resolve(temp).startsWith(path.resolve(os.tmpdir())+path.sep+'sf-s9-v11-fault-'))throw Error('TEMP_CLEANUP_TARGET');fs.rmSync(temp,{recursive:true,force:false});}
console.log(JSON.stringify({scope:'OFFLINE_SOURCE_FAULTS_ONLY',baselinePassed:true,detected:results.length,total:faults.length,results,nativeExecuted:false}));
