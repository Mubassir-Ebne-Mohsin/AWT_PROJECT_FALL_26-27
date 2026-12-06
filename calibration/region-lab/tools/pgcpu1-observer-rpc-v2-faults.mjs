/** Offline actual-source mutations. Native variants exercise text guards only. */
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';
const [root,out]=process.argv.slice(2);if(!root||!out)throw Error('root/out');fs.mkdirSync(out,{recursive:true});const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-observer-rpc-v2-')),visited=new Set();
function copy(rel){if(visited.has(rel))return;visited.add(rel);const src=path.join(root,rel),dest=path.join(dir,rel);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(src,dest);if(rel.endsWith('.mjs'))for(const m of fs.readFileSync(src,'utf8').matchAll(/(?:from\s*|import\s*)['"]([^'"]+\.mjs)['"]/g))if(m[1].startsWith('.'))copy(path.normalize(path.join(path.dirname(rel),m[1])));}
copy('test/pgcpu1-observer-rpc-v2/rpc.test.mjs');for(const n of ['pgcpu1-private-etw-host-v2','pgcpu1-tdh-evidence-emitter-v3','pgcpu1-win32-etw-v4'])copy('native/'+n+'.cs');for(const n of ['pgcpu1-acquisition.v1.proposed.json','pgcpu1-preparation-coverage.v2.proposed.json','pgcpu1-bootstrap-chronology.v3.proposed.json','m4-postgres-cpu1-method.proposed.json','protocol.v4.proposed.json'])copy(n);
const env={...process.env};delete env.ACQUISITION_PROPOSAL_PATH;delete env.COVERAGE_REVISION_PATH;const run=()=>spawnSync(process.execPath,['--test','--test-concurrency=1','--test-timeout=2500','test/pgcpu1-observer-rpc-v2/rpc.test.mjs'],{cwd:dir,env,encoding:'utf8',timeout:12000,maxBuffer:2*1024*1024});const baseline=run();fs.writeFileSync(path.join(out,'baseline.log'),baseline.stdout+baseline.stderr);if(baseline.status!==0||baseline.error)throw Error('healthy mirror failed');
const rpc='lib/pgcpu1-private-observer-rpc-v2.mjs',cases=[
 ['scope-nonce',rpc,'m.nonce===nonce','true'],
 ['scope-context',rpc,'sameContext(m.context,context)','true'],
 ['owner',rpc,'h.ownerPid===ownerPid','true'],
 ['fragment-order',rpc,'v.part===assembly.chunks.length','true'],
 ['drain-count',rpc,'m.data.delivered===p.delivered','true'],
 ['raw-catalog',rpc,'f.catalogSha256===catalogSha256','true'],
 ['broker-path',rpc,'pathKey(d.imagePath)===pathKey(armed)','true'],
 ['source-digest',rpc,'proof.rawFramesSha256===sha(Buffer.concat(raw))','true'],
 ['loss-counter',rpc,"['eventsLost','logBuffersLost','realtimeBuffersLost','bufferEventsLost','consumerStatus'].every","['logBuffersLost','realtimeBuffersLost','bufferEventsLost','consumerStatus'].every"],
 ['pending-consumer',rpc,"['pendingStartup','pendingStop','pendingConsumer'].every","['pendingStartup','pendingStop'].every"],
 ['process-exit',rpc,'?.code===0','?.code!==undefined',2],
 ['cutoff-reset',rpc,'cutoff===deadlineParentMs','true'],
 ['early-prefix',rpc,'qpc(d.qpc)-qpc(d.uncertaintyQpc)>=end','true'],
 ['broker-exit-join','lib/pgcpu1-observer-provider-bridge-v1.mjs','ends[0].qpc===e.bootstrap.exitQpc','true'],
 ['native-catalog','native/pgcpu1-tdh-evidence-emitter-v3.cs','"catalogSha256",catalog','"catalogSha256","unbound"'],
 ['native-prearm','native/pgcpu1-tdh-evidence-emitter-v3.cs','UNARMED_OWNER_CHILD','UNSCOPED_CHILD'],
 ['native-deadline','native/pgcpu1-private-etw-host-v2.cs','cleanupCutoff==0&&replied','cleanupCutoff==0'],
 ['native-callback','native/pgcpu1-win32-etw-v4.cs','coverageEmitter.OnEvent(pointer);','/* suppressed */;']
];
const results=[];for(const [id,rel,from,to,count=1]of cases){const file=path.join(dir,rel),original=fs.readFileSync(file,'utf8');if(original.split(from).length!==count+1)throw Error('target count '+id);const variant=original.replaceAll(from,to),native=rel.endsWith('.cs');try{fs.writeFileSync(file,variant);if(!native){const s=spawnSync(process.execPath,['--check',file],{encoding:'utf8',timeout:5000});if(s.status!==0)throw Error('invalid JS variant '+id);}const r=run(),log=r.stdout+r.stderr;fs.writeFileSync(path.join(out,id+(native?'.cs':'.mjs')),variant);fs.writeFileSync(path.join(out,id+'.log'),log);results.push({id,kind:native?'native-text':'js-behavior',syntaxChecked:!native,detected:r.status!==0&&!r.error&&/ERR_ASSERTION|AssertionError/.test(log)&&!/ERR_MODULE_NOT_FOUND|ENOENT|testTimeoutFailure/.test(log),exitCode:r.status});}finally{fs.writeFileSync(file,original);}}
const summary={offlineOnly:true,nativeCompiled:false,nativeExecuted:false,js:{total:results.filter(x=>x.kind==='js-behavior').length,detected:results.filter(x=>x.kind==='js-behavior'&&x.detected).length},nativeText:{total:results.filter(x=>x.kind==='native-text').length,detected:results.filter(x=>x.kind==='native-text'&&x.detected).length},results};fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary));if(results.some(x=>!x.detected))process.exitCode=1;
