/** All native command callbacks are retained. Observer failures never own teardown. */
const check=(v,c)=>{if(!v)throw Error('PGCPU1_COMMAND_V2_'+c);};
export function createPgCpu1DeferredCommandCapture({runtimeHooks,collector,verifyControlExit,now,scopeToken}){
 check(runtimeHooks&&collector&&typeof verifyControlExit==='function'&&typeof now==='function','CONFIG');const commands=new Map(),events=[],issues=[];let final=false,armed=false,emergencyKey=null;
 const fail=e=>{if(issues.length<1024)issues.push(String(e?.message??e));};
 const event=e=>{
  check(!final&&e?.scopeToken===scopeToken&&typeof e.key==='string'&&events.length<4096&&Number.isFinite(e.observedParentMs)&&e.observedParentMs<=now(),'EVENT');events.push(structuredClone(e));let s=commands.get(e.key);
  if(!s){check(e.kind==='intent'&&commands.size<1024,'INTENT_FIRST');const emergency=e.emergency===true;if(emergency){check(armed,'EMERGENCY_PREARM');if(emergencyKey!==null)fail('MULTIPLE_EMERGENCY_COMMANDS');else emergencyKey=e.key;}s={key:e.key,role:emergency&&emergencyKey===e.key?'emergency-control':'native-control',emergency,phase:'intent',chain:Promise.resolve(),pid:null,imageId:null,failed:false};commands.set(e.key,s);}
  else{check(s.emergency===(e.emergency===true)&&((e.kind==='started'&&s.phase==='intent')||(e.kind==='exit'&&s.phase==='started')),'ORDER');s.phase=e.kind;}
  const copy=structuredClone(e),deadline=()=>Math.min(copy.deadlineParentMs,now()+5000);
  s.chain=s.chain.then(async()=>{if(s.role==='native-control')return;
   if(copy.kind==='intent'){await runtimeHooks.intent(s.role,{key:copy.key,scopeToken,executable:copy.executable,command:true,cleanup:copy.cleanup===true},{deadlineParentMs:deadline()});}
   else if(copy.kind==='started'){check(Number.isSafeInteger(copy.pid)&&copy.pid>0,'PID');s.pid=copy.pid;s.imageId=await runtimeHooks.helperStart(copy.key,{kind:'owned-pg-control',pid:copy.pid,executable:copy.executable,scopeToken},{deadlineParentMs:deadline()});}
   else{check(s.imageId&&copy.pid===s.pid,'EXIT_IDENTITY');const proof=await verifyControlExit(copy);check(proof?.pid===s.pid&&proof.rootExited===true&&proof.verified===true&&proof.remainingPids?.length===0,'EXIT_PROOF');await runtimeHooks.helperEnd(s.imageId,proof,{deadlineParentMs:deadline()});s.exitProof=structuredClone(proof);s.exitCode=copy.exitCode;if(copy.exitCode!==0)throw Error('PGCPU1_COMMAND_V2_NONZERO_EXIT');}
  }).catch(e=>{s.failed=true;fail(e);});return s.chain.then(()=>({complete:!s.failed}));
 };
 return {event,armEmergency({metadata={}}={}){check(!final&&!armed&&!emergencyKey&&typeof metadata.executable==='string','PREARM_ONCE');armed=true;return Promise.resolve({armed:true,registrationDeferredToExactCommandIntent:true});},
 async finalizeStop(proof){check(!final,'FINALIZE_ONCE');final=true;await Promise.all([...commands.values()].map(s=>s.chain));check(proof?.scopeToken===scopeToken&&proof.ownerMarkerVerified===true&&proof.stopped===true&&proof.pidFileAbsent===true&&proof.listenerAbsent===true,'STOP_PROOF');const e=commands.get(emergencyKey);if(e){check(!e.failed&&e.exitProof&&e.exitCode===0,'EMERGENCY_PROOF');collector.recordEmergency({scopeToken,pid:e.pid,originalUnavailable:true,command:'owned-disposable-status-and-stop',exitCode:0,ownedClusterStopped:true,unresolvedContainers:0,completedParentMs:now()});}return {complete:issues.length===0&&[...commands.values()].every(s=>s.phase==='exit'&&!s.failed),emergencyObserved:!!e,issues:[...issues]};},
 snapshot:()=>({format:'pgcpu1-deferred-command-capture-v2',commands:[...commands.values()].map(({chain,...s})=>structuredClone(s)),events:structuredClone(events),issues:[...issues],final,armed,physicalCoverageQualified:false})};
}
