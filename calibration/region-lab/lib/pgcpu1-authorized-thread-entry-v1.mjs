import {parentPort,workerData,threadId} from 'node:worker_threads';
import fs from 'node:fs';import os from 'node:os';import {createRequire} from 'node:module';
import {pgCpu1Hash} from './pgcpu1-spec-v1.mjs';
import {bootPgCpu1Thread} from './pgcpu1-thread-runtime-v1.mjs';
import {verifyPgCpu1ChildTicket} from './pgcpu1-execution-authority-v1.mjs';
// Merely importing in the parent does not load pg, open a port or mint authority.
if(parentPort)parentPort.once('message',m=>{
 if(m?.type!=='pgcpu1-activate'||m.nonce!==workerData.nonce)throw Error('PGCPU1_AUTH_CHILD_ACTIVATION');
 const role=workerData.context?.role,authority=verifyPgCpu1ChildTicket({ticket:m.ticket,ownerPid:process.pid,threadId,role,nonce:m.nonce,revocationBuffer:m.revocationBuffer});
 if(JSON.stringify(workerData.context)!==JSON.stringify(m.ticket.context)||JSON.stringify(m.configuration.context)!==JSON.stringify({...m.ticket.context,remoteDomain:`${role}-clock`}))throw Error('PGCPU1_AUTH_CHILD_CONFIGURATION');
 if(m.configuration.inventorySha256!==m.ticket.inventorySha256||pgCpu1Hash(m.configuration.inventoryBytes)!==m.ticket.inventorySha256||pgCpu1Hash(JSON.stringify(m.configuration.rootIds))!==m.ticket.rootIdsSha256)throw Error('PGCPU1_AUTH_CHILD_INPUTS');
 const require=createRequire(new URL('../../../nest-boilerplate/nest-boilerplate/package.json',import.meta.url));
 const Client=role==='worker'?require('pg/lib/client'):null;
 const runtime=bootPgCpu1Thread({configuration:m.configuration,port:m.port,powerPort:m.powerPort,ownerPid:process.pid,threadId,readBytes:p=>fs.readFileSync(p),nowNs:()=>process.hrtime.bigint(),readMemory:()=>{authority.assertQuery();return {availableMiB:os.freemem()/1048576,logicalCpus:os.availableParallelism()};},createClient:()=>{
   authority.assertQuery();const client=new Client({host:'127.0.0.1',port:55470,user:'sf_pgcpu1',database:'sf_pgcpu1',password:'',ssl:false,connectionTimeoutMillis:1500,statement_timeout:2000,query_timeout:2500,application_name:'stressforge-pgcpu1',options:''});
   return {get processID(){return client.processID;},connect:()=>{authority.assertQuery();return client.connect();},query:q=>{authority.assertQuery();return client.query(q);},end:()=>client.end()};
 }});parentPort.postMessage(runtime.ready);
});
