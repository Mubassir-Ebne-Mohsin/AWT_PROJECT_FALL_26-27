/** Offline JS behavior mutations and separate native TEXT guards; never compiles native source. */
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';
const [root,out]=process.argv.slice(2);if(!root||!out)throw Error('source root and evidence directory required');fs.mkdirSync(out,{recursive:true});const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-private-host-'));
fs.mkdirSync(path.join(dir,'lib'),{recursive:true});for(const f of fs.readdirSync(path.join(root,'lib')).filter(x=>x.endsWith('.mjs')))fs.copyFileSync(path.join(root,'lib',f),path.join(dir,'lib',f));
for(const f of ['native/pgcpu1-acquisition-private-host-v1.cs',...['base-fixture','fixture','host.test'].map(x=>'test/pgcpu1-private-host-v1/'+x+'.mjs')]){const dest=path.join(dir,f);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(root,f),dest);}for(const f of ['protocol.v4.proposed.json','m4-postgres-cpu1-method.proposed.json'])if(fs.existsSync(path.join(root,f)))fs.copyFileSync(path.join(root,f),path.join(dir,f));
const run=()=>spawnSync(process.execPath,['--test','--test-timeout=1500','test/pgcpu1-private-host-v1/host.test.mjs'],{cwd:dir,env:process.env,encoding:'utf8',timeout:10000});const baseline=run();fs.writeFileSync(path.join(out,'baseline.log'),baseline.stdout+baseline.stderr);if(baseline.status!==0)throw Error('Healthy source mirror failed');
const cases=[
 ['command-pin','private-pipe',"x.commandSha256===pin.argumentsSha256&&sha(Buffer.from(x.commandLine,'utf8'))===x.commandSha256","true"],
 ['pipe-scope','private-pipe',"sameContext(m.context,context)&&m.nonce===nonce","true"],
 ['owner-birth','private-pipe',"h.ownerBirth===ownerBirth","true"],
 ['host-image','private-pipe',"h.broker.imageSha256===hostSha256&&h.broker.imageFileId===hostFileId","true"],
 ['plan-broker','private-pipe',"same(p.broker,hello.broker)","true"],
 ['bind-reservation','private-pipe',"!plan&&!binding&&hello&&mapping","!plan&&hello&&mapping"],
 ['close-cutoff','private-pipe',"pipes.get(api).cutoff===deadlineMs","true"],
 ['decoder-schema','process-decoder',"e.schemaSha256===p.schemaSha256","true"],
 ['numeric-qpc','process-decoder',"const t=qpc(e.qpc)","const t=qpc(String(e.qpc))"],
 ['duplicate-exit','process-decoder',"!records.some(x=>x.kind===e.kind&&key(x.identity)===key(e.identity))","true"],
 ['poll-time-substitution','host-provider',[["held.heldHandleSignaled===true&&event","held.heldHandleSignaled===true"],["exitQpc:event.exitQpc","exitQpc:held.exitObservedQpc"]]],
 ['fake-limit-zero','host-provider',"demand(a.limitEvidencePending===false,'PROVIDER_LIMIT_EVIDENCE_PENDING');throw Error('PGCPU1_ACQUISITION_PROVIDER_REQUIRES_LIMIT_EVENT_JOIN');","return {containerId:a.containerId,totalProcesses:a.totalProcesses,activeProcesses:a.activeProcesses,limitViolations:0};"],
 ['host-watchdog','native-text',"ownerWatch.Start();","/* no watchdog start */"],
 ['host-plan-fence','native-text',"Need(PlanHash!=null,\"UNBOUND\");","/* no plan fence */"],
 ['host-parent-birth','native-text',"GetProcessTimes(owner,","GetProcessTimes(GetCurrentProcess(),"]
];
const results=[];for(const[id,kind,from,to]of cases){const file=path.join(dir,kind==='native-text'?'native/pgcpu1-acquisition-private-host-v1.cs':'lib/pgcpu1-acquisition-'+kind+'-v1.mjs'),original=fs.readFileSync(file,'utf8');let mutant=original;const edits=Array.isArray(from)?from:[[from,to]];for(const[a,b]of edits){if(mutant.split(a).length!==2)throw Error('Non-unique target '+id);mutant=mutant.replace(a,b);}try{fs.writeFileSync(file,mutant);if(kind!=='native-text'){const s=spawnSync(process.execPath,['--check',file],{encoding:'utf8',timeout:10000});if(s.status!==0)throw Error('Invalid JS variant '+id);}const r=run(),log=r.stdout+r.stderr;fs.writeFileSync(path.join(out,id+(kind==='native-text'?'.cs':'.mjs')),mutant);fs.writeFileSync(path.join(out,id+'.log'),log);results.push({id,kind:kind==='native-text'?'native-text':'js-behavior',syntaxChecked:kind!=='native-text',detected:r.status!==0&&!r.error&&/ERR_ASSERTION|AssertionError/.test(log)&&!/ERR_MODULE_NOT_FOUND|ENOENT|testTimeoutFailure/.test(log),exitCode:r.status,sha256:createHash('sha256').update(mutant).digest('hex')});}finally{fs.writeFileSync(file,original);}}
const summary={offlineOnly:true,nativeCompiled:false,nativeExecuted:false,js:{total:results.filter(x=>x.kind==='js-behavior').length,detected:results.filter(x=>x.kind==='js-behavior'&&x.detected).length},nativeText:{total:results.filter(x=>x.kind==='native-text').length,detected:results.filter(x=>x.kind==='native-text'&&x.detected).length},results};fs.writeFileSync(path.join(out,'fault-checks.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary));if(results.some(x=>!x.detected))process.exitCode=1;
