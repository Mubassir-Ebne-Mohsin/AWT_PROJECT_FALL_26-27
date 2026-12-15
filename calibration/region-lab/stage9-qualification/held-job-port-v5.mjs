/** Held-Job protocol bridge. Only injected backends exist until a native adapter is separately qualified. */
const branded=new WeakSet();
export const heldJobPolicy=Object.freeze({memoryBytes:256*1024*1024,activeProcessLimit:32,killOnClose:true,breakawayAllowed:false,jobHandleInheritable:false});
export function createInjectedHeldJobPort({api,context,clock}){
 if(api?.scope!=='OFFLINE_HELD_JOB_API'||typeof clock?.now!=='function'||!context||!/^[a-z][a-z0-9-]{0,95}$/.test(context.runId??'')||!/^[a-f0-9]{32}$/.test(context.nonce??'')||!['createJob','configure','arm','createSuspended','assign','resume','markAcquired','requestStop','fence','terminate','snapshot','closeChannels','release'].every(k=>typeof api[k]==='function'))throw Error('HELD_JOB_BINDING');
 const ctx=Object.freeze({...context}),jobKey=ctx.runId+':'+ctx.nonce;let job=null,root=null,fenced=false,released=false,creating=false,serial=0,pending=0,armedCutoffs=null,committed=false,lastClock=-1,clockInvalid=false;
 const time=()=>{const t=clock.now();if(!Number.isFinite(t)||t<lastClock){clockInvalid=true;throw Error('HELD_JOB_CLOCK_INVALID');}lastClock=t;return t;};
 const sameRoot=r=>r&&root&&r.pid===root.pid&&r.creationFileTime===root.creationFileTime;
 const call=async(name,payload,deadlineMs)=>{if(fenced&&!['fence','terminate','snapshot','closeChannels','release','requestStop'].includes(name))throw Error('HELD_JOB_CAPABILITY_FENCED');const requestId=++serial,requestedMs=time();if(!Number.isFinite(deadlineMs)||requestedMs>deadlineMs)throw Error('HELD_JOB_DEADLINE');pending++;try{const value=await api[name]({context:ctx,job,jobKey,root,requestId,requestedMs,deadlineMs,...payload});if(value?.requestId!==requestId||value?.jobKey!==jobKey||value?.nonce!==ctx.nonce||!Number.isFinite(value?.observedMs)||value.observedMs<requestedMs||value.observedMs>time()||value.observedMs>deadlineMs)throw Error('HELD_JOB_REPLY_SCOPE');return value;}finally{pending--;}};
 const owned={
  jobKey,context:ctx,
  async prepare({cutoffs,publishOwned}){if(creating||job||fenced||typeof publishOwned!=='function')throw Error('HELD_JOB_SINGLE_USE');creating=true;publishOwned(owned);armedCutoffs=Object.freeze({...cutoffs});try{
   const created=await call('createJob',{},cutoffs.setupCutoffMs);job=created.job;if(!job||fenced)throw Error('HELD_JOB_CREATE_FENCED');
   const policy=await call('configure',{policy:heldJobPolicy},cutoffs.setupCutoffMs);if(Object.keys(heldJobPolicy).some(k=>policy.policy?.[k]!==heldJobPolicy[k])||Object.keys(policy.policy??{}).length!==Object.keys(heldJobPolicy).length)throw Error('HELD_JOB_POLICY_UNVERIFIED');
   const armed=await call('arm',{cutoffs:armedCutoffs},cutoffs.setupCutoffMs);if(armed.outsideWorkload!==true||armed.immutableCutoffs!==true||JSON.stringify(armed.cutoffs)!==JSON.stringify(armedCutoffs))throw Error('HELD_JOB_DEADLINES_UNVERIFIED');
   const child=await call('createSuspended',{},cutoffs.setupCutoffMs);root=child.root;if(!Number.isSafeInteger(root?.pid)||root.pid<1||!/^\d{1,20}$/.test(root.creationFileTime??'')||child.suspended!==true||fenced)throw Error('HELD_JOB_ROOT_UNVERIFIED');
   const assigned=await call('assign',{},cutoffs.setupCutoffMs);if(assigned.containedBeforeExecution!==true||assigned.heldHandleVerified!==true||!sameRoot(assigned.root)||fenced)throw Error('HELD_JOB_MEMBERSHIP_UNVERIFIED');
   const resumed=await call('resume',{},cutoffs.setupCutoffMs);if(resumed.resumed!==true||!sameRoot(resumed.root)||fenced)throw Error('HELD_JOB_RESUME_UNVERIFIED');committed=true;return owned;
  }finally{creating=false;}},
  root:()=>root&&{...root},
  async acquired(deadlineMs){if(!committed||fenced)throw Error('HELD_JOB_NOT_RUNNING');const r=await call('markAcquired',{},deadlineMs);if(r.acquired!==true)throw Error('HELD_JOB_ACQUISITION_UNVERIFIED');},
  async seal(deadlineMs){fenced=true;const r=await call('fence',{cutoffs:armedCutoffs},deadlineMs);if(r.launchSealed!==true||r.pendingLaunches!==0)throw Error('HELD_JOB_FENCE_UNVERIFIED');},
  async stop(deadlineMs){await owned.seal(deadlineMs);if(root){const r=await call('requestStop',{},deadlineMs);if(r.sent!==true)throw Error('HELD_JOB_STOP_UNCONFIRMED');}},
  async force(deadlineMs){fenced=true;const errors=[];if(clockInvalid||!Number.isFinite(clock.now())||clock.now()<lastClock){await api.terminate({context:ctx,job,jobKey,root,requestId:++serial,requestedMs:null,deadlineMs,clockInvalid:true});throw Error('HELD_JOB_CLOCK_INVALID_EMERGENCY_UNVERIFIED');}try{await owned.seal(deadlineMs);}catch(e){errors.push(e);}try{const r=await call('terminate',{cutoffs:armedCutoffs},deadlineMs);if(r.terminationRequested!==true)throw Error('HELD_JOB_TERMINATE_UNCONFIRMED');}catch(e){errors.push(e);}if(errors.length)throw new AggregateError(errors,'HELD_JOB_EMERGENCY_FAILED');},
  async close(deadlineMs){if(released)throw Error('HELD_JOB_ALREADY_RELEASED');if(creating||pending)throw Error('HELD_JOB_CONTROL_PENDING');if(!fenced)throw Error('HELD_JOB_CLOSE_UNFENCED');const p=await call('snapshot',{},deadlineMs);if(p.verified!==true||p.kernelMembership!==true||!Number.isSafeInteger(p.activeProcesses)||p.activeProcesses<0||typeof p.rootExited!=='boolean'||p.pendingLaunches!==0||p.pendingCommands!==0||!sameRootOrAbsent(p.root))throw Error('HELD_JOB_SNAPSHOT_UNVERIFIED');if(p.activeProcesses!==0||p.rootExited!==true)throw Error('HELD_JOB_NOT_EMPTY');const channels=await call('closeChannels',{},deadlineMs);if(channels.channelsClosed!==true||channels.pendingFrames!==0)throw Error('HELD_JOB_CHANNEL_UNVERIFIED');const r=await call('release',{},deadlineMs);if(r.released!==true||r.scopeClosed!==true||r.brokerResourcesClosed!==true||creating||pending)throw Error('HELD_JOB_RELEASE_UNVERIFIED');released=true;return{verified:true,jobKey,rootExited:true,activeProcesses:0,pendingLaunches:0,pendingCommands:0,channelsClosed:true,pendingFrames:0,scopeClosed:true,brokerResourcesClosed:true};},
  diagnostics:()=>({jobKey,root:root&&{...root},fenced,released,creating,pending,committed,scope:'OFFLINE_HELD_JOB_PORT'}),
 };
 function sameRootOrAbsent(candidate){return root?sameRoot(candidate):candidate===null;}
 Object.freeze(owned);branded.add(owned);return owned;
}
export function assertHeldJobPort(port){if(!branded.has(port))throw Error('PRIVATE_HELD_JOB_PORT_REQUIRED');}
export function createPhysicalHeldJobPort(){throw Error('HELD_JOB_NATIVE_ADAPTER_NOT_IMPLEMENTED_OR_QUALIFIED');}
