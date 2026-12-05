const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE';
const read=n=>fs.readFileSync(path.join(root,n),'utf8');
const sourcePath='calibration/region-lab/lib/m4-occupancy-v1.mjs';
const source=read(sourcePath),tests=read('calibration/region-lab/test/m4-occupancy-v1.test.mjs');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'stressforge-m4-occupancy-'));
const mutations=[
 ['omit-completion-occupancy','const completionReceivedMs = processingEndMs + phases.completionMessagingMs;','const completionReceivedMs = processingEndMs;'],
 ['double-occupied-overhead','const slotReleasedMs = completionReceivedMs + heldDownstreamMs + phases.releaseBookkeepingMs;','const slotReleasedMs = completionReceivedMs + heldDownstreamMs + phases.releaseBookkeepingMs + phases.dispatchMs + phases.completionMessagingMs;'],
 ['release-at-client-timeout','freeAt[slot] = slotReleasedMs;','freeAt[slot] = Math.min(slotReleasedMs, deadlineAtMs);'],
 ['serialize-independent-slots','let slot = freeAt.findIndex(t => t <= job.enqueuedMs);','let slot = 0;'],
 ['late-success-relabel','const beforeDeadline = responseReadyMs < deadlineAtMs;','const beforeDeadline = true;'],
 ['incorrect-deadline-equality','const beforeDeadline = responseReadyMs < deadlineAtMs;','const beforeDeadline = responseReadyMs <= deadlineAtMs;'],
 ['hold-return-delay-in-slot','freeAt[slot] = slotReleasedMs;','freeAt[slot] = responseReadyMs;'],
 ['drop-held-downstream','const heldDownstreamMs = job.downstreamMode === \'hold-through-call\' ? downstreamMs : 0;','const heldDownstreamMs = 0;'],
 ['hold-released-downstream','const heldDownstreamMs = job.downstreamMode === \'hold-through-call\' ? downstreamMs : 0;','const heldDownstreamMs = downstreamMs;'],
 ['allow-same-slot-overlap',"check(nonempty[i].reservedMs >= nonempty[i - 1].slotReleasedMs, 'SLOT_OVERLAP');","check(true, 'SLOT_OVERLAP');"],
 ['silently-accept-foreign-clock',"span?.clockDomain === SYNTHETIC_CLOCK && span?.origin === 'synthetic'",'true'],
 ['run-downstream-after-error',"const downstreamMs = job.workOutcome === 'success' ? phases.downstreamMs : 0;",'const downstreamMs = phases.downstreamMs;'],
];
const outputs=[];
try{
 for(const [name,from,to] of [['baseline',null,null],...mutations,['restored',null,null]]){
  if(from&&source.split(from).length!==2)throw Error('MUTATION_ANCHOR:'+name);
  const mutated=from?source.replace(from,to):source;
  const url='data:text/javascript;base64,'+Buffer.from(mutated).toString('base64');
  const code=tests.replace("'../lib/m4-occupancy-v1.mjs'",JSON.stringify(url));
  const file=path.join(dir,name+'.test.mjs');fs.writeFileSync(file,code,{flag:'wx'});
  const run=spawnSync(process.execPath,['--max-old-space-size=192','--test',file],{encoding:'utf8',timeout:10000,windowsHide:true});
  const text=(run.stdout??'')+(run.stderr??'');
  const passed=Number(text.match(/tests (\d+)/)?.[1]??-1);
  const failures=Number(text.match(/fail (\d+)/)?.[1]??-1);
  if(run.error||run.signal||passed!==17)throw Error('NOT_COMPLETED:'+name+':'+text.slice(-600));
  if(from ? run.status===0||failures<1 : run.status!==0||failures!==0)throw Error('UNEXPECTED_RESULT:'+name+':'+text.slice(-600));
  outputs.push({name,sourceSha256:sha(mutated),exitCode:run.status,tests:passed,failedAssertions:failures,expected:from?'deliberate source fault detected':'all pass'});
 }
 if(sha(read(sourcePath))!==sha(source))throw Error('ORIGINAL_SOURCE_CHANGED');
 const audit=path.join(root,'docs/audit/region-lab-calibration-2026-11-28/m4-occupancy-20261204');fs.mkdirSync(audit,{recursive:true});
 fs.writeFileSync(path.join(audit,'mutation-results.json'),JSON.stringify({scope:'Actual-source mutation checks of synthetic reference only; isolated temporary data-URL imports, original files untouched',sourceSha256:sha(source),testSha256:sha(tests),testsPassed:17,mutationsCaught:mutations.length,results:outputs,nativeExecuted:false,stage8Complete:false},null,2)+'\n',{flag:'wx'});
 fs.copyFileSync(__filename,path.join(audit,'m4-occupancy-mutations.cjs'),fs.constants.COPYFILE_EXCL);
 console.log(JSON.stringify({baselineTests:17,mutationsCaught:mutations.length,restoredTests:17,originalSourceUnchanged:true}));
}finally{
 const resolved=path.resolve(dir),parent=path.resolve(os.tmpdir());
 if(path.dirname(resolved)!==parent||!path.basename(resolved).startsWith('stressforge-m4-occupancy-'))throw Error('CLEANUP_PATH');
 fs.rmSync(resolved,{recursive:true,force:true});
}
