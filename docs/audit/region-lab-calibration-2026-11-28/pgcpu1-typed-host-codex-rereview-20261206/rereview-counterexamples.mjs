/** Narrow re-review probes. No native binaries, Worker or PostgreSQL are used. */
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {readFileSync} from 'node:fs';
const root=new URL('../../../../',import.meta.url),fixtureURL=new URL('calibration/region-lab/test/pgcpu1-typed-host-v2/fixture.mjs',root);
const {createTypedHostFixture}=await import(fixtureURL);
const {isPgCpu1SourceClosure}=await import(new URL('calibration/region-lab/lib/pgcpu1-source-closure-v1.mjs',root));
const {PgCpu1MessageTransport}=await import(new URL('calibration/region-lab/lib/pgcpu1-message-transport-v1.mjs',root));
const output=[];
const f=createTypedHostFixture();await f.startSession();const d=f.session.typedWorkloadDescriptor();
assert.equal(isPgCpu1SourceClosure(d.sourceBinding),true);assert.equal(d.sourceBinding,f.sourceBinding);
output.push({check:'F1 original clone counterexample',closed:true,genuineBinding:true,sameObject:true});
const w=f.createWorkload();await w.cluster.prepare({deadlineParentMs:f.clock.now()+10000});const em=await w.cleanup({cutoffParentMs:f.clock.now()+4000,plannedEmergency:true});
assert.equal(em.cleanupComplete,false);assert.equal(em.scope.emergency.verified,false);assert.equal(em.scope.emergency.pending,true);
output.push({check:'F5 missing-evidence counterexample',closed:true,cleanupComplete:em.cleanupComplete,proof:em.scope.emergency});
const g=createTypedHostFixture({workerExitCode:7,samplerExitCode:7});await g.startSession();const gw=g.createWorkload();await gw.cluster.prepare({deadlineParentMs:g.clock.now()+10000});await gw.createLaunch().launch({context:g.context,ownershipProtocol:'typed-acquisition-v1'});const abnormal=await gw.cleanup({cutoffParentMs:g.clock.now()+4000});
assert.equal(abnormal.cleanupComplete,false);assert.deepEqual(abnormal.scope.threads.map(x=>x.exitCode),[7,7]);
output.push({check:'F4 original abnormal-exit counterexample',closed:true,cleanupComplete:abnormal.cleanupComplete,exitCodes:abnormal.scope.threads.map(x=>x.exitCode)});

const dishonest=createTypedHostFixture({skipNormalShutdown:true,forceStoppedTrue:true});await dishonest.startSession();const dw=dishonest.createWorkload();await dw.cluster.prepare({deadlineParentMs:dishonest.clock.now()+10000});const ds=await dw.cleanup({cutoffParentMs:dishonest.clock.now()+4000});assert.equal(ds.cleanupComplete,false);assert.ok(ds.faults.some(x=>/STOP_PROOF/.test(x)));
output.push({check:'F2 JavaScript proof rejects skipped normal shutdown despite host success',correctedGuard:true,cleanupComplete:ds.cleanupComplete,faults:ds.faults});
const markerResults=[];
for(const opts of [{tamperMarkerAt:'prepare'},{tamperMarkerAt:'adopt'},{swapMarkerFileIdAt:'adopt'}]){const m=createTypedHostFixture(opts);await m.startSession();const mw=m.createWorkload();let reason=null;try{await mw.cluster.prepare({deadlineParentMs:m.clock.now()+10000});}catch(e){reason=e.message;}assert.ok(reason&&/DIR_PROOF|PG_PROOF/.test(reason));markerResults.push({options:opts,rejected:true,reason});}
for(const opts of [{tamperMarkerAt:'stop'},{swapMarkerFileIdAt:'stop'}]){const m=createTypedHostFixture(opts);await m.startSession();const mw=m.createWorkload();await mw.cluster.prepare({deadlineParentMs:m.clock.now()+10000});const result=await mw.cleanup({cutoffParentMs:m.clock.now()+4000});assert.equal(result.cleanupComplete,false);markerResults.push({options:opts,rejected:true,faults:result.faults});}
output.push({check:'F3 marker and file-identity counterexamples',correctedGuard:true,cases:markerResults});

// Execute the actual transport source against an in-memory EventEmitter port.
const port=new EventEmitter();let portClosed=false;port.postMessage=()=>{};port.start=()=>{};port.close=()=>{if(!portClosed){portClosed=true;port.emit('close');}};
const transport=new PgCpu1MessageTransport({port,nonce:'rereview-native-close-0001',context:{}});assert.equal(transport.snapshot().failed,false);transport.observeExit();const snap=transport.snapshot();assert.equal(snap.closed,true);assert.equal(snap.pendingIds.length,0);assert.equal(snap.failed,true);
output.push({check:'F4 real transport authenticated exit with zero pending RPCs',remainingBlocker:true,snapshot:snap});

// Do not edit the fixture: import an in-memory variant whose close path delivers
// the real transport's close event, as the owned worker closes its driver port.
let source=readFileSync(fixtureURL,'utf8');
const one=(from,to)=>{assert.equal(source.split(from).length,2,'Unique review anchor: '+from);source=source.replace(from,to);};
source='import {PgCpu1MessageTransport as ReviewActualTransport} from '+JSON.stringify(new URL('calibration/region-lab/lib/pgcpu1-message-transport-v1.mjs',root).href)+';\n'+source;
one('  const transportRecords=[];',`  const transportRecords=[];
  const reviewPort=new EventEmitter();let reviewClosed=false;
  reviewPort.start=()=>{};reviewPort.postMessage=()=>{};
  reviewPort.close=()=>{if(!reviewClosed){reviewClosed=true;reviewPort.emit('close');}};
  const reviewActual=new ReviewActualTransport({port:reviewPort,nonce:'rereview-owned-driver-0001',context:{}});`);
one('failed:Boolean(options.workerTransportFailed&&role===\'worker\'),','failed:reviewActual.snapshot().failed,');
one('closed=true;probe.close();','closed=true;probe.close();reviewPort.close();');
source=source.replace(/(['"])(\.\.?\/[^'"]+)\1/g,(_,q,spec)=>q+new URL(spec,fixtureURL).href+q).replaceAll('import.meta.url',JSON.stringify(fixtureURL.href));
const variant=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const h=variant.createTypedHostFixture();await h.startSession();const hw=h.createWorkload();await hw.cluster.prepare({deadlineParentMs:h.clock.now()+10000});await hw.createLaunch().launch({context:h.context,ownershipProtocol:'typed-acquisition-v1'});const clean=await hw.cleanup({cutoffParentMs:h.clock.now()+4000});
assert.equal(clean.cleanupComplete,false);assert.deepEqual(clean.scope.threads.map(x=>x.exitCode),[0,0]);assert.deepEqual(clean.scope.threads.map(x=>x.unresolvedRpc),[0,0]);assert.deepEqual(clean.scope.threads.map(x=>x.transportFailed),[true,true]);
output.push({check:'F4 integrated valid exit plus actual transport close',remainingBlocker:true,cleanupComplete:clean.cleanupComplete,threads:clean.scope.threads});
console.log(JSON.stringify({kind:'source-only-narrow-rereview',results:output,nativeExecuted:false,physicalAttempts:0},null,2));
