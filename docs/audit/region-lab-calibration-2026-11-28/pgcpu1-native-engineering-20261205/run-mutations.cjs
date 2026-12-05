const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const stage='C:/Users/mubas/.codex/visualizations/2026/10/22/01a16359-aa40-7850-81b4-7b0b3f49cda9/pgcpu1-native-engineering-20261205';
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE';
const journal='pgcpu1-deferred-native-journal-v2.mjs',runtime='pgcpu1-deferred-runtime-v2.mjs';
const mutations=[
 ['native-loss',journal,'proof.eventsLost===0','true'],
 ['consumer-eof',journal,'proof.consumerEof===true','true'],
 ['source-faults',journal,"check(proof.sourceComplete===true&&Array.isArray(proof.sourceFaults)&&proof.sourceFaults.length===0,'SEAL_SOURCE_FAULTS');",''],
 ['sequence',journal,'event.sequence===this.#sequence+1','true'],
 ['scope',journal,'event[k]===this.#context[k]','true'],
 ['transcript',journal,"proof.transcriptSha256===this.#digest.copy().digest('hex')",'true'],
 ['after-seal',journal,"['collecting','draining'].includes(this.#state)",'true'],
 ['lifetime-order',journal,"check(born&&!exited,'LIFETIME_ORDER')","check(true,'LIFETIME_ORDER')"],
 ['early-js-validation',runtime,"check(row.stage!=='before-exposure'||row.validationCompletedParentMs<=trust.exposureStartParentMs,'PRE_EXPOSURE_VALIDATION');",''],
 ['cleanup-module-pin',runtime,"check(pin?.kind==='native'&&aliases.length>0&&aliases.every(i=>pin.roles.includes(i.role)),'EVENT_NATIVE_PIN');",''],
 ['derived-event-replay',runtime,"check(JSON.stringify(replay.events)===declaredEvents,'EVENT_REPLAY');",''],
 ['cutoff-family',journal,'<this.#cutoff','<=this.#cutoff','all']
];
const sources=Object.fromEntries([journal,runtime].map(name=>[name,fs.readFileSync(path.join(stage,name),'utf8')]));
const results=[];
for(const [name,file,old,replacement,mode]of mutations){
 const dir=path.join(stage,'mutations',name);fs.mkdirSync(path.join(dir,'lib'),{recursive:true});fs.mkdirSync(path.join(dir,'test'),{recursive:true});
 for(const module of [journal,runtime])fs.writeFileSync(path.join(dir,'lib',module),sources[module]);
 for(const dependency of ['pgcpu1-runtime-closure-v1.mjs','pgcpu1-spec-v1.mjs'])fs.copyFileSync(path.join(root,'calibration/region-lab/lib',dependency),path.join(dir,'lib',dependency));
 fs.copyFileSync(path.join(stage,'pgcpu1-deferred-native-v2.test.mjs'),path.join(dir,'test/deferred.test.mjs'));
 if(!sources[file].includes(old))throw Error('missing mutation '+name);
 const mutated=mode==='all'?sources[file].replaceAll(old,replacement):sources[file].replace(old,replacement);fs.writeFileSync(path.join(dir,'lib',file),mutated);
 const syntax=cp.spawnSync(process.execPath,['--check',path.join(dir,'lib',file)],{encoding:'utf8',timeout:10000});if(syntax.status!==0)throw Error('invalid syntax '+name);
 const run=cp.spawnSync(process.execPath,['--test',path.join(dir,'test/deferred.test.mjs')],{encoding:'utf8',timeout:20000});
 fs.writeFileSync(path.join(dir,'result.txt'),run.stdout+run.stderr);const detected=run.status!==0&&/fail [1-9]/.test(run.stdout);results.push({name,file,mode:mode??'one-site',exitCode:run.status,syntaxValid:true,detected});
}
fs.writeFileSync(path.join(stage,'mutation-results.json'),JSON.stringify({engineeringOnly:true,nativeMutationsTested:false,results},null,2)+'\n');console.log(JSON.stringify({detected:results.filter(x=>x.detected).length,total:results.length,survivors:results.filter(x=>!x.detected)}));if(results.some(x=>!x.detected))process.exitCode=1;
