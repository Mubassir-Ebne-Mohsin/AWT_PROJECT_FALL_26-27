import {fileURLToPath} from 'node:url';
import {MessageChannel} from 'node:worker_threads';
import {verifyPgCpu1ObservationGrant} from './pgcpu1-observation-authority-v1.mjs';
import {assertPgCpu1PrivateNativeTransport} from './pgcpu1-private-native-transport-v1.mjs';
import {bootPgCpu1ObservedEntry} from './pgcpu1-early-entry-v1.mjs';
import {createPgCpu1ObservationClient} from './pgcpu1-observation-port-v1.mjs';
export async function bootPgCpu1ObservedParent({grant,nativeTransport,clock,bootOptions={}}){
 const state=verifyPgCpu1ObservationGrant(grant,{parentOnly:true});assertPgCpu1PrivateNativeTransport(nativeTransport,grant);if(!state.testOnly&&state.loaders.parent.bootstrap.absolutePath.toLowerCase()!==fileURLToPath(import.meta.url).toLowerCase())throw Error('PGCPU1_PARENT_BOOTSTRAP_PIN');if(!state.testOnly&&Object.keys(bootOptions).length)throw Error('PGCPU1_PARENT_OBSERVER_OVERRIDE');
 const identity=nativeTransport.nodeIdentity({role:'parent',threadId:0,nonce:grant.nonce+'-parent'}),channel=new MessageChannel(),client=createPgCpu1ObservationClient({port:channel.port1,nonce:identity.nonce,context:state.context,identity,clock});
 try{const handle=await bootPgCpu1ObservedEntry({grant,role:'parent',identity,port:channel.port2,...bootOptions});return {identity,handle,client,entry:handle.entry,close(){try{handle.close();}finally{client.close();}},physicalOriginVerified:false};}catch(e){client.close();channel.port2.close();throw e;}
}
