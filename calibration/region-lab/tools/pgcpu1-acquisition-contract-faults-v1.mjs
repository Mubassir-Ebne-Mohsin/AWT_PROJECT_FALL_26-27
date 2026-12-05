/** Offline source-fault checks. Never invokes native components. */
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';
const [root,out]=process.argv.slice(2);if(!root||!out)throw Error('Usage: node fault-checks.mjs sourceRoot outputDirectory');fs.mkdirSync(out,{recursive:true});
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-acquisition-contract-'));
for(const f of ['lib/pgcpu1-acquisition-plan-v1.mjs','lib/pgcpu1-acquisition-journal-v1.mjs','test/pgcpu1-acquisition-v1/fixture.mjs','test/pgcpu1-acquisition-v1/contracts.test.mjs']){const dest=path.join(dir,f);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(root,f),dest);}
const run=()=>spawnSync(process.execPath,['--test','test/pgcpu1-acquisition-v1/contracts.test.mjs'],{cwd:dir,encoding:'utf8',timeout:15000,env:process.env});
const base=run();fs.writeFileSync(path.join(out,'baseline.log'),base.stdout+base.stderr);if(base.status!==0)throw Error('Healthy mirror failed');
const cases=[
 ['method','plan',"acquisitionHash(proposalBytes)===PGCPU1_ACQUISITION_METHOD_SHA256","true"],
 ['canonical','plan',"encodeAcquisitionDto(x).equals(bytes)","true"],
 ['scope','journal',"sameContext(f.context,p.context)&&f.planSha256===p.planSha256","true"],
 ['containment','journal',"f.payload.creationTimeJobList===true&&f.payload.suspended===true&&f.payload.restrictedInheritance===true&&f.payload.breakaway===false","true"],
 ['held-identity','journal',"JSON.stringify(f.payload.identity)===JSON.stringify(r.identity)&&f.payload.heldHandles===true","true"],
 ['readiness','journal',"f.payload.complete===false&&f.payload.nativePending===true&&f.payload.baselineKind==='held-executable-plus-prearmed-lifetime-trace'","true"],
 ['resume','journal',"f.payload.handleLeaseId===r.identity.handleLeaseId&&f.payload.resumeCount===1","true"],
 ['exit','journal',"f.payload.heldHandleSignaled===true","true"],
 ['cutoff','journal',"s.cutoff===null||f.observedMs<s.cutoff","true"],
 ['cleanup-fence','journal',"s.cutoff===null||f.state==='EXIT_OBSERVED'","true"],
 ['identity-reuse','journal',"![...s.roots.values()].some(x=>x.identity&&(x.identity.pid===f.payload.identity.pid&&x.index<5||x.identity.nonce===f.payload.identity.nonce||x.identity.handleLeaseId===f.payload.identity.handleLeaseId||x.identity.containerId===f.payload.identity.containerId))","true"],
 ['sticky-invalid','journal',"!s.invalid&&!s.sealed,'JOURNAL_CLOSED'","!s.sealed,'JOURNAL_CLOSED'"]
];
const results=[];
for(const [id,module,from,to] of cases){const rel='lib/pgcpu1-acquisition-'+module+'-v1.mjs',file=path.join(dir,rel),original=fs.readFileSync(file,'utf8');if(original.split(from).length!==2)throw Error('Mutation target not unique: '+id);const mutant=original.replace(from,to);try{fs.writeFileSync(file,mutant);const syntax=spawnSync(process.execPath,['--check',file],{encoding:'utf8',timeout:15000});if(syntax.status!==0)throw Error('Invalid mutant '+id);const r=run(),log=r.stdout+r.stderr;fs.writeFileSync(path.join(out,id+'.log'),log);fs.writeFileSync(path.join(out,id+'.mjs'),mutant);const detected=r.status!==0&&!r.error&&/ERR_ASSERTION|AssertionError/.test(log)&&!/ERR_MODULE_NOT_FOUND|ENOENT/.test(log);results.push({id,syntaxValid:true,detected,exitCode:r.status,sourceSha256:createHash('sha256').update(mutant).digest('hex')});}finally{fs.writeFileSync(file,original);}}
const summary={format:'pgcpu1-acquisition-source-faults-v1',offlineOnly:true,nativeExecuted:false,total:results.length,detected:results.filter(x=>x.detected).length,results};fs.writeFileSync(path.join(out,'fault-checks.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary));if(summary.total!==summary.detected)process.exitCode=1;
