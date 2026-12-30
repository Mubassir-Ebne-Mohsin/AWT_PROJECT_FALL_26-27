/** LP1 engineering-only byte-first observer. Frozen clients and native sources remain unchanged. */
import { Win32JobBrokerClientV4 } from './timing-r2-win32-broker-client-v4.mjs';
import { inspectRawVerifyReplyR2, inspectRawTerminateReplyR2 } from './timing-r2-diag-part-a-observer.mjs';
export const LP1_LIMITS = Object.freeze({rawBytes:1048576,metadataRecords:4096,serializedBytes:4194304});
const decoder=new TextDecoder('utf-8',{fatal:true});
const own=(x,k)=>Object.prototype.hasOwnProperty.call(x,k);
const SMALL_FAILURE=Object.freeze({rawEvidenceRetained:true,reason:'LP1_SERIALIZED_LIMIT',classification:Object.freeze({classification:'INVALID_OR_INCOMPLETE_DIAGNOSTIC',stageBPassed:false,performanceAcceptanceEvidence:false})});
export const LP1_MIN_SERIALIZED_BYTES=Buffer.byteLength(JSON.stringify(SMALL_FAILURE));
function verifySemanticsLP1(m,job){
  if(m.reason==='JOB_QUERY_FAILED')return m.ok===true&&m.exited===false&&m.verified===false&&m.descendantsChecked===false&&m.rootExited===false&&!own(m,'assignedCount')&&m.remainingPids.length===1&&m.remainingPids[0]===job.pid;
  if(m.reason===null)return m.ok===true&&m.exited===true&&m.verified===true&&m.descendantsChecked===true&&m.rootExited===true&&m.assignedCount===0&&m.remainingPids.length===0;
  if(m.reason==='OWNED_TREE_REMAINS')return m.ok===true&&m.exited===false&&m.verified===true&&m.descendantsChecked===true&&Number.isSafeInteger(m.assignedCount)&&m.remainingPids.length>0&&(!m.rootExited||m.assignedCount>0||m.remainingPids.length>0);
  return m.exited===false&&m.verified===false&&m.descendantsChecked===false&&m.rootExited===false;
}
export class LowPerturbationBrokerClientR2 extends Win32JobBrokerClientV4 {
  constructor(options={}) {
    if(options.syntheticTransport!==true)throw new Error('LP1_ENGINEERING_ONLY_NATIVE_NOT_REGISTERED');
    super(options);
    this.lpLimits={...LP1_LIMITS,...options.observationLimits};
    for(const[k,v]of Object.entries(this.lpLimits))if(!Number.isSafeInteger(v)||v<=0||!Object.hasOwn(LP1_LIMITS,k)||v>LP1_LIMITS[k])throw new Error('LP1_INVALID_LIMIT:'+k);
    if(this.lpLimits.serializedBytes<LP1_MIN_SERIALIZED_BYTES)throw new Error('LP1_INVALID_SERIALIZED_LIMIT');
    this.lpNormalizedProofs=[];
    this.lpEntries=[];this.lpFrames=[];this.lpSamples=[];this.lpCursor=0;this.lpBytes=0;this.lpMetadata=0;this.lpFault=null;this.lpStop=null;this.lpInterpretations=0;
    this.lpPending={in:Buffer.alloc(0),out:Buffer.alloc(0)};this.lpPendingAt={in:null,out:null};
    this.lpRequests=new Map();this.lpJobs=new Map();this.lpExited=new Set();this.lpProofs=[];this.lpSession=null;
  }
  fault(reason){this.lpFault??={reason,atMs:this.now()};this.lpStop??=reason;}
  reserveMetadata(){if(this.lpMetadata>=this.lpLimits.metadataRecords){this.fault('LP1_METADATA_LIMIT');return false;}this.lpMetadata++;return true;}
  capture(direction,chunk,encoding='utf8') {
    if(this.lpFault)return;
    try{
      const length=Buffer.isBuffer(chunk)||ArrayBuffer.isView(chunk)?chunk.byteLength:typeof chunk==='string'?Buffer.byteLength(chunk,encoding):NaN;
      if(!Number.isSafeInteger(length)){this.fault('LP1_NON_WIRE_CHUNK');return;}
      if(this.lpBytes+length>this.lpLimits.rawBytes){this.fault('LP1_RAW_BYTE_LIMIT');return;}
      if(!this.reserveMetadata())return;
      const bytes=Buffer.isBuffer(chunk)?Buffer.from(chunk):ArrayBuffer.isView(chunk)?Buffer.from(new Uint8Array(chunk.buffer,chunk.byteOffset,chunk.byteLength)):Buffer.from(chunk,encoding);
      this.lpBytes+=bytes.length;this.lpEntries.push({sequence:this.lpEntries.length,direction,atMs:this.now(),bytes});
    }catch{this.fault('LP1_CAPTURE_ERROR');}
  }
  start(){
    const result=super.start();const owner=this,stream=this.child.stdin,write=stream.write;
    stream.write=function(...args){owner.capture('out',args[0],typeof args[1]==='string'?args[1]:'utf8');return Reflect.apply(write,this,args);};
    return result;
  }
  onStdoutData(chunk){this.capture('in',chunk);return super.onStdoutData(chunk);}
  verifyJob(jobId,options={}){
    const before=this.nextReqId,pending=super.verifyJob(jobId,options);
    const reqId=this.nextReqId===before+1?this.nextReqId:null;
    // Preserve the original promise and proof object. Only a bounded reference/scalars
    // are retained here; no decoding, cloning or hypothesis interpretation during cleanup.
    pending.then(proof=>{
      try{if(this.reserveMetadata())this.lpNormalizedProofs.push({reqId,jobId,proof,rejected:false});}catch{this.fault('LP1_NORMALIZED_REFERENCE_CAPTURE');}
    },()=>{
      try{if(this.reserveMetadata())this.lpNormalizedProofs.push({reqId,jobId,proof:null,rejected:true});}catch{this.fault('LP1_NORMALIZED_REFERENCE_CAPTURE');}
    });
    return pending;
  }
  normalizedProofFor(raw,job){
    const matches=this.lpNormalizedProofs.filter(x=>x.reqId===raw.reqId&&x.jobId===job.jobId);
    if(matches.length!==1||matches[0].rejected||!matches[0].proof)throw new Error('LP1_RAW_BASE_PROOF_DISAGREEMENT');
    const n=matches[0].proof;
    const complete=raw.ok===true&&raw.exited===true&&raw.verified===true&&raw.rootExited===true&&raw.descendantsChecked===true&&raw.assignedCount===0&&raw.remainingPids.length===0&&raw.reason===null&&raw.lateAfterCutoff!==true&&raw.inBudget!==false;
    const expected={ok:complete,exited:raw.exited===true&&raw.assignedCount===0&&raw.remainingPids.length===0,verified:complete,rootExited:raw.rootExited===true,descendantsChecked:raw.descendantsChecked===true,assignedCount:Number.isSafeInteger(raw.assignedCount)?raw.assignedCount:null,containerId:job.jobId,remainingPidsValid:true,rawRemainingPidsType:'array',reason:raw.reason??(complete?null:'VERIFY_CONTRACT_INCOMPLETE')};
    if(n.inBudget!==true||!Number.isFinite(n.verifiedAt)||Object.entries(expected).some(([k,v])=>n[k]!==v)||!Array.isArray(n.remainingPids)||n.remainingPids.length!==raw.remainingPids.length||n.remainingPids.some((pid,i)=>pid!==raw.remainingPids[i]))throw new Error('LP1_RAW_BASE_PROOF_DISAGREEMENT');
    // The frozen client/sampler never mutate this returned proof. Copy its relevant
    // fields only at this verified post-cleanup boundary for immutable saved evidence.
    return {...expected,inBudget:n.inBudget,verifiedAt:n.verifiedAt,remainingPids:[...n.remainingPids]};
  }

  launchContainedQuery(options){
    if(this.lpStop)return Promise.reject(new Error(this.lpStop));
    // A late frame can arrive after the completed-sample hook. This second safe boundary
    // is after prior owned cleanup and before the next launch RPC, never during cleanup.
    if(this.activeJobIds.size===0&&this.lpCursor<this.lpEntries.length)this.interpret();
    if(this.lpStop)return Promise.reject(new Error(this.lpStop));
    return super.launchContainedQuery(options);
  }
  interpret(){
    if(this.activeJobIds.size!==0)throw new Error('LP1_INTERPRET_BEFORE_OWNED_CLEANUP');
    this.lpInterpretations++;
    if(this.lpFault)return;
    try{
      for(;this.lpCursor<this.lpEntries.length;this.lpCursor++){
        const e=this.lpEntries[this.lpCursor],dir=e.direction;
        if(!this.lpPending[dir].length)this.lpPendingAt[dir]=e.atMs;
        this.lpPending[dir]=Buffer.concat([this.lpPending[dir],e.bytes]);
        let cut;
        while((cut=this.lpPending[dir].indexOf(10))>=0){
          const line=this.lpPending[dir].subarray(0,cut+1),start=this.lpPendingAt[dir];
          this.lpPending[dir]=Buffer.from(this.lpPending[dir].subarray(cut+1));this.lpPendingAt[dir]=this.lpPending[dir].length?e.atMs:null;
          if(!this.reserveMetadata())return;
          let text=decoder.decode(line.subarray(0,-1));if(text.endsWith('\r'))text=text.slice(0,-1);
          const raw=JSON.parse(text);if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('LP1_FRAME_SHAPE');
          const frame={direction:dir,firstChunkAtMs:start,lastChunkAtMs:e.atMs,chunkSequence:e.sequence,wireBytes:line.length,raw};
          this.lpFrames.push(frame);this.bind(frame);if(this.lpFault)return;
        }
      }
      if(this.lpPending.in.length||this.lpPending.out.length)this.fault('LP1_INCOMPLETE_FRAME_AT_BOUNDARY');
      if(this.protocolFault)this.fault('LP1_BASE_PROTOCOL_FAULT');
    }catch(e){this.fault(e.message?.startsWith('LP1_')?e.message:'LP1_FRAME_PARSE_ERROR');}
  }
  bind(frame){
    const m=frame.raw;
    if(frame.direction==='out'){
      if(!Number.isSafeInteger(m.reqId)||typeof m.type!=='string'||this.lpRequests.has(m.reqId))throw new Error('LP1_REQUEST_IDENTITY');
      if(!this.reserveMetadata())return;this.lpRequests.set(m.reqId,{request:m,reply:null});return;
    }
    if(m.type==='job-exited'){
      const job=this.lpJobs.get(m.jobId);
      if(!job||job.pid!==m.pid||job.scopeId!==m.scopeId||this.lpExited.has(m.jobId))throw new Error('LP1_EXIT_IDENTITY_OR_REPLAY');
      this.lpExited.add(m.jobId);return;
    }
    if(m.type==='emergency-cleanup-proof')return; // frozen V4 handler remains authority; no causal inference here
    const bound=this.lpRequests.get(m.reqId);
    if(!bound||bound.reply)throw new Error('LP1_REPLY_IDENTITY_OR_REPLAY');
    bound.reply=m;const request=bound.request;
    if(request.jobId&&m.jobId!==request.jobId)throw new Error('LP1_REPLY_JOB_IDENTITY');
    if(request.type==='resume'&&(m.ok===true||own(m,'pid'))){const job=this.lpJobs.get(request.jobId);if(!job||!Number.isSafeInteger(m.pid)||m.pid<=0||m.pid!==job.pid)throw new Error('LP1_RESUME_PID_IDENTITY');}
    if(request.type==='hello'&&m.ok===true){if(m.sessionId!==request.sessionId)throw new Error('LP1_SESSION_IDENTITY');this.lpSession=m.sessionId;}
    if(request.type==='launch'&&m.ok===true){
      if(typeof m.jobId!=='string'||this.lpJobs.has(m.jobId)||m.scopeId!==request.scopeId||!Number.isSafeInteger(m.pid)||m.pid<=0||m.identityToken!==`${this.lpSession}:${m.jobId}:${m.pid}`)throw new Error('LP1_LAUNCH_IDENTITY');
      if(!this.reserveMetadata())return;this.lpJobs.set(m.jobId,{jobId:m.jobId,scopeId:m.scopeId,pid:m.pid,identityToken:m.identityToken});
    }
    if(request.type==='terminate'){
      const inspection=inspectRawTerminateReplyR2(m,{expectedReqId:request.reqId,expectedJobId:request.jobId});
      if(!inspection.schemaValid||!inspection.identityValid)throw new Error('LP1_TERMINATE_SCHEMA_OR_IDENTITY');
    }
    if(request.type==='verify'){
      const job=this.lpJobs.get(request.jobId);if(!job)throw new Error('LP1_VERIFY_UNBOUND_JOB');
      const inspection=inspectRawVerifyReplyR2(m,{expectedReqId:request.reqId,expectedJobId:request.jobId});
      if(!inspection.schemaValid||!inspection.identityValid||!inspection.win32ErrorHonest)throw new Error('LP1_VERIFY_SCHEMA_OR_IDENTITY');
      const rootFallback=m.reason==='OWNED_TREE_REMAINS'&&m.ok===true&&m.exited===false&&m.verified===true&&m.descendantsChecked===true&&m.rootExited===false&&m.assignedCount===0&&m.remainingPids.length===1&&m.remainingPids[0]===job.pid;
      if(new Set(m.remainingPids).size!==m.remainingPids.length||(own(m,'assignedCount')&&m.assignedCount<m.remainingPids.length&&!rootFallback))throw new Error('LP1_VERIFY_LIST_INCONSISTENT');
      if(!verifySemanticsLP1(m,job))throw new Error('LP1_VERIFY_SEMANTICS');
      const normalizedProof=this.normalizedProofFor(m,job);
      const affirmative=m.ok===true&&m.exited===true&&m.verified===true&&m.rootExited===true&&m.descendantsChecked===true&&m.assignedCount===0&&m.remainingPids.length===0;
      if(!this.reserveMetadata())return;this.lpProofs.push({jobId:job.jobId,rootPid:job.pid,scopeId:job.scopeId,reqId:m.reqId,raw:m,normalizedProof,normalizedProofProvenance:'frozen-super-verifyJob-reference-copied-after-cleanup',affirmative,win32Error:inspection.win32Error,win32ErrorProvenance:inspection.win32ErrorProvenance});
    }
  }
  afterSampleObservation({rawSample,record}){
    if(rawSample.cleanupComplete!==true||this.activeJobIds.size!==0){this.fault('LP1_SAMPLE_CLEANUP_UNVERIFIED');return {stopReason:this.lpStop};}
    this.interpret();
    const launched=rawSample.queryLaunchRequestedAt!==null;
    if(launched){const job=[...this.lpJobs.values()].find(x=>x.scopeId===rawSample.scopeId);if(!job||job.pid!==rawSample.pid||!this.lpExited.has(job.jobId)||!this.lpProofs.some(x=>x.jobId===job.jobId))this.fault('LP1_SAMPLE_WIRE_IDENTITY_MISSING');}
    if(launched){
      const job=[...this.lpJobs.values()].find(x=>x.scopeId===rawSample.scopeId);
      if(job){
        const requests=[...this.lpRequests.values()].filter(x=>x.request.jobId===job.jobId);
        const proofs=this.lpProofs.filter(x=>x.jobId===job.jobId);
        if(requests.some(x=>x.reply===null)||!proofs.at(-1)?.affirmative)this.fault('LP1_MISSING_SAMPLE_REPLY_OR_FINAL_PROOF');
        if(rawSample.valid&&(proofs.length!==1||!proofs[0].affirmative||requests.some(x=>x.request.type==='terminate')))this.fault('LP1_RAW_BASE_PROOF_DISAGREEMENT');
        if(proofs[0]&&!proofs[0].affirmative){
          const termination=requests.find(x=>x.request.type==='terminate');
          if(proofs.length!==2||!termination||termination.request.reqId<=proofs[0].reqId||termination.request.reqId>=proofs[1].reqId)this.fault('LP1_ESCALATION_SEQUENCE_MISSING');
        }
      }
    }
    if(!this.reserveMetadata())return {stopReason:this.lpStop};
    this.lpSamples.push({index:record.sampleIndex,launched,scopeId:rawSample.scopeId??null,pid:rawSample.pid??null,valid:rawSample.valid,acPower:rawSample.acPower,reasons:[...rawSample.reasons],sampleCallEnd:rawSample.callEnd,observationCompleteAt:this.now(),powerObservation:launched?'baseline-sampler-parsed':'unobserved-no-query'});
    if(rawSample.acPower!==true)this.lpStop??=rawSample.acPower===false?'LP1_POWER_OFFLINE':'LP1_POWER_UNKNOWN_OR_UNOBSERVED';
    if(!rawSample.valid)this.lpStop??='LP1_BASE_SAMPLE_INVALID';
    return {stopReason:this.lpStop};
  }
  classify({cleanupProof,samples,abortedReason}){
    const flags={stageBPassed:false,performanceAcceptanceEvidence:false,provesSpontaneousDrain:false,claimsV7FailureVanished:false};
    const outcome=(classification,extra={})=>({...flags,classification,...extra});
    if(this.lpFault||cleanupProof?.cleanupComplete!==true||cleanupProof?.unresolvedContainers!==0)return outcome('INVALID_OR_INCOMPLETE_DIAGNOSTIC',{reason:this.lpFault?.reason??'LP1_SESSION_CLEANUP_UNVERIFIED'});
    if(samples.some(s=>s.acPower!==true||s.reasons.some(r=>['memory','cpu','power'].includes(r))))return outcome('HOST_OR_POWER_STOP_WITH_OBSERVATION_PROVENANCE');
    const firstByJob=new Map();for(const proof of this.lpProofs)if(!firstByJob.has(proof.jobId))firstByJob.set(proof.jobId,proof);
    const failed=[...firstByJob.values()].find(x=>!x.affirmative);
    if(failed){const m=failed.raw;if(m.reason==='JOB_QUERY_FAILED'&&m.ok===true&&m.exited===false&&m.rootExited===false&&!own(m,'assignedCount')&&m.remainingPids.length===1&&m.remainingPids[0]===failed.rootPid&&m.verified===false&&m.descendantsChecked===false)return outcome('H3_JOB_QUERY_FAILED_OBSERVED',{proof:failed});
      if(m.ok===true&&m.exited===false&&m.verified===true&&m.descendantsChecked===true&&m.reason==='OWNED_TREE_REMAINS'){
        if(m.rootExited===true&&m.assignedCount===1&&m.remainingPids.length===1&&m.remainingPids[0]===failed.rootPid)return outcome('H1_COMPATIBLE_ROOT_ONLY_SNAPSHOT',{proof:failed});
        if(m.assignedCount>1||m.remainingPids.some(pid=>pid!==failed.rootPid))return outcome('H2_NON_ROOT_PROCESS_OBSERVED',{proof:failed});
      }return outcome('OTHER_NON_AFFIRMATIVE_INITIAL_VERIFY',{proof:failed});}
    if(samples.length===30&&samples.every(s=>s.valid&&s.cleanupComplete&&s.acPower===true)&&firstByJob.size===30&&!abortedReason)return outcome('INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES');
    return outcome('INVALID_OR_INCOMPLETE_DIAGNOSTIC',{reason:'LP1_INCOMPLETE_OR_INVALID_BASE_SAMPLE'});
  }
  rawWire(){return this.lpEntries.map(e=>({sequence:e.sequence,direction:e.direction,atMs:e.atMs,bytesBase64:e.bytes.toString('base64')}));}
  finalizeObservation(phase){
    if(phase.cleanupProof?.cleanupComplete&&this.activeJobIds.size===0)this.interpret();else this.fault('LP1_SESSION_CLEANUP_UNVERIFIED');
    if([...this.lpRequests.values()].some(x=>x.reply===null))this.fault('LP1_UNOBSERVED_CONTROL_REPLY');
    const report={format:'stressforge-lp1-observation-v1',capturedBytes:this.lpBytes,fault:this.lpFault,stopReason:this.lpStop,interpretations:this.lpInterpretations,wire:this.rawWire(),frames:this.lpFrames,samples:this.lpSamples,proofs:this.lpProofs,classification:this.classify(phase)};
    if(Buffer.byteLength(JSON.stringify(report))>this.lpLimits.serializedBytes){this.fault('LP1_SERIALIZED_LIMIT');return SMALL_FAILURE;}
    return report;
  }
}
