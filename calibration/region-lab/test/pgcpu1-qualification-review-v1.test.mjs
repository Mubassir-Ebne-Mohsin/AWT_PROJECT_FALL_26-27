import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';import {spawnSync} from 'node:child_process';
import {bindQualificationReview,assertQualificationExecution,qualificationPlans} from '../lib/pgcpu1-qualification-review-binding-v1.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const bytes=fs.readFileSync(path.join(root,'calibration/region-lab/pgcpu1-qualification-review1.proposed.json'));
const hash=b=>createHash('sha256').update(b).digest('hex');
const read=p=>fs.readFileSync(path.resolve(root,p));
function bind(b=bytes,reader=read){return bindQualificationReview({packetBytes:b,expectedSha256:hash(b),readBytes:reader});}
function changed(fn){const p=JSON.parse(bytes);fn(p);return Buffer.from(JSON.stringify(p));}
test('exact inactive review packet verifies and nested view is immutable',()=>{const x=bind();assert.equal(x.reviewVerified,true);assert.equal(x.activationAllowed,false);assert.equal(x.cells.length,9);assert.ok(Object.isFrozen(x.inputs[0]));assert.throws(()=>{x.inputs[0].sha256='a';},TypeError);});
test('even authentic branded review binding cannot authorize execution',()=>assert.throws(()=>assertQualificationExecution(bind()),/EXECUTION_UNAVAILABLE/));
test('serialized clone cannot forge private binding brand',()=>assert.throws(()=>assertQualificationExecution(JSON.parse(JSON.stringify(bind()))),/UNBRANDED/));
test('external packet hash mismatch rejects before reader access',()=>{let reads=0;assert.throws(()=>bindQualificationReview({packetBytes:bytes,expectedSha256:'0'.repeat(64),readBytes(){reads++;}}),/PACKET_HASH/);assert.equal(reads,0);});
test('all exact runtime/source input bytes are required',()=>assert.throws(()=>bind(bytes,p=>p===JSON.parse(bytes).inputs[0].path?Buffer.from('changed'):read(p)),/INPUT_BYTES/));
for(const key of ['executable','nativeExecutionAuthorized','fittingAuthorized','automaticRetry'])test('authority mutation '+key+' rejected',()=>assert.throws(()=>bind(changed(p=>p[key]=true)),/AUTHORITY/));
test('one attempt cannot be enabled by review packet',()=>assert.throws(()=>bind(changed(p=>p.attemptsAuthorized=1)),/AUTHORITY/));
test('blocker cannot be removed',()=>assert.throws(()=>bind(changed(p=>p.blockers.pop())),/BLOCKERS/));
test('historical receipt cannot replace new namespace',()=>assert.throws(()=>bind(changed(p=>p.binding.receipt='calibration/region-lab/approval.postgres-stability-r3.json')),/NAMESPACE/));
test('changed cell order and durations reject',()=>{assert.throws(()=>bind(changed(p=>p.cells.reverse())),/CELLS/);assert.throws(()=>bind(changed(p=>p.timing.durationMs=30000)),/TIMING/);});
test('accuracy, resource and workload gate mutation rejects',()=>{for(const fn of [p=>p.validity.minFreeMemoryMiB=0,p=>p.workload.parameters=['1'],p=>p.stabilityRules.meanRelative=1])assert.throws(()=>bind(changed(fn)),/METHOD_CONTENT|GATES/);});
test('duplicate input and secret paths reject',()=>{assert.throws(()=>bind(changed(p=>p.inputs.push(p.inputs[0]))),/INPUT_SCHEMA/);assert.throws(()=>bind(changed(p=>p.inputs[0].path='.env')),/INPUT_SCHEMA/);});
test('plans are deterministic with explicit warmup cohorts and bounded roots',()=>{const p=qualificationPlans();assert.deepEqual(p,qualificationPlans());for(const c of p){assert.ok(c.roots.length<50000);let last=-1;for(const r of c.roots){assert.ok(r.scheduledMs>last&&r.scheduledMs<70000);last=r.scheduledMs;assert.equal(r.cohort,r.scheduledMs<10000?'warmup':'measured');}}});
test('CLI cannot activate, preflight or measure',()=>{for(const mode of ['--activate','--preflight','--measure']){const x=spawnSync(process.execPath,[path.join(root,'calibration/region-lab/pgcpu1-qualification-review-v1.mjs'),mode],{encoding:'utf8',windowsHide:true});assert.notEqual(x.status,0);assert.match(x.stderr,/READ_ONLY_REVIEW_MODE_REQUIRED/);}});
