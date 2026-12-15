/** Five-case prerequisite only: no workload child, HTTP, database, accuracy, or full-load qualification. */
import {deriveClockMapping,summarizeMapping,NATIVE_CLOCK_DOMAIN,PARENT_CLOCK_DOMAIN} from './windows-clock-binding-v8.mjs';
import {createPrivateManagedWireSessionV10} from './managed-wire-session-v10.mjs';
import {bootstrapCasesV10,bootstrapLimitsV10} from './bootstrap-permit-v10.mjs';
import {createFrameDecoder,encodeFrame} from './managed-wire-frame-v8.mjs';
export const emptyPolicyV10=Object.freeze({memoryBytes:268435456,activeProcessLimit:32,killOnClose:true,breakawayAllowed:false,jobHandleInheritable:false});
const need=(v,c)=>{if(!v)throw Error(c);};
function until(promise,clock,deadline,code){let cancel;const timeout=new Promise((_,reject)=>{cancel=clock.at(deadline,()=>reject(Error(code)));});return Promise.race([promise,timeout]).finally(()=>cancel());}
export async function runBootstrapCaseV10({name,spawner,clock,publishOwned}){
  if(!bootstrapCasesV10.includes(name))throw Error('BOOTSTRAP_CASE');const start=clock.now(),deadline=start+bootstrapLimitsV10.caseMs,profile=spawner.profile;
  let session=null,port=null,result,error=null;const frames=[],commands=[];
  try{
    if(name==='empty-job'||name==='fragmented-empty-job'){
      session=createPrivateManagedWireSessionV10({spawner,clock,profile,publishOwned,clockSource:spawner.mode==='INJECTED_TEST_NOT_PHYSICAL'?'INJECTED_TEST':'MEASURED_PROBES'});
      await until(session.start(),clock,deadline,'CASE_BOOTSTRAP_TIMEOUT');
      let id=0,jobId=null;
      const request=async(method,payload={})=>{
        const requestId=++id,requestedMs=clock.now(),deadlineMs=deadline-100;
        let offData,offError;
        const pending=new Promise((resolve,reject)=>{
          offData=session.transport.onData(bytes=>{try{const reply=JSON.parse(bytes);need(reply.requestId===requestId&&reply.ok===true,'CONTROL_REPLY');commands.push({method,reply});resolve(reply.body);}catch(e){reject(e);}});
          offError=session.transport.onError(reject);
          const q={v:6,kind:'request',runId:profile.runId,nonce:profile.nonce,jobKey:profile.runId+':'+profile.nonce,profileSha256:profile.profileSha256,requestId,method,requestedMs,deadlineMs,jobId,root:null,payload};
          try{need(session.transport.write(Buffer.from(JSON.stringify(q)+'\n'))===true,'CONTROL_WRITE');}catch(e){reject(e);}
        });
        try{return await until(pending,clock,deadlineMs,'CONTROL_TIMEOUT');}finally{offData?.();offError?.();}
      };
      const created=await request('createJob');need(typeof created.jobId==='string'&&/^[a-f0-9]{64}$/.test(created.jobId),'JOB_CAPABILITY');jobId=created.jobId;
      const configured=await request('configure',{policy:emptyPolicyV10});need(JSON.stringify(configured.policy)===JSON.stringify(emptyPolicyV10),'POLICY_ECHO');
      const fence=await request('fence');need(fence.launchSealed===true&&fence.pendingLaunches===0,'FENCE');
      const snapshot=await request('snapshot');need(snapshot.verified===true&&snapshot.kernelMembership===true&&snapshot.activeProcesses===0&&snapshot.rootExited===true&&snapshot.pendingLaunches===0&&snapshot.pendingCommands===0&&snapshot.root===null,'EMPTY_JOB_PROOF');
      const channels=await request('closeChannels');need(channels.channelsClosed===true&&channels.readersJoined===true&&channels.pendingFrames===0&&channels.pendingWrites===0,'CHANNEL_JOIN');
      const released=await request('release');need(released.released===true&&released.scopeClosed===true&&released.brokerResourcesClosed===true,'RELEASE');
      await until(session.transport.close(),clock,deadline,'SESSION_JOIN_TIMEOUT');session.assertClean();
      result={kind:'EMPTY_JOB_LIFECYCLE',commands,session:session.diagnostics()};
    }else{
      port=await until(spawner.spawn({scope:'PRIVATE_PROCESS_PORT_V10',profileSha256:profile.profileSha256,shim:profile.shim}),clock,deadline,'RAW_BOOTSTRAP_TIMEOUT');
      let frameFault=null;const decoder=createFrameDecoder({onFrame:f=>frames.push(f),onFault:c=>{frameFault=c;}});
      port.onStdout(bytes=>decoder.push(bytes));port.releaseBuffered();
      if(name==='duplicate-json')port.write(Buffer.from('{"v":8,"v":8,"ch":"shim","seq":0,"kind":"hello"}\n'));
      if(name==='parent-eof')port.endInput();
      if(name==='emergency')port.write(encodeFrame({v:8,ch:'control',seq:0,kind:'emergency'}));
      const join=await until(port.joined(),clock,deadline,'NEGATIVE_JOIN_TIMEOUT');const expected={'duplicate-json':2,'parent-eof':3,emergency:4}[name];
      need(!frameFault&&!decoder.pendingBytes()&&join.joined&&join.exit?.code===expected&&join.exit.signal===null&&!join.requestedKill&&!join.faults.length,'NEGATIVE_EXIT');
      need(frames.length===2&&frames[0].kind==='ready'&&frames[1].kind==='fault'&&frames[1].seq===1,'NEGATIVE_FRAMES');
      const fault=frames[1];need(fault.v===8&&fault.ch==='shim'&&Object.keys(fault).sort().join('|')===['v','ch','seq','nativeMs','kind','code','raw'].sort().join('|')&&Number.isFinite(fault.nativeMs)&&fault.nativeMs>=frames[0].nativeMs&&typeof fault.code==='string'&&typeof fault.raw==='string','NATIVE_FAULT_HEADER');
      if(name==='parent-eof')need(frames[1].code==='PARENT_LOST','EOF_FAULT');
      if(name==='emergency')need(frames[1].code==='EMERGENCY','EMERGENCY_FAULT');
      if(name==='duplicate-json')need(String(frames[1].code).startsWith('InvalidDataException:'),'STRICT_JSON_FAULT');
      result={kind:'EXPECTED_NATIVE_REFUSAL_NOT_CLEAN_RELEASE',frames,join};
    }
  }catch(e){error=String(e.message);}
  // Always join the held process, including when the session never acquired its process port.
  const processJoin=await spawner.reconcile();const processEvidence=spawner.diagnostics();
  const passed=error===null&&processJoin.joined===true&&!processEvidence.requestedKill&&!processEvidence.faults?.length&&clock.now()<=deadline;
  return {format:'S9_M4_BOOTSTRAP_V10_CASE',name,profileSha256:profile.profileSha256,runId:profile.runId,startParentMs:start,endParentMs:clock.now(),passed,error,result,processJoin,processEvidence,physicalQualified:false,numericalAcceptance:false};
}
export function analyzeBootstrapCasesV10(cases){
  const reasons=[];
  if(!Array.isArray(cases)||cases.length!==bootstrapCasesV10.length)return{status:'INCONCLUSIVE',bootstrapScreenPassed:false,acceptance:false,productionCalibrated:false,reasons:['MISSING_CASES']};
  for(let i=0;i<cases.length;i++){
    const c=cases[i];if(c.name!==bootstrapCasesV10[i]||c.passed!==true||c.error!==null||!c.processJoin?.joined||c.processEvidence?.requestedKill||c.processEvidence?.faults?.length||c.processEvidence?.subscriptions!==0)reasons.push('CASE_FAILED:'+bootstrapCasesV10[i]);
    if(!Number.isFinite(c.startParentMs)||!Number.isFinite(c.endParentMs)||c.endParentMs<c.startParentMs||c.endParentMs-c.startParentMs>bootstrapLimitsV10.caseMs||c.processEvidence?.stdoutEnd!==true||c.processEvidence?.stderrEnd!==true||c.processEvidence?.closed!==true)reasons.push('CASE_JOIN_OR_TIME:'+bootstrapCasesV10[i]);
    if(i<2){
      const commands=c.result?.commands??[],snapshot=commands.find(x=>x.method==='snapshot')?.reply?.body,release=commands.find(x=>x.method==='release')?.reply?.body,channels=commands.find(x=>x.method==='closeChannels')?.reply?.body,policy=commands.find(x=>x.method==='configure')?.reply?.body?.policy;
      if(!snapshot||snapshot.activeProcesses!==0||snapshot.root!==null||snapshot.rootExited!==true||snapshot.kernelMembership!==true||snapshot.verified!==true||snapshot.pendingCommands!==0||snapshot.pendingLaunches!==0||release?.released!==true||release.scopeClosed!==true||release.brokerResourcesClosed!==true||channels?.readersJoined!==true||channels.channelsClosed!==true||channels.pendingFrames!==0||channels.pendingWrites!==0||JSON.stringify(policy)!==JSON.stringify(emptyPolicyV10)||commands.some((x,j)=>x.reply?.ok!==true||x.reply.requestId!==j+1||x.reply.method!==x.method||x.reply.runId!==c.runId||x.reply.profileSha256!==c.profileSha256))reasons.push('CONTROL_PROOF:'+bootstrapCasesV10[i]);
      const d=c.result?.session;
      try{const mapping=summarizeMapping(deriveClockMapping({samples:d.clockSamples,nativeDomain:NATIVE_CLOCK_DOMAIN,parentDomain:PARENT_CLOCK_DOMAIN,source:d.mapping.source}));if(JSON.stringify(mapping)!==JSON.stringify(d.mapping))reasons.push('CLOCK_REDERIVATION:'+bootstrapCasesV10[i]);}catch{reasons.push('CLOCK_REDERIVATION:'+bootstrapCasesV10[i]);}
      if(!d?.mapping||d.mapping.probes!==5||d.faults.length||d.pending!==0||d.stalled||d.subscriptions!==0||d.joined.exit?.code!==0||d.joined.exit?.signal!==null)reasons.push('SESSION_PROOF:'+bootstrapCasesV10[i]);
    }else{
      const expected={'duplicate-json':2,'parent-eof':3,emergency:4}[c.name],f=c.result?.frames;
      if(c.processEvidence?.exit?.code!==expected||c.processEvidence?.exit?.signal!==null||f?.length!==2||f[0]?.kind!=='ready'||f[1]?.kind!=='fault'||f[1]?.seq!==1||c.result?.kind!=='EXPECTED_NATIVE_REFUSAL_NOT_CLEAN_RELEASE')reasons.push('NATIVE_REFUSAL_PROOF:'+bootstrapCasesV10[i]);
    }
    if(i<2&&(!c.result?.session?.bye||!c.result.session.releaseReplied||c.result.commands?.map(x=>x.method).join('|')!=='createJob|configure|fence|snapshot|closeChannels|release'))reasons.push('LIFECYCLE_INCOMPLETE:'+bootstrapCasesV10[i]);
  }
  return{status:reasons.length?'FAILED':'BOOTSTRAP_PREREQUISITE_PASSED',bootstrapScreenPassed:!reasons.length,acceptance:false,productionCalibrated:false,reasons};
}
