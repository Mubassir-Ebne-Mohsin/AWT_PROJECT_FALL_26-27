/** Parent startup publishes all owned ports/hooks before awaiting the entry import. */
import {MessageChannel} from 'node:worker_threads';import {fileURLToPath,pathToFileURL} from 'node:url';
import {verifyPgCpu1ObservationGrant} from './pgcpu1-observation-authority-v1.mjs';
import {assertPgCpu1PrivateNativeTransport} from './pgcpu1-private-native-transport-v1.mjs';
import {installPgCpu1EarlyObserver} from './pgcpu1-early-observer-v1.mjs';
import {attachPgCpu1ObservationServer,createPgCpu1ObservationClient} from './pgcpu1-observation-port-v1.mjs';
const check=(v,c)=>{if(!v)throw Error('PGCPU1_OWNED_PARENT_V2_'+c);};
export function createPgCpu1OwnedParentBootstrapV2({grant,nativeTransport,clock,bootOptions={}}){
 const state=verifyPgCpu1ObservationGrant(grant,{parentOnly:true});assertPgCpu1PrivateNativeTransport(nativeTransport,grant);check(state.testOnly||Object.keys(bootOptions).length===0,'OVERRIDE');check(state.testOnly||state.loaders.parent.bootstrap.absolutePath.toLowerCase()===fileURLToPath(import.meta.url).toLowerCase(),'BOOTSTRAP_PIN');
 const identity=Object.freeze(nativeTransport.nodeIdentity({role:'parent',threadId:0,nonce:grant.nonce+'-parent'}));let started=false,closed=false,pendingImport=false,channel=null,observer=null,server=null,client=null,entry=null;const issues=[];
 const close=()=>{if(closed)return;closed=true;if(pendingImport)issues.push('CLOSED_DURING_IMPORT');try{server?.close();}finally{try{observer?.close();}finally{try{client?.close();}finally{channel?.port1.close();channel?.port2.close();}}}};
 const handle={identity,get client(){check(client&&!closed,'CLIENT_UNAVAILABLE');return client;},get entry(){return entry;},async start(){check(!started&&!closed,'START_ONCE');started=true;
  try{channel=new MessageChannel();client=createPgCpu1ObservationClient({port:channel.port1,nonce:identity.nonce,context:state.context,identity,clock});observer=installPgCpu1EarlyObserver({grant,role:'parent',identity,...(bootOptions.observerOptions??{})});server=attachPgCpu1ObservationServer({port:channel.port2,nonce:identity.nonce,context:state.context,identity,observer,assertActive:({cleanup})=>verifyPgCpu1ObservationGrant(grant,{cleanup})});
   pendingImport=true;const importer=bootOptions.importEntry??(url=>import(url));try{entry=await importer(pathToFileURL(state.loaders.parent.entry.absolutePath).href);}finally{pendingImport=false;}check(!closed&&issues.length===0,'CLOSED_OR_FAILED');const snapshot=observer.snapshot();check(snapshot.complete===true&&snapshot.entryObserved===true&&snapshot.issues.length===0,'ENTRY_NOT_OBSERVED');return {identity,entry,physicalOriginVerified:false};
  }catch(e){issues.push(e.message);close();throw e;}
 },close,snapshot:()=>({started,closed,pendingImport,issues:[...issues],portsAllocated:channel!==null,observerInstalled:observer!==null,physicalOriginVerified:false})};return handle;
}
