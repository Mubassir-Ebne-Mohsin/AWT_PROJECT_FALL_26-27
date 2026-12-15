import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';import {fileURLToPath,pathToFileURL} from 'node:url';
const directory=path.dirname(fileURLToPath(import.meta.url)),audit=path.resolve(directory,'../../../docs/audit/s9-m4-memory1-20261213');
const run=cwd=>spawnSync(process.execPath,['--max-old-space-size=96','--test','--test-concurrency=1','diagnostic.test.mjs'],{cwd,encoding:'utf8',windowsHide:true,timeout:15000,maxBuffer:4194304});const baseline=run(directory);if(baseline.status!==0)throw Error('BASELINE_FAILED:'+baseline.stdout+baseline.stderr);
const faults=[
 ['forced-launch-freshness','analysis.mjs','if(force||now-lastPoll>=memoryLimits.hostPollMs)','if(now-lastPoll>=memoryLimits.hostPollMs)'],
 ['missing-http-work','analysis.mjs','coverage&&workloadComplete&&closure','coverage&&closure'],
 ['cross-protocol-brand','wire-session.mjs','assertPrivateSpawnerV18(spawner,profile);',''],
 ['numeric-creation','analysis.mjs',"typeof identity.creationFileTime==='string'&&",''],
 ['reused-native-pid','analysis.mjs','native.identity.creationFileTime===p.creationFileTime','true'],
 ['replayed-nonce','analysis.mjs','row.requestNonce===request.nonce','true'],
 ['late-observation','analysis.mjs','receivedParentMs-request.requestedParentMs<=memoryLimits.observerMaximumAgeMs','true'],
 ['resource-floor','analysis.mjs','s.availableMiB<memoryLimits.availableMiB','false'],
 ['stop-unlatch','analysis.mjs','poll(){const s=snapshot();','poll(){stopped=null;const s=snapshot();'],
 ['missing-root-coverage','analysis.mjs','valid.length>=10&&coverage&&workloadComplete&&closure','valid.length>=10&&workloadComplete&&closure'],
 ['fake-cleanup','analysis.mjs','x.result.closureVerified===true','true'],
 ['invented-job-peak','analysis.mjs','wholeJobPeakMiB:null','wholeJobPeakMiB:0'],
 ['unapproved-ram-floor','analysis.mjs','recommendedQualificationRamFloorMiB:null','recommendedQualificationRamFloorMiB:1536'],
 ['root-identity-publisher','cell-session.mjs',"identity:{...root},profileSha256","identity:{...root,creationFileTime:'999'},profileSha256"],
 ['paging-stop','analysis.mjs',"rows.slice(-2).every(x=>x.host.pagesOutputPerSecond>0)",'false']
];
const results=[];for(const [id,file,before,after]of faults){const temp=fs.mkdtempSync(path.join(os.tmpdir(),'sf-memory-diagnostic-fault-'));try{
 for(const n of fs.readdirSync(directory).filter(x=>x.endsWith('.mjs'))){let text=fs.readFileSync(path.join(directory,n),'utf8').replace(/(['"])(\.\.\/stage9-qualification\/[^'"]+)\1/g,(_,quote,name)=>JSON.stringify(pathToFileURL(path.resolve(directory,name)).href));text=text.replace(/new URL\('([^']+)',import.meta.url\)/g,(_,name)=>'new URL('+JSON.stringify(new URL(name,pathToFileURL(path.join(directory,n))).href)+')');fs.writeFileSync(path.join(temp,n),text);}
 const clean=run(temp);if(clean.status!==0){fs.writeFileSync(path.join(audit,'initial-clean-fault-copy.log'),clean.stdout+clean.stderr);throw Error('CLEAN_COPY_BASELINE_FAILED');}
 const target=path.join(temp,file),text=fs.readFileSync(target,'utf8');if(text.split(before).length!==2)throw Error('FAULT_ANCHOR:'+id);fs.writeFileSync(target,text.replace(before,()=>after));const syntax=spawnSync(process.execPath,['--check',target],{encoding:'utf8',windowsHide:true});if(syntax.status!==0)throw Error('FAULT_SYNTAX:'+id);const r=run(temp),detected=r.status!==0&&/AssertionError|ERR_ASSERTION/.test(r.stdout+r.stderr);results.push({id,syntaxValid:true,assertionDetected:detected,exitCode:r.status});if(!detected){fs.writeFileSync(path.join(audit,'initial-fault-'+id+'.log'),r.stdout+r.stderr);throw Error('FAULT_ESCAPED:'+id);}
 }finally{if(!path.resolve(temp).startsWith(path.resolve(os.tmpdir())+path.sep+'sf-memory-diagnostic-fault-'))throw Error('TEMP_PATH');fs.rmSync(temp,{recursive:true,force:false});}}
console.log(JSON.stringify({scope:'INJECTED_ONLY',baselinePassed:true,baselineChecks:33,total:results.length,detected:results.filter(x=>x.assertionDetected).length,results,physicalExecutionPerformed:false}));
