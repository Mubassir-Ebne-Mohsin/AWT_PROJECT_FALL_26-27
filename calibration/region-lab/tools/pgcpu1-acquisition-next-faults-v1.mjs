/** Source mutations in offline mirrors; no native launch or measurement. */
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';
const [root,out]=process.argv.slice(2);if(!root||!out)throw Error('Usage: node tool.mjs sourceRoot evidenceDirectory');fs.mkdirSync(out,{recursive:true});const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-acquisition-next-'));
const sources=['pgcpu1-acquisition-plan-v1','pgcpu1-acquisition-journal-v1','pgcpu1-descendants-v1','pgcpu1-emergency-proof-v2','pgcpu1-acquisition-native-integration-v1'];
for(const file of [...sources.map(x=>'lib/'+x+'.mjs'),...['base-fixture','fixture','contracts.test'].map(x=>'test/pgcpu1-acquisition-next-v1/'+x+'.mjs')]){const target=path.join(dir,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(root,file),target);}
const run=()=>spawnSync(process.execPath,['--test','test/pgcpu1-acquisition-next-v1/contracts.test.mjs'],{cwd:dir,encoding:'utf8',timeout:15000,env:process.env});const healthy=run();fs.writeFileSync(path.join(out,'healthy.log'),healthy.stdout+healthy.stderr);if(healthy.status!==0)throw Error('Unhealthy mirror');
const cases=[
 ['graph-scope','pgcpu1-descendants-v1',"sameContext(e.context,p.context)&&e.planSha256===p.planSha256&&e.schemaSha256===p.schemaSha256","true"],
 ['graph-loss','pgcpu1-descendants-v1',"['eventsLost','logBuffersLost','realtimeBuffersLost','bufferEventsLost','consumerStatus','unresolvedEvents','unknownEvents'].every(k=>e.source[k]===0)","true"],
 ['graph-parent-birth','pgcpu1-descendants-v1',"birth-bu>=parentBirth&&birth+bu<parentDeath","true"],
 ['graph-containment','pgcpu1-descendants-v1',"start.identity.containerId===parent.identity.containerId","true"],
 ['graph-image','pgcpu1-descendants-v1',"event.identity.imageSha256===p.postgresImage.sha256&&event.identity.imageFileId===p.postgresImage.imageFileId","true"],
 ['graph-single-postmaster','pgcpu1-descendants-v1',"principal===null,'GRAPH_SINGLE_POSTMASTER'","true,'GRAPH_SINGLE_POSTMASTER'"],
 ['graph-accounting','pgcpu1-descendants-v1',"a.totalProcesses===jobs.get(a.containerId)&&a.activeProcesses===0&&a.limitViolations===0","true"],
 ['graph-deadline','pgcpu1-descendants-v1',"e.completedMs<j.cutoff","true"],
 ['graph-pid-overlap','pgcpu1-descendants-v1',"xEnd<qpc(y.birthQpc)-qpc(y.birthUncertaintyQpc??'0')||yEnd<qpc(x.birthQpc)-qpc(x.birthUncertaintyQpc??'0')","true"],
 ['emergency-original','pgcpu1-emergency-proof-v2',"e.original.sha256===normal.sha256&&e.original.present===true&&e.original.unchanged===true","true"],
 ['emergency-prearm','pgcpu1-emergency-proof-v2',"e.copy.preparedMs<window.trafficStartMs","true"],
 ['emergency-fence','pgcpu1-emergency-proof-v2',"e.fence.normalCapabilityRevoked===true","true"],
 ['emergency-normal-call','pgcpu1-emergency-proof-v2',"e.fence.normalNativeStopInvocationsAfterFence===0","true"],
 ['emergency-stopped','pgcpu1-emergency-proof-v2',"e.result.stopped===true&&e.result.pidFileAbsent===true&&e.result.listenerAbsent===true","true"],
 ['emergency-lock','pgcpu1-emergency-proof-v2',"window.cleanupLockedMs===j.cleanupLockedMs","true"],
 ['emergency-postmaster-exit','pgcpu1-emergency-proof-v2',"qpc(g.postmaster.exitQpc)+qpc(g.postmaster.exitUncertaintyQpc??'0')<=qpc(child.exitQpc)","true"],
 ['emergency-postmaster-live','pgcpu1-emergency-proof-v2',"qpc(child.resumeQpc)<qpc(g.postmaster.exitQpc)-qpc(g.postmaster.exitUncertaintyQpc??'0')","true"],
 ['native-raw-pin','pgcpu1-acquisition-native-integration-v1',"acquisitionHash(rawBytes)===rawSha256","true"],
 ['native-graph-projection','pgcpu1-acquisition-native-integration-v1',"equal(graph[k],raw[k])","true"],
 ['native-proof-body','pgcpu1-acquisition-native-integration-v1',"equal(proofBody,raw.emergencyRecord)","true"]
];
const results=[];for(const [id,module,from,to] of cases){const file=path.join(dir,'lib/'+module+'.mjs'),original=fs.readFileSync(file,'utf8');if(original.split(from).length!==2)throw Error('Target not unique: '+id);const source=original.replace(from,to);try{fs.writeFileSync(file,source);const syntax=spawnSync(process.execPath,['--check',file],{encoding:'utf8',timeout:15000});if(syntax.status!==0)throw Error('Syntax failure '+id);const r=run(),log=r.stdout+r.stderr;fs.writeFileSync(path.join(out,id+'.mjs'),source);fs.writeFileSync(path.join(out,id+'.log'),log);results.push({id,syntaxValid:true,exitCode:r.status,detected:r.status!==0&&!r.error&&/AssertionError|ERR_ASSERTION/.test(log)&&!/ERR_MODULE_NOT_FOUND|ENOENT/.test(log),sha256:createHash('sha256').update(source).digest('hex')});}finally{fs.writeFileSync(file,original);}}
const summary={offlineOnly:true,total:results.length,detected:results.filter(x=>x.detected).length,nativeExecuted:false,results};fs.writeFileSync(path.join(out,'fault-checks.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary));if(summary.total!==summary.detected)process.exitCode=1;
