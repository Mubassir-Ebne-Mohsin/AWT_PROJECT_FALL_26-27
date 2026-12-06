/** Isolated syntax-valid source mutations. Only Node tests and fake transports run. */
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';
const [repo,out]=process.argv.slice(2);if(!repo||!out)throw Error('repo and output required');
fs.mkdirSync(out,{recursive:true});const root=path.join(repo,'calibration/region-lab'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'sf-typed-campaign-')),copied=new Set();
function copy(rel){if(copied.has(rel))return;copied.add(rel);const src=path.join(root,rel),to=path.join(temp,rel);fs.mkdirSync(path.dirname(to),{recursive:true});fs.copyFileSync(src,to);if(rel.endsWith('.mjs'))for(const match of fs.readFileSync(src,'utf8').matchAll(/(?:from\s*|import\s*)['"]([^'"]+\.mjs)['"]/g))if(match[1].startsWith('.'))copy(path.normalize(path.join(path.dirname(rel),match[1])));}
const testFile='test/pgcpu1-typed-campaign-session-v1.test.mjs';copy(testFile);
for(const file of ['pgcpu1-acquisition.v1.proposed.json','pgcpu1-preparation-coverage.v2.proposed.json','pgcpu1-bootstrap-chronology.v3.proposed.json','m4-postgres-cpu1-method.proposed.json','protocol.v4.proposed.json'])copy(file);
const run=()=>spawnSync(process.execPath,['--test','--test-concurrency=1','--test-timeout=5000',testFile],{cwd:temp,encoding:'utf8',timeout:15000,maxBuffer:2*1024*1024});
const baseline=run();fs.writeFileSync(path.join(out,'baseline.log'),baseline.stdout+baseline.stderr);if(baseline.status!==0||baseline.error)throw Error('Healthy mirror failed');
const session='lib/pgcpu1-typed-campaign-session-v1.mjs',cases=[
 ['thread-birth',session,'Object.keys(expected).every(k=>ack.identity?.[k]===expected[k])','true'],
 ['thread-context',session,'sameContext(ack.context,context)','true'],
 ['thread-replay',session,'!threads.has(role)&&![...threads.values()].some(x=>x.threadId===threadId)&&!nonces.has(nonce)','true'],
 ['runtime-baseline',session,"throw Error('PGCPU1_TYPED_CAMPAIGN_RUNTIME_BASELINE_UNAVAILABLE');",'return {ready:true};'],
 ['cutoff-reset',session,"check(cutoff===deadlineParentMs,'CUTOFF_RESET');",'/* omitted cutoff check */'],
 ['cleanup-success',session,'closed:joined&&faults.length===0&&releases.length>0&&releases.every(r=>r.ok)','closed:true'],
 ['pending-runtime',session,'savedEvidenceConsistent:false','savedEvidenceConsistent:true'],
 ['private-observer',session,'assertPrivateObserverRpcV2(observer,grant);','/* missing brand guard */'],
 ['catalog-pin',session,'coverage.catalogSha256===catalogSha256&&acquisitionHash(catalogBytes)===catalogSha256','true'],
 ['late-release',session,"const r=await Promise.allSettled(closeOwned({observer,control,deadlineParentMs:cutoff,bridgeClosed:false}).map((source,i)=>cleanupBound(source,'late-owned-'+i)));",'const r=[];'],
 ['late-cleanup',session,'state.late=done||clock.now()>=cutoff','state.late=false'],
 ['cell-refusal','lib/pgcpu1-typed-campaign-cell-v1.mjs',"throw Error('PGCPU1_TYPED_CELL_RUNTIME_COVERAGE_UNAVAILABLE');}},",'return {ready:true};}},']
];
const results=[];for(const [id,rel,from,to] of cases){const file=path.join(temp,rel),original=fs.readFileSync(file,'utf8');if(original.split(from).length!==2)throw Error('Nonunique source target '+id);try{const mutant=original.replace(from,to);fs.writeFileSync(file,mutant);const syntax=spawnSync(process.execPath,['--check',file],{encoding:'utf8',timeout:5000});if(syntax.status!==0)throw Error('Invalid syntax '+id);const r=run(),log=r.stdout+r.stderr;fs.writeFileSync(path.join(out,id+'.mjs'),mutant);fs.writeFileSync(path.join(out,id+'.log'),log);results.push({id,syntaxValid:true,exitCode:r.status,detected:r.status!==0&&!r.error&&/ERR_ASSERTION|AssertionError/.test(log)&&!/ERR_MODULE_NOT_FOUND|ENOENT|testTimeoutFailure/.test(log)});}finally{fs.writeFileSync(file,original);}}
const summary={nativeExecuted:false,total:results.length,detected:results.filter(x=>x.detected).length,results};fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary));if(results.some(x=>!x.detected))process.exitCode=1;
