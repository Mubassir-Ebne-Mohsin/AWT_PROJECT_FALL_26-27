const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'../../../..');
const p=f=>path.join(root,f),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const out=path.join(__dirname,'verification-final.json');if(fs.existsSync(out))throw Error('Exclusive verification exists');
const baseline=JSON.parse(fs.readFileSync(path.join(__dirname,'baseline.json'),'utf8'));
const run=(args,env={})=>{const r=cp.spawnSync(process.execPath,['--max-old-space-size=192',...args],{cwd:root,encoding:'utf8',windowsHide:true,timeout:45000,maxBuffer:2*1024*1024,env:{...process.env,...env}});return {status:r.status,stdout:r.stdout,stderr:r.stderr,error:r.error?.message??null};};
const test='calibration/region-lab/test/timing-r1-integration-v4.test.mjs';
const reuse=process.argv.includes('--lint-and-preservation-only')?JSON.parse(fs.readFileSync(path.join(__dirname,'verification-v2.json'),'utf8')):null;
const results={date:'2026-12-01',kind:'timing-r1-v4-integration-engineering-checks',physicalScreenExecuted:false,stage8Complete:false,checks:{},faults:[],preservation:{}};
try{
 const suite=reuse?reuse.checks.integration:run(['--test','--test-reporter=tap',test]);results.checks.integration=suite;
 assert.equal(suite.status,0,suite.stdout+suite.stderr);assert.match(suite.stdout,/# pass 14\r?\n/);
 const previous=reuse?reuse.checks.priorRegression:run(['--test','--test-reporter=tap','calibration/region-lab/test/timing-r1-harness-v3.test.mjs','calibration/region-lab/test/timing-r1-win32-broker-v2.test.mjs']);results.checks.priorRegression=previous;
 assert.equal(previous.status,0,previous.stdout+previous.stderr);assert.match(previous.stdout,/# pass 42\r?\n/);
 const loader=path.join(__dirname,'mutant-loader.mjs');
 if(!fs.existsSync(loader))fs.writeFileSync(loader,`import {registerHooks} from 'node:module';\nimport {inflateSync} from 'node:zlib';\nregisterHooks({load(url,ctx,next){if(url===process.env.STRESSFORGE_MUTANT_URL)return {format:'module',source:inflateSync(Buffer.from(process.env.STRESSFORGE_MUTANT_DEFLATE,'base64')).toString('utf8'),shortCircuit:true};return next(url,ctx);}});\n`,{flag:'wx'});
 const mutations=[
  {file:'calibration/region-lab/lib/timing-r1-integration-v4.mjs',name:'mutable cleanup deadline',pattern:'cleanup refuses changed cutoff',from:"ensure(epoch===this.cutoffEpoch,'IMMUTABLE_SESSION_CUTOFF');",to:'/* injected fault: immutable cutoff guard omitted */'},
  {file:'calibration/region-lab/lib/timing-r1-integration-v4.mjs',name:'resource ownership check removed',pattern:'resource cannot verify another sampler',from:"ensure(entry&&entry.containerId===message.containerId,'RESOURCE_NOT_OWNER');",to:'/* injected fault: ownership guard omitted */'},
  {file:'calibration/region-lab/lib/timing-r1-harness-v4.mjs',name:'broker cleanup failure ignored',pattern:'unverified or late broker cleanup',from:'raw.cleanupComplete&&broker.cleanupComplete&&raw.cleanup',to:'raw.cleanupComplete&&true&&raw.cleanup'},
  {file:'calibration/region-lab/lib/timing-r1-integration-v4.mjs',name:'broker shutdown falsely accepted',pattern:'broker shutdown is required',from:'shutdown.inBudgetVerified===true',to:'true'},
 ];
 for(const m of mutations){
  if(reuse){const old=reuse.faults.find(f=>f.name===m.name);assert.equal(old?.caught,true);results.faults.push(old);continue;}
  const src=fs.readFileSync(p(m.file),'utf8');assert.ok(src.includes(m.from),m.name);
  const value=zlib.deflateSync(Buffer.from(src.replace(m.from,m.to))).toString('base64');
  const r=run(['--import',pathToFileURL(loader).href,'--test','--test-reporter=tap','--test-name-pattern='+m.pattern,test],{STRESSFORGE_MUTANT_URL:pathToFileURL(p(m.file)).href,STRESSFORGE_MUTANT_DEFLATE:value});
  const caught=r.status===1&&/AssertionError|ERR_ASSERTION/.test(r.stdout+r.stderr);
  results.faults.push({name:m.name,caught,...r});assert.equal(caught,true,m.name+': '+r.stdout+r.stderr);
 }
 const files=Object.keys(baseline.files);
 const {Linter}=require(p('nest-boilerplate/nest-boilerplate/node_modules/eslint'));
 const lint=new Linter();results.checks.files=[];
 for(const file of files){
  const syntax=run(['--check',file]);
  const messages=lint.verify(fs.readFileSync(p(file),'utf8'),[{files:['**/*.mjs'],languageOptions:{ecmaVersion:'latest',sourceType:'module',globals:Object.fromEntries(['URL','console','process','Buffer','setTimeout','clearTimeout','structuredClone','AbortController'].map(k=>[k,'readonly']))},rules:{'no-unused-vars':['error',{argsIgnorePattern:'^_',caughtErrors:'none'}],'no-undef':'error','no-unreachable':'error','no-dupe-keys':'error'}}],{filename:file});
  results.checks.files.push({file,syntax:syntax.status,lint:messages});assert.equal(syntax.status,0);assert.equal(messages.length,0,JSON.stringify(messages));
 }
 for(const [file,h] of Object.entries(baseline.priorHashes))assert.equal(sha(fs.readFileSync(p(file))),h,file);
 results.preservation.priorHashesVerified=Object.keys(baseline.priorHashes).length;
 results.candidateHashes=Object.fromEntries([...files,'docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-integration-20261201/run-checks.cjs'].map(file=>[file,sha(fs.readFileSync(p(file)))]));
 results.reusedPassingTestsAndFaultsFrom=reuse?'verification-v2.json':null;
 results.status='passed';
}catch(error){results.status='failed';results.error={name:error.name,message:error.message};process.exitCode=1;}
fs.writeFileSync(out,JSON.stringify(results,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({status:results.status,error:results.error??null,faults:results.faults.map(f=>({name:f.name,caught:f.caught})),out}));
