const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),os=require('node:os'),crypto=require('node:crypto');
const repo='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE',base=path.join(repo,'calibration/region-lab/stage9-qualification'),audit=path.join(repo,'docs/audit/region-lab-stage9-m4-watchdog-takeover-20261210');
const files=fs.readdirSync(base).filter(n=>n.endsWith('.mjs')),sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'),before=files.map(name=>({name,sha256:sha(path.join(base,name))}));
const tests=['contained-watchdog-v5.test.mjs','qualification-preparation-v5.test.mjs'];
const run=(args,cwd)=>cp.spawnSync(process.execPath,args,{cwd,encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024,windowsHide:true});
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'sf-watchdog-v5-faults-'));const results=[];
function snapshot(dir){fs.mkdirSync(dir);for(const f of files)fs.copyFileSync(path.join(base,f),path.join(dir,f));}
const baselineDir=path.join(temp,'baseline');snapshot(baselineDir);const baseline=run(['--test','--test-concurrency=1','--test-reporter=tap',...tests],baselineDir);fs.writeFileSync(path.join(audit,'fault-baseline.log'),baseline.stdout+baseline.stderr);if(baseline.status!==0)throw Error('FAULT_BASELINE_FAILED');
const defs=[
 ['policy-before-launch','held-job-port-v5.mjs',"policy.policy?.[k]!==heldJobPolicy[k]","false"],
 ['membership-before-resume','held-job-port-v5.mjs','assigned.containedBeforeExecution!==true','false'],
 ['immutable-native-cutoffs','held-job-port-v5.mjs','armed.immutableCutoffs!==true','false'],
 ['snapshot-verification','held-job-port-v5.mjs','p.verified!==true','false'],
 ['active-descendant','held-job-port-v5.mjs','p.activeProcesses!==0||p.rootExited!==true','false'],
 ['channel-drain','held-job-port-v5.mjs','channels.pendingFrames!==0','false'],
 ['pending-native-command','held-job-port-v5.mjs','p.pendingCommands!==0','false'],
 ['pending-native-launch','held-job-port-v5.mjs','p.pendingLaunches!==0','false'],
 ['native-reply-nonce','held-job-port-v5.mjs','value?.nonce!==ctx.nonce','false'],
 ['private-port-brand','held-job-port-v5.mjs','if(!branded.has(port))','if(false)'],
 ['disabled-physical-adapter','held-job-port-v5.mjs',"throw Error('HELD_JOB_NATIVE_ADAPTER_NOT_IMPLEMENTED_OR_QUALIFIED');",'return null;'],
 ['terminal-durability','contained-watchdog-v5.mjs',"persisted=p?.durable===true","persisted=true"],
 ['message-scope','contained-watchdog-v5.mjs','m.nonce!==context.nonce','false'],
 ['stop-after-done','workload-endpoint-v5.mjs','if(stopSent)return;','if(stopSent||finished)return;'],
 ['raw-byte-digest','qualification-preparation-v5.mjs','digestRaw(rawBytes)!==sha256','false'],
 ['http-sample-count','qualification-preparation-v5.mjs','rows.length!==cell.requests','false'],
 ['power-ac','qualification-preparation-v5.mjs','row.ac!==true','false'],
 ['generator-lag','qualification-preparation-v5.mjs','metrics.timerP99Ms>proposedQualificationRules.generator.p99Ms||metrics.timerMaxMs>proposedQualificationRules.generator.maxMs','false'],
 ['overhead-pair-gate','qualification-preparation-v5.mjs','timerDelta<=proposedQualificationRules.overhead.timerP99DeltaMaxMs','true'],
 ['legacy-physical-port-fence','watchdog-system-ports-v4.mjs',"if(io?.scope==='PHYSICAL_WATCHDOG_IO')throw Error('V4_PROCESS_TABLE_EXECUTION_DISABLED');",'/* mutation: unsafe physical scope accepted */'],
 ['legacy-direct-host-fence','runtime-qualification-child-v4.mjs',"throw Error('V4_DIRECT_CHILD_EXECUTION_DISABLED');",'/* mutation: direct host exposed */'],
];
for(const [id,name,from,to]of defs){const dir=path.join(temp,id);snapshot(dir);const p=path.join(dir,name),s=fs.readFileSync(p,'utf8');if(!s.includes(from))throw Error('MISSING_FAULT_TARGET:'+id);fs.writeFileSync(p,id==='message-scope'?s.replaceAll(from,to):s.replace(from,to));const syntax=run(['--check',name],dir);if(syntax.status!==0)throw Error('INVALID_FAULT_SYNTAX:'+id);const result=run(['--test','--test-concurrency=1','--test-reporter=tap',...tests],dir),out=result.stdout+result.stderr;fs.writeFileSync(path.join(audit,'fault-'+id+'.log'),out);const failed=Number(out.match(/^# fail (\d+)/m)?.[1]??0),assertions=(out.match(/code: 'ERR_ASSERTION'/g)??[]).length;results.push({id,file:name,syntaxValid:syntax.status===0,exitCode:result.status,failed,assertions,detected:result.status!==0&&failed>0&&assertions===failed});}
const unchanged=before.every(r=>sha(path.join(base,r.name))===r.sha256),report={scope:'OFFLINE_SOURCE_FAULTS_NOT_PHYSICAL',baseline:{exitCode:baseline.status,tests:Number(baseline.stdout.match(/^# tests (\d+)/m)?.[1])},results,detected:results.filter(r=>r.detected).length,total:results.length,sourceUnchanged:unchanged,scratch:temp};fs.writeFileSync(path.join(audit,'fault-results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));process.exitCode=unchanged&&report.detected===report.total?0:2;
