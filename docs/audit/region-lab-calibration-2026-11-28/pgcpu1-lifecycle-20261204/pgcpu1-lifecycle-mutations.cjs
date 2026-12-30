const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE',read=n=>fs.readFileSync(path.join(root,n),'utf8'),sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const source=read('calibration/region-lab/lib/pgcpu1-lifecycle-v1.mjs'),tests=read('calibration/region-lab/test/pgcpu1-lifecycle-v1.test.mjs');
const cases=[
 ['accept-physical-mode',"mode==='synthetic-injected-fakes'",'true'],
 ['weaken-start-budget','const deadline=this.#time()+5000;','const deadline=this.#time()+10000;'],
 ['weaken-query-budget','deadline=this.#time()+2500;','deadline=this.#time()+5000;'],
 ['reset-cleanup-budget','const deadline=start+5000;','const deadline=start+10000;'],
 ['extend-drain-to-cleanup-limit','Math.min(start+3000,deadline)','Math.min(start+5000,deadline)'],
 ['forget-pending-source-on-timeout','done=true;if(timer!==null)','done=true;this.#pending.delete(entry.n);if(timer!==null)'],
 ['release-busy-client-on-timeout','entry.timedOut=true;this.#issue','entry.timedOut=true;this.#busy.clear();this.#issue'],
 ['allow-post-stop-stage',"check(allowStopping||(!this.#closing()&&!done),'STOPPING');","check(true,'STOPPING');"],
 ['skip-effective-jit-guard',"s.jit==='off'",'true'],
 ['reread-mutable-query-result',".then(()=>{check(job.sourceOutcome==='success','QUERY_RESULT');",".then(r=>{check(isPgCpu1QueryResult(r),'QUERY_RESULT');"],
 ['ignore-unknown-client','!this.#unknownHandle','true'],
 ['forget-thrown-clock-failure',"catch{this.#issue('CLOCK');throw new Error('PGCPU1_LIFECYCLE_CLOCK');}","catch{throw new Error('PGCPU1_LIFECYCLE_CLOCK');}"],
 ['drop-handle-on-clock-failure','if(!failed&&onValue)','if(!failed&&!clockFailed&&onValue)'],
 ['force-clean-proof','const complete=stopped?.runId','const complete=true||stopped?.runId'],
 ['return-mutable-cached-proof','return this.#stopResult;','return structuredClone(this.#stopResult);'],
 ['freeze-only-top-level',"if(v&&typeof v==='object')deepFreeze(v)",'if(false)deepFreeze(v)'],
 ['ignore-listener-proof','proof.listenerAbsent===true','true'],
 ['ignore-pending-cleanup-sources','this.#pending.size===0','true'],
 ['ignore-unclosed-clients','[...this.#clients.values()].every(c=>c.closed)','true'],
 ['weaken-early-rearm-cap','++rearms>32','++rearms>128'],
 ['duplicate-cleanup-attempt','if(this.#stopPromise)return this.#stopPromise;',''],
];
for(const [name,a]of cases)if(source.split(a).length!==2)throw Error('ANCHOR:'+name);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'stressforge-pgcpu1-lifecycle-'));fs.mkdirSync(path.join(dir,'lib'));fs.mkdirSync(path.join(dir,'test'));const outputs=[];
try{
 fs.copyFileSync(path.join(root,'calibration/region-lab/lib/pgcpu1-spec-v1.mjs'),path.join(dir,'lib/pgcpu1-spec-v1.mjs'));fs.writeFileSync(path.join(dir,'test/pgcpu1-lifecycle-v1.test.mjs'),tests);
 for(const [name,a,b]of [['baseline',null,null],...cases,['restored',null,null]]){
  fs.writeFileSync(path.join(dir,'lib/pgcpu1-lifecycle-v1.mjs'),a?source.replace(a,b):source);
  const r=spawnSync(process.execPath,['--max-old-space-size=192','--test',path.join(dir,'test/pgcpu1-lifecycle-v1.test.mjs')],{encoding:'utf8',timeout:10000,windowsHide:true});
  const out=(r.stdout??'')+(r.stderr??''),count=Number(out.match(/tests (\d+)/)?.[1]??-1),failed=Number(out.match(/fail (\d+)/)?.[1]??-1),cancelled=Number(out.match(/cancelled (\d+)/)?.[1]??-1);
  if(r.error||r.signal||count!==21||cancelled!==0)throw Error('INCOMPLETE:'+name+':'+out.slice(-900));
  if(a?r.status===0||failed<1:r.status!==0||failed!==0)throw Error('UNEXPECTED:'+name+':'+out.slice(-900));
  outputs.push({name,tests:count,failedAssertions:failed,cancelled,exitCode:r.status});
 }
 if(sha(read('calibration/region-lab/lib/pgcpu1-lifecycle-v1.mjs'))!==sha(source))throw Error('SOURCE_DRIFT');
 const audit=path.join(root,'docs/audit/region-lab-calibration-2026-11-28/pgcpu1-lifecycle-20261204');
 fs.writeFileSync(path.join(audit,'mutation-results.json'),JSON.stringify({scope:'Actual-source lifecycle faults using trusted injected fakes and virtual clock; no live SQL, OS timers or physical operations',tests:21,mutationsCaught:cases.length,sourceSha256:sha(source),testSha256:sha(tests),results:outputs,physicalExecution:false,stage8Complete:false},null,2)+'\n',{flag:'wx'});
 fs.copyFileSync(__filename,path.join(audit,'pgcpu1-lifecycle-mutations.cjs'),fs.constants.COPYFILE_EXCL);
 console.log(JSON.stringify({baseline:21,mutationsCaught:cases.length,restored:21,originalSourceUnchanged:true}));
}finally{const p=path.resolve(dir);if(path.dirname(p)!==path.resolve(os.tmpdir())||!path.basename(p).startsWith('stressforge-pgcpu1-lifecycle-'))throw Error('CLEANUP_PATH');fs.rmSync(p,{recursive:true,force:true});}
