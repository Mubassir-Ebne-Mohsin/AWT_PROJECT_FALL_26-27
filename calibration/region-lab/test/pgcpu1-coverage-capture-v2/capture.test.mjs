import test from 'node:test';import assert from 'node:assert/strict';
import {fixture,graph,limitData,enc,sha,metadata,identity} from './fixture.mjs';
import {createCoverageCaptureV2,coverageAccountingV2} from '../../lib/pgcpu1-coverage-capture-v2.mjs';
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b;},u64=n=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(BigInt(n));return b;},utf=s=>Buffer.from(s+'\0','utf16le'),hex=b=>[b.toString('hex')];
export function setup(){
 const f=fixture(),initial=graph(f),limits=limitData(f,initial),packets=[];
 const event=(kind,id,parent,qpc,imagePath,commandLine)=>{
  const eventId=kind==='start'?1:kind==='exit'?2:3,entry=f.catalog.entries.find(x=>x.eventId===eventId);
  const raw={pid:u32(id.pid),creationFileTime:u64(id.creationFileTime),...(kind==='start'?{parentPid:u32(parent.pid),parentCreationFileTime:u64(parent.creationFileTime),commandLine:utf(commandLine)}:{}),...(kind!=='exit'?{imagePath:utf(imagePath)}:{})};
  packets.push({format:'pgcpu1-tdh-frame-v2',policySha256:f.policy.policySha256,sequence:packets.length+1,header:{provider:entry.provider,eventId,version:1,opcode:1,pointerBytes:8,clockType:'QPC',qpc,uncertaintyQpc:'0',osThreadId:777},metadataHex:hex(metadata),propertiesHex:Object.fromEntries(entry.properties.map(x=>[x.name,hex(raw[x.field])]))});
 };
 for(const r of f.graphData.rootLifetimes){const p=f.policyData;event('start',r.identity,identity(99,'broker'),r.birthQpc,r.launchKey==='initdb-1'?'C:/tools/initdb.exe':'C:/tools/pgctl-start.exe','root command');event('exit',r.identity,null,r.exitQpc);}
 for(const x of f.graphData.events)event(x.kind,x.identity,x.parent,x.qpc,x.imagePath,x.commandLine);
 const histories=limits.jobs.map(j=>{const b=enc({format:'pgcpu1-job-limit-history-v2',policySha256:f.policy.policySha256,containerId:j.containerId,setCalls:[{qpc:j.beforeCreationQpc,flags:8200,activeProcessLimit:j.activeProcessLimit}],before:{qpc:j.beforeCreationQpc,flags:8200,activeProcessLimit:j.activeProcessLimit},after:{qpc:j.accountingQpc,flags:8200,activeProcessLimit:j.activeProcessLimit}});j.limitHistorySha256=sha(b);return b;});
 const capture=createCoverageCaptureV2({policy:f.policy,journal:f.journal,catalogBytes:f.catalogBytes,catalogSha256:sha(f.catalogBytes)});
 const feed=()=>{for(const p of packets)capture.feed(enc(p));};
 const seal=()=>{f.graphData.traceSha256=sha(Buffer.concat(capture.raw()));limits.traceSha256=f.graphData.traceSha256;const graphBytes=enc(f.graphData),limitBytes=enc(limits);return capture.seal({graphBytes,graphSha256:sha(graphBytes),limitBytes,limitSha256:sha(limitBytes),histories});};
 return {f,limits,packets,histories,capture,feed,seal,event};
}
test('complete injected trace joins exact TDH, graph, preparation and raw Job history without physical claim',()=>{const s=setup();s.feed();const r=s.seal();assert.equal(r.processEvents,10);assert.equal(r.metadataConsistent,true);assert.equal(r.physicalQualified,false);const a=coverageAccountingV2({capture:s.capture,policy:s.f.policy,containerId:s.f.i.containerId});assert.equal(a.totalProcesses,2);assert.equal(a.activeProcessLimitViolations,0);assert.equal(a.complete,false);assert.equal(a.engineeringOnly,true);});
test('cannot project accounting before private seal, for a copied capture, foreign policy or foreign Job',()=>{const s=setup(),args={capture:s.capture,policy:s.f.policy,containerId:s.f.i.containerId};assert.throws(()=>coverageAccountingV2(args),/PRIVATE_SEAL/);s.feed();s.seal();for(const changes of [{capture:{...s.capture}},{policy:fixture().policy},{containerId:'other-job'}])assert.throws(()=>coverageAccountingV2({...args,...changes}),/PRIVATE_SEAL|ACCOUNTING_SCOPE/);});
for(const [name,change,reason] of [
 ['missing process event',s=>s.packets.pop(),/MISSING_EVENTS/],
 ['wrong raw birth',s=>s.packets[4].propertiesHex.TestBirth=hex(u64('77')),/UNKNOWN_IDENTITY/],
 ['wrong parent epoch',s=>s.packets[7].propertiesHex.TestParentBirth=hex(u64('77')),/PARENT_EVENT_BIRTH/],
 ['wrong command',s=>s.packets[7].propertiesHex.TestCommand=hex(utf('arbitrary command')),/COMMAND_JOIN/],
 ['wrong root command',s=>s.packets[0].propertiesHex.TestCommand=hex(utf('changed root')),/ROOT_COMMAND/],
 ['changed timestamp',s=>s.packets[7].header.qpc='61',/TIME_JOIN/],
 ['duplicate exit',s=>s.packets.push({...structuredClone(s.packets[1]),sequence:11}),/EVENT_DUPLICATE/],
 ['reset limit history',s=>{const h=JSON.parse(s.histories[0]);h.setCalls.push({...h.setCalls[0]});s.histories[0]=enc(h);s.limits.jobs[0].limitHistorySha256=sha(s.histories[0]);},/HISTORY_SCOPE/],
 ['changed raw limits',s=>{const h=JSON.parse(s.histories[0]);h.after.activeProcessLimit=1;s.histories[0]=enc(h);s.limits.jobs[0].limitHistorySha256=sha(s.histories[0]);},/HISTORY_LIMIT/],
 ['late history',s=>{const h=JSON.parse(s.histories[0]);h.before.qpc='1';s.histories[0]=enc(h);s.limits.jobs[0].limitHistorySha256=sha(s.histories[0]);},/HISTORY_TIME/],
 ['history substitution',s=>s.histories[0]=Buffer.from('{}\n'),/HISTORY_UNIQUE/],
 ['missing history',s=>s.histories.pop(),/HISTORIES/],
 ['limit saturation',s=>s.limits.jobs[0].activeProcessLimit=2,/LIMIT_UNREACHED/],
 ['graph source loss',s=>s.f.graphData.source.eventsLost=1,/GRAPH_SOURCE/]
])test('refuses '+name+' and stays invalid',()=>{const s=setup();change(s);s.feed();assert.throws(s.seal,reason);assert.equal(s.capture.snapshot().invalid,true);assert.throws(s.seal,/CAPTURE_CLOSED/);assert.throws(()=>coverageAccountingV2({capture:s.capture,policy:s.f.policy,containerId:s.f.i.containerId}),/PRIVATE_SEAL/);});
for(const [name,change,reason] of [
 ['foreign sequence',p=>p.sequence=2,/FRAME_SCOPE/],['foreign policy',p=>p.policySha256='b'.repeat(64),/FRAME_SCOPE/],['unknown schema',p=>p.header.eventId=99,/UNKNOWN_SCHEMA/],['changed metadata',p=>p.metadataHex=['00'],/METADATA_PIN/],['invalid hex',p=>p.propertiesHex.TestPid=['zz'],/CAPTURE_HEX/]
])test('feed refuses '+name+' and retains refused bytes',()=>{const s=setup(),p=s.packets[0];change(p);const b=enc(p);assert.throws(()=>s.capture.feed(b),reason);assert.deepEqual(s.capture.snapshot().rejectedFrame,b);assert.equal(s.capture.snapshot().invalid,true);assert.throws(()=>s.capture.feed(enc(s.packets[1])),/CAPTURE_CLOSED/);});
test('frame budget refuses oversized input before unbounded retention',()=>{const s=setup();assert.throws(()=>s.capture.feed(Buffer.alloc(16385)),/CAPTURE_BUDGET/);assert.equal(s.capture.raw().length,0);assert.equal(s.capture.snapshot().rejectedFrame.length,16384);});
test('retained accepted/refused byte copies cannot alter trace',()=>{const s=setup(),b=enc(s.packets[0]);s.capture.feed(b);b.fill(0);const copy=s.capture.raw();copy[0].fill(0);assert.notEqual(s.capture.raw()[0][0],0);});
test('successful seal cannot be replayed or fed after completion',()=>{const s=setup();s.feed();s.seal();assert.throws(()=>s.capture.feed(enc(s.packets[0])),/CAPTURE_CLOSED/);assert.throws(()=>coverageAccountingV2({capture:s.capture,policy:s.f.policy,containerId:s.f.i.containerId}),/PRIVATE_SEAL/);});
test('module evidence is retained but does not certify DLL completeness',()=>{const s=setup();s.event('module',s.f.post,null,'155','C:/tools/library.dll');s.feed();assert.equal(s.seal().moduleEvents,1);assert.equal(s.capture.snapshot().physicalQualified,false);});

test('raw seal inputs are retained defensively even on graph refusal',()=>{const s=setup();s.f.graphData.source.eventsLost=1;s.feed();assert.throws(s.seal,/GRAPH_SOURCE/);const evidence=s.capture.sealEvidence();assert.equal(JSON.parse(evidence.graphBytes).source.eventsLost,1);evidence.graphBytes.fill(0);evidence.histories[0].fill(0);assert.notEqual(s.capture.sealEvidence().graphBytes[0],0);assert.notEqual(s.capture.sealEvidence().histories[0][0],0);});
test('trace hash is computed from retained bytes rather than caller metadata',()=>{const s=setup();s.feed();const b=enc(s.f.graphData);assert.throws(()=>s.capture.seal({graphBytes:b,graphSha256:sha(b),limitBytes:enc(s.limits),limitSha256:sha(enc(s.limits)),histories:s.histories}),/TRACE_JOIN/);});
test('module at process exit is not safe interior evidence',()=>{const s=setup();s.event('module',s.f.post,null,'900','C:/tools/library.dll');s.feed();assert.throws(s.seal,/MODULE_WINDOW/);});
test('one shared capture budget includes seal evidence',()=>{const s=setup();s.feed();assert.throws(()=>s.capture.seal({graphBytes:Buffer.alloc(8388608),graphSha256:'a'.repeat(64),limitBytes:enc(s.limits),limitSha256:'a'.repeat(64),histories:s.histories}),/SEAL_BUDGET/);assert.equal(s.capture.sealEvidence(),null);});
