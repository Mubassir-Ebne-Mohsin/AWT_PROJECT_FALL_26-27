/** Install before dynamic entry import. No top-level hook or candidate import. */
import {pathToFileURL} from 'node:url';
import {installPgCpu1EarlyObserver} from './pgcpu1-early-observer-v1.mjs';
import {verifyPgCpu1ObservationGrant} from './pgcpu1-observation-authority-v1.mjs';
import {attachPgCpu1ObservationServer} from './pgcpu1-observation-port-v1.mjs';
const nativeImport=url=>import(url);
export async function bootPgCpu1ObservedEntry({grant,role,identity,port,importEntry=nativeImport,observerOptions={}}){
 const state=verifyPgCpu1ObservationGrant(grant,{native:importEntry===nativeImport});if(!state.testOnly&&(importEntry!==nativeImport||Object.keys(observerOptions).length))throw Error('PGCPU1_EARLY_BOOT_TEST_OVERRIDE');
 const loader=state.loaders[role];if(!loader)throw Error('PGCPU1_EARLY_BOOT_ROLE');let observer,server;
 try{observer=installPgCpu1EarlyObserver({grant,role,identity,...observerOptions});
  server=attachPgCpu1ObservationServer({port,nonce:identity.nonce,context:state.context,identity,observer,assertActive:o=>verifyPgCpu1ObservationGrant(grant,o)});
  verifyPgCpu1ObservationGrant(grant);const entry=await importEntry(pathToFileURL(loader.entry.absolutePath).href);verifyPgCpu1ObservationGrant(grant);
  if(observer.snapshot().entryObserved!==true||observer.snapshot().complete!==true)throw Error('PGCPU1_EARLY_BOOT_ENTRY_UNOBSERVED');
  return {entry,observer,server,entryObserved:true,physicalOriginVerified:false,close(){server.close();}};
 }catch(e){try{server?.close();}finally{observer?.close();port?.close();}throw e;}
}
