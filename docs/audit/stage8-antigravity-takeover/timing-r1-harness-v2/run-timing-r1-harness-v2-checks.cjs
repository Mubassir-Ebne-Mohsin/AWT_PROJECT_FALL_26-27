"use strict";
const fs=require('node:fs');
const path=require('node:path');
const cp=require('node:child_process');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');

const repoRoot=process.argv[2]?path.resolve(process.argv[2]):path.resolve(__dirname,'../../../..');
const outFile=process.argv[3]?path.resolve(process.argv[3]):path.join(__dirname,'timing-r1-harness-v2-checks.json');
const p=rel=>path.join(repoRoot,rel);
const sha=buf=>crypto.createHash('sha256').update(buf).digest('hex');
const readJson=rel=>JSON.parse(fs.readFileSync(p(rel),'utf8'));

if(fs.existsSync(outFile)){
 throw new Error('EXCLUSIVE_OUTPUT_EXISTS: pass a fresh non-existent output path: '+outFile);
}

function runNode(args,extraEnv={}){
 const r=cp.spawnSync(process.execPath,['--max-old-space-size=192',...args],{
  cwd:repoRoot,
  encoding:'utf8',
  env:{...process.env,...extraEnv},
  timeout:120000,
  maxBuffer:4*1024*1024,
  windowsHide:true,
 });
 return {
  status:r.status,
  output:(r.stdout+r.stderr).replace(/data:text\/javascript;base64,[A-Za-z0-9+/=]+/g,'<in-memory-mutant>'),
  error:r.error?.message??null,
 };
}

function parseTapCounts(text){
 const get=k=>{const m=text.match(new RegExp('^# '+k+' (\\d+)$','m'));return m?Number(m[1]):null;};
 return {tests:get('tests'),pass:get('pass'),fail:get('fail')};
}

// 1. Run combined timing-r1 synthetic suite: 16 core + 18 sampler + 18 preserved v1 + 20 new v2 = 72 tests.
const suiteFiles=[
 'calibration/region-lab/test/timing-r1-core.test.mjs',
 'calibration/region-lab/test/timing-r1-host-sampler.test.mjs',
 'calibration/region-lab/test/timing-r1-harness.test.mjs',
 'calibration/region-lab/test/timing-r1-harness-v2.test.mjs',
];
const suiteRun=runNode(['--test','--test-concurrency=1','--test-reporter=tap',...suiteFiles]);
const suiteCounts=parseTapCounts(suiteRun.output);
assert.equal(suiteRun.status,0,suiteRun.output.slice(-2400));
assert.equal(suiteCounts.tests,72,'expected exactly 72 timing-r1 tests');
assert.equal(suiteCounts.pass,72,'expected all 72 timing-r1 tests to pass');
assert.equal(suiteCounts.fail,0,'expected 0 failed tests');

// 2. Ten targeted in-memory fault mutations covering all 5 Codex blockers + pre-run checklist (zero disk mutations).
const libImports=[
 'protocol.mjs',
 'timing-r1-core.mjs',
 'timing-r1-timers.mjs',
 'timing-r1-host-sampler.mjs',
 'timing-r1-native-v2.mjs',
 'timing-r1-workers-v2.mjs',
 'timing-r1-collector-v2.mjs',
 'timing-r1-campaign-v2.mjs',
];
function rewriteLocalImports(code){
 let out=code;
 for(const f of libImports){
  const href=JSON.stringify(pathToFileURL(p('calibration/region-lab/lib/'+f)).href);
  out=out.replaceAll(`'./${f}'`,href).replaceAll(`"./${f}"`,href);
 }
 return out;
}

const v2Test='calibration/region-lab/test/timing-r1-harness-v2.test.mjs';
const faultSpecs=[
 {
  name:'native scope authorization guard removed',
  envKey:'TIMING_V2_NATIVE_MODULE',
  file:'calibration/region-lab/lib/timing-r1-native-v2.mjs',
  pattern:'1. physical guards refuse',
  from:'authorization(receipt,{physical:kind===\'physical\'});',
  to:'/* fault: scope auth guard removed */',
 },
 {
  name:'default proof manufactures exited:true without containment',
  envKey:'TIMING_V2_NATIVE_MODULE',
  file:'calibration/region-lab/lib/timing-r1-native-v2.mjs',
  pattern:'2. counterexample 1 rejection',
  from:"return {exited:false,verified:false,rootClosed,rootExited,descendantsChecked:false,remainingPids:[child.pid],reason};",
  to:"return {exited:rootClosed,verified:rootClosed,rootClosed,rootExited,descendantsChecked:false,remainingPids:rootClosed?[]:[child.pid],reason:null};",
 },
 {
  name:'error event falsely marks rootClosed and rootExited',
  envKey:'TIMING_V2_NATIVE_MODULE',
  file:'calibration/region-lab/lib/timing-r1-native-v2.mjs',
  pattern:'3. counterexample 2 rejection',
  from:"lastError=error?.code??error?.message??'SPAWN_ERROR';\n  settle({exitCode:null,signal:null,error:lastError});",
  to:"lastError=error?.code??error?.message??'SPAWN_ERROR';\n  rootClosed=true;rootExited=true;\n  settle({exitCode:null,signal:null,error:lastError});",
 },
 {
  name:'terminateOwnedTree skips tree kill when rootClosed',
  envKey:'TIMING_V2_NATIVE_MODULE',
  file:'calibration/region-lab/lib/timing-r1-native-v2.mjs',
  pattern:'4. terminateOwnedTree kills tree BEFORE root',
  from:"}else if(platform==='win32'&&typeof killTreeFn==='function'){",
  to:"}else if(!rootClosed&&platform==='win32'&&typeof killTreeFn==='function'){",
 },
 {
  name:'resource worker omits periodic worker-owned tick arming',
  envKey:'TIMING_V2_WORKERS_MODULE',
  file:'calibration/region-lab/lib/timing-r1-workers-v2.mjs',
  pattern:'5. worker-owned common monitoring',
  from:"for(const tickOffsetMs of ticks){\n     workerTimers.arm('common-tick-'+tickOffsetMs,'dispatch',workerAnchorAt+tickOffsetMs,()=>runWorkerTick(tickOffsetMs));\n    }",
  to:'/* fault: worker-owned schedule omitted */',
 },
 {
  name:'validator omits delivery capture-age freshness check',
  envKey:'TIMING_V2_COLLECTOR_MODULE',
  file:'calibration/region-lab/lib/timing-r1-collector-v2.mjs',
  pattern:'6. counterexample 3 rejection',
  replacements:[
   ["if(recvEpoch-captureEpoch>2000)fail('stale memory at delivery');",'/* fault: delivery age check omitted */'],
   ["if(cellEndEpoch!==null&&(cellEndEpoch<lastCaptureEpoch||cellEndEpoch-lastCaptureEpoch>2000)){\n   fail('final capture freshness gap');\n  }",'/* fault: final capture age check omitted */'],
   ["if(anchorEpoch-captureEpoch>2000)fail('pre-anchor capture stale at anchor');",'/* fault: pre-anchor age check omitted */'],
   ["else if(workerAnchorAt-s.memoryCapturedAt>2000)fail('pre-anchor capture stale at worker anchor');",'/* fault: worker pre-anchor age check omitted */'],
  ],
 },
 {
  name:'collector omits pre-anchor stale freshness recheck at anchor',
  envKey:'TIMING_V2_COLLECTOR_MODULE',
  file:'calibration/region-lab/lib/timing-r1-collector-v2.mjs',
  pattern:'8. pre-anchor stale capture rejected',
  from:"if(anchored?.preflightFreshAtAnchor!==true||!Number.isFinite(preAgeAtAnchorEpoch)||preAgeAtAnchorEpoch<0||preAgeAtAnchorEpoch>2000){\n   abort('PREFLIGHT_STALE_AT_ANCHOR');\n  }",
  to:'/* fault: pre-anchor freshness check omitted */',
 },
 {
  name:'validator omits timer-chain arm/callback validation',
  envKey:'TIMING_V2_COLLECTOR_MODULE',
  file:'calibration/region-lab/lib/timing-r1-collector-v2.mjs',
  pattern:'9. counterexample 4 rejection',
  replacements:[
   ["if(r.arms.some(a=>!allowedKinds.includes(a?.kind))||r.callbacks.some(c=>!allowedKinds.includes(c?.kind))||r.cancels.some(x=>!allowedKinds.includes(x?.kind))){\n   failLife('foreign timer kind');\n  }",'/* fault: kind check omitted */'],
   ["for(const e of dispErrors)failLife('dispatch trace: '+e);",'/* fault: dispatch trace check omitted */'],
  ],
 },
 {
  name:'collector omits shared 5s cleanup deadline guard',
  envKey:'TIMING_V2_COLLECTOR_MODULE',
  file:'calibration/region-lab/lib/timing-r1-collector-v2.mjs',
  pattern:'10. shared 5s cleanup deadline bounds stalled parent close',
  from:"cleanupTimers.arm('shared-cleanup-deadline','expiry',cleanupDeadlineParent,()=>{",
  to:"cleanupTimers.arm('shared-cleanup-deadline','expiry',cleanupDeadlineParent+50000,()=>{",
 },
 {
  name:'campaign drops authoritativeState on post-ledger exception',
  envKey:'TIMING_V2_CAMPAIGN_MODULE',
  file:'calibration/region-lab/lib/timing-r1-campaign-v2.mjs',
  pattern:'18. authoritative post-ledger exception state',
  from:"error.authoritativeState={",
  to:"const _dropped={",
 },
];

const faults=[];
for(const spec of faultSpecs){
 const original=fs.readFileSync(p(spec.file),'utf8');
 let mutatedSource=original;
 const reps=spec.replacements??[[spec.from,spec.to]];
 for(const [from,to] of reps){
  assert.ok(mutatedSource.includes(from),'missing fault anchor for '+spec.name+': '+from);
  mutatedSource=mutatedSource.replaceAll(from,to);
 }
 const mutated=rewriteLocalImports(mutatedSource);
 const moduleUrl='data:text/javascript;base64,'+Buffer.from(mutated).toString('base64');
 const run=runNode(['--test','--test-name-pattern='+spec.pattern,v2Test],{[spec.envKey]:moduleUrl});
 const caught=run.status===1&&run.output.includes('AssertionError');
 faults.push({
  name:spec.name,
  file:spec.file,
  pattern:spec.pattern,
  status:run.status,
  caught,
  output:run.output.slice(-2400),
 });
}
assert.ok(faults.every(f=>f.caught),'all 10 faults must fail with AssertionError: '+JSON.stringify(faults.map(({name,status,caught})=>({name,status,caught}))));

// 3. Syntax check and scoped ESLint on all 8 new V2 ESM files.
const newFiles=[
 'calibration/region-lab/lib/timing-r1-native-v2.mjs',
 'calibration/region-lab/lib/timing-r1-workers-v2.mjs',
 'calibration/region-lab/lib/timing-r1-resource-worker-v2.mjs',
 'calibration/region-lab/lib/timing-r1-echo-worker-v2.mjs',
 'calibration/region-lab/lib/timing-r1-collector-v2.mjs',
 'calibration/region-lab/lib/timing-r1-campaign-v2.mjs',
 'calibration/region-lab/timing-feasibility-v2.mjs',
 'calibration/region-lab/test/timing-r1-harness-v2.test.mjs',
];
const {Linter}=require(p('nest-boilerplate/nest-boilerplate/node_modules/eslint'));
const linter=new Linter();
const lintGlobals=Object.fromEntries(['Buffer','process','URL','Uint8Array','AbortController','setTimeout','clearTimeout','setImmediate','queueMicrotask','console','structuredClone'].map(k=>[k,'readonly']));
const checks=newFiles.map(file=>({
 file,
 syntaxStatus:runNode(['--check',file]).status,
 lint:linter.verify(fs.readFileSync(p(file),'utf8'),[{
  files:['**/*.mjs'],
  languageOptions:{ecmaVersion:'latest',sourceType:'module',globals:lintGlobals},
  rules:{'no-unused-vars':['error',{argsIgnorePattern:'^_',caughtErrors:'none'}],'no-undef':'error','no-unreachable':'error','no-dupe-keys':'error'},
 }],{filename:file}),
}));
assert.ok(checks.every(c=>c.syntaxStatus===0&&c.lint.length===0),JSON.stringify(checks));

// 4. Preservation checks: 10 frozen PG sources, 22 saved PG artifacts, 19 prior reviewed candidates,
//    plus all 9 v1 harness candidate files and v1 audit JSON byte-identical.
const pgBase='calibration/region-lab/pg-stability-runs/pg-stability-20261129-ready/';
const pgReg=readJson(pgBase+'registration.json');
const pgMan=readJson(pgBase+'manifest.json');
for(const [file,h] of Object.entries(pgReg.sources))assert.equal(sha(fs.readFileSync(p(file))),h,'frozen source drift: '+file);
for(const [file,h] of Object.entries(pgMan))assert.equal(sha(fs.readFileSync(p(pgBase+file))),h,'saved artifact drift: '+file);

const priorAudits=[
 'docs/audit/region-lab-calibration-2026-11-28/pg-stability-correction-checks.json',
 'docs/audit/region-lab-calibration-2026-11-28/pg-stability-correction-v2-checks.json',
 'docs/audit/region-lab-calibration-2026-11-28/timing-r1-core-engineering-checks.json',
 'docs/audit/region-lab-calibration-2026-11-28/timing-r1-host-sampler-checks.json',
];
let priorCandidateFilesVerified=0;
for(const auditRel of priorAudits){
 const data=readJson(auditRel);
 for(const [file,h] of Object.entries(data.candidateHashes)){
  assert.equal(sha(fs.readFileSync(p(file))),h,'prior candidate drift: '+file);
  priorCandidateFilesVerified++;
 }
}
const occV2=readJson('docs/audit/occupied-cpu-review-v2/verification-results.json');
for(const [file,h] of Object.entries(occV2.createdHashes)){
 assert.equal(sha(fs.readFileSync(p(file))),h,'occupied-cpu-v2 drift: '+file);
 priorCandidateFilesVerified++;
}

const v1AuditRel='docs/audit/stage8-antigravity-takeover/timing-r1-harness-engineering/timing-r1-harness-checks.json';
assert.equal(sha(fs.readFileSync(p(v1AuditRel))),'91decaaeff3531d8696ce867019931aef7ff9bbbd68e6a48c314f30b4a25b7aa','v1 audit drift');
const v1Audit=readJson(v1AuditRel);
let v1CandidateFilesVerified=0;
for(const [file,h] of Object.entries(v1Audit.candidateHashes)){
 assert.equal(sha(fs.readFileSync(p(file))),h,'v1 candidate drift: '+file);
 v1CandidateFilesVerified++;
}

const receipt=readJson('calibration/region-lab/approval.timing-feasibility-r1.json');
assert.equal(receipt.engineering,true);
assert.equal(receipt.measurementExecution,'deferred_pending_separate_authorization');
assert.equal(receipt.attemptsAuthorized,0);
assert.equal(receipt.attemptConsumed,false);

const candidateHashes=Object.fromEntries(newFiles.map(file=>[file,sha(fs.readFileSync(p(file)))]));
const runnerRel=path.relative(repoRoot,__filename).replaceAll('\\','/');
candidateHashes[runnerRel]=sha(fs.readFileSync(__filename));

const result={
 kind:'timing-r1-full-harness-v2-synthetic-engineering',
 generatedAt:new Date().toISOString(),
 proposalSha256:'d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a',
 authorization:{
  engineering:receipt.engineering,
  measurementExecution:receipt.measurementExecution,
  attemptsAuthorized:receipt.attemptsAuthorized,
  attemptConsumed:receipt.attemptConsumed,
 },
 suite:{
  files:suiteFiles,
  exitCode:suiteRun.status,
  expectedTotal:72,
  ...suiteCounts,
  breakdown:{core:16,sampler:18,v1Preserved:18,v2New:20},
 },
 faults,
 checks,
 preservation:{
  registeredDiagnosticSourcesVerified:Object.keys(pgReg.sources).length,
  savedMeasuredArtifactsVerified:Object.keys(pgMan).length,
  priorCandidateFilesVerified,
  v1CandidateFilesVerified,
  v1AuditSha256Verified:'91decaaeff3531d8696ce867019931aef7ff9bbbd68e6a48c314f30b4a25b7aa',
 },
 candidateHashes,
 nativeOsContainmentPhysicallyTested:false,
 physicalProbeExecuted:false,
 acceptance:false,
 productionCalibrated:false,
 stage8Complete:false,
};

fs.mkdirSync(path.dirname(outFile),{recursive:true});
fs.writeFileSync(outFile,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({
 suite:result.suite,
 faults:result.faults.map(({name,status,caught})=>({name,status,caught})),
 syntaxAndLintClean:checks.every(c=>c.syntaxStatus===0&&c.lint.length===0),
 preservation:result.preservation,
 outFile,
 physicalProbeExecuted:false,
 stage8Complete:false,
},null,2));
