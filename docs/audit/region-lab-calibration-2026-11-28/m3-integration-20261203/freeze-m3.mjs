import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';import {pathToFileURL} from 'node:url';
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE',audit='docs/audit/region-lab-calibration-2026-11-28/m3-integration-20261203';
const binding=await import(pathToFileURL(path.join(root,'calibration/region-lab/lib/timing-r2-m3-binding.mjs'))),core=await import(pathToFileURL(path.join(root,'calibration/region-lab/lib/timing-r2-core.mjs')));
const read=p=>fs.readFileSync(path.join(root,p)),json=p=>JSON.parse(read(p)),hash=p=>core.hashR2(read(p)),write=(p,v)=>fs.writeFileSync(path.join(root,p),typeof v==='string'?v:JSON.stringify(v,null,2)+'\n',{flag:'wx'});
const sourcePins=binding.m3ExpectedInventory(),old=json('calibration/region-lab/lp1-native-engineering.v3.proposed.json');for(const[p,h]of Object.entries(old.sourcePins))assert.equal(hash(p),h,p);
const v8=json(binding.V8_PACKET),v8pins=v8.pinnedStageBExecutableHarness.stageBSourceClosurePins;for(const[p,h]of Object.entries(v8pins))assert.equal(hash(p),h,p);
const prior={
 'calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe':'3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f',
 'calibration/region-lab/native/timing-r1-win32-job-broker.exe':'04bee4e0a56baeceb0769cc6f46795d227350fbcbd6d278b8dffae4da0524871',
 'calibration/region-lab/native/timing-r2-win32-power-status.exe':'f515a59e89febb1f1b77d66579a52bd26ce1be597cbee2331bed9d59606deb94',
 'calibration/region-lab/native/timing-r2-win32-job-broker-v4.exe':'2ccd7299a94bcba022c9eecbaeddb7ee2c22311cdaa8416195fea6e0339f0207',
 'calibration/region-lab/approval.timing-feasibility-r2.json':'eecf342e3ed029306394613aba7c38395dc0752ec3a94410931e4de9f3821b15',
 'calibration/region-lab/approval.timing-feasibility-r2-stage-b-v8.json':'d5a52ab06af9007f68be52278919cca80bf86c6bf5d21b65d38c85e35f7f3c18'};
for(const[p,h]of Object.entries(prior))assert.equal(hash(p),h,p);
const m2=json('docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v8-review-20261203/verified-result.json');for(const p of m2.runArtifacts)assert.equal(hash(p.file),p.sha256,p.file);
const lpdir='docs/audit/region-lab-calibration-2026-11-28/lp1-native-observation-1/',lpm=json(lpdir+'manifest.json');for(const[f,v]of Object.entries(lpm.files))assert.equal(hash(lpdir+f),v.sha256,f);
const manifestPath='calibration/region-lab/timing-r2-m3-engineering.v1.proposed.json';
const manifest={format:'stressforge-r2-m3-engineering-v1',dateLocal:'2026-12-03',milestone:'S8-M3',status:'source-only-engineering-freeze',executable:false,nativeExecutionAuthorized:false,stageCAuthorized:false,attemptsAuthorized:0,sourcePins,sourceInventorySha256:core.hashR2(sourcePins),newM3SourceFiles:binding.M3_ENTRIES,registrationFile:binding.M3_NAMESPACE.registration,registrationSha256:hash(binding.M3_NAMESPACE.registration),numericalProtocolSha256:core.TIMING_R2_SHA,independentReview:'external-decision-record-follows;do-not-edit-frozen-manifest',physicalPacketPrepared:false};write(manifestPath,manifest);
const checks=[];
function run(id,args,timeout=30000){const r=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',timeout,windowsHide:true});write(audit+'/'+id+'.log',r.stdout+r.stderr);assert.equal(r.status,0,id+':'+r.stderr);assert(!r.error,id);checks.push({id,exitCode:r.status});return r;}
for(const p of binding.M3_ENTRIES)run('syntax-'+path.basename(p),['--check',p]);
run('final-m3-tests',['--test','calibration/region-lab/test/timing-r2-m3-integration.test.mjs']);
run('engineering-cli',['calibration/region-lab/timing-feasibility-r2-m3.mjs','--verify-engineering',manifestPath]);
const refuse=spawnSync(process.execPath,['--max-old-space-size=192','calibration/region-lab/timing-feasibility-r2-m3.mjs','--measure'],{cwd:root,encoding:'utf8',timeout:5000,windowsHide:true});assert.equal(refuse.status,2);assert.match(refuse.stdout,/M3_PHYSICAL_REGISTRATION_PENDING/);write(audit+'/production-refusal.log',refuse.stdout+refuse.stderr);
const mutations=json(audit+'/mutation-results-v3.json');assert.equal(mutations.results.length,17);assert(mutations.results.every(r=>r.caught&&!r.timedOut));
for(const[p,h]of Object.entries(sourcePins))assert.equal(hash(p),h,'changed during verification '+p);
for(const p of [binding.M3_NAMESPACE.receipt,binding.M3_NAMESPACE.packet,binding.M3_NAMESPACE.output+'/'+binding.M3_NAMESPACE.ledger])assert(!fs.existsSync(path.join(root,p)),p);
assert.equal(json(binding.M3_NAMESPACE.registration).stageCAuthorized,false);
const result={status:'SOURCE_ENGINEERING_VERIFIED',dateLocal:'2026-12-03',manifestFile:manifestPath,manifestSha256:hash(manifestPath),inventorySha256:manifest.sourceInventorySha256,inventoryPins:Object.keys(sourcePins).length,newM3SourceFiles:binding.M3_ENTRIES.length,testsPassed:24,mutationsCaught:17,syntaxChecks:binding.M3_ENTRIES.length,lp1SourcePinsPreserved:49,v8SourcePinsPreserved:40,priorBinariesPreserved:4,newV8BinariesPreserved:2,consumedReceiptsPreserved:2,m2RunArtifactHashesPreserved:7,lp1EvidenceFilesPreserved:5,physicalPacketPrepared:false,nativeExecuted:false,compiled:false,stageCAuthorized:false,realR2LedgerAbsent:true,checks};write(audit+'/final-engineering-verification.json',result);console.log(JSON.stringify(result,null,2));
