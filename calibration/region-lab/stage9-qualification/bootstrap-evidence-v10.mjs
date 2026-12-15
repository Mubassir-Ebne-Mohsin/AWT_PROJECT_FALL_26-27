/** Strict replay of captured private-pipe/lifecycle evidence. This is consistency checking, not a signature service. */
import {isDeepStrictEqual as equal} from 'node:util';
import {hashV10,bootstrapCasesV10,bootstrapLimitsV10} from './bootstrap-permit-v10.mjs';
import {parseStrictJson} from './managed-wire-frame-v8.mjs';
import {deriveClockMapping,summarizeMapping,NATIVE_CLOCK_DOMAIN,PARENT_CLOCK_DOMAIN} from './windows-clock-binding-v8.mjs';
import {emptyPolicyV10,analyzeBootstrapCasesV10} from './bootstrap-qualification-v10.mjs';
const need=(v,c)=>{if(!v)throw Error(c);};
const exact=(x,keys)=>x&&typeof x==='object'&&Object.keys(x).sort().join('|')===[...keys].sort().join('|');
const base64=s=>{need(typeof s==='string','RAW_BASE64');const b=Buffer.from(s,'base64');need(b.length>0&&b.toString('base64')===s,'RAW_BASE64');return b;};
export function validateBootstrapCaptureV10(c,profile,expectedMode='PHYSICAL_CAPTURE_NOT_QUALIFIED'){
  need(['PHYSICAL_CAPTURE_NOT_QUALIFIED','INJECTED_TEST_NOT_PHYSICAL'].includes(expectedMode),'CAPTURE_MODE');
  need(c?.format==='S9_M4_BOOTSTRAP_V10_CASE'&&c.passed===true&&c.error===null&&c.runId===profile.runId&&c.profileSha256===profile.profileSha256,'CASE_CONTEXT');
  const e=c.processEvidence,t=e?.capture;need(e?.mode===expectedMode&&t?.mode===expectedMode&&t.format==='S9_M4_BOOTSTRAP_V10_TRANSCRIPT'&&t.overflow===false&&Array.isArray(t.events)&&t.events.length>=5&&t.events.length<=8192&&hashV10(JSON.stringify(t.events))===t.sha256,'RAW_CAPTURE_REQUIRED');
  need(e.identityProvenance==='PINNED_SHIM_SELF_ATTESTATION_OVER_PRIVATE_STDOUT_MATCHED_TO_HELD_CHILD_PID'&&c.processJoin?.joined===true&&!e.requestedKill&&e.faults?.length===0&&e.subscriptions===0,'PROCESS_PROOF');
  let previous=c.startParentMs,spawn=null,exit=null,close=null;const ends={stdout:false,stderr:false},chunks={stdin:[],stdout:[],stderr:[]};
  const bytes={stdin:0,stdout:0,stderr:0};
  for(const [i,row]of t.events.entries()){
    need(row.seq===i&&Number.isFinite(row.parentMs)&&row.parentMs>=previous&&row.parentMs>=c.startParentMs&&row.parentMs<=c.endParentMs,'CAPTURE_TIMELINE');previous=row.parentMs;
    if(row.kind==='spawn'){need(i===0&&spawn===null&&Number.isSafeInteger(row.pid)&&row.pid>0,'CAPTURE_SPAWN');spawn=row;continue;}
    need(spawn&&!close,'CAPTURE_LIFECYCLE');
    if(row.kind in chunks){
      const b=base64(row.b64);bytes[row.kind]+=b.length;need(bytes[row.kind]<=(row.kind==='stderr'?bootstrapLimitsV10.stderrBytes:bootstrapLimitsV10.stdoutBytes),'CAPTURE_BYTES');
      if(row.kind==='stdin')need(!exit&&row.accepted===true,'STDIN_AFTER_EXIT_OR_REFUSED');else need(!ends[row.kind],'OUTPUT_AFTER_END');chunks[row.kind].push({...row,bytes:b});continue;
    }
    if(row.kind==='stdoutEnd'||row.kind==='stderrEnd'){const key=row.kind==='stdoutEnd'?'stdout':'stderr';need(!ends[key],'DUPLICATE_END');ends[key]=true;continue;}
    if(row.kind==='exit'){need(!exit,'DUPLICATE_EXIT');exit=row;continue;}
    if(row.kind==='close'){need(exit&&ends.stdout&&ends.stderr,'CLOSE_BEFORE_JOIN');close=row;continue;}
    if(row.kind==='stdinEnd'){need(!exit,'INPUT_END_AFTER_EXIT');continue;}
    need(false,'UNKNOWN_OR_TERMINATED_CAPTURE');
  }
  need(spawn&&exit&&close&&ends.stdout&&ends.stderr&&bytes.stderr===0&&e.closed===true&&e.stdoutEnd===true&&e.stderrEnd===true&&equal(e.exit,{code:exit.code,signal:exit.signal})&&equal(c.processJoin.exit,e.exit),'CAPTURE_JOIN');
  const raw=e.raw;need(Array.isArray(raw)&&raw.length===chunks.stdout.length&&e.rawBytes===bytes.stdout,'RAW_SUMMARY_MISSING');
  chunks.stdout.forEach((r,i)=>need(raw[i].channel==='stdout'&&raw[i].b64===r.b64&&Number.isFinite(raw[i].receivedParentMs)&&raw[i].receivedParentMs>=r.parentMs&&raw[i].receivedParentMs<=c.endParentMs,'RAW_SUMMARY_CONTRADICTION'));
  const decode=(kind,allowDuplicate=false)=>{
    const list=[],parts=chunks[kind];let buffer=Buffer.alloc(0),first=null,last=null;
    for(const p of parts){if(first===null)first=p.parentMs;last=p.parentMs;buffer=Buffer.concat([buffer,p.bytes]);let n;while((n=buffer.indexOf(10))>=0){const b=buffer.subarray(0,n);need(b.length>0&&b.length<=16384,'RAW_FRAME_LENGTH');const text=b.toString('utf8');need(Buffer.from(text).equals(b),'RAW_UTF8');let frame;
      if(allowDuplicate){need(text==='{"v":8,"v":8,"ch":"shim","seq":0,"kind":"hello"}','DUPLICATE_CASE_INPUT');frame={duplicate:true};}
      else frame=parseStrictJson(text);
      list.push({frame,firstParentMs:first,lastParentMs:last});buffer=buffer.subarray(n+1);first=buffer.length?p.parentMs:null;
    }}need(buffer.length===0,'RAW_PARTIAL_FRAME');return list;
  };
  const output=decode('stdout'),input=decode('stdin',c.name==='duplicate-json');let native=-Infinity;
  output.forEach(({frame:f},i)=>{need(f.v===8&&f.seq===i&&Number.isFinite(f.nativeMs)&&f.nativeMs>=0&&f.nativeMs>=native,'RAW_NATIVE_SEQUENCE');native=f.nativeMs;});
  const ready=output[0]?.frame;need(exact(ready,['v','ch','seq','nativeMs','kind','pid','creationFileTime','protocolVersion','imageSha256','clockDomain'])&&ready.ch==='shim'&&ready.kind==='ready'&&ready.pid===spawn.pid&&ready.pid===e.identity?.pid&&ready.creationFileTime===e.identity.creationFileTime&&/^\d{1,20}$/.test(ready.creationFileTime)&&BigInt(ready.creationFileTime)>0n&&ready.imageSha256===profile.shim.sha256&&ready.protocolVersion===8&&ready.clockDomain===NATIVE_CLOCK_DOMAIN,'RAW_IDENTITY');
  need(output[0].lastParentMs-spawn.parentMs<=bootstrapLimitsV10.readyMs,'RAW_READY_DEADLINE');
  if(c.name==='empty-job'||c.name==='fragmented-empty-job'){
    const d=c.result?.session;need(d?.scope===expectedMode&&d.mapping?.source===(expectedMode==='PHYSICAL_CAPTURE_NOT_QUALIFIED'?'MEASURED_PROBES':'INJECTED_TEST'),'SESSION_PROVENANCE');
    need(input.length===13&&output.length===15&&exit.code===0&&exit.signal===null,'RAW_POSITIVE_COUNTS');
    input.forEach(({frame:f},i)=>need(f.v===8&&f.seq===i,'RAW_PARENT_SEQUENCE'));
    need(equal(input[0].frame,{v:8,ch:'shim',seq:0,kind:'hello',runId:profile.runId,nonce:profile.nonce,profileSha256:profile.profileSha256}),'RAW_HELLO');
    need(equal(input[1].frame,{v:8,ch:'shim',seq:1,kind:'bind',bind:profile.bindFrame}),'RAW_BIND');
    const hello=output[1].frame,bound=output[2].frame;need(input[0].firstParentMs>=output[0].lastParentMs&&output[1].firstParentMs>=input[0].lastParentMs&&input[1].firstParentMs>=output[1].lastParentMs&&output[2].firstParentMs>=input[1].lastParentMs,'RAW_HANDSHAKE_CAUSALITY');
    need(hello.kind==='hello'&&hello.ch==='shim'&&hello.runId===profile.runId&&hello.nonce===profile.nonce&&hello.profileSha256===profile.profileSha256,'RAW_HELLO_ACK');
    need(bound.kind==='bound'&&bound.ch==='shim'&&bound.profileSha256===profile.profileSha256&&bound.argumentsSha256===profile.profile.argumentsSha256&&bound.environmentSha256===profile.profile.environmentSha256,'RAW_BIND_ACK');
    need(Array.isArray(d.clockSamples)&&d.clockSamples.length===5,'RAW_CLOCK_MISSING');
    for(let i=0;i<5;i++){
      const a=input[2+i],b=output[3+i],p=d.clockSamples[i];
      need(a.firstParentMs>=output[2+i].lastParentMs&&a.frame.kind==='clock'&&a.frame.ch==='shim'&&a.frame.probeId===i+1&&b.frame.kind==='clock'&&b.frame.ch==='shim'&&b.frame.probeId===i+1&&p.probeId===i+1&&p.nativeMs===b.frame.nativeMs&&p.sendParentMs<=a.firstParentMs&&a.lastParentMs<=b.firstParentMs&&b.lastParentMs<=p.recvParentMs&&p.recvParentMs-p.sendParentMs<=20,'RAW_CLOCK_CONTRADICTION');
    }
    const mapping=deriveClockMapping({samples:d.clockSamples,nativeDomain:NATIVE_CLOCK_DOMAIN,parentDomain:PARENT_CLOCK_DOMAIN,source:d.mapping.source});need(equal(summarizeMapping(mapping),d.mapping),'RAW_CLOCK_MAPPING');
    const methods=['createJob','configure','fence','snapshot','closeChannels','release'];let jobId=null;
    for(let i=0;i<6;i++){
      const a=input[7+i],b=output[8+i],q=a.frame.request,r=b.frame.reply,saved=c.result.commands[i];need(a.firstParentMs>=output[7+i].lastParentMs&&a.lastParentMs<=b.firstParentMs,'RAW_CONTROL_CAUSALITY');
      need(a.frame.ch==='control'&&a.frame.kind==='request'&&b.frame.ch==='control'&&b.frame.kind==='reply'&&q?.v===6&&q.kind==='request'&&r?.v===6&&r.kind==='reply'&&r.ok===true&&q.method===methods[i]&&r.method===q.method&&q.requestId===i+1&&r.requestId===q.requestId,'RAW_CONTROL_ORDER');
      for(const x of [q,r])need(x.runId===profile.runId&&x.nonce===profile.nonce&&x.jobKey===profile.runId+':'+profile.nonce&&x.profileSha256===profile.profileSha256,'RAW_CONTROL_CONTEXT');
      need(q.root===null&&q.jobId===jobId&&Number.isFinite(q.requestedMs)&&Number.isFinite(q.deadlineMs)&&r.observedMs>=q.requestedMs&&r.observedMs<=q.deadlineMs&&r.observedMs<=b.frame.nativeMs&&r.clockDomain===NATIVE_CLOCK_DOMAIN,'RAW_CONTROL_WINDOW');
      need(equal(q.payload,i===1?{policy:emptyPolicyV10}:{}),'RAW_CONTROL_PAYLOAD');if(i===0){jobId=r.body?.jobId;need(typeof jobId==='string'&&/^[a-f0-9]{64}$/.test(jobId),'RAW_JOB_CAPABILITY');}
      need(saved?.method===q.method&&equal(saved.reply,{...r,observedMs:saved.reply.observedMs,clockDomain:'PARENT_MONOTONIC_MS_MAPPED'})&&saved.reply.observedMs>=b.lastParentMs&&saved.reply.observedMs<=c.endParentMs,'RAW_CONTROL_SUMMARY');
      const interval=d.replyIntervals?.[i];need(interval?.requestId===r.requestId&&interval.nativeMs===r.observedMs&&equal(interval.parentInterval,mapping.parentInterval(r.observedMs))&&interval.receivedParentMs===saved.reply.observedMs,'RAW_REPLY_INTERVAL');
    }
    const bye=output.at(-1).frame;need(bye.ch==='shim'&&bye.kind==='bye'&&bye.faults===0&&t.events.every(r=>r.kind!=='stdinEnd'),'RAW_RELEASE');
  }else{
    need(bootstrapCasesV10.includes(c.name),'RAW_CASE_NAME');const fault=output[1]?.frame,expected={'duplicate-json':2,'parent-eof':3,emergency:4}[c.name];
    need(output.length===2&&fault?.ch==='shim'&&fault.kind==='fault'&&typeof fault.raw==='string'&&exit.code===expected&&exit.signal===null&&equal(c.result?.frames,output.map(x=>x.frame)),'RAW_NEGATIVE_RESULT');
    if(c.name==='duplicate-json')need(input.length===1&&input[0].frame.duplicate===true&&fault.code.startsWith('InvalidDataException:'),'RAW_DUPLICATE_REFUSAL');
    if(c.name==='parent-eof')need(input.length===0&&t.events.filter(r=>r.kind==='stdinEnd').length===1&&t.events.find(r=>r.kind==='stdinEnd').parentMs<=output[1].firstParentMs&&fault.code==='PARENT_LOST','RAW_PARENT_EOF');
    if(c.name==='emergency')need(input.length===1&&input[0].lastParentMs<=output[1].firstParentMs&&equal(input[0].frame,{v:8,ch:'control',seq:0,kind:'emergency'})&&fault.code==='EMERGENCY','RAW_EMERGENCY');
  }
  return{consistent:true,physicalCaptureClaim:expectedMode==='PHYSICAL_CAPTURE_NOT_QUALIFIED',numericalAcceptance:false};
}
export function validateBootstrapCaseSetV10(cases,profiles,expectedMode){
  need(Array.isArray(cases)&&cases.length===5&&profiles.length===5,'CASE_SET');const analysis=analyzeBootstrapCasesV10(cases);need(analysis.bootstrapScreenPassed===true,'CASE_SUMMARY_FAILED');
  cases.forEach((c,i)=>{need(c.name===bootstrapCasesV10[i],'CASE_ORDER');validateBootstrapCaptureV10(c,profiles[i],expectedMode);});return analysis;
}
