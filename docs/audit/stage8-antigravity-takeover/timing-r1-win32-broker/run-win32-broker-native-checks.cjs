"use strict";
const fs=require('node:fs');
const path=require('node:path');
const cp=require('node:child_process');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');

const repoRoot=process.argv[2]?path.resolve(process.argv[2]):path.resolve(__dirname,'../../../..');
const outFile=process.argv[3]?path.resolve(process.argv[3]):path.join(__dirname,'win32-broker-native-checks.json');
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
  timeout:180000,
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

// 1. Verify frozen provenance BEFORE running native tests.
const provRel='docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker/broker-build-provenance.json';
const prov=readJson(provRel);
assert.equal(sha(fs.readFileSync(p(prov.source.file))),prov.source.sha256,'broker source hash mismatch');
assert.equal(sha(fs.readFileSync(p(prov.frozenBinary.file))),prov.frozenBinary.sha256,'frozen broker binary hash mismatch');

// 2. Run isolated controlled native containment test suite (8 tests, exact count asserted).
const nativeTest='calibration/region-lab/test/timing-r1-win32-broker-native.test.mjs';
const suiteRun=runNode(['--test','--test-concurrency=1','--test-reporter=tap',nativeTest]);
const suiteCounts=parseTapCounts(suiteRun.output);
assert.equal(suiteRun.status,0,suiteRun.output.slice(-3000));
assert.equal(suiteCounts.tests,8,'expected exactly 8 isolated native containment tests');
assert.equal(suiteCounts.pass,8,'expected all 8 isolated native containment tests to pass');
assert.equal(suiteCounts.fail,0,'expected 0 failed tests');

// 3. Five deliberate assertion-based in-memory fault checks on the adapter (zero disk mutations).
const libImports=[
 'timing-r1-core.mjs',
 'timing-r1-native-v3.mjs',
 'timing-r1-host-sampler.mjs',
 'timing-r1-win32-broker-adapter.mjs',
];
function rewriteLocalImports(code){
 let out=code;
 for(const f of libImports){
  const href=JSON.stringify(pathToFileURL(p('calibration/region-lab/lib/'+f)).href);
  out=out.replaceAll(`'./${f}'`,href).replaceAll(`"./${f}"`,href);
 }
 // Preserve relative path to ../native/timing-r1-win32-job-broker.{exe,cs} from data URL.
 out=out.replace(
  "const here=path.dirname(fileURLToPath(import.meta.url));",
  `const here=${JSON.stringify(p('calibration/region-lab/lib'))};`,
 );
 return out;
}

const adapterRel='calibration/region-lab/lib/timing-r1-win32-broker-adapter.mjs';
const faultSpecs=[
 {
  name:'frozen binary hash verification removed',
  pattern:'1. provenance freeze',
  from:"ensure(actualBinarySha===expectedBinarySha,'FROZEN_BROKER_BINARY_HASH_MISMATCH');",
  to:'/* fault: binary hash check omitted */',
 },
 {
  name:'containment approval receipt check removed',
  pattern:'1. provenance freeze',
  from:"ensure(\n  receipt&&\n  receipt.proposalSha256===WIN32_CONTAINMENT_PROPOSAL_SHA&&\n  receipt.brokerEngineeringApproved===true,\n  'BROKER_ENGINEERING_NOT_APPROVED',\n );",
  to:'/* fault: approval guard omitted */',
 },
 {
  name:'verify fakes exited:true when broker exited',
  pattern:'8. real compiled broker enforces immutable absolute monotonic deadline',
  from:"return {ok:false,exited:false,verified:false,descendantsChecked:false,rootExited:false,remainingPids:[],reason:'BROKER_EXITED_PROOF_UNAVAILABLE'};",
  to:"return {ok:true,exited:true,verified:true,descendantsChecked:true,rootExited:true,remainingPids:[],reason:null};",
 },
 {
  name:'setCleanupCutoff injects forbidden remainingMsFromCutoffLock',
  pattern:'8. real compiled broker enforces immutable absolute monotonic deadline',
  from:'cutoffDeltaFromHelloRecvMs,',
  to:'cutoffDeltaFromHelloRecvMs,remainingMsFromCutoffLock:500,',
 },
 {
  name:'frozen source hash verification removed',
  pattern:'1. provenance freeze',
  from:"ensure(actualSourceSha===expectedSourceSha,'FROZEN_BROKER_SOURCE_HASH_MISMATCH');",
  to:'/* fault: source hash check omitted */',
 },
];

const faults=[];
const originalAdapter=fs.readFileSync(p(adapterRel),'utf8');
for(const spec of faultSpecs){
 assert.ok(originalAdapter.includes(spec.from),'missing fault anchor: '+spec.name);
 const mutated=rewriteLocalImports(originalAdapter.replaceAll(spec.from,spec.to));
 const moduleUrl='data:text/javascript;base64,'+Buffer.from(mutated).toString('base64');
 const run=runNode(['--test','--test-name-pattern='+spec.pattern,nativeTest],{TIMING_WIN32_ADAPTER_MODULE:moduleUrl});
 const caught=run.status===1&&run.output.includes('AssertionError');
 faults.push({
  name:spec.name,
  file:adapterRel,
  pattern:spec.pattern,
  status:run.status,
  caught,
  output:run.output.slice(-2400),
 });
}
assert.ok(faults.every(f=>f.caught),'all 5 faults must fail with AssertionError: '+JSON.stringify(faults.map(({name,status,caught})=>({name,status,caught}))));

// 4. Syntax check and scoped ESLint on new ESM files.
const esmFiles=[adapterRel,nativeTest];
const {Linter}=require(p('nest-boilerplate/nest-boilerplate/node_modules/eslint'));
const linter=new Linter();
const lintGlobals=Object.fromEntries(['Buffer','process','URL','setTimeout','clearTimeout','console'].map(k=>[k,'readonly']));
const checks=esmFiles.map(file=>({
 file,
 syntaxStatus:runNode(['--check',file]).status,
 lint:linter.verify(fs.readFileSync(p(file),'utf8'),[{
  files:['**/*.mjs'],
  languageOptions:{ecmaVersion:'latest',sourceType:'module',globals:lintGlobals},
  rules:{'no-unused-vars':['error',{argsIgnorePattern:'^_',caughtErrors:'none'}],'no-undef':'error','no-unreachable':'error','no-dupe-keys':'error'},
 }],{filename:file}),
}));
assert.ok(checks.every(c=>c.syntaxStatus===0&&c.lint.length===0),JSON.stringify(checks));

// 5. Post-test frozen binary & full preservation verification.
assert.equal(sha(fs.readFileSync(p(prov.source.file))),prov.source.sha256,'post-test broker source drift');
assert.equal(sha(fs.readFileSync(p(prov.frozenBinary.file))),prov.frozenBinary.sha256,'post-test frozen binary drift');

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

const checkAuditGroup=(rel,expectedAuditSha,mapKey='candidateHashes')=>{
 assert.equal(sha(fs.readFileSync(p(rel))),expectedAuditSha,'audit drift: '+rel);
 const data=readJson(rel);
 let count=0;
 for(const [file,h] of Object.entries(data[mapKey])){
  assert.equal(sha(fs.readFileSync(p(file))),h,'file drift: '+file);
  count++;
 }
 return count;
};
const v1Count=checkAuditGroup('docs/audit/stage8-antigravity-takeover/timing-r1-harness-engineering/timing-r1-harness-checks.json','91decaaeff3531d8696ce867019931aef7ff9bbbd68e6a48c314f30b4a25b7aa');
const v2Count=checkAuditGroup('docs/audit/stage8-antigravity-takeover/timing-r1-harness-v2/timing-r1-harness-v2-checks.json','bffb545e063d6c1ef48272bc4241e2e744ba468ab293de8d2960f7f86ecaff19');
const v3Count=checkAuditGroup('docs/audit/stage8-antigravity-takeover/timing-r1-harness-v3/timing-r1-harness-v3-checks.json','c97f482326be5f0694ca1643b699430e62962115af7be5140e2fa66987e528ab');
const propV2Count=checkAuditGroup('docs/audit/stage8-antigravity-takeover/timing-r1-containment-proposal-v2/containment-proposal-v2-checks.json','0adb8b53deae558a295ef9b64c2a26f82e443d84425c9020f9fca5b2f1c1c177','submittedHashes');
const propV3Count=checkAuditGroup('docs/audit/stage8-antigravity-takeover/timing-r1-containment-proposal-v3/containment-proposal-v3-checks.json','acc419c35a5dc4901793cd27793e76ee996e69c065f687c8928f66c72f65a66c','submittedHashes');

const timingReceipt=readJson('calibration/region-lab/approval.timing-feasibility-r1.json');
assert.equal(timingReceipt.attemptsAuthorized,0);
assert.equal(timingReceipt.attemptConsumed,false);
assert.equal(timingReceipt.measurementExecution,'deferred_pending_separate_authorization');

const runnerRel=path.relative(repoRoot,__filename).replaceAll('\\','/');
const buildScriptRel='docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker/build-win32-broker.cjs';
const receiptRel='calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v3.json';

const submittedHashes={
 [receiptRel]:sha(fs.readFileSync(p(receiptRel))),
 [prov.source.file]:prov.source.sha256,
 [prov.frozenBinary.file]:prov.frozenBinary.sha256,
 [provRel]:sha(fs.readFileSync(p(provRel))),
 [buildScriptRel]:sha(fs.readFileSync(p(buildScriptRel))),
 [adapterRel]:sha(fs.readFileSync(p(adapterRel))),
 [nativeTest]:sha(fs.readFileSync(p(nativeTest))),
 [runnerRel]:sha(fs.readFileSync(__filename)),
};

const result={
 kind:'timing-r1-win32-broker-isolated-native-containment-checks',
 generatedAt:new Date().toISOString(),
 containmentProposalSha256:'8eac28cce4f9d980f0ef9f68fa323a813c470b4642be56de9237c2897ae45be3',
 parentPacketSha256:'d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a',
 authorization:{
  brokerEngineeringApproved:true,
  isolatedControlledNativeContainmentTestsApproved:true,
  physicalTimingCampaignAuthorized:false,
  timingAttemptsAuthorized:timingReceipt.attemptsAuthorized,
  timingAttemptConsumed:timingReceipt.attemptConsumed,
 },
 buildProvenance:{
  file:provRel,
  sha256:submittedHashes[provRel],
  compilerSha256:prov.compiler.sha256,
  sourceSha256:prov.source.sha256,
  frozenBinarySha256:prov.frozenBinary.sha256,
  frozenBinaryBytes:prov.frozenBinary.bytes,
 },
 nativeSuite:{
  file:nativeTest,
  exitCode:suiteRun.status,
  expectedTotal:8,
  ...suiteCounts,
 },
 faults,
 checks,
 preservation:{
  registeredDiagnosticSourcesVerified:Object.keys(pgReg.sources).length,
  savedMeasuredArtifactsVerified:Object.keys(pgMan).length,
  priorCandidateFilesVerified,
  v1CandidateFilesVerified:v1Count,
  v2CandidateFilesVerified:v2Count,
  v3CandidateFilesVerified:v3Count,
  proposalV2FilesVerified:propV2Count,
  proposalV3FilesVerified:propV3Count,
 },
 submittedHashes,
 nativeOsContainmentPhysicallyVerifiedInIsolatedTests:true,
 physicalNineCellTimingCampaignExecuted:false,
 acceptance:false,
 productionCalibrated:false,
 stage8Complete:false,
};

fs.mkdirSync(path.dirname(outFile),{recursive:true});
fs.writeFileSync(outFile,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({
 nativeSuite:result.nativeSuite,
 faults:result.faults.map(({name,status,caught})=>({name,status,caught})),
 syntaxAndLintClean:checks.every(c=>c.syntaxStatus===0&&c.lint.length===0),
 buildProvenance:result.buildProvenance,
 preservation:result.preservation,
 outFile,
 physicalNineCellTimingCampaignExecuted:false,
 stage8Complete:false,
},null,2));
