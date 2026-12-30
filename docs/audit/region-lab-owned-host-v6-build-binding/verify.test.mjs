import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {ROOT,validatePlan,verifyReadOnly} from './verify.mjs';
const plan=JSON.parse(fs.readFileSync(new URL('./bound-plan.json',import.meta.url),'utf8'));
const original=JSON.parse(fs.readFileSync(ROOT+'/'+plan.originalPlan.path,'utf8'));
const valid=p=>validatePlan(p,original,{exists:()=>false});
test('exact inactive invocation passes with a fake absent output',()=>assert(valid(plan)));
const faults=[
 ['enable build',p=>p.authorization.build=true],
 ['authorize native load',p=>p.authorization.nativeLoading=true],
 ['authorize workload',p=>p.authorization.physicalExecution=true],
 ['authorize an attempt',p=>p.authorization.attemptsAuthorized=1],
 ['pretend compiled',p=>p.nativeCompiled=true],
 ['change source',p=>p.source.sha256='0'.repeat(64)],
 ['change compiler',p=>p.compiler.sha256='0'.repeat(64)],
 ['change reference',p=>p.references[0].sha256='0'.repeat(64)],
 ['redirect output into V5',p=>p.output.file=ROOT+'/calibration/region-lab/native/inv03-owned-host-tree-v5.dll'],
 ['allow overwrite',p=>p.output.overwriteExisting=true],
 ['enable shell',p=>p.invocation.useShellExecute=true],
 ['load after build',p=>p.invocation.loadCandidateAfterBuild=true],
 ['remove warnings as errors',p=>p.invocation.arguments=p.invocation.arguments.filter(a=>a!=='/warnaserror+')],
 ['append compiler response file',p=>p.invocation.arguments.push('@override.rsp')],
 ['target x86',p=>p.invocation.arguments=p.invocation.arguments.map(a=>a==='/platform:x64'?'/platform:x86':a)],
 ['extend deadline',p=>p.limits.compilerWallMs++],
 ['relax RAM floor',p=>p.limits.minAvailableDuringMiB--],
 ['enable retries',p=>p.limits.automaticRetry=true],
 ['drop a protected input',p=>p.protectedFiles.pop()],
 ['change original plan',p=>p.originalPlan.sha256='0'.repeat(64)],
];
for(const [name,mutate] of faults)test('baseline-gated rejection: '+name,()=>{assert(valid(plan));const p=structuredClone(plan);mutate(p);assert.throws(()=>valid(p));});
test('existing directory or output refuses reuse',()=>{
 assert(valid(plan));
 for(const target of [plan.output.directory,plan.output.file])assert.throws(()=>validatePlan(plan,original,{exists:p=>p===target}),/OUTPUT_ALREADY_EXISTS/);
});
test('actual read-only pins and directory review, without executing compiler',async()=>{
 const result=await verifyReadOnly();assert.equal(result.protectedFilesVerified,224);assert.equal(result.compilerInvocations,0);assert.equal(result.nativeLoads,0);assert.equal(result.physicalExecutions,0);assert.equal(result.authorizationActive,false);
});
