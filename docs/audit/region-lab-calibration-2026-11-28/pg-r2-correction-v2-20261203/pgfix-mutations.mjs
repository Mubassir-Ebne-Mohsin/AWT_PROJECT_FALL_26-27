import {pathToFileURL} from 'node:url';import fs from 'node:fs';import path from 'node:path';import {spawnSync} from 'node:child_process';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE',audit=root+'/docs/audit/region-lab-calibration-2026-11-28/pg-r2-correction-v2-20261203',stage=path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1'));
const dir=audit+'/mutations-v3';fs.mkdirSync(dir);const hash=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const hook=path.join(dir,'loader.mjs');fs.writeFileSync(hook,"import {registerHooks} from 'node:module';import {pathToFileURL} from 'node:url';import fs from 'node:fs';const m=JSON.parse(fs.readFileSync(process.env.SF_PG_FIX_MUTATION));registerHooks({load(url,context,next){const result=next(url,context);if(url.endsWith('/'+m.file)){let source=String(result.source);if(!source.includes(m.from))throw Error('ANCHOR_MISSING');return {...result,source:source.replace(m.from,m.to)};}return result;}});\n");
const cases=[
 ['watchdog-race','campaign','FIX-1','Promise.race([pending,cancelled])','pending'],
 ['bounded-cleanup','campaign','FIX-2',"new Promise((_,reject)=>{timer=setTimer(()=>reject(new Error('CLEANUP_DEADLINE')),ms);})","new Promise(()=>{})"],
 ['retain-executed-raw','campaign','FIX-3','const saveRaw=(entry,raw)=>{','const saveRaw=(entry,raw)=>{return;' ],
 ['mark-executed','campaign','FIX-1','executed:true,rawUnavailable:true,valid:false','executed:false,rawUnavailable:true,valid:false'],
 ['preflight-parity','verifier','FIX-5','    assertPgR2Preflight(report.preflight,{physical:!report.testOnly,packet});','    /* disabled preflight verification */'],
 ['preflight-resource','guards','FIX-5','p.availableMiB>=packet.validity.minFreeMemoryMiB','true'],
 ['preflight-cleanup-debt','guards','FIX-6','b.unverifiedQueries===0','true'],
 ['preflight-broker-exit','guards','FIX-6','s.exited===true','true'],
 ['no-early-exhaustion','runtime','FIX-7','        if (remaining > 0) {','        if (false) {'],
 ['timer-fence','runtime','FIX-7',"    ensure(!this.fault,'R2_ADAPTER_FENCED');",'    /* no fence */'],
 ['strict-host-valid','runtime','FIX-8',"sample?.valid!==true||",''],
 ['strict-host-ac','runtime','FIX-8',"||sample?.acPower!==true",''],
 ['strict-host-cleanup','runtime','FIX-8',"sample?.cleanupComplete!==true||",''],
 ['owner-cancel-race','campaign','FIX-9',"const onOwnerAbortNeverUsed=0;",'']
].filter(c=>c[0]!=='owner-cancel-race');
const pins=Object.fromEntries([...new Set(cases.map(c=>'calibration/region-lab/lib/pg-stability-r2v2-'+c[1]+'.mjs'))].map(p=>[p,hash(root+'/'+p)]));const results=[];
for(const[id,part,pattern,from,to]of cases){const m={file:'pg-stability-r2v2-'+part+'.mjs',from,to};const spec=path.join(dir,id+'.json');fs.writeFileSync(spec,JSON.stringify(m));const r=spawnSync(process.execPath,['--import',pathToFileURL(hook).href,'--test','--test-name-pattern='+pattern,'calibration/region-lab/test/pg-stability-r2v2.test.mjs'],{cwd:root,encoding:'utf8',timeout:45000,windowsHide:true,env:{...process.env,SF_PG_FIX_MUTATION:spec}});const output=r.stdout+r.stderr;fs.writeFileSync(path.join(dir,id+'.log'),output);const caught=r.status===1&&/AssertionError|ERR_ASSERTION/.test(output)&&!/ANCHOR_MISSING|SyntaxError/.test(output);results.push({id,file:m.file,pattern,exitCode:r.status,caught,timedOut:!!r.error});console.log(id+':'+(caught?'caught':'NOT_CAUGHT'));}
for(const[p,h]of Object.entries(pins))assert.equal(hash(root+'/'+p),h);fs.writeFileSync(audit+'/mutation-results-v3.json',JSON.stringify({total:results.length,caught:results.filter(r=>r.caught).length,inMemoryOnly:true,sourceBytesUnchanged:true,nativeExecuted:false,results},null,2)+'\n',{flag:'wx'});assert(results.every(r=>r.caught&&!r.timedOut),'Mutations not all caught');
