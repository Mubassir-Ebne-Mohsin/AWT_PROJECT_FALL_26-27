const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE';const read=n=>fs.readFileSync(path.join(root,n),'utf8');const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const files={spec:read('calibration/region-lab/lib/pgcpu1-spec-v1.mjs'),allocator:read('calibration/region-lab/lib/pgcpu1-allocator-v1.mjs'),test:read('calibration/region-lab/test/pgcpu1-source-v1.test.mjs')};
const cases=[
 ['ignore-proposal-pin','spec','pgCpu1Hash(bytes)!==PGCPU1_PROPOSAL_SHA256','false'],
 ['change-query-parameter','spec',"return {text:PGCPU1_SQL,values:['200000']};","return {text:PGCPU1_SQL,values:['1']};"],
 ['ignore-effective-jit','spec',"c.settings.jit!=='off'",'false'],
 ['accept-sparse-setup','spec','||![0,1].every(i=>Object.hasOwn(clients,i))',''],
 ['lifo-instead-fifo','allocator','const root=this.#queue.shift(),client=this.#clients[index];','const root=this.#queue.pop(),client=this.#clients[index];'],
 ['disable-ready-client-rotation','allocator','this.#nextClient=(index+1)%2;','this.#nextClient=0;'],
 ['over-admit-queue','allocator','this.#queue.length>=128','this.#queue.length>=129'],
 ['accept-checksum-error','allocator','const good=isPgCpu1QueryResult(result);','const good=true;'],
 ['discard-client-deadlines','allocator',"if(r.status==='pending'){r.status='timeout';", "if(false){r.status='timeout';"],
 ['relabel-late-response','allocator',"if(root.status==='pending'){root.status=lease.outcome;",'if(true){root.status=lease.outcome;'],
 ['weaken-reservation-bracket','allocator','if(lease.reserveEndMs-lease.reserveBeginMs>.25)','if(lease.reserveEndMs-lease.reserveBeginMs>.5)'],
 ['ignore-saved-checksum','allocator',"ok(l.checksum===PGCPU1_CHECKSUM,'CHECKSUM')","ok(true,'CHECKSUM')"],
 ['ignore-saved-clock','allocator','l.clockDomain===body.clockDomain','true'],
 ['trust-cleared-expired-issues','allocator',"reasons.push('EXPIRED_SCHEDULE');",''],
 ['allow-physical-mode','allocator',"mode==='synthetic-engineering'&&identity(runId)",'identity(runId)'],
 ['authorize-profile-activation','allocator','activationEligible:false','activationEligible:true'],
 ['leak-snapshot-reference','allocator','const clone=x=>structuredClone(x);','const clone=x=>x;'],
 ['allow-deferred-dispatch','allocator',"if(e.type!=='reserve')ok(!(pending.length&&ready()>=0),'DISPATCH_GAP');","if(e.type!=='reserve')ok(true,'DISPATCH_GAP');"],
];
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'stressforge-pgcpu1-source-'));fs.mkdirSync(path.join(dir,'lib'));fs.mkdirSync(path.join(dir,'test'));
const outputs=[];try{
 fs.copyFileSync(path.join(root,'calibration/region-lab/m4-postgres-cpu1-method.proposed.json'),path.join(dir,'m4-postgres-cpu1-method.proposed.json'));
 fs.writeFileSync(path.join(dir,'test/pgcpu1-source-v1.test.mjs'),files.test);
 for(const [name,target,from,to]of [['baseline',null,null,null],...cases,['restored',null,null,null]]){
  if(from&&files[target].split(from).length!==2)throw Error('ANCHOR:'+name);
  const current={...files};if(target)current[target]=files[target].replace(from,to);
  fs.writeFileSync(path.join(dir,'lib/pgcpu1-spec-v1.mjs'),current.spec);fs.writeFileSync(path.join(dir,'lib/pgcpu1-allocator-v1.mjs'),current.allocator);
  const run=spawnSync(process.execPath,['--max-old-space-size=192','--test',path.join(dir,'test/pgcpu1-source-v1.test.mjs')],{encoding:'utf8',timeout:10000,windowsHide:true});
  const text=(run.stdout??'')+(run.stderr??''),tests=Number(text.match(/tests (\d+)/)?.[1]??-1),failed=Number(text.match(/fail (\d+)/)?.[1]??-1);
  if(run.error||run.signal||tests!==28)throw Error('INCOMPLETE:'+name+':'+text.slice(-600));
  if(target?run.status===0||failed<1:run.status!==0||failed!==0)throw Error('UNEXPECTED:'+name+':'+text.slice(-600));
  outputs.push({name,target,tests,failedAssertions:failed,exitCode:run.status});
 }
 for(const [key,file]of [['spec','lib/pgcpu1-spec-v1.mjs'],['allocator','lib/pgcpu1-allocator-v1.mjs'],['test','test/pgcpu1-source-v1.test.mjs']])if(sha(read('calibration/region-lab/'+file))!==sha(files[key]))throw Error('SOURCE_DRIFT');
 const audit=path.join(root,'docs/audit/region-lab-calibration-2026-11-28/pgcpu1-source-20261204');
 fs.writeFileSync(path.join(audit,'mutation-results-v2.json'),JSON.stringify({scope:'Actual-source synthetic allocator/spec/guard faults after immediate-dispatch correction; isolated temporary copies; no live SQL/native/physical execution',tests:28,mutationsCaught:cases.length,sourceHashes:Object.fromEntries(Object.entries(files).map(([k,v])=>[k,sha(v)])),results:outputs,liveSqlExecuted:false,stage8Complete:false},null,2)+'\n',{flag:'wx'});
 fs.copyFileSync(__filename,path.join(audit,'pgcpu1-source-mutations-v2.cjs'),fs.constants.COPYFILE_EXCL);
 console.log(JSON.stringify({baseline:28,mutationsCaught:cases.length,restored:28,originalFilesUnchanged:true}));
}finally{const resolved=path.resolve(dir);if(path.dirname(resolved)!==path.resolve(os.tmpdir())||!path.basename(resolved).startsWith('stressforge-pgcpu1-source-'))throw Error('CLEANUP_PATH');fs.rmSync(resolved,{recursive:true,force:true});}
