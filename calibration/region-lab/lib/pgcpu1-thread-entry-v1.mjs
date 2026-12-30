import {parentPort,workerData,threadId} from 'node:worker_threads';
import fs from 'node:fs';
import os from 'node:os';
import {createRequire} from 'node:module';
import {bootPgCpu1Thread} from './pgcpu1-thread-runtime-v1.mjs';
import {assertPgCpu1PhysicalStartAllowed} from './pgcpu1-provenance-v1.mjs';

// Import in the parent has no side effects. A real worker remains disabled until
// an exact reviewed physical authorization binding supersedes this closed gate.
if(parentPort){
  assertPgCpu1PhysicalStartAllowed();
  parentPort.once('message',m=>{
    if(m?.type!=='pgcpu1-activate'||m.nonce!==workerData.nonce)throw new Error('PGCPU1_ACTIVATION');
    const require=createRequire(new URL('../../../nest-boilerplate/nest-boilerplate/package.json',import.meta.url));
    const Client=workerData.context.role==='worker'?require('pg/lib/client'):null;
    const runtime=bootPgCpu1Thread({configuration:m.configuration,port:m.port,powerPort:m.powerPort,threadId,ownerPid:process.pid,readBytes:p=>fs.readFileSync(p),nowNs:()=>process.hrtime.bigint(),readMemory:()=>({availableMiB:os.freemem()/1048576,logicalCpus:os.availableParallelism()}),createClient:()=>new Client({host:'127.0.0.1',port:55470,user:'sf_pgcpu1',database:'sf_pgcpu1',password:'',ssl:false,connectionTimeoutMillis:1500,statement_timeout:2000,query_timeout:2500,application_name:'stressforge-pgcpu1',options:''})});
    parentPort.postMessage(runtime.ready);
  });
}
