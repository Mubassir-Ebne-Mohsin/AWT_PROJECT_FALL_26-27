/** In-memory host/adapter conformance transport. It never launches or loads a native process. */
export function createInjectedControlHostTransport(host){
 if(typeof host?.handle!=='function'||typeof host?.parentLost!=='function'||host.diagnostics?.().scope!=='INJECTED_WINDOWS_HOST_V7_NOT_PHYSICAL')throw Error('CONTROL_HOST_REQUIRED');
 const listeners={data:new Set(),close:new Set(),error:new Set()};let inflight=0,closed=false;
 const emit=(name,value)=>{for(const f of listeners[name])f(value);};
 const subscribe=(name,fn)=>{listeners[name].add(fn);return()=>listeners[name].delete(fn);};
 const transport={scope:'OFFLINE_HELD_JOB_WIRE_V6',onData:f=>subscribe('data',f),onClose:f=>subscribe('close',f),onError:f=>subscribe('error',f),
  write(bytes){if(closed||!Buffer.isBuffer(bytes)||bytes.length>16385||inflight>=16)throw Error('CONTROL_TRANSPORT_BOUND');const text=bytes.toString('utf8');if(!text.endsWith('\n')||text.indexOf('\n')!==text.length-1)throw Error('CONTROL_TRANSPORT_FRAME');const q=JSON.parse(text);inflight++;Promise.resolve().then(()=>host.handle(q)).then(reply=>{inflight--;emit('data',Buffer.from(JSON.stringify(reply)+'\n'));},e=>{inflight--;emit('error',e);});return true;},
  emergency(){void host.parentLost().catch(e=>emit('error',e));return true;},
  async close(){if(!host.diagnostics().released||inflight)throw Error('CONTROL_TRANSPORT_UNJOINED');closed=true;emit('close');return{closed:true,pendingWrites:0};},
  async parentLost(){closed=true;await host.parentLost();emit('close');},
  diagnostics:()=>({scope:'INJECTED_CONTROL_TRANSPORT_V7_NOT_PHYSICAL',inflight,closed,listeners:Object.values(listeners).reduce((n,s)=>n+s.size,0)})};return Object.freeze(transport);
}
export function createPhysicalControlHostTransport(){throw Error('CONTROL_HOST_EXECUTABLE_AND_PRIVATE_BOOTSTRAP_NOT_IMPLEMENTED_OR_QUALIFIED');}
