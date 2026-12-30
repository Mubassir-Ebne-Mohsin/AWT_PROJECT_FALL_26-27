const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE',stage='C:/Users/mubas/.codex/visualizations/2026/10/22/01a16359-aa40-7850-81b4-7b0b3f49cda9/pgcpu1-private-capture-20261205';
const base=path.join(stage,'mutation-base'),lib=path.join(base,'lib'),testDir=path.join(base,'test');fs.mkdirSync(lib,{recursive:true});fs.mkdirSync(testDir,{recursive:true});
for(const n of fs.readdirSync(path.join(root,'calibration/region-lab/lib')).filter(n=>n.endsWith('.mjs')))fs.copyFileSync(path.join(root,'calibration/region-lab/lib',n),path.join(lib,n));
for(const n of fs.readdirSync(stage).filter(n=>n.endsWith('.mjs')&&!n.includes('.test.')&&!n.includes('-fixture-')&&!n.includes('-discover-')))fs.copyFileSync(path.join(stage,n),path.join(lib,n));
for(const n of ['pgcpu1-private-capture-v1.test.mjs','pgcpu1-private-launch-fixture-v1.mjs'])fs.copyFileSync(path.join(stage,n),path.join(testDir,n));
fs.copyFileSync(path.join(root,'calibration/region-lab/test/pgcpu1-authority-fixture-v1.mjs'),path.join(testDir,'pgcpu1-authority-fixture-v1.mjs'));
for(const n of ['m4-postgres-cpu1-method.proposed.json','protocol.v4.proposed.json'])fs.copyFileSync(path.join(root,'calibration/region-lab',n),path.join(base,n));
const cases=[
 ['mutable-grant','pgcpu1-observation-authority-v1.mjs','grants.set(publicGrant,freeze({','grants.set(publicGrant,({','observation grants are private'],
 ['scope-opt-in','pgcpu1-private-native-transport-v1.mjs',"check(this.#s.config.native.systemScopeApproved===true,'SYSTEM_SCOPE');",'','system scope is opt-in'],
 ['private-nonce','pgcpu1-private-native-transport-v1.mjs','m?.nonce===this.#grant.nonce','true','system scope is opt-in'],
 ['transcript','pgcpu1-private-native-transport-v1.mjs',"m.data.rawTranscriptSha256===this.#digest.copy().digest('hex')",'true','source loss, missing EOF'],
 ['native-eof','pgcpu1-private-native-transport-v1.mjs',"['controllerStopped','consumerEof','consumerClosed'].every(k=>response[k]===true)",'true','source loss, missing EOF'],
 ['sticky-expiry','pgcpu1-private-native-transport-v1.mjs',"this.#fault('RPC_TIMEOUT');",'','late fulfilled native RPC'],
 ['stdout-drain','pgcpu1-private-native-transport-v1.mjs',"child.once('close'","child.once('exit'",'process exit before stdout drains'],
 ['module-bytes','pgcpu1-early-observer-v1.mjs',"pgCpu1Hash(bytes)===pin.sha256,'TRANSFORMED_SOURCE'","true,'TRANSFORMED_SOURCE'",'transformed module bytes'],
 ['unknown-resolution','pgcpu1-early-observer-v1.mjs',"check(isBuiltin(specifier)||state.config.resolutions.some(r=>r.specifier===specifier&&r.parentURL===(context.parentURL??null)),'UNREGISTERED_RESOLUTION');",'','registered resolution metadata'],
 ['port-nonce','pgcpu1-observation-port-v1.mjs','m.nonce===nonce','true','observation request timeout is bounded'],
 ['bootstrap-target','pgcpu1-early-observed-launch-v2.mjs','new WorkerClass(bootstrap.absolutePath','new WorkerClass(entryPath','new launch routes both fake workers'],
 ['eager-prefix','pgcpu1-observation-authority-v1.mjs','pending.push(...row.eagerDependencies)','pending.push()','bootstrap prefix must close']
];
const results=[];for(const [name,module,old,replacement,pattern] of cases){const dir=path.join(stage,'mutation-cases',name);fs.cpSync(base,dir,{recursive:true});const file=path.join(dir,'lib',module),source=fs.readFileSync(file,'utf8');if(!source.includes(old))throw Error('mutation target '+name);fs.writeFileSync(file,source.replace(old,replacement));const syntax=cp.spawnSync(process.execPath,['--check',file],{encoding:'utf8',timeout:10000});if(syntax.status!==0)throw Error('syntax '+name);const run=cp.spawnSync(process.execPath,['--test','--test-name-pattern',pattern,path.join(dir,'test/pgcpu1-private-capture-v1.test.mjs')],{encoding:'utf8',timeout:45000});const log=run.stdout+run.stderr;const out=path.join(stage,'mutation-evidence',name);fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'result.txt'),log);fs.copyFileSync(file,path.join(out,module));results.push({name,module,pattern,syntaxValid:true,exitCode:run.status,detected:run.status!==0&&/fail [1-9]/.test(log),timedOut:!!run.error});}
fs.writeFileSync(path.join(stage,'mutation-results.json'),JSON.stringify({sourceOnly:true,nativeCodeExecuted:false,results},null,2)+'\n');console.log(JSON.stringify({detected:results.filter(x=>x.detected).length,total:results.length,survivors:results.filter(x=>!x.detected)}));if(results.some(x=>!x.detected))process.exitCode=1;
