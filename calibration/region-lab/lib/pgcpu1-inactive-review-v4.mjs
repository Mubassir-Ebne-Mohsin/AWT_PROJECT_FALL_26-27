/** Data-only verification of the deliberately inactive V4 qualification review package.
 * Verifies exact source/config/closure/build-manifest/TDH-readiness/exposure pins. Never grants execution. */
import {createHash} from 'node:crypto';
import {verifyNativeDescendantClosureV1,PGCPU1_NATIVE_DESCENDANT_SOURCES_V1} from './pgcpu1-native-descendant-closure-v1.mjs';
import {PGCPU1_ACQUISITION_METHOD_SHA256} from './pgcpu1-acquisition-plan-v1.mjs';
import {COVERAGE_V2_SHA256} from './pgcpu1-coverage-policy-v2.mjs';
import {BOOTSTRAP_CHRONOLOGY_V3_SHA256} from './pgcpu1-bootstrap-admission-v3.mjs';

const hash=b=>createHash('sha256').update(b).digest('hex');
const check=(v,c)=>{if(!v)throw Error('PGCPU1_REVIEW4_'+c);};
const safe=p=>typeof p==='string'&&p.length>0&&p.length<=2048&&!/[\0\r\n]/.test(p)&&!/(^|[\\/])(?:\.env(?:[.\\/]|$)|\.\.(?:[\\/]|$))/i.test(p);
const sha=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const key=p=>p.replaceAll('\\','/').toLowerCase();

export const REVIEW4_BLOCKERS=Object.freeze([
 'NATIVE_ASSEMBLIES_NOT_BUILT_OR_QUALIFIED',
 'CPP_TOOLCHAIN_MISSING_FOR_NAPI_PROBE',
 'QUALIFIED_TDH_CATALOG_AND_PATH_ALIASES_MISSING',
 'BINARY_AND_FILE_ID_PINS_PENDING_BUILD',
 'RUNTIME_DLL_THREAD_AND_CLEANUP_CLOSURE_UNQUALIFIED',
 'EXECUTION_PACKAGE_NOT_REGISTERED',
 'BUILD_AND_MEASUREMENT_NOT_AUTHORIZED'
]);

export const REVIEW4_RESOLVED_FROM_V3=Object.freeze([
 'TYPED_OBSERVER_NOT_COMPOSED_IN_CAMPAIGN_ENTRY',
 'LEGACY_OBSERVER_COLLECTOR_CONTRACT_MISMATCH',
 'PRIVATE_CONFIG_AND_DYNAMIC_IMPORT_TARGETS_UNBOUND'
]);

const EXPECTED_METHOD_SHA256='7b78939a3880986d4b13809f0fc1e7f9001ef22044e75ec5b2e15fa87c04032b';
const EXPECTED_PROTOCOL_SHA256='7b2a97f7cac4e3ec62cd6eb24cee2a4037825e99d0b4218c7235d333659f3694';
const EXPECTED_CAPTURE_METHOD_SHA256='efae13cb84d92b6e1170c069b06151a5221b5da9e7d81378811fb5304885ddb3';
const EXPECTED_KERNEL_PROCESS_PROVIDER='22fb2cd6-0e7b-422b-a0c7-2fad1fd0e716';

export function verifyInactiveReviewV4({packetBytes,expectedSha256,readBytes}){
 check(Buffer.isBuffer(packetBytes)&&packetBytes.length<=4*1024*1024&&sha(expectedSha256)&&hash(packetBytes)===expectedSha256&&typeof readBytes==='function','PACKET');
 const p=JSON.parse(packetBytes);
 check(
  p.format==='pgcpu1-inactive-qualification-review-v4'&&
  p.status==='BLOCKED_REVIEW_ONLY'&&
  p.executable===false&&
  p.activationAllowed===false&&
  p.compilationAuthorized===false&&
  p.nativeExecutionAuthorized===false&&
  p.fittingAuthorized===false&&
  p.attemptsAuthorized===0&&
  p.automaticRetry===false&&
  p.physicalQualificationAccepted===false&&
  p.stage8Complete===false,
  'AUTHORITY'
 );
 check(equal(p.blockers,REVIEW4_BLOCKERS)&&equal(p.resolvedSinceReview3,REVIEW4_RESOLVED_FROM_V3)&&p.qualificationCells===9&&p.stabilityComparisons===108&&p.dependenceChecks===54,'SCOPE');
 check(
  p.methodSha256===EXPECTED_METHOD_SHA256&&
  p.protocolSha256===EXPECTED_PROTOCOL_SHA256&&
  p.acquisitionMethodSha256===PGCPU1_ACQUISITION_METHOD_SHA256&&
  p.coverageRevisionSha256===COVERAGE_V2_SHA256&&
  p.chronologySha256===BOOTSTRAP_CHRONOLOGY_V3_SHA256,
  'METHOD_PINS'
 );
 check(Array.isArray(p.inputs)&&p.inputs.length>=30&&p.inputs.length<=512,'INPUTS');
 const seen=new Set();let total=0;
 for(const f of p.inputs){
  check(f&&safe(f.path)&&typeof f.role==='string'&&f.role.length>0&&!seen.has(key(f.path))&&sha(f.sha256)&&Number.isSafeInteger(f.bytes)&&f.bytes>0&&f.bytes<=128*1024*1024,'INPUT_SCHEMA');
  seen.add(key(f.path));
  const b=readBytes(f.path);
  check(Buffer.isBuffer(b)&&b.length===f.bytes&&hash(b)===f.sha256,'INPUT_BYTES');
  total+=b.length;
  check(total<=512*1024*1024,'INPUT_BUDGET');
 }
 const role=name=>{const rows=p.inputs.filter(x=>x.role===name);check(rows.length===1,'ROLE_'+name);return rows[0];};
 const data=name=>JSON.parse(readBytes(role(name).path));

 check(
  role('method').sha256===p.methodSha256&&
  role('protocol').sha256===p.protocolSha256&&
  role('acquisition-method').sha256===p.acquisitionMethodSha256&&
  role('coverage-revision').sha256===p.coverageRevisionSha256&&
  role('chronology-revision').sha256===p.chronologySha256,
  'ROLE_METHODS'
 );
 const m=data('method');
 check(equal(p.validity,m.unchangedAcceptance.validity)&&equal(p.qualification,m.qualification)&&equal(p.workload,m.workload)&&equal(p.allocator,m.allocator),'GATES');

 // 1. AST static discovery + resolved dynamic loader bindings
 const d=data('static-discovery');
 check(d.format==='pgcpu1-ast-dependency-discovery-v4'&&Array.isArray(d.roots)&&d.roots.length===15&&Array.isArray(d.files)&&d.files.length>0&&d.files.length<=512&&Array.isArray(d.unresolved)&&d.unresolved.length===0&&Array.isArray(d.resolvedDynamic)&&d.resolvedDynamic.length===2,'DISCOVERY');
 const nodes=new Map();
 for(const f of d.files){
  check(safe(f.path)&&!nodes.has(key(f.path))&&Array.isArray(f.dependencies)&&Array.isArray(f.eagerDependencies)&&p.inputs.some(x=>key(x.path)===key(f.path)&&x.sha256===f.sha256&&x.bytes===f.bytes),'DISCOVERY_PIN');
  nodes.set(key(f.path),f);
 }
 const reached=new Set(),queue=[...d.roots];
 while(queue.length){
  const k=key(queue.pop()),n=nodes.get(k);
  check(n,'DISCOVERY_EDGE');
  if(reached.has(k))continue;
  reached.add(k);
  queue.push(...n.dependencies);
 }
 check(reached.size===nodes.size,'DISCOVERY_UNREACHABLE');
 const dynPairs=d.resolvedDynamic.map(x=>`${x.sourceRepoPath}->${x.targetRepoPath}`).sort();
 check(equal(dynPairs,[
  'calibration/region-lab/lib/pgcpu1-early-entry-v1.mjs->calibration/region-lab/lib/pgcpu1-authorized-thread-entry-v1.mjs',
  'calibration/region-lab/lib/pgcpu1-owned-parent-bootstrap-v3.mjs->calibration/region-lab/lib/pgcpu1-typed-parent-entry-v6.mjs'
 ]),'DISCOVERY_DYNAMIC');

 // 2. Three-assembly inactive native build manifest (2 C# winexe + 1 C++ N-API addon)
 const build=data('build-manifest');
 check(build.format==='pgcpu1-build-review-v4'&&build.executable===false&&build.compilationAuthorized===false&&build.nativeExecutionAuthorized===false&&Array.isArray(build.assemblies)&&build.assemblies.length===3,'BUILD');
 const expectedAssemblies={
  'typed-observer-v3':{target:'winexe',sources:5},
  'acquisition-v8':{target:'winexe',sources:3},
  'runtime-thread-probe-v1':{target:'napi-addon',sources:1}
 };
 for(const a of build.assemblies){
  const exp=expectedAssemblies[a.id];
  check(exp&&a.target===exp.target&&a.platform==='x64'&&a.compilationAuthorized===false&&a.binarySha256===null&&a.status==='NOT_BUILT_UNQUALIFIED'&&safe(a.output)&&Array.isArray(a.sources)&&a.sources.length===exp.sources,'BUILD_TARGET');
  for(const source of a.sources)check(p.inputs.some(x=>key(x.path)===key(source)),'BUILD_SOURCE');
 }
 check(build.compiler?.status==='PRESENT_HASH_ONLY_NOT_EXECUTED'&&sha(build.compiler.sha256),'BUILD_CS_COMPILER');
 check(build.cppToolchain&&['MISSING_LOCAL_CPP_COMPILER','PRESENT_HASH_ONLY_NOT_EXECUTED'].includes(build.cppToolchain.status)&&build.cppToolchain.compilationAuthorized===false,'BUILD_CPP_TOOLCHAIN');

 // 3. Exact 3-source acquisition-v8 closure + host config review validated through verifyNativeDescendantClosureV1
 const hostCfg=data('acquisition-host-config-review');
 check(hostCfg.format==='pgcpu1-acquisition-host-config-v8'&&hostCfg.inactiveReviewOnly===true&&hostCfg.hostFileId===null&&Array.isArray(hostCfg.profiles)&&hostCfg.profiles.length===6&&hostCfg.normalStop?.id==='pgctl-stop','HOST_CONFIG');
 const closureInputs=Object.fromEntries(Object.keys(PGCPU1_NATIVE_DESCENDANT_SOURCES_V1).map(r=>[r,role(r)]));
 const closureCheck=verifyNativeDescendantClosureV1({inputs:closureInputs,config:hostCfg});
 check(closureCheck.sourceConsistent===true&&closureCheck.compileAuthorized===false&&closureCheck.executionAuthorized===false,'HOST_CLOSURE');

 // 4. Source closure & observation config prelude-graph validation (same eager-edge algorithm as observation-authority-v1)
 const sc=data('source-closure-review'),oc=data('observation-config-review');
 check(sc.format==='pgcpu1-source-closure-v1'&&Array.isArray(sc.files)&&sc.files.length===d.files.length,'SOURCE_CLOSURE');
 check(oc.format==='pgcpu1-private-observation-config-v1'&&oc.methodSha256===EXPECTED_CAPTURE_METHOD_SHA256&&oc.inactiveReviewOnly===true&&Array.isArray(oc.modules)&&oc.modules.length===sc.files.length&&oc.loaders&&oc.native?.systemScopeApproved===true,'OBSERVATION_CONFIG');
 const scMap=new Map(sc.files.map(x=>[key(x.path),x]));
 check(scMap.size===sc.files.length,'SOURCE_CLOSURE_DUP');
 const modMap=new Map(oc.modules.map(x=>[key(x.path),x]));
 check(modMap.size===oc.modules.length,'OBSERVATION_MOD_DUP');
 for(const mRow of oc.modules){
  const inPin=p.inputs.find(x=>x.role===mRow.inputRole);
  check(inPin&&key(inPin.path)===key(mRow.path)&&inPin.sha256===mRow.sha256&&inPin.bytes===mRow.bytes&&['js','package'].includes(mRow.kind),'OBSERVATION_MOD_PIN');
 }
 for(const loaderRole of ['parent','worker','sampler']){
  const ld=oc.loaders[loaderRole];
  check(ld&&typeof ld.entryRole==='string'&&typeof ld.bootstrapRole==='string'&&Array.isArray(ld.preludeRoles)&&ld.preludeRoles.length>0,'LOADER_SCHEMA');
  const entry=role(ld.entryRole),boot=role(ld.bootstrapRole);
  check(entry.sha256!==boot.sha256&&modMap.get(key(entry.path))?.kind==='js','LOADER_ENTRY');
  const preludePaths=ld.preludeRoles.map(r=>role(r).path);
  check(preludePaths.some(x=>key(x)===key(boot.path))&&!preludePaths.some(x=>key(x)===key(entry.path))&&new Set(preludePaths.map(key)).size===preludePaths.length,'LOADER_PRELUDE');
  const pending=[boot.path],visited=new Set(),expectedJs=[];
  while(pending.length){
   const file=pending.pop(),k=key(file);
   if(visited.has(k))continue;
   visited.add(k);
   const sRow=scMap.get(k),mRow=modMap.get(k);
   check(sRow&&mRow&&sRow.sha256===mRow.sha256&&(mRow.kind==='js'?sRow.kind==='source':sRow.kind==='binary'),'PRELUDE_MEMBER');
   if(mRow.kind==='js'){
    check(Array.isArray(sRow.eagerDependencies)&&Array.isArray(sRow.dependencies)&&sRow.eagerDependencies.every(dep=>sRow.dependencies.includes(dep)),'PRELUDE_EAGER');
    expectedJs.push(mRow.path);
    pending.push(...sRow.eagerDependencies);
   }
  }
  check(expectedJs.length===preludePaths.length&&expectedJs.every(x=>preludePaths.some(y=>key(y)===key(x))),'PRELUDE_CLOSURE');
 }

 // 5. Truthful TDH catalog & path-alias readiness (must NOT claim synthetic catalog is qualified)
 const tdh=data('tdh-catalog-readiness');
 check(
  tdh.format==='pgcpu1-tdh-catalog-readiness-v4'&&
  tdh.requiredCatalogFormat==='pgcpu1-tdh-catalog-v2'&&
  tdh.requiredProvider===EXPECTED_KERNEL_PROCESS_PROVIDER&&
  tdh.qualifiedCatalogAvailable===false&&
  tdh.pathAliasesQualified===false&&
  tdh.syntheticMetadataSubstituted===false&&
  Array.isArray(tdh.requiredEventKinds)&&equal(tdh.requiredEventKinds,['start','exit','module','unload']),
  'TDH_READINESS'
 );

 // 6. Refreshed exposure audit + stability
 const exposure=data('exposure-summary');
 check(exposure.origin==='local-filesystem-audit'&&exposure.scopeComplete===true&&exposure.status==='NO_COLLISION_IN_DECLARED_LOCAL_SCOPE'&&exposure.collisions===0&&exposure.ambiguous===0&&exposure.issues===0&&exposure.stable===true&&exposure.externalObservationCoverage===false&&sha(exposure.snapshotSha256),'EXPOSURE');
 check(role('exposure-snapshot').sha256===exposure.snapshotSha256,'EXPOSURE_PIN');
 const e=data('exposure-snapshot'),st=data('exposure-stability');
 check(e.inputInventorySha256===exposure.inventorySha256&&e.origin===exposure.origin&&e.scopeComplete===true&&e.status===exposure.status&&e.collisions.length===0&&e.ambiguous.length===0&&e.issues.length===0&&st.stable===true&&st.currentInventorySha256===e.inputInventorySha256&&st.previousInventorySha256===e.inputInventorySha256,'EXPOSURE_CONTENT');

 // 7. Inactive binding namespace + truthful readiness record
 check(p.binding&&p.binding.activationAllowed===false&&p.binding.attemptsAuthorized===0&&['receipt','registration','ledger','output'].every(k=>typeof p.binding[k]==='string'&&p.binding[k].endsWith('.NOT-ACTIVE')),'INACTIVE_BINDING');
 const findings=data('readiness');
 check(
  findings.format==='pgcpu1-readiness-review-v4'&&
  findings.status==='BLOCKED'&&
  equal(findings.blockers,REVIEW4_BLOCKERS)&&
  equal(findings.resolvedSinceReview3,REVIEW4_RESOLVED_FROM_V3)&&
  findings.typedCampaignComposed===true&&
  findings.d1ToD5SourceAccepted===true&&
  findings.qualifiedCatalogAvailable===false&&
  findings.runtimeLoadedClosureQualified===false&&
  findings.physicalAuthorization===false,
  'READINESS'
 );

 return Object.freeze({
  reviewVerified:true,
  status:p.status,
  packetSha256:expectedSha256,
  pins:p.inputs.length,
  assemblies:build.assemblies.length,
  blockers:[...p.blockers],
  resolvedSinceReview3:[...p.resolvedSinceReview3],
  activationAllowed:false,
  compilationAuthorized:false,
  nativeExecutionAuthorized:false,
  attemptsConsumed:0,
  physicalQualificationAccepted:false,
  stage8Complete:false
 });
}
