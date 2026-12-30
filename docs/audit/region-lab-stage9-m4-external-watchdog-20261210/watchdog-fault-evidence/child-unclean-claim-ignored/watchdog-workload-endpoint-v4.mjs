/** V4 workload-side endpoint. Heartbeats come from the workload's OWN loop on purpose: a blocked loop stops them. SOURCE ONLY. */
export function createWorkloadEndpoint({channel,clock,runId,nonce,pid,heartbeatIntervalMs}){
  if(typeof channel?.send!=='function'||typeof channel?.onMessage!=='function'||typeof channel?.onClose!=='function'||typeof clock?.now!=='function'||typeof clock?.at!=='function'||typeof runId!=='string'||typeof nonce!=='string'||!Number.isSafeInteger(pid)||!Number.isInteger(heartbeatIntervalMs)||heartbeatIntervalMs<50||heartbeatIntervalMs>1000)throw Error('INVALID_WORKLOAD_ENDPOINT');
  let seq=0,cancel=null,closed=false,stopCb=()=>{},finished=false;
  const send=(kind,extra={})=>{if(closed)return false;channel.send({v:1,runId,nonce,pid,seq:seq++,kind,...extra});return true;};
  const beat=next=>{cancel=clock.at(next,()=>{cancel=null;if(closed)return;send('heartbeat');beat(Math.max(next+heartbeatIntervalMs,clock.now()));});};
  channel.onMessage(m=>{if(m?.kind==='stop'&&m.runId===runId&&m.nonce===nonce&&m.v===1)stopCb('STOP_REQUESTED');});
  channel.onClose(()=>stopCb('PARENT_LOST'));
  return Object.freeze({
    start(onStop){stopCb=reason=>{if(!finished)onStop(reason);};send('hello');beat(clock.now()+heartbeatIntervalMs);},
    phase(phase){return send('phase',{phase});},
    done({digest,claimsCleanup}){finished=true;return send('done',{digest,claimsCleanup:claimsCleanup===true});},
    fatal(){finished=true;return send('fatal');},
    close(){closed=true;if(cancel){cancel();cancel=null;}},
    state:()=>({seq,closed,heartbeatPending:cancel!==null}),
  });
}
