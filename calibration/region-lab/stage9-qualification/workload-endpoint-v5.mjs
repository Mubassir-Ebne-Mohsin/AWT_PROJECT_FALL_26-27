/** Workload loop heartbeat endpoint. DONE does not suppress subsequent stop/parent-loss cleanup. */
export function createContainedEndpoint({channel,clock,context,root}){
 if(!channel||!['send','onMessage','onClose'].every(k=>typeof channel[k]==='function')||!['now','at'].every(k=>typeof clock?.[k]==='function')||!context||!root)throw Error('ENDPOINT_BINDING');
 let sequence=0,cancel=null,started=false,closed=false,finished=false,stopSent=false,stop=()=>{};
 const send=(kind,data={})=>{if(closed)return false;channel.send({v:1,...context,...root,seq:sequence++,kind,...data});return true;};
 const stopOnce=why=>{if(stopSent)return;stopSent=true;stop(why);};
 const heartbeat=()=>{if(closed)return;cancel=clock.at(clock.now()+250,()=>{cancel=null;if(closed)return;send('heartbeat');heartbeat();});};
 channel.onMessage(m=>{if(m?.v===1&&m.kind==='stop'&&m.runId===context.runId&&m.nonce===context.nonce)stopOnce('STOP');});channel.onClose(()=>stopOnce('PARENT_LOST'));
 return Object.freeze({start(onStop){if(started||typeof onStop!=='function')throw Error('ENDPOINT_SINGLE_START');started=true;stop=onStop;send('hello');heartbeat();},phase(kind){if(!['acquiring','acquired','capturing'].includes(kind)||finished)throw Error('ENDPOINT_PHASE');return send(kind);},done(digest){if(finished||!/^[a-f0-9]{64}$/.test(digest??''))throw Error('ENDPOINT_DONE');finished=true;return send('done',{digest,claimsCleanup:true});},fatal(){finished=true;send('fatal');},close(){closed=true;cancel?.();},diagnostics:()=>({closed,finished,stopSent,sequence})});
}
