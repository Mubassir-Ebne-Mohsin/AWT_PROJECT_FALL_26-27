import {assertPrivateProfileV8} from './windows-private-profile-v8.mjs';
import {percentile} from './analysis.mjs';
import {workloadCellsV17,workloadRulesV17,workloadLimitsV17,workloadPolicyV17} from './workload-contract-v17.mjs';
import {hashV17} from './workload-authority-v17.mjs';
import {parseStrictJson} from './managed-wire-frame-v8.mjs';
import {deriveClockMapping,summarizeMapping,NATIVE_CLOCK_DOMAIN,PARENT_CLOCK_DOMAIN} from './windows-clock-binding-v8.mjs';
import {isDeepStrictEqual as equal} from 'node:util';
const need=(v,c)=>{if(!v)throw Error(c);};
export function assertWorkloadResultBindingV17(r,profile){assertPrivateProfileV8(profile);need(equal(r?.context,{runId:profile.runId,nonce:profile.nonce})&&r.profileSha256===profile.profileSha256,'CASE_CANONICAL_PROFILE');}
export function replayWorkloadCaptureV17(r,profile,expectedMode){
  assertWorkloadResultBindingV17(r,profile);
  const e=r.processEvidence,t=e?.capture;need(r.format==='S9_M4_WORKLOAD_V17_CASE'&&r.scope===expectedMode&&e?.mode===expectedMode&&t?.format==='S9_M4_WORKLOAD_V17_TRANSCRIPT'&&t.mode===expectedMode&&t.overflow===false&&hashV17(JSON.stringify(t.events))===t.sha256,'WORKLOAD_CAPTURE');
  need(r.closureVerified===true&&r.terminalPersisted===true&&r.proof?.verified===true&&r.processJoin?.joined===true&&e.requestedKill===false&&e.faults.length===0&&e.subscriptions===0&&r.faults.length===0&&r.pendingRpc===0&&r.pendingTimers===0&&r.partialWorkloadBytes===0,'WORKLOAD_CLOSURE');
  let previous=r.startParentMs,spawn=null,exit=null,closed=false;const ends={stdout:false,stderr:false},chunks={stdin:[],stdout:[]};
  for(const [i,x]of t.events.entries()){
    need(x.seq===i&&Number.isFinite(x.parentMs)&&x.parentMs>=previous&&x.parentMs<=r.endParentMs,'TRANSCRIPT_TIME');previous=x.parentMs;
    if(x.kind==='spawn'){need(i===0&&spawn===null&&x.pid===e.identity?.pid,'TRANSCRIPT_SPAWN');spawn=x;continue;}need(spawn&&!closed,'TRANSCRIPT_STATE');
    if(x.kind==='stdin'||x.kind==='stdout'){need(x.kind!=='stdin'||!exit&&x.accepted===true,'TRANSCRIPT_WRITE');need(x.kind!=='stdout'||!ends.stdout,'DATA_AFTER_END');const b=Buffer.from(x.b64??'','base64');need(b.length&&b.toString('base64')===x.b64,'TRANSCRIPT_BASE64');chunks[x.kind].push(b);continue;}
    if(x.kind==='stdoutEnd'){need(!ends.stdout,'DUPLICATE_END');ends.stdout=true;}else if(x.kind==='stderrEnd'){need(!ends.stderr,'DUPLICATE_END');ends.stderr=true;}else if(x.kind==='exit'){need(!exit,'DUPLICATE_EXIT');exit=x;}else if(x.kind==='close'){need(exit&&ends.stdout&&ends.stderr,'CLOSE_BEFORE_JOIN');closed=true;}else need(false,'UNEXPECTED_CAPTURE_EVENT');
  }
  need(closed&&exit?.code===0&&exit.signal===null&&equal(e.exit,{code:0,signal:null})&&r.session?.bye&&r.session.releaseReplied&&r.session.pending===0&&r.session.faults.length===0&&r.session.subscriptions===0&&r.session.scope===expectedMode,'NATIVE_CLOSE');
  const decode=a=>{const b=Buffer.concat(a);need(b.length<=workloadLimitsV17.stdoutBytes&&b.at(-1)===10,'WIRE_BYTES_OR_EOF');const s=b.toString('utf8');need(Buffer.from(s).equals(b),'WIRE_UTF8');return s.trimEnd().split('\n').map(line=>{need(Buffer.byteLength(line)<=16384,'WIRE_FRAME_BYTES');return parseStrictJson(line);});};
  const input=decode(chunks.stdin),output=decode(chunks.stdout);const arrivalTimes=kind=>{const times=[];let partial=Buffer.alloc(0);for(const ev of t.events.filter(x=>x.kind===kind)){partial=Buffer.concat([partial,Buffer.from(ev.b64,'base64')]);let end;while((end=partial.indexOf(10))>=0){times.push(ev.parentMs);partial=partial.subarray(end+1);}}return times;};const frameTimes=arrivalTimes('stdout'),inputTimes=arrivalTimes('stdin');need(frameTimes.length===output.length,'FRAME_ARRIVAL_COUNT');let lastNative=-1;
  output.forEach((x,i)=>{need(x.v===8&&x.seq===i&&Number.isFinite(x.nativeMs)&&x.nativeMs>=lastNative,'NATIVE_SEQUENCE');lastNative=x.nativeMs;});input.forEach((x,i)=>need(x.v===8&&x.seq===i,'PARENT_SEQUENCE'));
  const ready=output[0];need(ready.kind==='ready'&&ready.ch==='shim'&&ready.pid===spawn.pid&&ready.creationFileTime===e.identity.creationFileTime&&ready.imageSha256===profile.shim.sha256&&ready.protocolVersion===8&&ready.clockDomain===NATIVE_CLOCK_DOMAIN,'NATIVE_READY');
  need(input[0].kind==='hello'&&input[0].runId===profile.runId&&input[0].nonce===profile.nonce&&input[0].profileSha256===profile.profileSha256&&input[1].kind==='bind'&&equal(input[1].bind,profile.bindFrame),'NATIVE_BIND');
  need(r.session.mapping.source===(expectedMode==='PHYSICAL_CAPTURE_NOT_QUALIFIED'?'MEASURED_PROBES':'INJECTED_TEST')&&r.session.clockSamples.length===5,'CLOCK_PROVENANCE');
  for(let i=0;i<5;i++){const p=r.session.clockSamples[i],replyIndex=output.findIndex(x=>x.ch==='shim'&&x.kind==='clock'&&x.probeId===i+1),reply=output[replyIndex];need(input[i+2].kind==='clock'&&input[i+2].probeId===i+1&&reply?.nativeMs===p.nativeMs&&p.probeId===i+1&&p.sendParentMs===inputTimes[i+2]&&p.recvParentMs===frameTimes[replyIndex]&&p.sendParentMs>=r.startParentMs&&p.recvParentMs<=r.endParentMs,'CLOCK_RAW_EXCHANGE');}
  const mapping=deriveClockMapping({samples:r.session.clockSamples,nativeDomain:NATIVE_CLOCK_DOMAIN,parentDomain:PARENT_CLOCK_DOMAIN,source:r.session.mapping.source});need(equal(summarizeMapping(mapping),r.session.mapping),'CLOCK_MAPPING');
  const requests=input.filter(x=>x.ch==='control'&&x.kind==='request').map(x=>x.request),replies=output.filter(x=>x.ch==='control'&&x.kind==='reply').map(x=>x.reply);need(requests.length===r.rpcLog.length&&replies.length===requests.length,'RPC_LOG_COUNT');let job=null,root=null;
  for(const [i,q]of requests.entries()){
    const reply=replies[i],log=r.rpcLog[i];const writeIndex=input.findIndex(x=>x.request===q),writeParentMs=inputTimes[writeIndex];mapping.fresh(writeParentMs);need(log.request.requestedMs<=writeParentMs&&q.requestedMs===mapping.nativeEarly(log.request.requestedMs,writeParentMs)&&q.deadlineMs===mapping.nativeEarly(log.request.deadlineMs,writeParentMs),'RPC_MAPPED_REQUEST');if(q.method==='arm')need(equal(log.request.payload.cutoffs,r.nativeCutoffs)&&equal(q.payload.cutoffs,mapping.translateCutoffs(writeParentMs,log.request.payload.cutoffs)),'ARM_MAPPED_CUTOFFS');const rawFrameIndex=output.findIndex(x=>x.reply===reply);mapping.fresh(frameTimes[rawFrameIndex]);const span=mapping.parentInterval(reply.observedMs);need(span.hi>=log.request.requestedMs&&span.lo<=frameTimes[rawFrameIndex],'RPC_MAPPED_REPLY');need(log.receivedParentMs===frameTimes[rawFrameIndex]&&log.reply.observedMs===log.receivedParentMs,'RPC_ARRIVAL_SUMMARY');need(q.requestId===i+1&&reply?.requestId===q.requestId&&reply.ok===true&&q.method===reply.method&&log.request.method===q.method,'RPC_SEQUENCE');
    for(const x of [q,reply])need(x.runId===profile.runId&&x.nonce===profile.nonce&&x.jobKey===profile.runId+':'+profile.nonce&&x.profileSha256===profile.profileSha256,'RPC_CONTEXT');
    need(q.jobId===job&&equal(q.root,root)&&q.requestedMs<=reply.observedMs&&reply.observedMs<=q.deadlineMs&&equal(log.reply.body,q.method==='arm'?{...reply.body,cutoffs:log.request.payload.cutoffs}:reply.body),'RPC_CAPABILITY_OR_SUMMARY');
    if(q.method==='createJob'){job=reply.body.jobId;need(/^[a-f0-9]{64}$/.test(job??''),'JOB_TOKEN');}if(q.method==='createSuspended'){root=reply.body.root;need(reply.body.suspended===true&&Number.isInteger(root?.pid)&&/^\d{1,20}$/.test(root.creationFileTime??''),'ROOT_NATIVE_IDENTITY');}
    if(q.method==='assign')need(reply.body.containedBeforeExecution===true&&reply.body.heldHandleVerified===true,'ROOT_MEMBERSHIP');
    if(q.method==='snapshot')need(reply.body.verified===true&&reply.body.kernelMembership===true&&reply.body.pendingLaunches===0&&reply.body.pendingCommands===0,'NATIVE_SNAPSHOT');
    if(q.method==='closeChannels')need(reply.body.readersJoined===true&&reply.body.channelsClosed===true&&reply.body.pendingFrames===0&&reply.body.pendingWrites===0,'NATIVE_READERS');
  }
  need(requests.slice(0,6).map(q=>q.method).join('|')==='createJob|configure|arm|createSuspended|assign|resume'&&equal(requests[1].payload.policy,workloadPolicyV17),'ORDER_OR_POLICY');
  need(r.forceUsed===requests.some(q=>q.method==='terminate')&&requests.filter(q=>q.method==='fence').length===1,'NATIVE_FORCE_OR_FENCE');
  need(equal(root,r.root)&&requests.at(-1)?.method==='release'&&replies.at(-1)?.body.released===true&&output.at(-1)?.kind==='bye','NATIVE_LIFECYCLE');
  const snapshotFrames = output.filter(frame => frame.reply?.method === 'snapshot');
  const rawSnapshots = snapshotFrames.map(frame => ({
    observedParentMs: frameTimes[frame.seq],
    body: frame.reply.body,
  }));
  need(equal(rawSnapshots,r.snapshots),'SNAPSHOT_SUMMARY');
  const lastSnapshot = rawSnapshots.at(-1)?.body;
  need(lastSnapshot?.activeProcesses===0&&lastSnapshot.rootExited===true,'NATIVE_NONEMPTY_RELEASE');
  need(r.rootExitCode===null&&r.rootExitCodeSource==='UNAVAILABLE_IN_VERIFIED_V8_ABI','ROOT_EXIT_UNAVAILABLE');
  need(equal(requests[2].payload.cutoffs,replies[2].body.cutoffs),'ARM_RAW_CUTOFFS');
  const child=[],childArrival=[];let offset=0;
  for(const x of output.filter(x=>x.ch==='event'||x.ch==='stderr')){need(x.ch==='event'&&x.kind==='data'&&x.offset===offset,'WORKLOAD_STDERR_OR_OFFSET');const b=Buffer.from(x.b64??'','base64');need(b.length===x.bytes&&b.toString('base64')===x.b64,'WORKLOAD_BASE64');offset+=b.length;need(offset<=workloadLimitsV17.eventBytes,'WORKLOAD_DATA_BUDGET');child.push(b);childArrival.push({end:offset,parentMs:frameTimes[x.seq],sequence:x.seq});}
  const childBytes=Buffer.concat(child),text=childBytes.toString('utf8');need((childBytes.length===0&&r.reason==='ACQUISITION_CUTOFF'||childBytes.at(-1)===10)&&Buffer.from(text).equals(childBytes),'CHILD_RAW_EOF');const rawData=[],rawControl=[],closeEvents=[];let seq={control:0,data:0},digest=[];
  let childOffset=0,ci=0,di=0;for(const line of (text.length?text.trimEnd().split('\n'):[])){childOffset+=Buffer.byteLength(line+'\n');const frame=childArrival.find(x=>x.end>=childOffset);const arrival=frame?.parentMs;need(Buffer.byteLength(line)<=8192,'CHILD_FRAME');const m=parseStrictJson(line);need(m.v===17&&m.runId===profile.runId&&m.nonce===profile.nonce&&m.pid===root.pid&&['control','data'].includes(m.stream)&&m.seq===seq[m.stream]++,'CHILD_IDENTITY_SEQUENCE');if(m.stream==='data'){need(r.records[di++]?.receivedParentMs===arrival,'DATA_ARRIVAL_SUMMARY');rawData.push(m);digest.push(Buffer.from(line+'\n'));}else{need(r.controls[ci++]?.receivedParentMs===arrival,'CONTROL_ARRIVAL_SUMMARY');rawControl.push(m);if(m.kind==='intermediate-closed')closeEvents.push({frame,reportedLeafPid:m.reportedLeafPid});}}
  need(equal(rawData,r.records.map(x=>x.message))&&equal(rawControl,r.controls.map(x=>x.message))&&hashV17(Buffer.concat(digest))===r.dataSha256,'CHILD_RAW_SUMMARY');
  need(rawControl.filter(m=>m.kind==='done').length===(r.done?1:0),'DONE_RECORD_CONTRADICTION');if(r.done)need(r.done.receivedParentMs===r.controls.find(x=>x.message.kind==='done')?.receivedParentMs&&rawControl.some(m=>m.kind==='done'&&m.digest===r.dataSha256&&m.claimsCleanup===true),'CHILD_DONE_DIGEST');
  if (r.cellId === 'control-orphan-after-intermediate-exit') {
    need(closeEvents.length === 1 && Number.isSafeInteger(closeEvents[0].reportedLeafPid)
      && closeEvents[0].reportedLeafPid > 0 && closeEvents[0].reportedLeafPid !== root.pid, 'ORPHAN_CLOSE_EVENT');
    const close = closeEvents[0].frame;
    need(r.orphanAt === close.parentMs, 'ORPHAN_CLOSE_TIME');
    // Compare native output order even when multiple frames arrive in one callback.
    need(snapshotFrames.some(frame => frame.seq > close.sequence && frame.reply.body.activeProcesses >= 2), 'ORPHAN_NATIVE_ORDER');
  }
  return{rawReplay:true,rootExitCodeKnown:false};
}
export function evaluateWorkloadCellV17(def,r,profile){
  try{assertWorkloadResultBindingV17(r,profile);}catch{return{cellId:def.id,variant:def.variant??null,sourceChecksPass:false,failures:['CASE_CANONICAL_PROFILE'],metrics:{},acceptance:false,productionCalibrated:false};}
  const failures=[],metrics={};if(r?.cellId!==def.id||r.variant!==(def.variant??null)||!r?.closureVerified||!r.terminalPersisted||r.faults?.length||r.reason!== (def.kind==='control'?def.reason:'DONE')||r.forceUsed!==(def.kind==='control'?def.forceUsed:false))failures.push('CONTROL_OUTCOME_OR_CLOSURE');
  if(['stall','crash-descendant','leak-after-done','orphan-after-intermediate-exit'].includes(def.mode)&&!r?.snapshots?.some(x=>x.body.activeProcesses>=2))failures.push('DESCENDANT_NOT_EXERCISED');
  if (def.mode === 'orphan-after-intermediate-exit') {
    const closeEvents = r.controls.filter(x => x.message.kind === 'intermediate-closed');
    const closeTime = closeEvents[0]?.receivedParentMs;
    if (closeEvents.length !== 1 || !Number.isFinite(closeTime) || r.orphanAt !== closeTime
      || !r.snapshots.some(x => x.observedParentMs >= closeTime && x.body.activeProcesses >= 2)) {
      failures.push('ORPHAN_NOT_OBSERVED_AFTER_INTERMEDIATE_CLOSE');
    }
  }
  const data=r?.records?.map(x=>x.message)??[];
  if(def.kind==='http'){
    const summaries=data.filter(x=>x.kind==='summary');const summary=summaries[0]?.row,resource=summary?.resources;if(summaries.length!==1||summary?.requests!==2000||summary.lateResponses!==0||resource?.closed!==true||resource.requests!==0||resource.sockets!==0||resource.variant!==def.variant||!Number.isSafeInteger(resource.observerEvents)||(def.variant==='A'?resource.observerEvents!==0:resource.observerEvents<4000))failures.push('HTTP_RESOURCE_OR_OBSERVER_PROOF');
    const roots=data.filter(x=>x.kind==='root').map(x=>x.row).sort((a,b)=>Number(a.id.slice(1))-Number(b.id.slice(1)));if(roots.length!==2000)failures.push('HTTP_ROOT_COUNT');
    else{for(let i=0;i<roots.length;i++){const x=roots[i];if(x.id!=='q'+i||x.scheduledMs!==i*10||!Number.isFinite(x.sentMs)||x.sentMs<x.scheduledMs||!Number.isFinite(x.endMs)||x.endMs<x.sentMs||x.endMs>22000||x.endMs>x.scheduledMs+1000||x.status!==200||x.bodyVerified!==true||x.outcome!=='success')failures.push('HTTP_ROOT:'+i);}
      if(r.done&&r.controls.some(x=>x.message.kind==='capturing')){const elapsed=r.done.receivedParentMs-r.controls.find(x=>x.message.kind==='capturing').receivedParentMs;if(Math.max(...roots.map(x=>x.endMs))-elapsed>50)failures.push('CHILD_CLOCK_DURATION_CONTRADICTION');}
      if(!failures.length){const lag=roots.map(x=>x.sentMs-x.scheduledMs);metrics.timerP99Ms=percentile(lag,.99);metrics.timerMaxMs=Math.max(...lag);metrics.responseP50Ms=percentile(roots.map(x=>x.endMs-x.sentMs),.5);if(metrics.timerP99Ms>workloadRulesV17.generator.p99Ms||metrics.timerMaxMs>workloadRulesV17.generator.maxMs)failures.push('GENERATOR_LAG');}}
  }else if(def.kind==='power'){
    const summaries=data.filter(x=>x.kind==='summary');if(summaries.length!==1||summaries[0].row.powerSamples!==30)failures.push('POWER_SUMMARY');const samples=data.filter(x=>x.kind==='power').map(x=>x.row);if(samples.length!==30)failures.push('POWER_SAMPLE_COUNT');let previous=-1;for(const [i,x]of samples.entries()){if(x.index!==i||!Number.isFinite(x.startMs)||!Number.isFinite(x.endMs)||x.startMs<previous||x.endMs<x.startMs||x.endMs-x.startMs>1200||x.endMs>40000||x.ac!==true||x.exitCode!==0||x.helperClosed!==true)failures.push('POWER_SAMPLE:'+i);previous=x.endMs;}
  }
  return{cellId:def.id,variant:def.variant??null,sourceChecksPass:failures.length===0,failures,metrics,acceptance:false,productionCalibrated:false};
}
export function evaluateWorkloadSuiteV17(rows){
  const failures=[];if(rows.length!==14)return{runtimeQualified:false,failures:['MISSING_CELLS'],acceptance:false,productionCalibrated:false};rows.forEach((r,i)=>{if(r.cellId!==workloadCellsV17[i].id||!r.sourceChecksPass)failures.push('CELL:'+i);});
  const overhead=rows.slice(8),pairs=[];for(const [a,b]of [[0,1],[3,2],[4,5]]){const A=overhead[a],B=overhead[b],timerDelta=B?.metrics.timerP99Ms-A?.metrics.timerP99Ms,responseDelta=B?.metrics.responseP50Ms-A?.metrics.responseP50Ms;const pass=A?.variant==='A'&&B?.variant==='B'&&Number.isFinite(timerDelta)&&Number.isFinite(responseDelta)&&timerDelta<=2&&responseDelta<=1;pairs.push({a:A?.cellId,b:B?.cellId,timerDelta,responseDelta,pass});if(!pass)failures.push('OVERHEAD_PAIR:'+a);}
  return{runtimeQualified:failures.length===0,failures,pairs,acceptance:false,productionCalibrated:false};
}
