/** Offline actual-source mutations. Native variants exercise text guards only. */
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';
const [root,out]=process.argv.slice(2);if(!root||!out)throw Error('root/out');fs.mkdirSync(out,{recursive:true});const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-bootstrap-v3-')),visited=new Set();
function copy(rel){if(visited.has(rel))return;visited.add(rel);const src=path.join(root,rel),dest=path.join(dir,rel);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(src,dest);if(rel.endsWith('.mjs'))for(const m of fs.readFileSync(src,'utf8').matchAll(/(?:from\s*|import\s*)['"]([^'"]+\.mjs)['"]/g))if(m[1].startsWith('.'))copy(path.normalize(path.join(path.dirname(rel),m[1])));}
copy('test/pgcpu1-bootstrap-v3/bootstrap.test.mjs');for(const n of ['pgcpu1-job-evidence-emitter-v3','pgcpu1-acquisition-private-host-v4'])copy('native/'+n+'.cs');for(const n of ['pgcpu1-acquisition.v1.proposed.json','pgcpu1-preparation-coverage.v2.proposed.json','pgcpu1-bootstrap-chronology.v3.proposed.json','m4-postgres-cpu1-method.proposed.json','protocol.v4.proposed.json'])copy(n);
const env={...process.env};delete env.ACQUISITION_PROPOSAL_PATH;delete env.COVERAGE_REVISION_PATH;const run=()=>spawnSync(process.execPath,['--test','--test-concurrency=1','--test-timeout=2500','test/pgcpu1-bootstrap-v3/bootstrap.test.mjs'],{cwd:dir,env,encoding:'utf8',timeout:12000,maxBuffer:2*1024*1024});const baseline=run();fs.writeFileSync(path.join(out,'baseline.log'),baseline.stdout+baseline.stderr);if(baseline.status!==0||baseline.error)throw Error('healthy mirror failed');
const admission='lib/pgcpu1-bootstrap-admission-v3.mjs',cases=[
 ['initial-terminated',admission,'first.totalTerminatedProcesses===0','true'],
 ['cap-before-assignment',admission,'qpc(job.beforeCreationQpc)<=start','true'],
 ['assignment-order',admission,'start<=end','true'],
 ['trace-arm',admission,'armed<=born-bu','true'],
 ['trace-through',admission,'through>=firstEnd','true'],
 ['trace-broker-epoch',admission,'same(t.brokerBirth.identity,p.base.broker)','true'],
 ['continuous-prefix',admission,"['continuousFromArmed','controllerStopped','consumerEof','consumerClosed'].every","['controllerStopped','consumerEof','consumerClosed'].every"],
 ['early-child',admission,'tick-u>=firstEnd','true',2],
 ['prefix-child-completeness',admission,'if(tick-u<=through)demand','if(false)demand'],
 ['prefix-parent',admission,'same(n.parent??p.base.broker,c.parent)','true'],
 ['native-admission-join','lib/pgcpu1-coverage-provider-lifecycle-v3.mjs','input.admissionBytes.equals(enc(bootstrap.admission))','true'],
 ['bind-chronology','lib/pgcpu1-acquisition-private-pipe-v3.mjs','chronologyRevisionSha256:BOOTSTRAP_CHRONOLOGY_V3_SHA256',"chronologyRevisionSha256:'0'.repeat(64)"],
 ['native-assignment-clock','native/pgcpu1-job-evidence-emitter-v3.cs','assignmentEndQpc=Stopwatch.GetTimestamp()','assignmentEndQpc=0'],
 ['native-first-counter','native/pgcpu1-job-evidence-emitter-v3.cs','a.TotalTerminatedProcesses==0','true'],
 ['native-host-pin','native/pgcpu1-acquisition-private-host-v4.cs','CHRONOLOGY_V3_PIN','UNAPPROVED_CHRONOLOGY']
];
const results=[];for(const [id,rel,from,to,count=1]of cases){const file=path.join(dir,rel),original=fs.readFileSync(file,'utf8');if(original.split(from).length!==count+1)throw Error('target count '+id);const variant=original.replaceAll(from,to),native=rel.endsWith('.cs');try{fs.writeFileSync(file,variant);if(!native){const s=spawnSync(process.execPath,['--check',file],{encoding:'utf8',timeout:5000});if(s.status!==0)throw Error('invalid JS variant '+id);}const r=run(),log=r.stdout+r.stderr;fs.writeFileSync(path.join(out,id+(native?'.cs':'.mjs')),variant);fs.writeFileSync(path.join(out,id+'.log'),log);results.push({id,kind:native?'native-text':'js-behavior',syntaxChecked:!native,detected:r.status!==0&&!r.error&&/ERR_ASSERTION|AssertionError/.test(log)&&!/ERR_MODULE_NOT_FOUND|ENOENT|testTimeoutFailure/.test(log),exitCode:r.status});}finally{fs.writeFileSync(file,original);}}
const summary={offlineOnly:true,nativeCompiled:false,nativeExecuted:false,js:{total:results.filter(x=>x.kind==='js-behavior').length,detected:results.filter(x=>x.kind==='js-behavior'&&x.detected).length},nativeText:{total:results.filter(x=>x.kind==='native-text').length,detected:results.filter(x=>x.kind==='native-text'&&x.detected).length},results};fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary));if(results.some(x=>!x.detected))process.exitCode=1;
