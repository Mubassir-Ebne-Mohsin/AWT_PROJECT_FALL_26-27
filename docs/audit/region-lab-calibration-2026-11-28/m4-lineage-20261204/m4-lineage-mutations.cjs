const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE';
const read=n=>fs.readFileSync(path.join(root,n),'utf8');
const name='calibration/region-lab/lib/m4-fitting-lineage-v1.mjs';
const source=read(name),tests=read('calibration/region-lab/test/m4-fitting-lineage-v1.test.mjs');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const mutations=[
 ['skip-byte-hash','sha(bytes) === expected','true'],
 ['allow-exposed-identities','!trust.forbiddenRunIds.includes(reg.runId) && !trust.forbiddenSeeds.includes(reg.seed)','true'],
 ['allow-exposed-artifacts','digest(expected) && !trust.forbiddenArtifactSha256.includes(expected)','digest(expected)'],
 ['allow-diagnostic-registration',"reg.phase === 'fitting' && ident(reg.runId)",'ident(reg.runId)'],
 ['ignore-artifact-context','contextKeys.every(k => value[k] === registration[k])','true'],
 ['ignore-root-identity','r.id === planned.id && r.scheduledMs === planned.scheduledMs && !rootById.has(r.id)','true'],
 ['allow-foreign-clocks','s.clockDomain===reg.clockDomain','true'],
 ['allow-span-root-relabel',"['rootId','jobId','resourceId','slotId','enqueuedMs'].every(k=>s[k]===a[k])","['jobId','resourceId','slotId','enqueuedMs'].every(k=>s[k]===a[k])"],
 ['subtract-processing-not-server','const serverMs=root.serverEndMs-root.serverBeginMs;','const serverMs=5;'],
 ['add-overhead-again','const residualMs=observedMs-serverMs;','const residualMs=observedMs-serverMs+6;'],
 ['drop-timeout-spans','resourceSpans:accounted','resourceSpans:accounted.filter(s=>rootById.get(s.rootId).status!==\'timeout\')'],
 ['expose-favorable-survivors','residualCandidates:residualEligible?residuals:[]','residualCandidates:residuals'],
 ['allow-foreground-tail',"resource.role==='background'||s.slotReleasedMs<=root.serverEndMs",'true'],
 ['accept-overlapping-slots',"check(nonempty[i].reservedMs>=nonempty[i-1].slotReleasedMs,'SLOT_OVERLAP');","check(true,'SLOT_OVERLAP');"],
 ['skip-sample-coverage','residuals.length<200||residuals.length>10000','false'],
 ['allow-zero-unresolved-channel','residuals.length>0&&residuals.every(r=>r.residualMs===0)','false'],
 ['activate-unapproved-fitting','activationEligible:false','activationEligible:true'],
 ['allow-postgres-worker-substitution',"r.kind === 'worker'",'true'],
];
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'stressforge-m4-lineage-'));const outputs=[];
try{
 for(const [label,from,to] of [['baseline',null,null],...mutations,['restored',null,null]]){
  if(from&&source.split(from).length!==2)throw Error('ANCHOR:'+label);
  const changed=from?source.replace(from,to):source;
  const url='data:text/javascript;base64,'+Buffer.from(changed).toString('base64');
  const code=tests.replace("'../lib/m4-fitting-lineage-v1.mjs'",JSON.stringify(url));
  const file=path.join(dir,label+'.test.mjs');fs.writeFileSync(file,code,{flag:'wx'});
  const r=spawnSync(process.execPath,['--max-old-space-size=192','--test',file],{encoding:'utf8',timeout:10000,windowsHide:true});
  const text=(r.stdout??'')+(r.stderr??'');const count=Number(text.match(/tests (\d+)/)?.[1]??-1),fail=Number(text.match(/fail (\d+)/)?.[1]??-1);
  if(r.error||r.signal||count!==25)throw Error('INCOMPLETE:'+label+':'+text.slice(-600));
  if(from?r.status===0||fail<1:r.status!==0||fail!==0)throw Error('UNEXPECTED:'+label+':'+text.slice(-600));
  outputs.push({name:label,sourceSha256:sha(changed),exitCode:r.status,tests:count,failedAssertions:fail});
 }
 if(sha(read(name))!==sha(source))throw Error('SOURCE_CHANGED');
 const audit=path.join(root,'docs/audit/region-lab-calibration-2026-11-28/m4-lineage-20261204');fs.mkdirSync(audit,{recursive:true});
 fs.writeFileSync(path.join(audit,'mutation-results.json'),JSON.stringify({scope:'Source-only synthetic byte-lineage and residual validator; not fitting or empirical evidence',tests:25,actualSourceMutationsCaught:mutations.length,sourceSha256:sha(source),testSha256:sha(tests),results:outputs,nativeExecuted:false,stage8Complete:false},null,2)+'\n',{flag:'wx'});
 fs.copyFileSync(__filename,path.join(audit,'m4-lineage-mutations.cjs'),fs.constants.COPYFILE_EXCL);
 console.log(JSON.stringify({baseline:25,mutationsCaught:mutations.length,restored:25,originalSourceUnchanged:true}));
}finally{
 const resolved=path.resolve(dir);if(path.dirname(resolved)!==path.resolve(os.tmpdir())||!path.basename(resolved).startsWith('stressforge-m4-lineage-'))throw Error('CLEANUP_PATH');
 fs.rmSync(resolved,{recursive:true,force:true});
}
