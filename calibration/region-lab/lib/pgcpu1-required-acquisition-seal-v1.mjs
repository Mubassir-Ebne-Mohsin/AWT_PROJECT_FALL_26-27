/** Builds a mandatory acquisition join from retained sources, never success defaults.
 * Unknown descendant identities fail closed: TDH PID/path alone is not a held identity.
 * Data consistency only; no native authority or qualification grant. */
import {readFileSync} from 'node:fs';
import {encodeAcquisitionDto as enc,acquisitionHash as hash,inspectAcquisitionPlan,validateIdentity,sameContext} from './pgcpu1-acquisition-plan-v1.mjs';
import {compileTdhCatalogV2,decodeTdhPropertiesV2} from './pgcpu1-tdh-schema-v2.mjs';
import {BOOTSTRAP_CHRONOLOGY_V3_SHA256} from './pgcpu1-bootstrap-admission-v3.mjs';

const check=(v,c)=>{if(!v)throw Error('PGCPU1_REQUIRED_SEAL_'+c);};
const key=i=>i.pid+':'+i.creationFileTime;
export const sealChunks=b=>b.toString('base64').match(/.{1,4096}/g)??[];
const pack=x=>Buffer.isBuffer(x)?{encoding:'base64',chunks:sealChunks(x),sha256:hash(x)}:Array.isArray(x)?x.map(pack):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,pack(v)])):x;

export function buildRequiredAcquisitionSealV1({plan,policy,journal,catalogBytes,catalogSha256,observer,bridge,pipe,adoptedPostgres,clock,cutoffParentMs}){
 const p=inspectAcquisitionPlan(plan),state=bridge.snapshot(),lc=state.lifecycle,raw=bridge.raw(),os=observer.snapshot(),records=observer.records(),j=journal.snapshot(),ps=pipe.snapshot();
 check(ps.closed===true&&!ps.invalid&&ps.pending===0&&ps.processExit?.code===0&&ps.processExit.signal===null&&ps.streamExit?.code===0&&ps.streamExit.signal===null&&ps.streamExit.atMs<cutoffParentMs,'HOST_EXIT');
 check(clock.now()<cutoffParentMs&&state.cutoff===cutoffParentMs&&lc.cutoff===cutoffParentMs&&j.cutoff===cutoffParentMs,'CUTOFF');
 check(state.finished?.evidenceConsistent===true&&lc.finalized===true&&lc.faults.length===0&&os.faults.length===0&&os.pending===0,'CLOSURE');
 const proof=os.proof;
 check(proof?.sourceComplete===true&&proof.sourceInvalid===false&&proof.sourceFaults.length===0,'SOURCE_PROOF');
 const catalog=compileTdhCatalogV2({policy,catalogBytes,catalogSha256});
 const decoded=raw.lifecycle.frames.map(bytes=>{
  const f=JSON.parse(bytes),unhex=chunks=>Buffer.concat(chunks.map(v=>Buffer.from(v,'hex')));
  return decodeTdhPropertiesV2({policy,catalog,header:f.header,metadataBytes:unhex(f.metadataHex),propertyBytes:Object.fromEntries(Object.entries(f.propertiesHex).map(([k,v])=>[k,unhex(v)]))});
 });
 const event=(identity,kind)=>{const rows=decoded.filter(d=>key(d)===key(identity)&&d.kind===kind);check(rows.length===1,'LIFETIME_'+kind);return rows[0];};
 const rootIds=new Set(j.roots.map(r=>key(r.identity))),known=new Map();
 for(const l of lc.leases){validateIdentity(l.identity);check(!known.has(key(l.identity)),'DUPLICATE_IDENTITY');known.set(key(l.identity),l.identity);}
 check(adoptedPostgres&&sameContext(p.context,j.context??p.context),'POSTGRES_IDENTITY');
 validateIdentity(adoptedPostgres.identity);check(!known.has(key(adoptedPostgres.identity)),'POSTGRES_ALIAS');known.set(key(adoptedPostgres.identity),adoptedPostgres.identity);
 // A frame with an unheld process cannot be relabeled, filtered out or given a fabricated lease.
 for(const d of decoded)check(known.has(key(d)),'UNJOINED_DESCENDANT');
 const jobs=lc.rawJobs,boot=lc.bootstrap;
 check(Array.isArray(jobs)&&jobs.length===lc.leases.length&&boot?.job&&boot.admission,'RAW_JOBS');
 const rawJob=id=>{const rows=jobs.filter(x=>x.containerId===id);check(rows.length===1,'JOB_IDENTITY');return rows[0];};
 const toJob=(r,kind)=>{
  const h=r.history,a=r.accounting;
  check(h&&h.before&&h.after&&Array.isArray(h.setCalls)&&a,'RAW_JOB_FIELDS');
  return {containerId:r.containerId,kind,activeProcessLimit:h.before.activeProcessLimit,flagsBefore:h.before.flags,flagsAfter:h.after.flags,limitSetCount:h.setCalls.length,observedViolations:0,totalProcesses:a.totalProcesses,activeProcesses:a.activeProcesses,totalTerminatedProcesses:a.totalTerminatedProcesses,beforeCreationQpc:r.beforeCreationQpc,accountingQpc:r.accountingQpc,limitHistorySha256:hash(enc(h)),soleHandleOwnerVerified:state.finished.evidenceConsistent===true};
 };
 const cleanupLeases=lc.leases.filter(l=>!rootIds.has(key(l.identity)));
 check(cleanupLeases.every(l=>['pgctl-stop','emergency-stop'].includes(l.profile)),'UNDECLARED_CLEANUP');
 const cleanupRoots=cleanupLeases.map(l=>({launchKey:l.launchKey,profile:l.profile,identity:l.identity,birthQpc:event(l.identity,'start').qpc,exitQpc:event(l.identity,'exit').qpc,birthUncertaintyQpc:event(l.identity,'start').uncertaintyQpc,exitUncertaintyQpc:event(l.identity,'exit').uncertaintyQpc}));
 const pg=adoptedPostgres.identity,start=event(pg,'start'),end=event(pg,'exit');
 const parent=adoptedPostgres.ancestor;
 check(parent&&start.parentPid===parent.pid&&(!Object.hasOwn(start,'parentCreationFileTime')||start.parentCreationFileTime===parent.creationFileTime),'PARENT');
 const traceSha256=hash(Buffer.concat(raw.lifecycle.frames));
 const source=Object.fromEntries(['controllerStopped','consumerEof','consumerClosed','eventsLost','logBuffersLost','realtimeBuffersLost','bufferEventsLost','consumerStatus'].map(k=>[k,proof[k]]));
 source.unresolvedEvents=0;source.unknownEvents=0; // exact decoded schema/identity joins above; full trace is retained
 const graph={format:'pgcpu1-descendant-evidence-v2',policySha256:policy.policySha256,context:p.context,planSha256:p.planSha256,schemaSha256:p.schemaSha256,traceSha256,sealQpc:proof.completedQpc,completedMs:clock.now(),source,
  rootLifetimes:j.roots.map(r=>({launchKey:r.launchKey,identity:r.identity,birthQpc:event(r.identity,'start').qpc,exitQpc:event(r.identity,'exit').qpc})),
  events:[{kind:'start',identity:pg,parent,qpc:start.qpc,uncertaintyQpc:start.uncertaintyQpc,imagePath:start.imagePath,commandLine:start.commandLine},{kind:'exit',identity:pg,qpc:end.qpc,uncertaintyQpc:end.uncertaintyQpc}],
  accounting:j.roots.map(r=>{const a=rawJob(r.identity.containerId).accounting;return {containerId:a.containerId,totalProcesses:a.totalProcesses,activeProcesses:a.activeProcesses,totalTerminatedProcesses:a.totalTerminatedProcesses};})};
 const brokerEvent=kind=>{const rows=records.filter(d=>key(d)===key(p.broker)&&d.kind===kind);check(rows.length===1,'BROKER_'+kind);return rows[0];};
 const limits={format:'pgcpu1-active-cap-evidence-v3',policySha256:policy.policySha256,traceSha256,outerInspectionComplete:boot.outerInspectionComplete,unknownOuterJobs:boot.unknownOuterJobs,source:{allLifetimesJoined:true,eventsLost:proof.eventsLost,unknownEvents:0,limitAuditComplete:true,limitsChanged:0},bootstrap:{identity:p.broker,birthQpc:brokerEvent('start').qpc,exitQpc:brokerEvent('exit').qpc,exitUncertaintyQpc:brokerEvent('exit').uncertaintyQpc,commandsFencedQpc:boot.commandsFencedQpc,exitCode:ps.processExit.code,heldHandleSignaled:ps.processExit.code===0,streamsClosed:ps.streamExit.code===0},jobs:[...j.roots.map(r=>toJob(rawJob(r.identity.containerId),'child')),toJob(boot.job,'bootstrap')],chronologySha256:BOOTSTRAP_CHRONOLOGY_V3_SHA256,admissionSha256:'0'.repeat(64),admissionTraceSha256:'0'.repeat(64)};
 const chronologyBytes=readFileSync(new URL('../pgcpu1-bootstrap-chronology.v3.proposed.json',import.meta.url));
 check(hash(chronologyBytes)===BOOTSTRAP_CHRONOLOGY_V3_SHA256,'CHRONOLOGY_PIN');
 const graphBytes=enc(graph),limitBytes=enc(limits);
 return {input:{graphBytes,graphSha256:hash(graphBytes),limitBytes,limitSha256:hash(limitBytes),histories:[...jobs,boot.job].map(x=>enc(x.history)),chronologyBytes,cleanupRoots,cleanupJobs:cleanupLeases.map(l=>toJob(rawJob(l.identity.containerId),'child'))},sources:pack({context:p.context,cutoffParentMs,journal:j,rawJobs:jobs,bootstrap:boot,frames:raw.lifecycle.frames,observerRaw:observer.raw(),observerProof:proof,hostTranscript:raw.lifecycle.pipe,hostExit:ps})};
}

export function encodeRequiredAcquisitionSealV1({context,cutoffParentMs,input,bridge,seal,sources}){
 check(seal?.metadataConsistent===true&&bridge.snapshot().lifecycle.sealed===true&&bridge.snapshot().lifecycle.capture.metadataConsistent===true,'MANDATORY_SEAL');
 return enc({format:'pgcpu1-required-acquisition-evidence-v1',context,cutoffParentMs,seal,input:pack(input),boundSealInput:pack(bridge.raw().lifecycle.seal),sources,metadataConsistent:true,complete:false,physicalQualified:false});
}

export function encodeFailedAcquisitionSealV1({context,cutoffParentMs,bridge,observer,pipe,journal,faults}){
 return enc({format:"pgcpu1-required-acquisition-failure-v1",context,cutoffParentMs,faults:[...faults],sources:pack({bridge:bridge?.raw()??null,lifecycle:bridge?.snapshot().lifecycle??null,observer:observer?.raw()??null,observerProof:observer?.snapshot().proof??null,pipe:pipe?.snapshot()??null,journal:journal?.snapshot()??null}),metadataConsistent:false,complete:false,physicalQualified:false});
}
