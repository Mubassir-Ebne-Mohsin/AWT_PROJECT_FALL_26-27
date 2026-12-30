/** Offline mirrors; C# variants test source-text guards only, never native behavior. */
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';
const [root,out]=process.argv.slice(2);if(!root||!out)throw Error('root/out required');fs.mkdirSync(out,{recursive:true});const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-native-lifecycle-'));
const visited=new Set();function copy(rel){if(visited.has(rel))return;visited.add(rel);const source=path.join(root,rel),dest=path.join(dir,rel);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(source,dest);if(!rel.endsWith('.mjs'))return;const text=fs.readFileSync(source,'utf8');for(const m of text.matchAll(/(?:from\s*|import\s*)['"]([^'"]+\.mjs)['"]/g))if(m[1].startsWith('.'))copy(path.normalize(path.join(path.dirname(rel),m[1])));}
copy('test/pgcpu1-native-lifecycle-v2/lifecycle.test.mjs');
for(const n of ['pgcpu1-job-evidence-emitter-v2','pgcpu1-tdh-evidence-emitter-v2','pgcpu1-acquisition-kernel-v3','pgcpu1-acquisition-private-host-v3','pgcpu1-win32-etw-v3'])copy('native/'+n+'.cs');
for(const n of ['pgcpu1-acquisition.v1.proposed.json','pgcpu1-preparation-coverage.v2.proposed.json','m4-postgres-cpu1-method.proposed.json','protocol.v4.proposed.json'])copy(n);
const env={...process.env};delete env.ACQUISITION_PROPOSAL_PATH;delete env.COVERAGE_REVISION_PATH;
const run=()=>spawnSync(process.execPath,['--test','--test-concurrency=1','--test-timeout=2500','test/pgcpu1-native-lifecycle-v2/lifecycle.test.mjs'],{cwd:dir,env,encoding:'utf8',timeout:12000,maxBuffer:2*1024*1024});
const base=run();fs.writeFileSync(path.join(out,'baseline.log'),base.stdout+base.stderr);if(base.status!==0||base.error)throw Error('healthy mirror failed');
const life='lib/pgcpu1-coverage-provider-lifecycle-v2.mjs',pipe='lib/pgcpu1-acquisition-private-pipe-v2.mjs';
const cases=[
 ['fence-new-work',life,'!fenced&&!faults.length','!faults.length'],
 ['cutoff-reset',life,'cutoffMs===cutoff','true'],
 ['native-accounting-join',life,'j.totalTerminatedProcesses===a.totalTerminatedProcesses','true'],
 ['outer-job-join',life,'e.unknownOuterJobs===bootstrap.unknownOuterJobs','true'],
 ['fence-provenance',life,'bootstrap.commandsFencedQpc===fenceEvidence.commandsFencedQpc','true'],
 ['root-tdh-epoch',life,'d.parentCreationFileTime===p.broker.creationFileTime','true'],
 ['private-policy-bind',pipe,'coverage.basePlan===value','true'],
 ['native-job-clock','native/pgcpu1-job-evidence-emitter-v2.cs','beforeQpc=Stopwatch.GetTimestamp()','beforeQpc=0'],
 ['native-tdh-clock','native/pgcpu1-tdh-evidence-emitter-v2.cs','h.Timestamp.ToString(CultureInfo.InvariantCulture)','"0"'],
 ['native-shutdown-watchdog','native/pgcpu1-acquisition-private-host-v3.cs','if(op!="shutdown")Interlocked.Exchange(ref operationStop,0)','Interlocked.Exchange(ref operationStop,0)'],
 ['native-callback','native/pgcpu1-win32-etw-v3.cs','coverageEmitter.OnEvent(pointer);','/* callback suppressed */;']
];
const results=[];for(const [id,rel,from,to]of cases){const file=path.join(dir,rel),original=fs.readFileSync(file,'utf8');if(original.split(from).length!==2)throw Error('nonunique '+id);const variant=original.replace(from,to),native=rel.endsWith('.cs');try{fs.writeFileSync(file,variant);if(!native){const syntax=spawnSync(process.execPath,['--check',file],{encoding:'utf8',timeout:5000});if(syntax.status!==0)throw Error('invalid JS '+id);}const r=run(),log=r.stdout+r.stderr;fs.writeFileSync(path.join(out,id+(native?'.cs':'.mjs')),variant);fs.writeFileSync(path.join(out,id+'.log'),log);results.push({id,kind:native?'native-text':'js-behavior',syntaxChecked:!native,detected:r.status!==0&&!r.error&&/ERR_ASSERTION|AssertionError/.test(log)&&!/ERR_MODULE_NOT_FOUND|ENOENT|testTimeoutFailure/.test(log),exitCode:r.status});}finally{fs.writeFileSync(file,original);}}
const summary={offlineOnly:true,nativeCompiled:false,nativeExecuted:false,js:{total:results.filter(x=>x.kind==='js-behavior').length,detected:results.filter(x=>x.kind==='js-behavior'&&x.detected).length},nativeText:{total:results.filter(x=>x.kind==='native-text').length,detected:results.filter(x=>x.kind==='native-text'&&x.detected).length},results};fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary));if(results.some(x=>!x.detected))process.exitCode=1;
