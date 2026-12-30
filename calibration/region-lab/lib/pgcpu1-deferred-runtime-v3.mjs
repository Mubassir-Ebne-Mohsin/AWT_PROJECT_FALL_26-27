/** Offline/native-deferred saved consistency. No acceptance or OS provenance claim. */
import {PgCpu1DeferredNativeJournal} from './pgcpu1-deferred-native-journal-v3.mjs';
import {verifyPgCpu1RuntimeClosure} from './pgcpu1-runtime-closure-v1.mjs';
import {pgCpu1Hash} from './pgcpu1-spec-v1.mjs';
const check=(v,c)=>{if(!v)throw Error('PGCPU1_DEFERRED_RUNTIME_'+c);};
const identity=(a,b)=>['imageId','role','pid','threadId','creationToken','nonce'].every(k=>a[k]===b[k]);
const pathKey=p=>p.replaceAll('\\','/').toLowerCase();
export const PGCPU1_NATIVE_COMPLETION_METHOD='efae13cb84d92b6e1170c069b06151a5221b5da9e7d81378811fb5304885ddb3';
export function replayPgCpu1DeferredNative(snapshot,{sourceId,sessionId,context,images,cleanupCutoffParentMs}){
 check(snapshot?.format==='pgcpu1-deferred-native-journal-v3'&&snapshot.complete===true&&snapshot.state==='sealed'&&snapshot.sourceId===sourceId&&snapshot.sessionId===sessionId&&snapshot.cleanupCutoffParentMs===cleanupCutoffParentMs&&['runId','cellId','generation','scopeToken'].every(k=>snapshot.context?.[k]===context[k]),'NATIVE_CONTEXT');
 check(Array.isArray(snapshot.images)&&snapshot.images.length===images.length&&snapshot.images.every(x=>images.some(i=>identity(i,x.image)&&i.scopeToken===context.scopeToken))&&Array.isArray(snapshot.frames)&&snapshot.frames.length<=8192&&Array.isArray(snapshot.checkpoints)&&snapshot.checkpoints.length===2*images.length&&snapshot.failures?.length===0&&snapshot.discardedFaults===0,'NATIVE_INVENTORY');
 let time=0;const journal=new PgCpu1DeferredNativeJournal({context,sourceId,sessionId,now:()=>time,clockMapping:snapshot.clockMapping});
 const actions=[...snapshot.images.map(entry=>({time:entry.registeredParentMs,kind:0,entry})),...snapshot.checkpoints.map(row=>({time:row.readinessObservedParentMs,kind:1,row}))].sort((a,b)=>a.time-b.time||a.kind-b.kind);
 for(const action of actions){check(Number.isFinite(action.time)&&action.time>=time,'ACTION_TIME');time=action.time;if(action.kind===0)journal.registerImage(action.entry.image,action.entry.readiness);else{const row=action.row;const r=journal.checkpoint(row.imageId,row.stage,{boundaryParentMs:row.boundaryParentMs,deadlineParentMs:row.originalDeadlineParentMs});check(r.boundaryParentMs===row.boundaryParentMs,'CHECKPOINT_BOUNDARY');}}
 const completed=snapshot.seal?.completedParentMs;check(Number.isFinite(completed)&&completed>=time&&completed<cleanupCutoffParentMs,'SEAL_TIME');time=completed;
 journal.beginSeal({cleanupCutoffParentMs});
 for(const encoded of snapshot.frames){check(typeof encoded==='string'&&encoded.length<=21848,'FRAME_SIZE');const bytes=Buffer.from(encoded,'base64');check(bytes.toString('base64')===encoded&&journal.ingest(bytes),'FRAME');}
 const replay=journal.finishSeal(snapshot.seal);check(replay.complete===true,'NATIVE_REPLAY');
 const declaredEvents=JSON.stringify(snapshot.events);check(JSON.stringify(replay.events)===declaredEvents,'EVENT_REPLAY');
 for(const row of snapshot.checkpoints){const r=journal.resolve(row.imageId,row.stage);check(row.complete===true&&row.nativePending===false&&Number.isFinite(row.nativeValidationCompletedParentMs)&&row.nativeValidationCompletedParentMs>=time&&row.nativeValidationCompletedParentMs<cleanupCutoffParentMs&&JSON.stringify(row.paths)===JSON.stringify(r.paths),'NATIVE_SLICE');}
 return journal;
}
/** Original JS/package observations stay in the v2 input. Projection into the
 * existing v1 semantic verifier never rewrites the original checkpoint times. */
export function reconcilePgCpu1DeferredRuntime({evidenceBytes,evidenceSha256,trust,readBytes,now}){
 check(Buffer.isBuffer(evidenceBytes)&&evidenceBytes.length<=16*1024*1024&&pgCpu1Hash(evidenceBytes)===evidenceSha256&&typeof readBytes==='function'&&typeof now==='function','INPUT');
 trust=structuredClone(trust);const e=JSON.parse(evidenceBytes);
 check(trust.approvedNativeCompletionMethod===PGCPU1_NATIVE_COMPLETION_METHOD&&e.approvedNativeCompletionMethod===PGCPU1_NATIVE_COMPLETION_METHOD&&e.format==='pgcpu1-runtime-observations-v3'&&['packageSha256','manifestSha256','observerSha256','runId','cellId','generation','scopeToken'].every(k=>e[k]===trust[k]),'CONTEXT');
 validatePgCpu1LiveNativeCapture(e,trust);
 const cutoff=trust.cleanupCutoffParentMs;check(Number.isFinite(cutoff)&&now()<cutoff,'CUTOFF');
 const controls=trust.nativeAuxiliaryImages;check(Array.isArray(controls)&&controls.length+trust.images.length<=1024&&controls.every(i=>['native-control','native-observer'].includes(i.role)&&i.scopeToken===trust.scopeToken),'CONTROL_INVENTORY');const allImages=[...trust.images,...controls];
 const native=replayPgCpu1DeferredNative(e.nativeHistory,{sourceId:trust.nativeSourceId,sessionId:trust.nativeSessionId,context:trust,images:allImages,cleanupCutoffParentMs:cutoff});
 check(Array.isArray(e.timelyObservations)&&e.timelyObservations.length===2*trust.images.length,'OBSERVATIONS');
 const pins=new Map(trust.modules.map(p=>[pathKey(p.path),p]));let bytesRead=0;
 const read=p=>{const pin=pins.get(pathKey(p));check(pin&&now()<cutoff&&bytesRead+pin.bytes<=1024*1024*1024,'READ_BUDGET');bytesRead+=pin.bytes;const bytes=readBytes(p);check(now()<cutoff&&Buffer.isBuffer(bytes)&&bytes.length===pin.bytes&&pgCpu1Hash(bytes)===pin.sha256,'READ_BYTES');return bytes;};
 for(const {event} of e.nativeHistory.events){if(['module','unload'].includes(event.kind)){const pin=pins.get(pathKey(event.path)),aliases=allImages.filter(i=>i.pid===event.pid&&i.creationToken===event.creationToken);check(pin?.kind==='native'&&aliases.length>0&&aliases.every(i=>pin.roles.includes(i.role)),'EVENT_NATIVE_PIN');}}
 const controlObservations=[];
 for(const image of controls){check(Number.isFinite(image.startParentMs)&&Number.isFinite(image.endParentMs)&&image.startParentMs<=image.endParentMs&&image.endParentMs<cutoff,'CONTROL_TIME');for(const stage of (image.role==='native-observer'?['before-exposure','after-drain']:['image-start','image-end'])){const row=native.resolve(image.imageId,stage);check(identity(row.identity,image)&&row.boundaryParentMs===(['image-start','before-exposure'].includes(stage)?image.startParentMs:image.endParentMs),'CONTROL_JOIN');const loaded=new Set(row.paths.map(pathKey));for(const p of row.paths){const pin=pins.get(pathKey(p));check(pin?.kind==='native'&&pin.roles.includes(image.role),'CONTROL_PIN');read(p);}for(const pin of trust.modules.filter(p=>p.required===true&&p.roles.includes(image.role)))check(loaded.has(pathKey(pin.path)),'CONTROL_REQUIRED');controlObservations.push(row);}}
 const rows=e.timelyObservations.map(original=>{
  const row=structuredClone(original),image=trust.images.find(i=>identity(i,row));
  check(image&&row.ready===true&&row.complete===false&&row.nativePending===true&&row.coverage?.native===false&&row.coverage?.javascript===true&&row.coverage?.packageResolution===true&&Array.isArray(row.issues)&&row.issues.length===0&&Array.isArray(row.modules),'TIMELY_COVERAGE');
  check(Number.isFinite(row.requestParentMs)&&Number.isFinite(row.observedParentMs)&&Number.isFinite(row.originalDeadlineParentMs)&&Number.isFinite(row.validationCompletedParentMs)&&row.requestParentMs<=row.observedParentMs&&row.observedParentMs<=row.validationCompletedParentMs&&row.validationCompletedParentMs<row.originalDeadlineParentMs&&row.originalDeadlineParentMs-row.requestParentMs<=5000,'TIMELY_TIME');
  check(row.stage!=='before-exposure'||row.validationCompletedParentMs<=trust.exposureStartParentMs,'PRE_EXPOSURE_VALIDATION');
  check(row.stage!=='after-drain'||row.requestParentMs>=trust.exposureEndParentMs,'AFTER_DRAIN_BOUNDARY');
  const seen=new Set();for(const m of row.modules){const key=pathKey(m.path),pin=pins.get(key);check(pin&&pin.kind!=='native'&&['js','package'].includes(m.kind)&&pin.kind===m.kind&&pin.roles.includes(row.role)&&pin.sha256===m.sha256&&pin.bytes===m.bytes&&!seen.has(key),'TIMELY_PIN');seen.add(key);}
  const r=native.resolve(row.imageId,row.stage);check(identity(r.identity,row)&&r.boundaryParentMs===row.requestParentMs&&r.readinessObservedParentMs<=row.observedParentMs&&r.originalDeadlineParentMs===row.originalDeadlineParentMs,'NATIVE_JOIN');
  for(const p of r.paths){const pin=pins.get(pathKey(p));check(pin?.kind==='native'&&pin.roles.includes(row.role),'NATIVE_PIN');if(!seen.has(pathKey(p))){row.modules.push(structuredClone(pin));seen.add(pathKey(p));}}
  row.coverage.native=true;row.nativePending=false;row.complete=true;row.nativeValidationCompletedParentMs=e.nativeHistory.checkpoints.find(x=>x.imageId===row.imageId&&x.stage===row.stage).nativeValidationCompletedParentMs;
  return row;
 });
 const projection={format:'pgcpu1-runtime-observations-v1',...Object.fromEntries(['packageSha256','manifestSha256','observerSha256','runId','cellId','scopeToken'].map(k=>[k,e[k]])),observations:rows,emergencyControl:e.emergencyControl};
 const projectedBytes=Buffer.from(JSON.stringify(projection)+'\n');check(projectedBytes.length<=16*1024*1024,'PROJECTION_SIZE');
 const allowed=['parent','sql-worker','resource-worker','postgres','broker','power-helper','emergency-control','native-control','native-observer'];check(trust.modules.every(p=>Array.isArray(p.roles)&&p.roles.length>0&&p.roles.every(r=>allowed.includes(r))),'MODULE_ROLES');
 const projectionTrust={...trust,modules:trust.modules.map(p=>({...p,roles:p.roles.filter(r=>!['native-control','native-observer'].includes(r))})).filter(p=>p.roles.length>0)};
 const result=verifyPgCpu1RuntimeClosure({evidenceBytes:projectedBytes,evidenceSha256:pgCpu1Hash(projectedBytes),trust:projectionTrust,readBytes:read});
 const completed=now();check(completed<cutoff&&e.nativeHistory.checkpoints.every(r=>r.nativeValidationCompletedParentMs<=completed),'VALIDATION_DEADLINE');
 return {...result,format:'pgcpu1-deferred-runtime-consistency-v3',sourceEvidenceSha256:evidenceSha256,projectionSha256:pgCpu1Hash(projectedBytes),reconciliationCompletedParentMs:completed,originalObservationsPreserved:true,observations:rows,nativeControlObservations:controlObservations,bytesRead,physicalOriginVerified:false,physicalQualified:false,executionAuthorized:false,fittingAuthorized:false};
}

/** Saved raw/native-to-normalized lineage. Exact aliases are reviewed input, not OS proof. */
export function validatePgCpu1LiveNativeCapture(e,trust){
 const n=e.nativeCapture,p=n?.proof,cutoff=trust.cleanupCutoffParentMs;
 check(n?.complete===true&&n.exit?.code===0&&n.exit.signal===null&&Number.isFinite(n.exit.observedParentMs)&&n.exit.observedParentMs<cutoff&&Number.isFinite(n.exit.streamsClosedParentMs)&&n.exit.streamsClosedParentMs<cutoff&&n.snapshot?.faults?.length===0&&n.snapshot.pendingSources?.length===0,'CAPTURE_CLOSE');
 check(p?.sessionId===trust.nativeSessionId&&p.sourceComplete===true&&p.sourceFaults?.length===0&&['controllerStopped','consumerEof','consumerClosed'].every(k=>p[k]===true)&&['eventsLost','logBuffersLost','realtimeBuffersLost','bufferEventsLost','consumerStatus'].every(k=>p[k]===0)&&['pendingStartup','pendingStop','pendingConsumer'].every(k=>p[k]===false),'CAPTURE_SOURCE');
 check(JSON.stringify(e.nativePathAliases)===JSON.stringify(trust.nativePathAliases)&&JSON.stringify(n.clockMapping)===JSON.stringify(e.nativeHistory.clockMapping)&&Array.isArray(n.records)&&n.records.length<=8192&&n.records.length===p.eventCount&&n.records.length===e.nativeHistory.frames.length,'CAPTURE_LINEAGE');
 const aliases=new Map(),pins=new Map(trust.modules.map(x=>[pathKey(x.path),x]));for(const a of e.nativePathAliases){check(typeof a.nativePath==='string'&&typeof a.path==='string'&&!aliases.has(pathKey(a.nativePath))&&pins.get(pathKey(a.path))?.kind==='native','CAPTURE_ALIAS');aliases.set(pathKey(a.nativePath),a.path);}
 const mapPath=value=>{check(typeof value==='string','CAPTURE_PATH');const pin=pins.get(pathKey(value));const result=pin?.kind==='native'?pin.path:aliases.get(pathKey(value));check(result&&pins.get(pathKey(result))?.kind==='native','CAPTURE_PATH');return result;};
 for(let i=0;i<n.records.length;i++){const raw=n.records[i],frame=JSON.parse(Buffer.from(e.nativeHistory.frames[i],'base64'));check(raw.sequence===i+1&&['sequence','kind','pid','creationToken','osThreadId','qpc'].every(k=>raw[k]===frame[k]),'CAPTURE_RECORD');if(['module','unload'].includes(raw.kind))check(mapPath(raw.path)===frame.path,'CAPTURE_MAP');else check(frame.path===undefined,'CAPTURE_NONMODULE');}
 const mapping=n.clockMapping;const time=(q,upper=false)=>{check(typeof q==='string'&&/^\d{1,20}$/.test(q),'BASELINE_QPC');const delta=BigInt(q)-BigInt(mapping.qpcOrigin);check(delta<=BigInt(Number.MAX_SAFE_INTEGER)&&delta>=BigInt(Number.MIN_SAFE_INTEGER),'BASELINE_RANGE');return mapping.parentOriginMs+Number(delta)*1000/mapping.frequency+(upper?mapping.uncertaintyMs:0);};
 check(Array.isArray(e.nativeBaselines)&&e.nativeBaselines.length===e.nativeHistory.images.length,'BASELINE_INVENTORY');
 for(const {image,readiness} of e.nativeHistory.images){const rows=e.nativeBaselines.filter(b=>b.imageId===image.imageId);check(rows.length===1,'BASELINE_ONCE');const b=rows[0].response;check(b.pid===image.pid&&b.creationToken===image.creationToken&&Array.isArray(b.paths)&&b.paths.length<=2048&&JSON.stringify(b.paths.map(mapPath))===JSON.stringify(readiness.baselinePaths)&&time(b.beforeQpc)<=time(b.throughQpc,true)&&time(b.throughQpc,true)===readiness.baselineThroughParentMs,'BASELINE_LINEAGE');}
 const m=n.clockMapping,d=BigInt(p.completedQpc)-BigInt(m.qpcOrigin);check(d<=BigInt(Number.MAX_SAFE_INTEGER)&&d>=BigInt(Number.MIN_SAFE_INTEGER),'CAPTURE_QPC');const completed=m.parentOriginMs+Number(d)*1000/m.frequency+m.uncertaintyMs;check(completed===e.nativeHistory.seal.completedParentMs&&completed<cutoff,'CAPTURE_SEAL_TIME');
 const auxiliaries=trust.nativeAuxiliaryImages;check(Array.isArray(auxiliaries)&&Array.isArray(e.auxiliaryObservations)&&e.auxiliaryObservations.length===2*auxiliaries.length,'AUX_ROWS');
 for(const i of auxiliaries)for(const stage of (i.role==='native-observer'?['before-exposure','after-drain']:['image-start','image-end'])){const rows=e.auxiliaryObservations.filter(r=>r.imageId===i.imageId&&r.stage===stage);check(rows.length===1,'AUX_ROW');const r=rows[0],checkpoint=e.nativeHistory.checkpoints.find(c=>c.imageId===i.imageId&&c.stage===stage);check(identity(r,i)&&r.ready===true&&r.complete===false&&r.nativePending===true&&r.issues?.length===0&&r.modules?.length===0&&r.coverage?.native===false&&r.coverage.javascript===true&&r.coverage.packageResolution===true&&checkpoint?.boundaryParentMs===r.requestParentMs&&checkpoint.originalDeadlineParentMs===r.originalDeadlineParentMs&&r.requestParentMs<=r.observedParentMs&&r.observedParentMs<=r.validationCompletedParentMs&&r.validationCompletedParentMs<r.originalDeadlineParentMs&&r.originalDeadlineParentMs-r.requestParentMs<=5000,'AUX_TIMELY');if(stage==='before-exposure')check(r.validationCompletedParentMs<=trust.exposureStartParentMs,'AUX_BEFORE_EXPOSURE');if(stage==='after-drain')check(r.requestParentMs>=trust.exposureEndParentMs,'AUX_AFTER_DRAIN');}
 return {savedCaptureConsistent:true,physicalOriginVerified:false};
}
