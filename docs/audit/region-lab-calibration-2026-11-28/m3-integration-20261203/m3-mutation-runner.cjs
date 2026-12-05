const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process'),{pathToFileURL}=require('node:url');
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE',audit='docs/audit/region-lab-calibration-2026-11-28/m3-integration-20261203';
const prefix='timing-r2-m3-';
const cases=[
 ['M01-source-closure','binding',"ensure(hashR2(Object.keys(pkg.sourcePins).sort())===hashR2(required),'M3_COMPLETE_EXECUTION_CLOSURE');","ensure(true,'M3_COMPLETE_EXECUTION_CLOSURE');",'M3-10'],
 ['M02-fixed-workload','session',"ensure(hash(spec)===hash(powerStatusQuerySpecR2({helperBinarySha256:this.context.helperSha})),'M3_FIXED_SPEC');","ensure(true,'M3_FIXED_SPEC');",'M3-04'],
 ['M03-cutoff-identity','session',"ensure(epoch===this.cutoff,'M3_CLEANUP_IMMUTABLE');","ensure(true,'M3_CLEANUP_IMMUTABLE');",'M3-02'],
 ['M04-clock-translation','proxy','verifiedAt:v.verifiedAtEpochMs-this.timeOrigin','verifiedAt:v.verifiedAtEpochMs','M3-05'],
 ['M05-strict-power','core','if(host?.acPower!==true)','if(false)','M3-07'],
 ['M06-subphase-validation','collector',"if(!phases.every(finite)||phases.some((v,i)=>i>0&&v<phases[i-1])||typeof s.scopeId!=='string'||!Number.isSafeInteger(s.pid)||s.pid<=0)fail('R2 query subphase identity or chronology');","if(false)fail('R2 query subphase identity or chronology');",'M3-12'],
 ['M07-watchdog-race','campaign','const result=await Promise.race([pending,expired]);','const result=await pending;','M3-13'],
 ['M08-IPC-fence','session',"if(seen.size>=1024||this.pending.size>=64){stop('M3_PORT_RECORD_LIMIT');return;}","if(false){stop('M3_PORT_RECORD_LIMIT');return;}",'M3-14'],
 ['M09-preserve-executed-raw','campaign','saveRaw(entry,raw);delete entry.rawUnavailable;','/* mutation: omit executed raw */','M3-15'],
 ['M10-worker-ownership','session','endpointFailures.length===0&&result.cleanupComplete','result.cleanupComplete','M3-17'],
 ['M11-coalesced-close','workers','if(!this.m3ClosePromise)','if(true)','M3-18',true],
 ['M12-before-start-abort','campaign',"ensure(!signal?.aborted,'M3_ABORTED_BEFORE_CONSUMPTION');","ensure(true,'M3_ABORTED_BEFORE_CONSUMPTION');",'M3-19'],
 ['M13-raw-lineage','campaign',"ensure(raw.runId===d.runId&&raw.cellId===p.cell.cellId,'M3_RAW_LINEAGE');","ensure(true,'M3_RAW_LINEAGE');",'M3-20'],
 ['M14-offline-hash','verifier',"ensure(hashR2(fs.readFileSync(file))===h,'M3_ARTIFACT_HASH');","ensure(true,'M3_ARTIFACT_HASH');",'M3-16'],
 ['M15-offline-mode','verifier',"ensure(raw.kind===(report.testOnly?'synthetic-timing-feasibility-r2':'physical-timing-feasibility-r2'),'M3_RAW_KIND_PROVENANCE');","ensure(true,'M3_RAW_KIND_PROVENANCE');",'M3-22'],
 ['M16-preflight-copy','verifier',"ensure(m.files['preflight.json']&&hashR2(read('preflight.json'))===hashR2(report.preflight),'M3_PREFLIGHT_COPY_DISAGREEMENT');","ensure(true,'M3_PREFLIGHT_COPY_DISAGREEMENT');",'M3-23'],
 ['M17-saved-package-identity','verifier',"ensure(report.runId===pkg.runId&&reg.inventorySha256===pkg.inventorySha256,'M3_SAVED_IDENTITY');","ensure(true,'M3_SAVED_IDENTITY');",'M3-24']
];
fs.mkdirSync(path.join(root,audit,'mutations-v3'),{recursive:true});const results=[];
for(const[id,module,from,to,pattern,all=false]of cases){const file=prefix+module+'.mjs',spec=path.join(root,audit,'mutations-v3',id+'.json');fs.writeFileSync(spec,JSON.stringify({file,from,to,all}));const r=spawnSync(process.execPath,['--import',pathToFileURL(path.join(__dirname,'m3-mutation-hook.mjs')).href,'--test','--test-name-pattern',pattern,'calibration/region-lab/test/timing-r2-m3-integration.test.mjs'],{cwd:root,env:{...process.env,SF_M3_MUTATION:spec},encoding:'utf8',timeout:30000,windowsHide:true});const log=r.stdout+r.stderr;fs.writeFileSync(path.join(root,audit,'mutations-v3',id+'.log'),log);const caught=r.status===1&&!r.error&&/ERR_ASSERTION|AssertionError/.test(log)&&!log.includes('M3_MUTATION_ANCHOR_MISSING');results.push({id,caught,status:r.status,timedOut:r.error?.code==='ETIMEDOUT'});console.log(id+': '+(caught?'ASSERTION_CAUGHT':'NOT_CAUGHT'));}
fs.writeFileSync(path.join(root,audit,'mutation-results-v3.json'),JSON.stringify({nativeExecuted:false,results},null,2));if(results.some(r=>!r.caught))process.exitCode=1;
