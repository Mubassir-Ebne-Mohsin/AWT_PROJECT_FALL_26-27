const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE';const read=n=>fs.readFileSync(path.join(root,n),'utf8');const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const names=['pgcpu1-spec-v1.mjs','pgcpu1-allocator-v1.mjs','pgcpu1-clock-v1.mjs','pgcpu1-provenance-v1.mjs','pgcpu1-qualification-v1.mjs','analysis.mjs'];
const src=Object.fromEntries(names.map(n=>[n,read('calibration/region-lab/lib/'+n)]));const tests=read('calibration/region-lab/test/pgcpu1-integration-v1.test.mjs');
const cases=[
 ['erase-clock-coverage','pgcpu1-clock-v1.mjs','proof.samples[0].workerReceiveMs<=startWorkerMs&&proof.samples.at(-1).workerSendMs>=endWorkerMs','true'],
 ['ignore-clock-gaps','pgcpu1-clock-v1.mjs','s.parentSendMs-lastParent<=2000','s.parentSendMs-lastParent<=20000'],
 ['allow-wide-clock-uncertainty','pgcpu1-clock-v1.mjs','upper-lower<=1','upper-lower<=10'],
 ['skip-artifact-byte-hash','pgcpu1-provenance-v1.mjs','pgCpu1Hash(bytes)===pin','true'],
 ['ignore-registered-root-plan','pgcpu1-provenance-v1.mjs','JSON.stringify(cell.state.plan)===JSON.stringify(r.plan)','true'],
 ['allow-phase-laundering','pgcpu1-provenance-v1.mjs',"x.phase==='qualification'",'true'],
 ['allow-physical-start','pgcpu1-provenance-v1.mjs',"throw new Error('PGCPU1_PHYSICAL_BINDING_UNAVAILABLE');",'return true;'],
 ['ignore-translated-host-end','pgcpu1-qualification-v1.mjs','h.at(-1).parentMs>=parentRange.upperMs','true'],
 ['ignore-during-memory','pgcpu1-qualification-v1.mjs','s.availableMiB>=1536','s.availableMiB>=0'],
 ['weaken-cleanup-time','pgcpu1-qualification-v1.mjs','c.elapsedMs<=5000','c.elapsedMs<=10000'],
 ['ignore-listener-cleanup','pgcpu1-qualification-v1.mjs','c.listenerAbsent===true','true'],
 ['ignore-dependence-flags','pgcpu1-qualification-v1.mjs','Math.abs(r.r)>.2','false'],
 ['hide-stability-failures','pgcpu1-qualification-v1.mjs','Math.abs(difference)<=tolerance','true'],
 ['weaken-resource-sample-coverage','pgcpu1-qualification-v1.mjs',"const minimum=name==='pooled'?400:200;",'const minimum=1;'],
 ['weaken-lagged-pair-minimum','pgcpu1-qualification-v1.mjs','pgCpu1Correlation(x.slice(0,n),y.slice(0,n),200)','pgCpu1Correlation(x.slice(0,n),y.slice(0,n),1)'],
 ['ignore-inconclusive-precedence','pgcpu1-qualification-v1.mjs',"issues.length?'inconclusive'","false?'inconclusive'"],
 ['promote-synthetic-fitting','pgcpu1-qualification-v1.mjs','acceptance:false,canFit:false,physicalExecutionAuthorized:false','acceptance:false,canFit:true,physicalExecutionAuthorized:false'],
];
for(const [n,file,a]of cases)if(src[file].split(a).length!==2)throw Error('ANCHOR:'+n);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'stressforge-pgcpu1-integration-'));fs.mkdirSync(path.join(dir,'lib'));fs.mkdirSync(path.join(dir,'test'));const outputs=[];
try{
 fs.copyFileSync(path.join(root,'calibration/region-lab/m4-postgres-cpu1-method.proposed.json'),path.join(dir,'m4-postgres-cpu1-method.proposed.json'));
 fs.writeFileSync(path.join(dir,'test/pgcpu1-integration-v1.test.mjs'),tests);
 for(const [name,target,from,to]of [['baseline',null,null,null],...cases,['restored',null,null,null]]){
  for(const [file,text]of Object.entries(src))fs.writeFileSync(path.join(dir,'lib',file),file===target?text.replace(from,to):text);
  const r=spawnSync(process.execPath,['--max-old-space-size=192','--test',path.join(dir,'test/pgcpu1-integration-v1.test.mjs')],{encoding:'utf8',timeout:20000,windowsHide:true});
  const out=(r.stdout??'')+(r.stderr??''),count=Number(out.match(/tests (\d+)/)?.[1]??-1),failed=Number(out.match(/fail (\d+)/)?.[1]??-1);
  if(r.error||r.signal||count!==18)throw Error('INCOMPLETE:'+name+':'+out.slice(-700));
  if(target?r.status===0||failed<1:r.status!==0||failed!==0)throw Error('UNEXPECTED:'+name+':'+out.slice(-700));
  outputs.push({name,target,tests:count,failedAssertions:failed,exitCode:r.status});
 }
 for(const [name,text]of Object.entries(src))if(sha(read('calibration/region-lab/lib/'+name))!==sha(text))throw Error('SOURCE_DRIFT:'+name);
 const audit=path.join(root,'docs/audit/region-lab-calibration-2026-11-28/pgcpu1-integration-20261204');
 fs.writeFileSync(path.join(audit,'mutation-results.json'),JSON.stringify({scope:'Source-only fake-artifact interval/provenance/qualification fault checks; no measured evidence or physical start',tests:18,mutationsCaught:cases.length,sourceHashes:Object.fromEntries(Object.entries(src).map(([n,t])=>[n,sha(t)])),testSha256:sha(tests),results:outputs,liveSqlExecuted:false,stage8Complete:false},null,2)+'\n',{flag:'wx'});
 fs.copyFileSync(__filename,path.join(audit,'pgcpu1-integration-mutations.cjs'),fs.constants.COPYFILE_EXCL);
 console.log(JSON.stringify({baseline:18,mutationsCaught:cases.length,restored:18,originalFilesUnchanged:true}));
}finally{const p=path.resolve(dir);if(path.dirname(p)!==path.resolve(os.tmpdir())||!path.basename(p).startsWith('stressforge-pgcpu1-integration-'))throw Error('CLEANUP_PATH');fs.rmSync(p,{recursive:true,force:true});}
