import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';

const verifierUrl=process.env.PGCPU1_REVIEW4_VERIFIER_URL??new URL('../lib/pgcpu1-inactive-review-v4.mjs',import.meta.url).href;
const {verifyInactiveReviewV4}=await import(verifierUrl);

const root=process.env.REVIEW4_REPO_ROOT||path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const packetFile=path.join(root,'docs/REGION-LAB-QUALIFICATION-REVIEW4-2026-12-06.json');
const bytes=fs.readFileSync(packetFile);
const base=JSON.parse(bytes);
const sha=b=>createHash('sha256').update(b).digest('hex');

const run=(p=base,overrides=new Map())=>{
 const b=Buffer.from(JSON.stringify(p));
 return verifyInactiveReviewV4({
  packetBytes:b,
  expectedSha256:sha(b),
  readBytes:rel=>overrides.get(rel)||fs.readFileSync(path.resolve(root,rel))
 });
};

function changeData(role,change){
 const p=structuredClone(base);
 const row=p.inputs.find(x=>x.role===role);
 assert.ok(row,'missing role '+role);
 const data=JSON.parse(fs.readFileSync(path.resolve(root,row.path)));
 change(data);
 const b=Buffer.from(JSON.stringify(data));
 row.bytes=b.length;
 row.sha256=sha(b);
 return {p,overrides:new Map([[row.path,b]])};
}

test('exact V4 inactive package verifies only as blocked and inactive',()=>{
 const r=run();
 assert.equal(r.reviewVerified,true);
 assert.equal(r.status,'BLOCKED_REVIEW_ONLY');
 assert.equal(r.assemblies,3);
 assert.equal(r.activationAllowed,false);
 assert.equal(r.compilationAuthorized,false);
 assert.equal(r.nativeExecutionAuthorized,false);
 assert.equal(r.attemptsConsumed,0);
 assert.equal(r.physicalQualificationAccepted,false);
 assert.equal(r.stage8Complete,false);
});

for(const [field,value] of [
 ['executable',true],
 ['activationAllowed',true],
 ['compilationAuthorized',true],
 ['nativeExecutionAuthorized',true],
 ['fittingAuthorized',true],
 ['attemptsAuthorized',1],
 ['automaticRetry',true],
 ['physicalQualificationAccepted',true],
 ['stage8Complete',true]
]){
 test('rejects authority escalation '+field,()=>{
  const p=structuredClone(base);
  p[field]=value;
  assert.throws(()=>run(p),/AUTHORITY/);
 });
}

test('rejects relaxed resource gates',()=>{
 const p=structuredClone(base);
 p.validity.minFreeMemoryMiB=1;
 assert.throws(()=>run(p),/GATES/);
});

test('rejects altered source bytes',()=>{
 const p=structuredClone(base);
 const row=p.inputs.find(x=>x.path.endsWith('.mjs'));
 assert.throws(()=>run(p,new Map([[row.path,Buffer.from('changed')]])),/INPUT_BYTES/);
});

for(const pinField of ['methodSha256','protocolSha256','acquisitionMethodSha256','coverageRevisionSha256','chronologySha256']){
 test('rejects tampered method/protocol pin '+pinField,()=>{
  const p=structuredClone(base);
  p[pinField]='b'.repeat(64);
  assert.throws(()=>run(p),/METHOD_PINS/);
 });
}

test('rejects missing blocker or missing resolvedSinceReview3 entry',()=>{
 const p1=structuredClone(base);
 p1.blockers.pop();
 assert.throws(()=>run(p1),/SCOPE/);
 const p2=structuredClone(base);
 p2.resolvedSinceReview3.pop();
 assert.throws(()=>run(p2),/SCOPE/);
});

test('rejects unexpected unresolved discovery import or unreachable discovery node',()=>{
 const a=changeData('static-discovery',d=>d.unresolved.push({path:'x.mjs',reason:'dynamic'}));
 assert.throws(()=>run(a.p,a.overrides),/DISCOVERY/);
 const b=changeData('static-discovery',d=>{
  const orphan=d.files.find(f=>!d.roots.includes(f.path));
  assert.ok(orphan);
  for(const f of d.files)f.dependencies=f.dependencies.filter(dep=>dep!==orphan.path);
 });
 assert.throws(()=>run(b.p,b.overrides),/DISCOVERY_UNREACHABLE/);
});

test('rejects executable build target or fabricated binary hash',()=>{
 const a=changeData('build-manifest',d=>{d.assemblies[0].target='exe';});
 assert.throws(()=>run(a.p,a.overrides),/BUILD_TARGET/);
 const b=changeData('build-manifest',d=>{d.assemblies[1].binarySha256='a'.repeat(64);});
 assert.throws(()=>run(b.p,b.overrides),/BUILD_TARGET/);
});

test('rejects stale or mismatched acquisition-v8 3-source closure and RPC budget',()=>{
 const a=changeData('acquisition-host-config-review',d=>{d.rpcBudget.total=2048;});
 assert.throws(()=>run(a.p,a.overrides),/RPC_BUDGET/);
 const b=changeData('acquisition-host-config-review',d=>{d.nativeSources[0].sha256='0'.repeat(64);});
 assert.throws(()=>run(b.p,b.overrides),/SOURCE_HASH_BINDING/);
 const c=changeData('acquisition-host-config-review',d=>{d.format='pgcpu1-acquisition-host-config-v6';});
 assert.throws(()=>run(c.p,c.overrides),/HOST_CONFIG/);
});

test('rejects incomplete observation prelude closure',()=>{
 const a=changeData('observation-config-review',d=>{
  const nonBoot=d.loaders.parent.preludeRoles.find(r=>r!==d.loaders.parent.bootstrapRole);
  assert.ok(nonBoot);
  d.loaders.parent.preludeRoles=d.loaders.parent.preludeRoles.filter(r=>r!==nonBoot);
 });
 assert.throws(()=>run(a.p,a.overrides),/PRELUDE_CLOSURE/);
});

test('rejects optimistic TDH catalog or synthetic metadata substitution',()=>{
 const a=changeData('tdh-catalog-readiness',d=>{d.qualifiedCatalogAvailable=true;});
 assert.throws(()=>run(a.p,a.overrides),/TDH_READINESS/);
 const b=changeData('tdh-catalog-readiness',d=>{d.pathAliasesQualified=true;});
 assert.throws(()=>run(b.p,b.overrides),/TDH_READINESS/);
 const c=changeData('tdh-catalog-readiness',d=>{d.syntheticMetadataSubstituted=true;});
 assert.throws(()=>run(c.p,c.overrides),/TDH_READINESS/);
});

test('rejects stale exposure stability',()=>{
 const a=changeData('exposure-summary',d=>{d.stable=false;});
 assert.throws(()=>run(a.p,a.overrides),/EXPOSURE/);
});

test('rejects optimistic readiness claim',()=>{
 const a=changeData('readiness',d=>{d.qualifiedCatalogAvailable=true;});
 assert.throws(()=>run(a.p,a.overrides),/READINESS/);
 const b=changeData('readiness',d=>{d.physicalAuthorization=true;});
 assert.throws(()=>run(b.p,b.overrides),/READINESS/);
});

test('rejects active binding namespace',()=>{
 const p=structuredClone(base);
 p.binding.receipt='calibration/region-lab/approval.pgcpu1-qualification-v1.json';
 assert.throws(()=>run(p),/INACTIVE_BINDING/);
});

test('rejects protected .env path before any file read',()=>{
 const p=structuredClone(base);
 p.inputs=[{role:'secret',path:'.env',bytes:1,sha256:'a'.repeat(64)},...p.inputs.slice(1)];
 let reads=0;
 const b=Buffer.from(JSON.stringify(p));
 assert.throws(()=>verifyInactiveReviewV4({
  packetBytes:b,
  expectedSha256:sha(b),
  readBytes:()=>{reads++;throw Error('unexpected read');}
 }),/INPUT_SCHEMA/);
 assert.equal(reads,0);
});

test('rejects tampered packet bytes',()=>{
 assert.throws(()=>verifyInactiveReviewV4({packetBytes:bytes,expectedSha256:'a'.repeat(64),readBytes:()=>Buffer.alloc(0)}),/PACKET/);
});

test('read-only CLI verifies exact packet and rejects --build mode',()=>{
 const cli=path.join(root,'calibration/region-lab/pgcpu1-qualification-review-v4.mjs');
 const ok=spawnSync(process.execPath,[cli,'--verify-review',packetFile,sha(bytes)],{encoding:'utf8'});
 assert.equal(ok.status,0,ok.stderr);
 const parsed=JSON.parse(ok.stdout);
 assert.equal(parsed.reviewVerified,true);
 assert.equal(parsed.status,'BLOCKED_REVIEW_ONLY');
 const bad=spawnSync(process.execPath,[cli,'--build',packetFile,sha(bytes)],{encoding:'utf8'});
 assert.notEqual(bad.status,0);
 assert.match(bad.stderr,/PGCPU1_REVIEW4_READ_ONLY_MODE/);
});
