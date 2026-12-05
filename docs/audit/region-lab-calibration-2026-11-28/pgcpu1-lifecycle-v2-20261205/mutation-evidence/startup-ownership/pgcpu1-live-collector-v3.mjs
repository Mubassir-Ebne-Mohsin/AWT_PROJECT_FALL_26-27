import {createHash} from 'node:crypto';
import {assertPgCpu1CellPermit} from './pgcpu1-execution-authority-v1.mjs';
import {assertPgCpu1ParentClock} from './pgcpu1-parent-clock-v1.mjs';
import {verifyPgCpu1ObservationGrant} from './pgcpu1-observation-authority-v1.mjs';
import {assertPgCpu1PrivateNativeTransport} from './pgcpu1-private-native-transport-v1.mjs';
import {createPgCpu1OwnedParentBootstrapV2} from './pgcpu1-owned-parent-bootstrap-v2.mjs';
import {createPgCpu1EarlyObservedLaunch} from './pgcpu1-early-observed-launch-v2.mjs';
import {readPgCpu1PinnedRuntimeFile} from './pgcpu1-runtime-capture-v1.mjs';
import {PgCpu1DeferredNativeJournal} from './pgcpu1-deferred-native-journal-v3.mjs';
import {reconcilePgCpu1DeferredRuntime,PGCPU1_NATIVE_COMPLETION_METHOD} from './pgcpu1-deferred-runtime-v3.mjs';
const check=(v,c)=>{if(!v)throw Error('PGCPU1_LIVE_V3_'+c);};
const hash=b=>createHash('sha256').update(b).digest('hex');
const key=p=>p.replaceAll('\\','/').toLowerCase();
const safe=p=>typeof p==='string'&&p.length<=2048&&/^[a-z]:[\\/]/i.test(p)&&!/[\0\r\n]/.test(p)&&!/(^|[\\/])(?:\.env(?:[.\\/]|$)|\.\.(?:[\\/]|$))/i.test(p);
const same=(a,b)=>['imageId','role','pid','threadId','nonce','creationToken','scopeToken'].every(k=>a?.[k]===b?.[k]);
const nodeRoles=['parent','sql-worker','resource-worker'];
const auxiliary=r=>['native-control','native-observer'].includes(r);
const ephemeral=r=>['power-helper','emergency-control','native-control'].includes(r);
/** Versioned live collector. No auto-start, receipt activation or default factory switch.
 * JS/package results are timely; native history remains pending until stopped replay.
 * Device aliases are exact reviewed input, never an inferred NT-to-drive mapping. */
export class PgCpu1LiveCollectorV3 {
 #cleanupPhase=false;#permit;#grant;#state;#clock;#transport;#trust;#read;#pins=new Map();#aliases=new Map();#journal;#opened;#armed;#baselines=[];#images=new Map();#providers=new Map();#rows=[];#faults=[];#sources=[];#active=new Set();#bytes=0;#recordBytes=0;#closing=null;#cutoff=null;#native=null;#parent=null;#launch=null;#emergency=null;#finalized=false;
 constructor({executionPermit,observationGrant,nativeTransport,clock,trust,readPinned=readPgCpu1PinnedRuntimeFile}) {
  assertPgCpu1CellPermit(executionPermit,{action:'verify'});this.#state=verifyPgCpu1ObservationGrant(observationGrant,{parentOnly:true});assertPgCpu1PrivateNativeTransport(nativeTransport,observationGrant);assertPgCpu1ParentClock(clock,{...clock,native:!executionPermit.testOnly});
  check(this.#state.context.runId===executionPermit.context.runId&&this.#state.context.cellId===executionPermit.cellId&&this.#state.context.scopeToken===executionPermit.context.scopeToken&&this.#state.ownerPid===executionPermit.ownerPid,'AUTHORITY');
  check(this.#state.testOnly||readPinned===readPgCpu1PinnedRuntimeFile,'READER_OVERRIDE');
  check(trust?.approvedNativeCompletionMethod===PGCPU1_NATIVE_COMPLETION_METHOD&&['packageSha256','manifestSha256','observerSha256'].every(k=>/^[a-f0-9]{64}$/.test(trust[k]))&&['runId','cellId','generation','scopeToken'].every(k=>trust[k]===this.#state.context[k])&&Array.isArray(trust.modules)&&trust.modules.length>0&&trust.modules.length<=2048,'TRUST');
  this.#permit=executionPermit;this.#grant=observationGrant;this.#clock=clock;this.#transport=nativeTransport;this.#trust=structuredClone(trust);this.#read=readPinned;
  for(const p of this.#trust.modules){check(safe(p.path)&&/^[a-f0-9]{64}$/.test(p.sha256)&&Number.isSafeInteger(p.bytes)&&p.bytes>0&&p.bytes<=134217728&&['native','js','package'].includes(p.kind)&&Array.isArray(p.roles)&&p.roles.length>0&&!this.#pins.has(key(p.path)),'PIN');this.#pins.set(key(p.path),p);}
  check(Array.isArray(trust.nativePathAliases)&&trust.nativePathAliases.length<=4096,'ALIASES');
  for(const a of trust.nativePathAliases){check(typeof a.nativePath==='string'&&a.nativePath.length<=2048&&!/[\0\r\n]/.test(a.nativePath)&&/^(?:\\Device\\|[a-z]:[\\/])/i.test(a.nativePath)&&safe(a.path)&&this.#pins.get(key(a.path))?.kind==='native'&&!this.#aliases.has(key(a.nativePath)),'ALIAS');this.#aliases.set(key(a.nativePath),a.path);}
 }
 #fault(e){if(this.#faults.length<1024)this.#faults.push(String(e?.message??e));else if(this.#faults.at(-1)!=='FAULT_CAP')this.#faults.push('FAULT_CAP');}
 #at(){return this.#clock.now();}
 #mapped(qpc,{upper=false}={}){const m=this.#opened.clockMapping;check(typeof qpc==='string'&&/^\d{1,20}$/.test(qpc),'QPC');const d=BigInt(qpc)-BigInt(m.qpcOrigin);check(d<=BigInt(Number.MAX_SAFE_INTEGER)&&d>=BigInt(Number.MIN_SAFE_INTEGER),'QPC_RANGE');const value=m.parentOriginMs+Number(d)*1000/m.frequency+(upper?m.uncertaintyMs:0);check(Number.isFinite(value)&&value>=0&&value<=this.#at(),'QPC_TIME');return value;}
 #path(p){check(typeof p==='string','NATIVE_PATH');const pin=this.#pins.get(key(p));if(pin?.kind==='native'&&safe(p))return pin.path;const mapped=this.#aliases.get(key(p));check(mapped&&this.#pins.get(key(mapped))?.kind==='native','UNKNOWN_NATIVE_PATH');return mapped;}
 #readPin(pin){check(this.#bytes+pin.bytes<=1073741824,'READ_CAP');this.#bytes+=pin.bytes;const bytes=this.#read(pin);check(Buffer.isBuffer(bytes)&&bytes.length===pin.bytes&&hash(bytes)===pin.sha256,'PIN_BYTES');return bytes;}
 async open({deadlineParentMs}) {
  check(!this.#opened&&!this.#closing,'OPEN_ONCE');
  try{this.#opened=await this.#transport.open({deadlineParentMs});check(this.#opened.armed===true,'NOT_ARMED');this.#armed=this.#at();this.#journal=new PgCpu1DeferredNativeJournal({context:this.#state.context,sourceId:this.#state.host.sha256,sessionId:this.#grant.sessionId,now:()=>this.#at(),clockMapping:this.#opened.clockMapping});
   const h=this.#opened.hello,image={imageId:'native-observer',role:'native-observer',pid:h.pid,threadId:0,creationToken:h.birth,nonce:this.#grant.nonce+'-observer',scopeToken:this.#state.context.scopeToken};await this.registerImage(image,{deadlineParentMs});return {ready:true,nativePending:true,complete:false,physicalOriginVerified:false};
  }catch(e){this.#fault(e);throw e;}
 }
 async bootParent({deadlineParentMs,bootOptions={}}) {
  check(this.#journal&&!this.#parent&&!this.#closing,'PARENT_ONCE');const p=createPgCpu1OwnedParentBootstrapV2({grant:this.#grant,nativeTransport:this.#transport,clock:this.#clock,bootOptions});await p.start();this.#parent=p;
  await this.registerImage(p.identity,{deadlineParentMs});return {identity:structuredClone(p.identity),entry:p.entry,ready:true,nativePending:true,complete:false};
 }
 createLaunch(options) {
  check(this.#journal&&!this.#launch&&!this.#closing,'LAUNCH_ONCE');this.#launch=createPgCpu1EarlyObservedLaunch({...options,observationGrant:this.#grant,nativeTransport:this.#transport,executionPermit:this.#permit,now:this.#clock.now,setTimer:this.#clock.setTimer,clearTimer:this.#clock.clearTimer});return this.#launch;
 }
 async intent({key:intentKey,parentPid,nativeImagePath},{deadlineParentMs,cleanup=false}) {
  check(cleanup===this.#cleanupPhase&&(!cleanup||deadlineParentMs<=this.#cutoff),'CLEANUP_INTENT');
  check(this.#journal&&!this.#closing&&typeof intentKey==='string'&&intentKey.length>0&&intentKey.length<=128&&Number.isSafeInteger(parentPid)&&parentPid>0,'INTENT');this.#path(nativeImagePath);
  try{const result=await this.#transport.invoke('intent',{key:intentKey,parentPid:String(parentPid),nativeImagePath},{deadlineParentMs,cleanup});check(result.registered===true,'INTENT_ACK');return {registered:true,nativePending:true,complete:false};}catch(e){this.#fault(e);throw e;}
 }
 async registerImage(image,{deadlineParentMs,providers,cleanup=false}={}) {
  check(cleanup===this.#cleanupPhase&&(!cleanup||['native-control','emergency-control'].includes(image?.role)&&deadlineParentMs<=this.#cutoff),'CLEANUP_REGISTER');
  check(this.#journal&&!this.#closing&&image?.scopeToken===this.#state.context.scopeToken&&!this.#images.has(image.imageId),'REGISTER');check(!providers||this.#state.testOnly,'PROVIDER_OVERRIDE');
  const clone=structuredClone(image);try{const b=await this.#transport.invoke('baseline',{pid:String(clone.pid)},{deadlineParentMs,cleanup});check(b.pid===clone.pid&&b.creationToken===clone.creationToken&&Array.isArray(b.paths)&&b.paths.length<=2048,'BASELINE_IDENTITY');
   const through=this.#mapped(b.throughQpc,{upper:true}),before=this.#mapped(b.beforeQpc);check(before<=through,'BASELINE_TIME');
   const readiness={sourceId:this.#state.host.sha256,sessionId:this.#grant.sessionId,acquisitionArmed:true,armedParentMs:this.#armed,baselineComplete:true,baselineThroughParentMs:through,baselinePaths:b.paths.map(p=>this.#path(p)),armedBeforePhase:true,armedBeforeCreate:true,preexistingProcess:nodeRoles.includes(clone.role)||clone.role==='native-observer'};
   this.#baselines.push({imageId:clone.imageId,response:structuredClone(b)});this.#journal.registerImage(clone,readiness);this.#images.set(clone.imageId,clone);if(providers)this.#providers.set(clone.imageId,providers);return structuredClone(clone);
  }catch(e){this.#fault(e);throw e;}
 }
 #provider(image) {
  if(this.#providers.has(image.imageId))return this.#providers.get(image.imageId);
  if(image.role==='parent'){check(this.#parent&&same(this.#parent.identity,image),'PARENT_PROVIDER');const provider=channel=>async request=>{const r=await this.#parent.client.request('snapshot',{}, {deadlineParentMs:request.deadlineParentMs});check(r.complete===true&&r.entryObserved===true&&r.issues?.length===0&&same(r.identity,image),'PARENT_SNAPSHOT');return {identity:structuredClone(image),observable:true,complete:true,paths:channel==='javascript'?r.loadedPaths:r.packagePaths};};return {javascript:provider('javascript'),packageResolution:provider('packageResolution')};}
  check(this.#launch,'WORKER_PROVIDER');return this.#launch.nodeProvidersFor(image);
 }
 async #bounded(source,deadline) {
  let timer,done=false,rearms=0;return new Promise((resolve,reject)=>{const finish=(e,v)=>{if(done)return;done=true;try{this.#clock.clearTimer(timer);}catch(x){e=x;}e?reject(e):resolve(v);};const expire=()=>{const left=deadline-this.#at();if(left>0&&++rearms<=32){timer=this.#clock.setTimer(expire,left);return;}finish(Error('PGCPU1_LIVE_V3_DEADLINE'));};try{timer=this.#clock.setTimer(expire,deadline-this.#at());Promise.resolve(source).then(v=>finish(null,v),finish);}catch(e){finish(e);}});
 }
 async capture(imageId,stage,{deadlineParentMs}) {
  if(this.#cleanupPhase)check(deadlineParentMs<=this.#cutoff&&(['power-helper','emergency-control','native-control'].includes(this.#images.get(imageId)?.role)||stage==='after-drain'),'CLEANUP_CHECKPOINT');
  verifyPgCpu1ObservationGrant(this.#grant,{cleanup:this.#cleanupPhase});check(!this.#closing&&this.#journal&&this.#images.has(imageId),'CAPTURE');const image=this.#images.get(imageId),begin=this.#at(),id=imageId+':'+stage;
  check(Number.isFinite(deadlineParentMs)&&begin<deadlineParentMs&&deadlineParentMs-begin<=5000&&!this.#active.has(id)&&!this.#rows.some(r=>r.imageId===imageId&&r.stage===stage),'CHECKPOINT');
  const row={...structuredClone(image),stage,requestParentMs:begin,originalDeadlineParentMs:deadlineParentMs,observedParentMs:null,validationCompletedParentMs:null,ready:false,complete:false,nativePending:true,coverage:{native:false,javascript:false,packageResolution:false},modules:[],issues:[]};this.#active.add(id);
  try{this.#journal.checkpoint(imageId,stage,{boundaryParentMs:begin,deadlineParentMs});
   if(nodeRoles.includes(image.role)){const providers=this.#provider(image);const results=await this.#bounded(Promise.all(['javascript','packageResolution'].map(async channel=>{const state={imageId,stage,channel,state:'pending'};this.#sources.push(state);try{const result=await providers[channel]({image:structuredClone(image),identity:structuredClone(image),stage,deadlineParentMs});state.state='fulfilled';return {channel,result};}catch(e){state.state='rejected';throw e;}})),deadlineParentMs);row.observedParentMs=this.#at();
    for(const {channel,result} of results){check(same(result?.identity,image)&&result.observable===true&&result.complete===true&&Array.isArray(result.paths)&&result.paths.length<=2048,'LOADER_IDENTITY');for(const p of result.paths){check(safe(p),'LOADER_PATH');const pin=this.#pins.get(key(p));check(pin?.kind===(channel==='javascript'?'js':'package')&&pin.roles.includes(image.role),'LOADER_PIN');if(!row.modules.some(m=>key(m.path)===key(pin.path))){this.#readPin(pin);row.modules.push(structuredClone(pin));}}row.coverage[channel]=true;}
   }else{row.observedParentMs=this.#at();row.coverage.javascript=true;row.coverage.packageResolution=true;}
   for(const p of this.#trust.modules.filter(p=>p.kind!=='native'&&p.required===true&&p.roles.includes(image.role)))check(row.modules.some(m=>key(m.path)===key(p.path)),'MISSING_MODULE');
   row.validationCompletedParentMs=this.#at();check(row.validationCompletedParentMs<deadlineParentMs,'VALIDATION_DEADLINE');row.ready=true;
  }catch(e){row.issues.push(e.message);this.#fault(e);}finally{row.observedParentMs??=this.#at();row.validationCompletedParentMs??=this.#at();this.#active.delete(id);this.#recordBytes+=Buffer.byteLength(JSON.stringify(row));if(this.#recordBytes>16777216){row.ready=false;row.issues.push('RECORD_CAP');this.#fault('RECORD_CAP');}this.#rows.push(structuredClone(row));if(ephemeral(image.role)||image.role==='native-observer')image[['image-start','before-exposure'].includes(stage)?'startParentMs':'endParentMs']=begin;}
  return structuredClone(row);
 }
 async beforeExposure({deadlineParentMs}){return this.#persistent('before-exposure',deadlineParentMs);}
 async afterDrain({deadlineParentMs}){return this.#persistent('after-drain',deadlineParentMs);}
 async #persistent(stage,deadlineParentMs){check(['parent','sql-worker','resource-worker','postgres','broker','native-observer'].every(role=>[...this.#images.values()].filter(i=>i.role===role).length===1),'PERSISTENT_INVENTORY');const rows=[];for(const i of this.#images.values())if(!ephemeral(i.role)){const r=await this.capture(i.imageId,stage,{deadlineParentMs});rows.push(r);check(r.ready===true&&r.nativePending===true&&r.complete===false,'PERSISTENT_NOT_READY');}return {ready:true,nativePending:true,complete:false,observations:rows};}
 recordEmergency(proof){check(!this.#closing&&this.#emergency===null,'EMERGENCY_ONCE');this.#emergency=structuredClone(proof);}
 beginCleanup({deadlineParentMs}){check(Number.isFinite(deadlineParentMs)&&deadlineParentMs>this.#at()&&(this.#cutoff===null||this.#cutoff===deadlineParentMs),'CLEANUP_CUTOFF');this.#cleanupPhase=true;this.#cutoff=deadlineParentMs;return {cleanupCutoffParentMs:deadlineParentMs,executionFenced:true};}
 close({deadlineParentMs}) {
  if(this.#closing){check(this.#cutoff===deadlineParentMs,'CUTOFF_RESET');return this.#closing;}check(Number.isFinite(deadlineParentMs)&&(this.#cutoff===null||this.#cutoff===deadlineParentMs),'CUTOFF');this.#cutoff=deadlineParentMs;
  this.#closing=(async()=>{try{check(this.#active.size===0,'ACTIVE_CAPTURE');this.#journal?.beginSeal({cleanupCutoffParentMs:deadlineParentMs});}catch(e){this.#fault(e);}
   // Transport teardown is unconditional, including partial startup/checkpoint failure.
   try{this.#native=await this.#transport.close({deadlineParentMs});check(this.#native.complete===true,'NATIVE_INCOMPLETE');check(this.#journal,'NO_JOURNAL');const records=this.#native.records,digest=createHash('sha256');check(records.length<=8192,'RECORD_COUNT');
    for(let i=0;i<records.length;i++){const r=records[i];check(r.sequence===i+1&&['start','module','unload','exit'].includes(r.kind),'NATIVE_SEQUENCE');const e={...Object.fromEntries(['runId','cellId','generation','scopeToken'].map(k=>[k,this.#state.context[k]])),sourceId:this.#state.host.sha256,sessionId:this.#grant.sessionId,sequence:r.sequence,kind:r.kind,pid:r.pid,creationToken:r.creationToken,osThreadId:r.osThreadId,qpc:r.qpc,...(['module','unload'].includes(r.kind)?{path:this.#path(r.path)}:{})};const bytes=Buffer.from(JSON.stringify(e));digest.update(bytes).update('\n');check(this.#journal.ingest(bytes),'NATIVE_EVENT');}
    const p=this.#native.proof;this.#journal.finishSeal({...p,...this.#state.context,sourceId:this.#state.host.sha256,sessionId:this.#grant.sessionId,finalSequence:records.length,transcriptSha256:digest.digest('hex'),completedParentMs:this.#mapped(p.completedQpc,{upper:true})});check(this.#journal.snapshot().complete===true,'NATIVE_REPLAY');
   }catch(e){this.#fault(e);}finally{try{this.#parent?.close();}catch(e){this.#fault(e);}}
   return {complete:this.#faults.length===0&&this.#sources.every(s=>s.state==='fulfilled'),nativePending:this.#journal?.snapshot().complete!==true,cleanupCutoffParentMs:deadlineParentMs,physicalOriginVerified:false};})();return this.#closing;
 }
 snapshot(){return {format:'pgcpu1-live-collector-state-v3',images:structuredClone([...this.#images.values()]),timelyObservations:structuredClone(this.#rows),sources:structuredClone(this.#sources),faults:[...this.#faults],active:this.#active.size,bytesRead:this.#bytes,cleanupCutoffParentMs:this.#cutoff,nativeHistory:this.#journal?.snapshot()??null,nativeTransport:structuredClone(this.#native),nativeBaselines:structuredClone(this.#baselines),parentBootstrap:this.#parent?.snapshot()??null,physicalOriginVerified:false};}
 finalize({exposureStartParentMs,exposureEndParentMs,cleanupCutoffParentMs}) {
  check(!this.#finalized&&this.#closing&&this.#native&&this.#cutoff===cleanupCutoffParentMs,'FINALIZE');this.#finalized=true;const state=this.snapshot(),evidence={format:'pgcpu1-runtime-observations-v3',...Object.fromEntries(['packageSha256','manifestSha256','observerSha256','runId','cellId','generation','scopeToken'].map(k=>[k,this.#trust[k]])),approvedNativeCompletionMethod:PGCPU1_NATIVE_COMPLETION_METHOD,timelyObservations:state.timelyObservations.filter(r=>!auxiliary(r.role)),nativeHistory:state.nativeHistory,nativeCapture:state.nativeTransport,nativeBaselines:state.nativeBaselines,nativePathAliases:structuredClone(this.#trust.nativePathAliases),auxiliaryObservations:state.timelyObservations.filter(r=>auxiliary(r.role)),emergencyControl:this.#emergency};
  const evidenceBytes=Buffer.from(JSON.stringify(evidence)+'\n'),evidenceSha256=hash(evidenceBytes);let consistency=null,error=null;try{check(this.#faults.length===0&&this.#active.size===0&&this.#sources.every(s=>s.state==='fulfilled')&&evidenceBytes.length<=16777216,'INCOMPLETE');const principal=state.images.filter(i=>!auxiliary(i.role)),aux=state.images.filter(i=>auxiliary(i.role));consistency=reconcilePgCpu1DeferredRuntime({evidenceBytes,evidenceSha256,trust:{...this.#trust,nativeSourceId:this.#state.host.sha256,nativeSessionId:this.#grant.sessionId,images:principal,nativeAuxiliaryImages:aux,exposureStartParentMs,exposureEndParentMs,cleanupCutoffParentMs},readBytes:p=>this.#readPin(this.#pins.get(key(p))),now:()=>this.#at()});}catch(e){error=e.message;}
  return {format:'pgcpu1-live-collector-result-v3',complete:error===null,savedEvidenceConsistent:consistency?.savedEvidenceConsistent===true,evidenceBytes,evidenceSha256,state:this.snapshot(),consistency,error,physicalOriginVerified:false,physicalQualified:false,executionAuthorized:false,fittingAuthorized:false};
 }
}
