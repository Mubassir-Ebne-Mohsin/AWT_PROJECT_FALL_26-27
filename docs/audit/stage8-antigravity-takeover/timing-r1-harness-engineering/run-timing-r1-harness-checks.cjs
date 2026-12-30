"use strict";
const fs=require('node:fs');
const path=require('node:path');
const cp=require('node:child_process');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');

const repoRoot=process.argv[2]?path.resolve(process.argv[2]):path.resolve(__dirname,'../../../..');
const outFile=process.argv[3]?path.resolve(process.argv[3]):path.join(__dirname,'timing-r1-harness-checks.json');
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
  timeout:90000,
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

// 1. Run combined timing-r1 synthetic suite: 16 core + 18 sampler + 18 new harness = 52 tests.
const suiteFiles=[
 'calibration/region-lab/test/timing-r1-core.test.mjs',
 'calibration/region-lab/test/timing-r1-host-sampler.test.mjs',
 'calibration/region-lab/test/timing-r1-harness.test.mjs',
];
const suiteRun=runNode(['--test','--test-concurrency=1','--test-reporter=tap',...suiteFiles]);
const suiteCounts=parseTapCounts(suiteRun.output);
assert.equal(suiteRun.status,0,suiteRun.output.slice(-2400));
assert.equal(suiteCounts.tests,52,'expected exactly 52 timing-r1 tests');
assert.equal(suiteCounts.pass,52,'expected all 52 timing-r1 tests to pass');
assert.equal(suiteCounts.fail,0,'expected 0 failed tests');

// 2. Seven targeted in-memory fault mutations (zero disk mutations; real AssertionError required).
const libImports=[
 'protocol.mjs',
 'timing-r1-core.mjs',
 'timing-r1-timers.mjs',
 'timing-r1-host-sampler.mjs',
 'timing-r1-native.mjs',
 'timing-r1-workers.mjs',
 'timing-r1-collector.mjs',
 'timing-r1-campaign.mjs',
];
function rewriteLocalImports(code){
 let out=code;
 for(const f of libImports){
  const href=JSON.stringify(pathToFileURL(p('calibration/region-lab/lib/'+f)).href);
  out=out.replaceAll(`'./${f}'`,href).replaceAll(`"./${f}"`,href);
 }
 return out;
}

const harnessTest='calibration/region-lab/test/timing-r1-harness.test.mjs';
const faultSpecs=[
 {
  name:'native physical guard removed',
  envKey:'TIMING_NATIVE_MODULE',
  file:'calibration/region-lab/lib/timing-r1-native.mjs',
  pattern:'physical guards refuse before side effects',
  from:'authorization(receipt,{physical:true});',
  to:'/* fault: physical guard removed */',
 },
 {
  name:'env scrub disabled',
  envKey:'TIMING_NATIVE_MODULE',
  file:'calibration/region-lab/lib/timing-r1-native.mjs',
  pattern:'createOwnedChildScope scrubs env',
  from:"for(const k of ['TEMP','TMP','SystemRoot'])if(typeof source?.[k]==='string'&&source[k])out[k]=source[k];",
  to:'Object.assign(out,source);',
 },
 {
  name:'duplicate echo check removed',
  envKey:'TIMING_COLLECTOR_MODULE',
  file:'calibration/region-lab/lib/timing-r1-collector.mjs',
  pattern:'foreign and duplicate echoes',
  from:"if(root.echoReceivedParent!==null){\n    raw.duplicateEchoes++;\n    abort('DUPLICATE_ECHO');\n    return;\n   }",
  to:'if(false){raw.duplicateEchoes++;}',
 },
 {
  name:'late echo overwrites immutable timeout',
  envKey:'TIMING_COLLECTOR_MODULE',
  file:'calibration/region-lab/lib/timing-r1-collector.mjs',
  pattern:'immutable timeout survives late echo',
  from:"if(root.clientOutcome==='pending'){\n    settleRoot(root,recvAt>=root.scheduledParent+1000?'timeout':'success',recvAt);\n   }else{\n    raw.lateEchoes++;\n   }",
  to:"root.clientOutcome='success';root.clientTerminalParent=recvAt;",
 },
 {
  name:'whole-cell raw byte budget check removed',
  envKey:'TIMING_COLLECTOR_MODULE',
  file:'calibration/region-lab/lib/timing-r1-collector.mjs',
  pattern:'whole-cell raw byte budget',
  from:"if(rawBytes>maxRawBytes||recordCount>maxRecords)failLife('whole-cell raw budget');",
  to:'/* fault: budget check removed */',
 },
 {
  name:'campaign operational failure stop removed',
  envKey:'TIMING_CAMPAIGN_MODULE',
  file:'calibration/region-lab/lib/timing-r1-campaign.mjs',
  pattern:'campaign stops remaining cells',
  from:"if(!validation.operationalValid){abortReason=postCellSourceStable?'INVALID_CELL':'SOURCE_DRIFT';break;}",
  to:'/* fault: continue after operational failure */',
 },
 {
  name:'campaign source drift check removed',
  envKey:'TIMING_CAMPAIGN_MODULE',
  file:'calibration/region-lab/lib/timing-r1-campaign.mjs',
  pattern:'campaign stops remaining cells',
  replacements:[
   ["hash(await d.sources())!==hash(sourceMap)",'false'],
   ["hash(await d.sources())===hash(sourceMap)",'true'],
  ],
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
 const run=runNode(['--test','--test-name-pattern='+spec.pattern,harnessTest],{[spec.envKey]:moduleUrl});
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
assert.ok(faults.every(f=>f.caught),'all faults must fail with AssertionError: '+JSON.stringify(faults.map(({name,status,caught})=>({name,status,caught}))));

// 3. Syntax check and scoped ESLint on all 7 new ESM files.
const newFiles=[
 'calibration/region-lab/lib/timing-r1-native.mjs',
 'calibration/region-lab/lib/timing-r1-workers.mjs',
 'calibration/region-lab/lib/timing-r1-resource-worker.mjs',
 'calibration/region-lab/lib/timing-r1-echo-worker.mjs',
 'calibration/region-lab/lib/timing-r1-collector.mjs',
 'calibration/region-lab/lib/timing-r1-campaign.mjs',
 'calibration/region-lab/timing-feasibility.mjs',
 'calibration/region-lab/test/timing-r1-harness.test.mjs',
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

// 4. Preservation checks: 10 registered PG sources, 22 saved PG artifacts, and all prior reviewed candidates.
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

const receipt=readJson('calibration/region-lab/approval.timing-feasibility-r1.json');
assert.equal(receipt.attemptsAuthorized,0);
assert.equal(receipt.attemptConsumed,false);

const candidateHashes=Object.fromEntries(newFiles.map(file=>[file,sha(fs.readFileSync(p(file)))]));
const runnerRel=path.relative(repoRoot,__filename).replaceAll('\\','/');
candidateHashes[runnerRel]=sha(fs.readFileSync(__filename));

const result={
 kind:'timing-r1-full-harness-synthetic-engineering',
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
  expectedTotal:52,
  ...suiteCounts,
  breakdown:{core:16,sampler:18,harness:18},
 },
 faults,
 checks,
 preservation:{
  registeredDiagnosticSourcesVerified:Object.keys(pgReg.sources).length,
  savedMeasuredArtifactsVerified:Object.keys(pgMan).length,
  priorCandidateFilesVerified,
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
