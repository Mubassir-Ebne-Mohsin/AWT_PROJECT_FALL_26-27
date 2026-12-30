/** Offline mutation checks. Native variants are textual guard checks, never compiled. */
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';
const [root,out]=process.argv.slice(2);if(!root||!out)throw Error('Source root and audit directory required');fs.mkdirSync(out,{recursive:true});const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-native-producer-'));
const files=['lib/pgcpu1-acquisition-plan-v1.mjs','lib/pgcpu1-acquisition-journal-v1.mjs','lib/pgcpu1-acquisition-engineering-driver-v1.mjs','native/pgcpu1-acquisition-kernel-v1.cs',...['base-fixture','fixture','driver.test'].map(x=>'test/pgcpu1-native-producer-v1/'+x+'.mjs')];for(const f of files){const dest=path.join(dir,f);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(root,f),dest);}
const run=()=>spawnSync(process.execPath,['--test','test/pgcpu1-native-producer-v1/driver.test.mjs'],{cwd:dir,env:process.env,encoding:'utf8',timeout:15000});const base=run();fs.writeFileSync(path.join(out,'baseline.log'),base.stdout+base.stderr);if(base.status!==0)throw Error('Healthy mirror failed');
const cases=[
 ['close-fence','js',"demand(!closing&&!invalid,'DRIVER_FENCED')","demand(true,'DRIVER_FENCED')"],
 ['observer-binding','js',"same(a.identity,identity),'DRIVER_OBSERVER_IDENTITY'","true,'DRIVER_OBSERVER_IDENTITY'"],
 ['observer-pending','js',"a.complete===false&&a.nativePending===true","true"],
 ['resume-count','js',"resumed.previousSuspendCount===1","true"],
 ['control-exit','js',"exit.exitCode===0,'DRIVER_CONTROL_FAILED'","true,'DRIVER_CONTROL_FAILED'"],
 ['resume-arrival-race','js',"resumeCount:1},resumed.commitQpc)","resumeCount:1})"],
 ['terminate-all','js',"for(const x of leases){try{pending.push","for(const x of leases.slice(0,1)){try{pending.push"],
 ['accounting-active','js',"a.activeProcesses===0&&a.limitViolations===0","true"],
 ['handles-close','js',"result?.handlesClosed===true","true"],
 ['commit-clock','js',"qpc(commitQpc)<=qpc(sample.qpc)","true"],
 ['native-suspended','native-text',"Suspended=0x4","Suspended=0x0"],
 ['native-job-list','native-text',"JobListAttribute=new IntPtr(0x0002000D)","JobListAttribute=new IntPtr(0x00020002)"],
 ['native-held-birth','native-text',"GetProcessTimes(owned.process","GetProcessTimes(IntPtr.Zero"],
 ['native-registry','native-text',"registry.Track(owned);","/* registry omitted */"]
];
const results=[];for(const[id,kind,from,to]of cases){const file=path.join(dir,kind==='js'?'lib/pgcpu1-acquisition-engineering-driver-v1.mjs':'native/pgcpu1-acquisition-kernel-v1.cs'),original=fs.readFileSync(file,'utf8');if(original.split(from).length!==2)throw Error('Non-unique target '+id);const mutant=original.replace(from,to);try{fs.writeFileSync(file,mutant);if(kind==='js'){const syntax=spawnSync(process.execPath,['--check',file],{encoding:'utf8',timeout:15000});if(syntax.status!==0)throw Error('Invalid JS variant '+id);}const r=run(),log=r.stdout+r.stderr;fs.writeFileSync(path.join(out,id+'.log'),log);fs.writeFileSync(path.join(out,id+(kind==='js'?'.mjs':'.cs')),mutant);results.push({id,kind,syntaxChecked:kind==='js',detected:r.status!==0&&!r.error&&/ERR_ASSERTION|AssertionError/.test(log)&&!/ERR_MODULE_NOT_FOUND|ENOENT/.test(log),exitCode:r.status,sha256:createHash('sha256').update(mutant).digest('hex')});}finally{fs.writeFileSync(file,original);}}
const summary={offlineOnly:true,jsBehavioral:{total:results.filter(x=>x.kind==='js').length,detected:results.filter(x=>x.kind==='js'&&x.detected).length},nativeTextGuards:{total:results.filter(x=>x.kind==='native-text').length,detected:results.filter(x=>x.kind==='native-text'&&x.detected).length},nativeCompiled:false,nativeExecuted:false,results};fs.writeFileSync(path.join(out,'fault-checks.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary));if(results.some(x=>!x.detected))process.exitCode=1;
