/** Behavioral source faults in disposable mirrors; no native build/execution. */
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';
const [root,out]=process.argv.slice(2);if(!root||!out)throw Error('root/out required');fs.mkdirSync(out,{recursive:true});
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-v2-capture-'));
const libs=['pgcpu1-acquisition-plan-v1','pgcpu1-acquisition-journal-v1','pgcpu1-coverage-policy-v2','pgcpu1-descendants-v2','pgcpu1-active-cap-proof-v2','pgcpu1-tdh-schema-v2','pgcpu1-coverage-capture-v2'];
const files=[...libs.map(x=>'lib/'+x+'.mjs'),'pgcpu1-acquisition.v1.proposed.json','pgcpu1-preparation-coverage.v2.proposed.json','test/pgcpu1-coverage-v2/base-fixture.mjs','test/pgcpu1-coverage-capture-v2/fixture.mjs','test/pgcpu1-coverage-capture-v2/capture.test.mjs'];
for(const file of files){const dest=path.join(dir,file);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(root,file),dest);}
const env={...process.env};delete env.ACQUISITION_PROPOSAL_PATH;delete env.COVERAGE_REVISION_PATH;
const run=()=>spawnSync(process.execPath,['--test','--test-timeout=2000','test/pgcpu1-coverage-capture-v2/capture.test.mjs'],{cwd:dir,env,encoding:'utf8',timeout:15000});
const baseline=run();fs.writeFileSync(path.join(out,'baseline.log'),baseline.stdout+baseline.stderr);if(baseline.status!==0||baseline.error)throw Error('healthy mirror failed');
const file=path.join(dir,'lib/pgcpu1-coverage-capture-v2.mjs'),original=fs.readFileSync(file,'utf8');
const cases=[
 ['trace-join','g.traceSha256===sha(Buffer.concat(raw,total))','true'],
 ['history-reset','h.setCalls.length===1','h.setCalls.length>=1'],
 ['history-limit','x.activeProcessLimit===job.activeProcessLimit','true'],
 ['history-time','h.before.qpc===job.beforeCreationQpc','true'],
 ['command-join','d.commandLine===original.commandLine','true'],
 ['root-command',"sha(Buffer.from(d.commandLine,'utf8'))===profile.argumentsSha256",'true'],
 ['time-join',"d.qpc===(d.kind==='start'?n.birthQpc:n.exitQpc)",'true'],
 ['missing-events','seen.size===lifetimes.length*2','true'],
 ['scope-sequence','f.sequence===records.length+1','true'],
 ['module-window',"qpc(d.qpc)+qpc(d.uncertaintyQpc)<qpc(n.exitQpc)-qpc(n.exitUncertaintyQpc)",'true'],
 ['seal-budget','total+graphBytes.length+limitBytes.length+histories.reduce((n,b)=>n+b.length,0)<=8388608','true'],
 ['private-seal','s.policy===policy','true']
];
const results=[];for(const [id,from,to]of cases){if(original.split(from).length!==2)throw Error('non-unique target '+id);const variant=original.replace(from,to);try{fs.writeFileSync(file,variant);const syntax=spawnSync(process.execPath,['--check',file],{encoding:'utf8',timeout:5000});if(syntax.status!==0)throw Error('invalid syntax '+id);const r=run(),log=r.stdout+r.stderr;fs.writeFileSync(path.join(out,id+'.mjs'),variant);fs.writeFileSync(path.join(out,id+'.log'),log);results.push({id,syntaxChecked:true,detected:r.status!==0&&!r.error&&/ERR_ASSERTION|AssertionError/.test(log)&&!/ERR_MODULE_NOT_FOUND|ENOENT|testTimeoutFailure/.test(log),exitCode:r.status});}finally{fs.writeFileSync(file,original);}}
fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({offlineOnly:true,nativeExecuted:false,results},null,2)+'\n');console.log(JSON.stringify({total:results.length,detected:results.filter(x=>x.detected).length}));if(results.some(x=>!x.detected))process.exitCode=1;
