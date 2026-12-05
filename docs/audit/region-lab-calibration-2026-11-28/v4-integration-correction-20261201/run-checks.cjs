const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'../../../..'),p=f=>path.join(root,f),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const output=path.join(__dirname,process.argv[2]||'verification.json');assert.equal(fs.existsSync(output),false,'Exclusive output exists');
const run=(args,env={})=>{const r=cp.spawnSync(process.execPath,['--max-old-space-size=192',...args],{cwd:root,encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:3*1024*1024,env:{...process.env,...env}});return {status:r.status,stdout:r.stdout,stderr:r.stderr,error:r.error?.message??null};};
const correction='calibration/region-lab/test/timing-r1-integration-v4-correction.test.mjs';
const tests=['calibration/region-lab/test/timing-r1-core.test.mjs','calibration/region-lab/test/timing-r1-host-sampler.test.mjs','calibration/region-lab/test/timing-r1-harness-v3.test.mjs','calibration/region-lab/test/timing-r1-win32-broker-v2.test.mjs','calibration/region-lab/test/timing-r1-integration-v4.test.mjs',correction];
const result={date:'2026-12-01',kind:'v4-integration-scoped-correction',status:'pending',tests:null,faults:[],fileChecks:[],preservation:{},nativeWorkloads:false,physicalScreenExecuted:false,stage8Complete:false};
try{
 const suite=run(['--test','--test-concurrency=1','--test-reporter=tap',...tests]);result.tests=suite;assert.equal(suite.status,0,suite.stdout+suite.stderr);
 const counts=Object.fromEntries(['tests','pass','fail'].map(k=>[k,Number(suite.stdout.match(new RegExp('^# '+k+' (\\d+)$','m'))?.[1])]));result.counts=counts;assert.equal(counts.fail,0);assert.equal(counts.pass,counts.tests);
 const loader=path.join(__dirname,'mutant-loader.mjs');
 const mutations=[
  {file:'calibration/region-lab/lib/timing-r1-harness-v4.mjs',name:'cleanup short circuits after lock refusal',pattern:'lock refusal still closes',from:"try{await session.beginCleanup(opts.cleanupDeadlineEpochMs);}catch(error){if(!session.faults.includes(error.message))session.faults.push(error.message);}",to:'await session.beginCleanup(opts.cleanupDeadlineEpochMs);'},
  {file:'calibration/region-lab/lib/timing-r1-integration-v4.mjs',name:'clean rollback retains busy slot',pattern:'verified assign rollback releases',from:'if(launchReserved&&!owned.has(message.scopeId)&&!this.coordinator.containers.has(message.scopeId)&&this.backend.unresolvedRollbacks.length===unresolvedBefore)inFlight=false;',to:'/* injected fault: busy slot never reset */'},
  {file:'calibration/region-lab/lib/timing-r1-integration-v4.mjs',name:'verified rollback keeps ghost coordinator entry',pattern:'resume rollback removes verified ghost',from:'this.coordinator.unregisterVerified(opts.scopeId,info.proof);',to:'/* injected fault: verified ghost retained */'},
  {file:'calibration/region-lab/lib/timing-r1-integration-v4.mjs',name:'truncated output accepted',pattern:'truncated output invalidates',from:"ensure(value?.outputBudgetExceeded!==true,'QUERY_OUTPUT_BUDGET');",to:'/* injected fault: output marker ignored */'},
  {file:'calibration/region-lab/lib/timing-r1-integration-v4.mjs',name:'query deadline no longer capped',pattern:'absolute per-query caps',from:'return Math.min(...cutoffs);',to:'return requested;'},
  {file:'calibration/region-lab/lib/timing-r1-integration-v4.mjs',name:'valid foreign container mismatch accepted',pattern:'foreign container request with valid',from:"ensure(entry&&entry.containerId===message.containerId,'RESOURCE_NOT_OWNER');",to:'/* injected fault: container mismatch ignored */'},
 ];
 for(const m of mutations){const src=fs.readFileSync(p(m.file),'utf8');assert.ok(src.includes(m.from),m.name);const mutant=src.replaceAll(m.from,m.to);const r=run(['--import',pathToFileURL(loader).href,'--test','--test-reporter=tap','--test-name-pattern='+m.pattern,correction],{STRESSFORGE_MUTANT_URL:pathToFileURL(p(m.file)).href,STRESSFORGE_MUTANT_DEFLATE:zlib.deflateSync(Buffer.from(mutant)).toString('base64')});
  const caught=r.status===1&&/AssertionError|ERR_ASSERTION/.test(r.stdout+r.stderr);result.faults.push({name:m.name,caught,...r});assert.equal(caught,true,m.name+': '+r.stdout+r.stderr);
 }
 const files=['calibration/region-lab/lib/timing-r1-integration-v4.mjs','calibration/region-lab/lib/timing-r1-harness-v4.mjs',correction];
 const {Linter}=require(p('nest-boilerplate/nest-boilerplate/node_modules/eslint'));const lint=new Linter();
 for(const file of files){const syntax=run(['--check',file]);const messages=lint.verify(fs.readFileSync(p(file),'utf8'),[{files:['**/*.mjs'],languageOptions:{ecmaVersion:'latest',sourceType:'module',globals:Object.fromEntries(['process','Buffer','URL','setTimeout','clearTimeout','structuredClone'].map(k=>[k,'readonly']))},rules:{'no-unused-vars':['error',{argsIgnorePattern:'^_',caughtErrors:'none'}],'no-undef':'error','no-unreachable':'error','no-dupe-keys':'error'}}],{filename:file});result.fileChecks.push({file,syntax:syntax.status,lint:messages});assert.equal(syntax.status,0);assert.equal(messages.length,0,JSON.stringify(messages));}
 const baseline=JSON.parse(fs.readFileSync(path.join(__dirname,'baseline.json'),'utf8'));
 for(const [f,h] of Object.entries(baseline.preservation))assert.equal(sha(fs.readFileSync(p(f))),h,f);
 for(const [f,entry] of Object.entries(baseline.archived)){assert.equal(sha(fs.readFileSync(p(entry.copy))),entry.sha256,entry.copy);if(!files.includes(f))assert.equal(sha(fs.readFileSync(p(f))),entry.sha256,f);}
 result.preservation={frozenHashes:Object.keys(baseline.preservation).length,archivedReviewedFiles:Object.keys(baseline.archived).length,existingTestsUnchanged:true};
 const sourceText=fs.readFileSync(p('calibration/region-lab/lib/timing-r1-harness-v4.mjs'),'utf8');assert.ok(sourceText.includes("'calibration/region-lab/test/timing-r1-win32-positive-budget.test.mjs'"));
 result.candidateHashes=Object.fromEntries([...files,'docs/audit/region-lab-calibration-2026-11-28/v4-integration-correction-20261201/run-checks.cjs','docs/audit/region-lab-calibration-2026-11-28/v4-integration-correction-20261201/mutant-loader.mjs'].map(f=>[f,sha(fs.readFileSync(p(f)))]));
 result.status='passed';
}catch(error){result.status='failed';result.error={name:error.name,message:error.message};process.exitCode=1;}
fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({status:result.status,counts:result.counts,faults:result.faults.map(f=>({name:f.name,caught:f.caught})),error:result.error??null,output}));
