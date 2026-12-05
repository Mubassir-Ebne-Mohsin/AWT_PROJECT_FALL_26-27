/** Offline V2 faults. C# mutations exercise text guards only; no compilation or native execution. */
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';
const [root,out]=process.argv.slice(2);if(!root||!out)throw Error('source root and evidence directory required');fs.mkdirSync(out,{recursive:true});const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-coverage-v2-'));
const libraries=['pgcpu1-acquisition-plan-v1','pgcpu1-acquisition-journal-v1','pgcpu1-coverage-policy-v2','pgcpu1-descendants-v2','pgcpu1-active-cap-proof-v2','pgcpu1-tdh-schema-v2'];const files=[...libraries.map(x=>'lib/'+x+'.mjs'),...['pgcpu1-acquisition-kernel-v2','pgcpu1-acquisition-private-host-v2','pgcpu1-tdh-property-reader-v2'].map(x=>'native/'+x+'.cs'),...['base-fixture','fixture','coverage.test'].map(x=>'test/pgcpu1-coverage-v2/'+x+'.mjs')];for(const f of files){const target=path.join(dir,f);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(root,f),target);}
const run=()=>spawnSync(process.execPath,['--test','--test-timeout=2000','test/pgcpu1-coverage-v2/coverage.test.mjs'],{cwd:dir,env:process.env,encoding:'utf8',timeout:12000});const baseline=run();fs.writeFileSync(path.join(out,'baseline.log'),baseline.stdout+baseline.stderr);if(baseline.status!==0)throw Error('Healthy mirror failed');
const cases=[
 ['revision','lib/pgcpu1-coverage-policy-v2.mjs','sha(revisionBytes)===COVERAGE_V2_SHA256','true'],
 ['build-required','lib/pgcpu1-coverage-policy-v2.mjs','r.requiredByBuild===true','true'],
 ['prep-command','lib/pgcpu1-coverage-policy-v2.mjs','r.commands.includes(event.commandLine)','true'],
 ['prep-deadline','lib/pgcpu1-descendants-v2.mjs','death+du<=qpc(coverage.trafficStartQpc)','true'],
 ['prep-count','lib/pgcpu1-descendants-v2.mjs','count<=rule.maxInstances','true'],
 ['unknown-outer-job','lib/pgcpu1-active-cap-proof-v2.mjs','e.unknownOuterJobs===0','true'],
 ['limit-reset','lib/pgcpu1-active-cap-proof-v2.mjs','j.limitSetCount===1','true'],
 ['strict-cap','lib/pgcpu1-active-cap-proof-v2.mjs','&&total<cap','&&total<=cap'],
 ['host-exit','lib/pgcpu1-active-cap-proof-v2.mjs','e.bootstrap.heldHandleSignaled===true','true'],
 ['trace-join','lib/pgcpu1-active-cap-proof-v2.mjs','e.traceSha256===g.traceSha256','true'],
 ['raw-accounting','lib/pgcpu1-active-cap-proof-v2.mjs','raw&&raw.totalTerminatedProcesses===j.totalTerminatedProcesses','true'],
 ['metadata-pin','lib/pgcpu1-tdh-schema-v2.mjs','sha(metadataBytes)===e.metadataSha256','true'],
 ['u32-width','lib/pgcpu1-tdh-schema-v2.mjs',"b.length===4,'V2_TDH_U32'","true,'V2_TDH_U32'"],
 ['parent-ambiguity','lib/pgcpu1-tdh-schema-v2.mjs',"matches.length===1,'V2_PARENT_UNAMBIGUOUS'","matches.length>=1,'V2_PARENT_UNAMBIGUOUS'"],
 ['parent-event-birth','lib/pgcpu1-tdh-schema-v2.mjs','parentIdentity.creationFileTime===decoded.parentCreationFileTime','true'],
 ['native-cap','native/pgcpu1-acquisition-kernel-v2.cs','ActiveLimit=1024U','ActiveLimit=1U'],
 ['native-revision','native/pgcpu1-acquisition-private-host-v2.cs','COVERAGE_V2_PIN','UNREVIEWED_COVERAGE'],
 ['native-metadata','native/pgcpu1-tdh-property-reader-v2.cs','sha==expectedSha256','true']
];
const results=[];for(const[id,rel,from,to]of cases){const file=path.join(dir,rel),original=fs.readFileSync(file,'utf8');if(original.split(from).length!==2)throw Error('Non-unique target '+id);const source=original.replace(from,to),native=rel.endsWith('.cs');try{fs.writeFileSync(file,source);if(!native){const s=spawnSync(process.execPath,['--check',file],{encoding:'utf8',timeout:10000});if(s.status!==0)throw Error('Invalid JS variant '+id);}const r=run(),log=r.stdout+r.stderr;fs.writeFileSync(path.join(out,id+(native?'.cs':'.mjs')),source);fs.writeFileSync(path.join(out,id+'.log'),log);results.push({id,kind:native?'native-text':'js-behavior',syntaxChecked:!native,detected:r.status!==0&&!r.error&&/ERR_ASSERTION|AssertionError/.test(log)&&!/ERR_MODULE_NOT_FOUND|ENOENT|testTimeoutFailure/.test(log),exitCode:r.status,sha256:createHash('sha256').update(source).digest('hex')});}finally{fs.writeFileSync(file,original);}}
const summary={offlineOnly:true,nativeCompiled:false,nativeExecuted:false,js:{total:results.filter(x=>x.kind==='js-behavior').length,detected:results.filter(x=>x.kind==='js-behavior'&&x.detected).length},nativeText:{total:results.filter(x=>x.kind==='native-text').length,detected:results.filter(x=>x.kind==='native-text'&&x.detected).length},results};fs.writeFileSync(path.join(out,'fault-checks.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary));if(results.some(x=>!x.detected))process.exitCode=1;
