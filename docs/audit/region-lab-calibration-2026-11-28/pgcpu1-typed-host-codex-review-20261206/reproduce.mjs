/** Review counterexamples only: in-memory fixtures, no native host/Worker/PG. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const root=new URL('../../../../',import.meta.url);
const fixtureURL=new URL('calibration/region-lab/test/pgcpu1-typed-host-v2/fixture.mjs',root);
const {createTypedHostFixture}=await import(fixtureURL);
const {isPgCpu1SourceClosure}=await import(new URL('calibration/region-lab/lib/pgcpu1-source-closure-v1.mjs',root));
const results=[];
const f=createTypedHostFixture();await f.startSession();
const descriptor=f.session.typedWorkloadDescriptor();
assert.equal(isPgCpu1SourceClosure(f.sourceBinding),true);
assert.equal(isPgCpu1SourceClosure(descriptor.sourceBinding),false);
results.push({id:'F1',reproduced:true,originalBranded:true,descriptorBranded:false,sameObject:descriptor.sourceBinding===f.sourceBinding});
const w=f.createWorkload();await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});
const emergency=await w.cleanup({cutoffParentMs:f.clock.now()+4000,plannedEmergency:true});
assert.equal(emergency.cleanupComplete,true);assert.equal(emergency.scope.emergency.verified,true);
results.push({id:'F5',reproduced:true,suppliedDescendantOrWindowEvidence:false,cleanupComplete:emergency.cleanupComplete,emergency:emergency.scope.emergency});
let source=readFileSync(fixtureURL,'utf8');
const anchor='return {cleanupComplete:true,closed:true,exitCode:0,unresolvedRpc:0};';
assert.equal(source.split(anchor).length,2);
source=source.replace(anchor,'return {cleanupComplete:true,threadExited:true,exit:{threadId:identity.threadId,code:7},issues:[]};')
 .replace(/(['"])(\.\.?\/[^'"]+)\1/g,(_,q,s)=>q+new URL(s,fixtureURL).href+q)
 .replaceAll('import.meta.url',JSON.stringify(fixtureURL.href));
const variant=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const g=variant.createTypedHostFixture();await g.startSession();const gw=g.createWorkload();
await gw.cluster.prepare({deadlineParentMs:g.clock.now()+10000});
await gw.createLaunch().launch({context:g.context,ownershipProtocol:'typed-acquisition-v1'});
const exited=await gw.cleanup({cutoffParentMs:g.clock.now()+4000});
assert.equal(exited.cleanupComplete,true);assert.deepEqual(exited.scope.threads.map(x=>x.exitCode),[0,0]);
results.push({id:'F4',reproduced:true,injectedNativeShapeExitCode:7,reportedThreadExitCodes:exited.scope.threads.map(x=>x.exitCode),reportedUnresolvedRpc:exited.scope.threads.map(x=>x.unresolvedRpc),cleanupComplete:exited.cleanupComplete,fixtureVariantSha256:createHash('sha256').update(source).digest('hex')});
console.log(JSON.stringify({kind:'offline-review-counterexamples',results,nativeExecuted:false,physicalAttempts:0},null,2));
