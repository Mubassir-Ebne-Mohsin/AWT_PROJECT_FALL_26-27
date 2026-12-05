const fs=require('fs'),path=require('path'),os=require('os'),cp=require('child_process'),assert=require('assert/strict');
const repo='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE',root=repo+'/calibration/region-lab';
const cases=[
 ['query-boundary','pg-stability-core.mjs','q.queryEndWorker-q.queryBeginWorker','q.queryEndWorker-q.acquireBeginWorker','pg-stability.test.mjs','query timing separated'],
 ['handoff','pg-stability-core.mjs','group[i-1].releaseBeginWorker','group[i-1].releaseEndWorker','pg-stability.test.mjs','handoff inside release'],
 ['success-only-query-cohort','pg-stability-core.mjs',"if(offset>=5000&&offset<15000&&q.outcome==='success')", "if(offset>=5000&&offset<15000&&q.outcome==='success'&&c?.status==='success')",'pg-stability.test.mjs','query timing separated'],
 ['missing-evidence-pass','pg-stability-core.mjs',"classification:issues.length?'inconclusive':flags.length?","classification:flags.length?",'pg-stability.test.mjs','all-case screening'],
 ['authorization','pg-stability-collector.mjs',"else ensure(gate(receipt,host,{packet}).allowed,'MEASUREMENT_GATE');","else { /* deliberate fault: bypass measurement guard */ }",'pg-stability.test.mjs','measured guard refuses'],
 ['timeout-overwrite','pg-stability-collector.mjs',"if(c.status!=='pending')return;","/* deliberate fault: overwrite immutable outcomes */",'pg-stability.test.mjs','scheduler uses injected'],
 ['source-drift','pg-stability-campaign.mjs',"ensure(hash(await d.sources())===hash(sourceMap),'SOURCE_CHANGED');","/* deliberate fault: ignore source drift */",'pg-stability-campaign.test.mjs','source drift and cleanup'],
 ['manifest-hash','pg-stability-campaign.mjs',"fileHash(full)===sha","true",'pg-stability-campaign.test.mjs','fixed synthetic campaign'],
];
const outcomes=[];
for(const [name,file,a,b,test,pattern]of cases){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sf-pgdiag-fault-'));fs.mkdirSync(path.join(tmp,'lib'));fs.mkdirSync(path.join(tmp,'test'));
 fs.copyFileSync(root+'/postgres-stability-r1.proposed.json',path.join(tmp,'postgres-stability-r1.proposed.json'));
 for(const f of fs.readdirSync(root+'/lib').filter(n=>n.startsWith('pg-stability-')&&n.endsWith('.mjs'))){let text=fs.readFileSync(root+'/lib/'+f,'utf8');
  if(f==='pg-stability-native.mjs')text=text.replace("import {workspace,repository} from './protocol.mjs';",`const workspace=${JSON.stringify(root)},repository=${JSON.stringify(repo)};`);
  if(f==='pg-stability-campaign.mjs')text=text.replace("import {workspace} from './protocol.mjs';",`const workspace=${JSON.stringify(root)};`);
  if(f===file){assert.ok(text.includes(a),'missing fault anchor '+name);text=text.replace(a,b);if(name==='timeout-overwrite')text=text.replace("now()>=c.scheduledParent+1000?'timeout':message.record.outcome==='success'?'success':'error'","message.record.outcome==='success'?'success':'error'");if(name==='source-drift')text=text.replace('!sourceStable','false');}
  fs.writeFileSync(path.join(tmp,'lib',f),text);
 }
 for(const f of['pg-stability.test.mjs','pg-stability-campaign.test.mjs','pg-stability.synthetic.mjs'])fs.copyFileSync(root+'/test/'+f,path.join(tmp,'test',f));
 const result=cp.spawnSync(process.execPath,['--max-old-space-size=192','--test','--test-concurrency=1','--test-name-pattern',pattern,path.join(tmp,'test',test)],{encoding:'utf8',maxBuffer:2*1024*1024});
 const text=result.stdout+result.stderr;fs.writeFileSync(path.join(tmp,'result.txt'),text);assert.ok(result.status!==0&&text.includes('AssertionError'),name+' must fail a real assertion, not just syntax/import/startup');outcomes.push({name,detected:true,exitCode:result.status,method:'isolated disposable copy; original source unchanged'});
}
fs.writeFileSync(path.join(__dirname,'pg-stability-fault-checks.json'),JSON.stringify(outcomes,null,2));console.log(JSON.stringify({count:outcomes.length,outcomes},null,2));
