import test from 'node:test';import assert from 'node:assert/strict';
import {fixture,enc,sha,graphToken,bundle} from './fixture.mjs';
import {plan,identity} from './base-fixture.mjs';
import {reconcileAcquisitionDescendants,inspectAcquisitionDescendants} from '../../lib/pgcpu1-descendants-v1.mjs';
import {validateAcquisitionEmergencyProof,assertAcquisitionEmergencyProof} from '../../lib/pgcpu1-emergency-proof-v2.mjs';
import {createAcquisitionNativeReceiver} from '../../lib/pgcpu1-acquisition-native-integration-v1.mjs';
const proofToken=(f,g=graphToken(f))=>{const bytes=enc(f.proof);return validateAcquisitionEmergencyProof({plan:f.p,journal:f.j,descendants:g,window:f.window,proofBytes:bytes,proofSha256:sha(bytes)});};
const receiver=f=>{const bytes=enc(f.window);return createAcquisitionNativeReceiver({plan:f.p,journal:f.j,windowBytes:bytes,windowSha256:sha(bytes)});};
test('out-of-order descendant births/exits reconcile exact logical parent without future PID',()=>{const f=fixture(),g=graphToken(f),data=inspectAcquisitionDescendants(g,f.p);assert.equal(data.postmaster.identity.pid,f.postmaster.pid);assert.equal(data.lifetimes.filter(x=>x.role==='postgres-descendant').length,1);assert.equal(g.complete,false);assert.equal(g.nativePending,true);assert.ok(Object.isFrozen(data.postmaster.identity));assert.throws(()=>inspectAcquisitionDescendants({...g},f.p),/PRIVATE_GRAPH/);});
for(const [name,mutate,reason] of [
 ['foreign scope',f=>f.graph.context={...f.graph.context,generation:'foreign'},/GRAPH_SCOPE/],
 ['schema drift',f=>f.graph.schemaSha256='c'.repeat(64),/GRAPH_SCOPE/],
 ['lost native events',f=>f.graph.source.eventsLost=1,/GRAPH_SOURCE/],
 ['pending unknown event',f=>f.graph.source.unknownEvents=1,/GRAPH_SOURCE/],
 ['missing descendant exit',f=>f.graph.events.shift(),/GRAPH_LIFETIMES/],
 ['unknown parent',f=>f.graph.events[1].parent={...f.postmaster,creationFileTime:'77'},/GRAPH_UNRESOLVED/],
 ['wrong parent identity',f=>f.graph.events[1].parent={...f.postmaster,nonce:'wrong'},/GRAPH_PARENT_IDENTITY/],
 ['parent dead at birth',f=>f.graph.events[1].qpc='400',/GRAPH_LIFETIME_ORDER|GRAPH_PARENT_ALIVE/],
 ['ambiguous parent death',f=>{f.graph.events[1].qpc='399';f.graph.events[1].uncertaintyQpc='1';f.graph.events[0].qpc='410';},/GRAPH_PARENT_ALIVE/],
 ['foreign containment',f=>{f.graph.events[0].identity={...f.aux,containerId:'foreign'};f.graph.events[1].identity={...f.aux,containerId:'foreign'};},/GRAPH_CONTAINMENT/],
 ['unknown image',f=>f.graph.events[1].identity={...f.aux,imageSha256:'c'.repeat(64)},/GRAPH_IMAGE/],
 ['Job limit violation',f=>f.graph.accounting[0].limitViolations=1,/GRAPH_ACCOUNTING/],
 ['missing Job accounting',f=>f.graph.accounting=[],/GRAPH_ACCOUNTING_COUNT/],
 ['extra Job births',f=>f.graph.accounting[0].totalProcesses=4,/GRAPH_ACCOUNTING/],
 ['late completion',f=>f.graph.completedMs=1000,/GRAPH_DEADLINE/],
 ['overlapping reused PID',f=>{for(const e of f.graph.events)if(e.identity.pid===f.aux.pid)e.identity={...e.identity,pid:f.postmaster.pid};},/GRAPH_PID_OVERLAP/],
 ['duplicate process event',f=>f.graph.events.push(structuredClone(f.graph.events[1])),/GRAPH_EVENT_DUPLICATE/]
])test('graph refuses '+name,()=>{const f=fixture();mutate(f);assert.throws(()=>graphToken(f),reason);});
test('journal cannot be grafted onto a different genuine plan',()=>{const f=fixture();f.p=plan();assert.throws(()=>graphToken(f),/JOURNAL_PLAN_BINDING/);});
test('emergency proof is truthful, private and pending',()=>{const f=fixture(),g=graphToken(f),p=proofToken(f,g);assert.equal(p.complete,false);assert.equal(p.physicalQualified,false);assert.doesNotThrow(()=>assertAcquisitionEmergencyProof(p,f.p,g));assert.throws(()=>assertAcquisitionEmergencyProof({...p},f.p,g),/PRIVATE_EMERGENCY_PROOF/);});
for(const [name,mutate,reason] of [
 ['legacy file-failure projection',f=>f.proof.originalFileUnavailable=true,/EXERCISE_SCOPE/],
 ['missing original',f=>f.proof.original.present=false,/EXERCISE_ORIGINAL/],
 ['modified original',f=>f.proof.original.sha256='c'.repeat(64),/EXERCISE_ORIGINAL/],
 ['late dependency copy',f=>f.proof.copy.preparedMs=30,/EXERCISE_PREARM/],
 ['foreign copy',f=>f.proof.copy.path='C:/foreign/stop.exe',/EXERCISE_PREARM/],
 ['unfenced normal capability',f=>f.proof.fence.normalCapabilityRevoked=false,/EXERCISE_FENCE/],
 ['normal native fallback invocation',f=>f.proof.fence.normalNativeStopInvocationsAfterFence=1,/EXERCISE_FENCE/],
 ['early cleanup',f=>f.proof.fence.atMs=69,/EXERCISE_FENCE/],
 ['foreign cluster birth',f=>f.proof.cluster.postmaster={...f.postmaster,creationFileTime:'77'},/EXERCISE_CLUSTER/],
 ['missing marker',f=>f.proof.cluster.markerSha256='c'.repeat(64),/EXERCISE_CLUSTER/],
 ['extra emergency attempt',f=>f.proof.emergencyFrames.push(f.proof.emergencyFrames[0]),/EXERCISE_ONCE/],
 ['child nonzero exit',f=>f.proof.emergencyFrames[5].payload.exitCode=1,/EXERCISE_CHILD_EXIT/],
 ['child before normal denial',f=>f.proof.emergencyFrames[0].observedMs=104,/EXERCISE_CHILD_WINDOW/],
 ['listener still present',f=>f.proof.result.listenerAbsent=false,/EXERCISE_STOPPED/],
 ['missing stopped evidence',f=>f.proof.result.stopped=false,/EXERCISE_STOPPED/],
 ['extended cutoff',f=>f.window.cutoffMs=1001,/EXERCISE_WINDOW/],
 ['emergency Job active',f=>f.proof.accounting.activeProcesses=1,/EXERCISE_ACCOUNTING/]
])test('proof refuses '+name,()=>{const f=fixture();mutate(f);assert.throws(()=>proofToken(f),reason);});
test('native receiver joins pinned raw, graph and complete proof body; preserves modules as pending',()=>{const f=fixture(),r=receiver(f),b=bundle(f),out=r.reconcile(b);assert.equal(out.metadataConsistent,true);assert.equal(out.rawModulesRetained,1);assert.equal(out.nativePending,true);assert.equal(out.complete,false);assert.equal(out.executionAuthorized,false);assert.equal(r.snapshot().failed,false);assert.ok(r.evidence().rawBytes.equals(b.rawBytes));r.evidence().rawBytes.fill(0);assert.ok(r.evidence().rawBytes.equals(b.rawBytes));});
test('native raw bytes drift refuses and cannot retry',()=>{const f=fixture(),r=receiver(f),b=bundle(f);b.rawBytes=Buffer.from('{}\n');assert.throws(()=>r.reconcile(b),/NATIVE_RAW_PIN/);assert.equal(r.snapshot().failed,true);assert.throws(()=>r.reconcile(bundle(f)),/NATIVE_ONCE/);});
test('native graph projection cannot substitute a favorable descendant set',()=>{const f=fixture(),r=receiver(f),b=bundle(f),g=JSON.parse(b.graphBytes);g.events=[];b.graphBytes=enc(g);b.graphSha256=sha(b.graphBytes);assert.throws(()=>r.reconcile(b),/NATIVE_GRAPH_PROJECTION/);});
test('native proof flags must be retained in raw evidence',()=>{const f=fixture(),r=receiver(f),b=bundle(f),p=JSON.parse(b.proofBytes);p.original.present=false;b.proofBytes=enc(p);b.proofSha256=sha(b.proofBytes);assert.throws(()=>r.reconcile(b),/NATIVE_PROOF_BODY/);assert.ok(r.evidence().proofBytes.equals(b.proofBytes));});
test('native receiver refuses legacy observer format instead of implying new broker support',()=>{const f=fixture(),r=receiver(f),b=bundle(f),raw=JSON.parse(b.rawBytes);raw.format='legacy-native-seal';b.rawBytes=enc(raw);b.rawSha256=sha(b.rawBytes);assert.throws(()=>r.reconcile(b),/NATIVE_RAW_SCOPE/);});
test('proof cannot move the original cleanup lock observation',()=>{const f=fixture();f.window.cleanupLockedMs=99;assert.throws(()=>proofToken(f),/EXERCISE_WINDOW/);});
test('postmaster must have exited by successful emergency-control exit',()=>{const f=fixture();f.graph.events.find(x=>x.kind==='exit'&&x.identity.pid===f.postmaster.pid).qpc='451';assert.throws(()=>proofToken(f),/EXERCISE_POSTMASTER_EXIT/);});
test('second principal postmaster and cycles cannot be resolved as auxiliary children',()=>{const f=fixture();f.graph.events[1].parent=f.rootIdentity;f.graph.events[1].qpc='104';assert.throws(()=>graphToken(f),/GRAPH_SINGLE_POSTMASTER/);const c=fixture();c.graph.events[3].parent=c.aux;assert.throws(()=>graphToken(c),/GRAPH_UNRESOLVED/);});
test('native proof substitution cannot succeed even with newly computed byte hashes',()=>{const f=fixture(),r=receiver(f),b=bundle(f),proof=JSON.parse(b.proofBytes);proof.accounting.limitViolations=1;b.proofBytes=enc(proof);b.proofSha256=sha(b.proofBytes);assert.throws(()=>r.reconcile(b),/NATIVE_PROOF_BODY|NATIVE_PROOF_PROJECTION/);});
test('emergency control must resume while the owned postmaster is still alive',()=>{const f=fixture();for(const [i,frame] of f.proof.emergencyFrames.entries()){frame.qpc=String(451+i);if(i===5)frame.payload.exitQpc='456';}assert.throws(()=>proofToken(f),/EXERCISE_POSTMASTER_LIVE/);});
test('native receiver retains the original window bytes despite caller mutation',()=>{const f=fixture(),bytes=enc(f.window),r=createAcquisitionNativeReceiver({plan:f.p,journal:f.j,windowBytes:bytes,windowSha256:sha(bytes)}),original=Buffer.from(bytes);bytes.fill(0);r.reconcile(bundle(f));assert.ok(r.evidence().windowBytes.equals(original));});
