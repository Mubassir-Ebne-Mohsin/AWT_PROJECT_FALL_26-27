/** Node-only source mutations. C#/C++ cases verify TEXT guards, not compilation or native behavior. */
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';
const [repo,out]=process.argv.slice(2);if(!repo||!out)throw Error('repo/out required');fs.mkdirSync(out,{recursive:true});const root=path.join(repo,'calibration/region-lab'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'sf-runtime-v1-')),copied=new Set();
function copy(rel){if(copied.has(rel))return;copied.add(rel);const src=path.join(root,rel),dest=path.join(temp,rel);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(src,dest);if(rel.endsWith('.mjs'))for(const m of fs.readFileSync(src,'utf8').matchAll(/(?:from\s*|import\s*)['"]([^'"]+\.mjs)['"]/g))if(m[1].startsWith('.'))copy(path.normalize(path.join(path.dirname(rel),m[1])));}
const entry='test/pgcpu1-typed-runtime-v1/collector.test.mjs';copy(entry);for(const file of ['pgcpu1-runtime-thread-v1.cc','pgcpu1-runtime-snapshot-v1.cs','pgcpu1-private-etw-host-v3.cs','pgcpu1-win32-etw-v5.cs'])copy('native/'+file);for(const file of ['pgcpu1-acquisition.v1.proposed.json','pgcpu1-preparation-coverage.v2.proposed.json','pgcpu1-bootstrap-chronology.v3.proposed.json','m4-postgres-cpu1-method.proposed.json','protocol.v4.proposed.json'])copy(file);
const run=()=>spawnSync(process.execPath,['--test','--test-concurrency=1','--test-timeout=5000',entry],{cwd:temp,encoding:'utf8',timeout:20000,maxBuffer:3*1024*1024});const base=run();fs.writeFileSync(path.join(out,'baseline.log'),base.stdout+base.stderr);if(base.status!==0||base.error)throw Error('Healthy mirror failed');
const c='lib/pgcpu1-typed-runtime-collector-v1.mjs',r='lib/pgcpu1-private-observer-rpc-v3.mjs',ch='lib/pgcpu1-runtime-thread-channel-v1.mjs';
const cases=[
 ['baseline-epoch',c,'b.creationToken===identity.creationToken','true'],
 ['baseline-digest',r,"m.data.pathsSha256===sha(Buffer.concat(p.paths.map(path=>enc({path}))))",'true'],
 ['module-hash',c,'hash(b)===p.sha256','true'],
 ['required-native',c,"check(modules.some(x=>key(x.path)===key(p.path)),'MISSING_NATIVE_MODULE')","check(true,'MISSING_NATIVE_MODULE')"],
 ['held-thread-epoch',c,'held.threadCreationToken===p.threadCreationToken','true'],
 ['held-process',c,'held.pid===p.pid','true'],
 ['held-alive',c,'held.heldAlive===true','true'],
 ['thread-clock',c,'time(p.beforeQpc).low>=thread.requestParentMs','true'],
 ['thread-challenge',ch,"check(m.proof.challenge===pending.challenge,'CHALLENGE')","check(true,'CHALLENGE')"],
 ['thread-reuse',c,'row.thread.osThreadId===p.osThreadId&&row.thread.threadCreationToken===p.threadCreationToken','true'],
 ['thread-alias',c,'other.thread.osThreadId!==p.osThreadId','true'],
 ['baseline-race',c,'high<qpc(row.baseline.beforeQpc)||low>qpc(row.baseline.throughQpc)','true'],
 ['boundary-uncertainty',c,'!(t.low-u<=point.requestParentMs&&t.high+u>point.requestParentMs)','true'],
 ['checkpoints',c,'row.observations.length===2','row.observations.length>=1'],
 ['source-loss',r,"['eventsLost','logBuffersLost','realtimeBuffersLost','bufferEventsLost','consumerStatus'].every","['logBuffersLost','realtimeBuffersLost','bufferEventsLost','consumerStatus'].every"],
 ['post-await-fence',c,"deadlineParentMs,'loader');active();check(js","deadlineParentMs,'loader');check(js"],
 ['source-clock',c,'clock===brand.clock&&sameContext','sameContext'],
 ['participant-session',ch,'sameContext(context,expected)','true'],
 ['participant-nonce',ch,"identity.nonce===p.launchToken+'-'+(identity.role==='sql-worker'?'worker':'sampler')",'true'],
 ['native-thread-id','native/pgcpu1-runtime-thread-v1.cc','GetCurrentThreadId()','1'],
 ['native-worker-probe','native/pgcpu1-runtime-thread-v1.cc','GetThreadTimes(GetCurrentThread()','GetThreadTimes(GetCurrentProcess()'],
 ['native-thread-owner','native/pgcpu1-runtime-snapshot-v1.cs','GetProcessIdOfThread(thread)==pid','true'],
 ['native-thread-epoch','native/pgcpu1-runtime-snapshot-v1.cs','U(tc.Value)==threadBirth','true'],
 ['native-thread-handle','native/pgcpu1-runtime-snapshot-v1.cs','CloseHandle(thread)','/* omitted */'],
 ['native-process-scope','native/pgcpu1-private-etw-host-v3.cs','L(p,"pid")==OwnerPid','true'],
 ['native-baseline-scope','native/pgcpu1-win32-etw-v5.cs','coverageEmitter.TryBirth(pid,out birth)','active.TryGetValue(pid,out birth)'],
 ['native-baseline-deadline','native/pgcpu1-win32-etw-v5.cs','through>=deadlineQpc','false']
];
const results=[];for(const [id,rel,from,to] of cases){const file=path.join(temp,rel),original=fs.readFileSync(file,'utf8');if(original.split(from).length!==2)throw Error('Nonunique target '+id);try{const variant=original.replace(from,to);fs.writeFileSync(file,variant);const js=rel.endsWith('.mjs');if(js){const check=spawnSync(process.execPath,['--check',file],{encoding:'utf8',timeout:5000});if(check.status!==0)throw Error('Syntax '+id);}const result=run(),log=result.stdout+result.stderr;fs.writeFileSync(path.join(out,id+path.extname(rel)),variant);fs.writeFileSync(path.join(out,id+'.log'),log);results.push({id,kind:js?'js-behavior':'native-text-only',syntaxChecked:js,detected:result.status!==0&&!result.error&&/ERR_ASSERTION|AssertionError/.test(log)&&!/ERR_MODULE_NOT_FOUND|ENOENT|testTimeoutFailure/.test(log),exitCode:result.status});}finally{fs.writeFileSync(file,original);}}
const summary={nativeCompiled:false,nativeExecuted:false,total:results.length,detected:results.filter(x=>x.detected).length,jsDetected:results.filter(x=>x.detected&&x.kind==='js-behavior').length,nativeTextDetected:results.filter(x=>x.detected&&x.kind==='native-text-only').length,results};fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary));if(results.some(x=>!x.detected))process.exitCode=1;
