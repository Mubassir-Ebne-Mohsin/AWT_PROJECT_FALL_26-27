/** Deferred native-history reconciliation. Pure byte replay; never starts ETW.
 * Completeness is saved-data consistency, not a claim of physical provenance. */
import {createHash} from 'node:crypto';
const check=(v,c)=>{if(!v)throw Error('PGCPU1_DEFERRED_'+c);};
const finite=x=>Number.isFinite(x)&&x>=0&&x<=1e9;
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const safe=p=>typeof p==='string'&&p.length<=2048&&/^(?:[a-z]:[\\/]|\/)/i.test(p)&&!/[\0\r\n]/.test(p)&&!/(^|[\\/])(?:\.env(?:[.\\/]|$)|\.\.(?:[\\/]|$))/i.test(p);
const processKey=i=>`${i.pid}:${i.creationToken}`;
const roles=['parent','sql-worker','resource-worker','postgres','broker','power-helper','emergency-control','native-control','native-observer'];
const ephemeral=i=>['power-helper','emergency-control','native-control'].includes(i.role);
export class PgCpu1DeferredNativeJournal {
 #context;#sourceId;#sessionId;#now;#mapping;#state='collecting';#images=new Map();#checkpoints=[];#events=[];#frames=[];#failures=[];#bytes=0;#sequence=0;#digest=createHash('sha256');#cutoff=null;#seal=null;#discarded=0;#lastTime=-Infinity;
 constructor({context,sourceId,sessionId,now,clockMapping}){
  check(context&&['runId','cellId','generation','scopeToken'].every(k=>typeof context[k]==='string'&&context[k].length>0&&context[k].length<=128)&&sha(sourceId)&&typeof sessionId==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(sessionId)&&typeof now==='function','CONFIG');
  check(clockMapping&&/^\d{1,20}$/.test(clockMapping.qpcOrigin)&&finite(clockMapping.parentOriginMs)&&Number.isSafeInteger(clockMapping.frequency)&&clockMapping.frequency>0&&clockMapping.frequency<=1e10&&finite(clockMapping.uncertaintyMs)&&BigInt(clockMapping.qpcOrigin)<=9223372036854775807n,'CLOCK_MAP');
  this.#context=Object.fromEntries(['runId','cellId','generation','scopeToken'].map(k=>[k,context[k]]));this.#sourceId=sourceId;this.#sessionId=sessionId;this.#now=now;this.#mapping=structuredClone(clockMapping);
 }
 #at(){const t=this.#now();check(finite(t)&&t>=this.#lastTime,'CLOCK_ORDER');this.#lastTime=t;return t;}
 #fail(code){if(this.#failures.length<1024)this.#failures.push(code);else this.#discarded++;}
 #time(qpc){check(typeof qpc==='string'&&/^\d{1,20}$/.test(qpc)&&BigInt(qpc)<=9223372036854775807n,'QPC');const delta=BigInt(qpc)-BigInt(this.#mapping.qpcOrigin);check(delta<=BigInt(Number.MAX_SAFE_INTEGER)&&delta>=BigInt(Number.MIN_SAFE_INTEGER),'QPC_RANGE');const center=this.#mapping.parentOriginMs+Number(delta)*1000/this.#mapping.frequency;check(finite(center),'MAPPED_TIME');return {low:center-this.#mapping.uncertaintyMs,high:center+this.#mapping.uncertaintyMs,center};}
 registerImage(image,readiness){
  check(this.#state==='collecting'&&this.#images.size<1024&&image&&roles.includes(image.role)&&typeof image.imageId==='string'&&/^[a-z0-9-]{1,128}$/.test(image.imageId)&&!this.#images.has(image.imageId)&&image.scopeToken===this.#context.scopeToken&&Number.isSafeInteger(image.pid)&&image.pid>0&&Number.isSafeInteger(image.threadId)&&image.threadId>=0&&typeof image.creationToken==='string'&&/^\d{1,20}$/.test(image.creationToken)&&typeof image.nonce==='string'&&image.nonce.length>0,'IMAGE');
  check(readiness?.sourceId===this.#sourceId&&readiness.sessionId===this.#sessionId&&readiness.acquisitionArmed===true&&finite(readiness.armedParentMs)&&readiness.armedParentMs<=this.#at()&&readiness.baselineComplete===true&&finite(readiness.baselineThroughParentMs)&&readiness.baselineThroughParentMs>=readiness.armedParentMs&&readiness.baselineThroughParentMs<=this.#at()&&Array.isArray(readiness.baselinePaths)&&readiness.baselinePaths.length<=2048&&readiness.baselinePaths.every(safe),'READINESS');
  check(['parent','native-observer'].includes(image.role)?readiness.armedBeforePhase===true:readiness.armedBeforeCreate===true,'ARM_ORDER');
  check(readiness.preexistingProcess!==true||['parent','sql-worker','resource-worker','native-observer'].includes(image.role),'PREEXISTING_ROLE');
  const aliases=[...this.#images.values()].filter(x=>x.image.pid===image.pid);
  for(const x of aliases)check(x.image.creationToken===image.creationToken&&['parent','sql-worker','resource-worker'].includes(x.image.role)&&['parent','sql-worker','resource-worker'].includes(image.role)&&x.image.threadId!==image.threadId,'SHARED_PROCESS');
  const charge=Buffer.byteLength(JSON.stringify({image,readiness}));check(this.#bytes+charge<=8388608,'BYTE_CAP');this.#bytes+=charge;
  this.#images.set(image.imageId,{image:structuredClone(image),readiness:structuredClone(readiness),registeredParentMs:this.#at()});
 }
 checkpoint(imageId,stage,{boundaryParentMs,deadlineParentMs}){
  const entry=this.#images.get(imageId),now=this.#at();check(this.#state==='collecting'&&entry&&finite(boundaryParentMs)&&boundaryParentMs<=now&&finite(deadlineParentMs)&&now<deadlineParentMs&&boundaryParentMs<deadlineParentMs,'CHECKPOINT');
  const stages=ephemeral(entry.image)?['image-start','image-end']:['before-exposure','after-drain'];
  check(stages.includes(stage)&&!this.#checkpoints.some(x=>x.imageId===imageId&&x.stage===stage)&&entry.readiness.baselineThroughParentMs<=boundaryParentMs,'CHECKPOINT_READY');
  const prior=this.#checkpoints.filter(x=>x.imageId===imageId);check(stage===stages[0]?prior.length===0:prior.length===1&&prior[0].stage===stages[0]&&boundaryParentMs>=prior[0].boundaryParentMs,'CHECKPOINT_ORDER');
  const checkpoint={imageId,stage,boundaryParentMs,readinessObservedParentMs:now,originalDeadlineParentMs:deadlineParentMs,nativeValidationCompletedParentMs:null,complete:false,nativePending:true,ready:true};this.#checkpoints.push(checkpoint);return structuredClone(checkpoint);
 }
 ingest(bytes){
  try {
   check(['collecting','draining'].includes(this.#state),'EVENT_AFTER_SEAL');check(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=16384&&this.#events.length<8192&&this.#bytes+bytes.length<=8388608,'EVENT_CAP');
   const event=JSON.parse(bytes);check(event&&['runId','cellId','generation','scopeToken'].every(k=>event[k]===this.#context[k])&&event.sourceId===this.#sourceId&&event.sessionId===this.#sessionId,'EVENT_SCOPE');
   const allowed=['runId','cellId','generation','scopeToken','sourceId','sessionId','sequence','kind','pid','creationToken','osThreadId','qpc','path'];check(Object.keys(event).every(k=>allowed.includes(k)),'EVENT_SCHEMA');
   check(Number.isSafeInteger(event.sequence)&&event.sequence===this.#sequence+1&&['start','module','unload','exit'].includes(event.kind)&&Number.isSafeInteger(event.pid)&&event.pid>0&&Number.isSafeInteger(event.osThreadId)&&event.osThreadId>=0&&typeof event.creationToken==='string'&&/^\d{1,20}$/.test(event.creationToken),'EVENT_IDENTITY');
   check(['module','unload'].includes(event.kind)?safe(event.path):event.path===undefined,'EVENT_PATH');
   const mapped=this.#time(event.qpc);check(mapped.high<=this.#at(),'FUTURE_EVENT');
   this.#bytes+=bytes.length;this.#sequence=event.sequence;this.#digest.update(bytes);this.#digest.update('\n');this.#events.push({event:structuredClone(event),mapped});this.#frames.push(bytes.toString('base64'));return true;
  }catch(e){this.#fail(e.message);return false;}
 }
 beginSeal({cleanupCutoffParentMs}){
  check(this.#state==='collecting'&&finite(cleanupCutoffParentMs)&&this.#at()<cleanupCutoffParentMs,'CUTOFF');this.#cutoff=cleanupCutoffParentMs;this.#state='draining';return {nativePending:true,complete:false,cleanupCutoffParentMs};
 }
 finishSeal(proof){
  check(this.#state==='draining','SEAL_ONCE');this.#state='sealed';const now=this.#at();
  try {
   check(now<this.#cutoff,'SEAL_DEADLINE');check(proof&&proof.sourceId===this.#sourceId&&proof.sessionId===this.#sessionId&&['runId','cellId','generation','scopeToken'].every(k=>proof[k]===this.#context[k])&&proof.controllerStopped===true&&proof.consumerEof===true&&proof.consumerClosed===true&&proof.consumerStatus===0,'SEAL_LIFECYCLE');
   check(proof.sourceComplete===true&&Array.isArray(proof.sourceFaults)&&proof.sourceFaults.length===0,'SEAL_SOURCE_FAULTS');
   check(proof.eventsLost===0&&proof.logBuffersLost===0&&proof.realtimeBuffersLost===0&&proof.bufferEventsLost===0,'SEAL_LOSS');
   check(proof.finalSequence===this.#sequence&&sha(proof.transcriptSha256)&&proof.transcriptSha256===this.#digest.copy().digest('hex'),'SEAL_TRANSCRIPT');
   check(finite(proof.completedParentMs)&&proof.completedParentMs<=now&&proof.completedParentMs<this.#cutoff&&this.#checkpoints.every(x=>proof.completedParentMs>=x.readinessObservedParentMs),'SEAL_TIME');
   this.#seal=structuredClone(proof);
   for(const row of this.#events)check([...this.#images.values()].some(x=>processKey(x.image)===processKey(row.event)),'UNBOUND_PROCESS');
   const groups=new Map();for(const row of this.#events){const k=processKey(row.event);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(row);}
   for(const [k,rows] of groups){rows.sort((a,b)=>a.mapped.center-b.mapped.center||a.event.sequence-b.event.sequence);const aliases=[...this.#images.values()].filter(x=>processKey(x.image)===k);let born=aliases.every(x=>x.readiness.preexistingProcess===true),exited=false,last=-Infinity;
    for(const row of rows){check(row.mapped.center>=last,'EVENT_ORDER');last=row.mapped.center;if(row.event.kind==='start'){check(!born&&!exited,'DUPLICATE_BIRTH');born=true;}else{check(born&&!exited,'LIFETIME_ORDER');if(row.event.kind==='exit')exited=true;}}
   }
   for(const entry of this.#images.values())check(this.#checkpoints.filter(x=>x.imageId===entry.image.imageId).length===2,'MISSING_CHECKPOINT');
   for(const checkpoint of this.#checkpoints){const entry=this.#images.get(checkpoint.imageId),rows=groups.get(processKey(entry.image))??[],paths=new Map(entry.readiness.baselinePaths.map(p=>[p.replaceAll('\\','/').toLowerCase(),p]));
    check(entry.readiness.preexistingProcess===true||rows.some(x=>x.event.kind==='start'&&x.mapped.high<=checkpoint.boundaryParentMs&&entry.readiness.armedParentMs<=x.mapped.low&&x.mapped.high<=entry.readiness.baselineThroughParentMs),'MISSING_BIRTH');
    for(const row of rows){check(!(row.mapped.low<=checkpoint.boundaryParentMs&&row.mapped.high>checkpoint.boundaryParentMs),'BOUNDARY_UNCERTAINTY');if(row.event.kind==='module'&&row.mapped.high<=checkpoint.boundaryParentMs)paths.set(row.event.path.replaceAll('\\','/').toLowerCase(),row.event.path);}
    if(ephemeral(entry.image)&&checkpoint.stage==='image-end')check(rows.some(x=>x.event.kind==='exit'&&x.mapped.high<=checkpoint.boundaryParentMs),'MISSING_EXIT');
    check(paths.size>0&&paths.size<=2048,'PATH_CAP');checkpoint.paths=[...paths.values()];checkpoint.nativeValidationCompletedParentMs=this.#at();check(checkpoint.nativeValidationCompletedParentMs<this.#cutoff,'VALIDATION_DEADLINE');checkpoint.nativePending=false;checkpoint.complete=this.#failures.length===0;
   }
  } catch(e){this.#fail(e.message);}
  return this.snapshot();
 }
 resolve(imageId,stage){check(this.#state==='sealed'&&this.#seal&&this.#failures.length===0&&this.#discarded===0&&this.#at()<this.#cutoff,'NOT_COMPLETE');const row=this.#checkpoints.find(x=>x.imageId===imageId&&x.stage===stage);check(row?.complete===true&&row.nativePending===false,'UNRESOLVED');return {identity:structuredClone(this.#images.get(imageId).image),...structuredClone(row),observable:true,sourceId:this.#sourceId,transcriptSha256:this.#seal.transcriptSha256,physicalOriginVerified:false};}
 snapshot(){const valid=this.#state==='sealed'&&!!this.#seal&&this.#failures.length===0&&this.#discarded===0&&this.#checkpoints.length>0&&this.#checkpoints.every(x=>x.complete&&!x.nativePending);return {format:'pgcpu1-deferred-native-journal-v3',context:structuredClone(this.#context),sourceId:this.#sourceId,sessionId:this.#sessionId,clockMapping:structuredClone(this.#mapping),images:structuredClone([...this.#images.values()]),frames:[...this.#frames],state:this.#state,complete:valid,cleanupCutoffParentMs:this.#cutoff,checkpoints:structuredClone(this.#checkpoints),events:structuredClone(this.#events),failures:[...this.#failures],discardedFaults:this.#discarded,bytes:this.#bytes,seal:structuredClone(this.#seal),physicalOriginVerified:false};}
}
