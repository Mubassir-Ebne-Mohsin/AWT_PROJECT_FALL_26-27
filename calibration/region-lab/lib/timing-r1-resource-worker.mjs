import {parentPort,workerData} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {authorization} from './timing-r1-core.mjs';
import {GuardedHostSampler} from './timing-r1-native.mjs';
import {createResourceWorkerHandler} from './timing-r1-workers.mjs';

// Physical worker entry: refuses execution unless explicit physical authorization is present.
authorization(workerData?.receipt,{physical:true});

const sampler=new GuardedHostSampler({
 kind:'physical',
 receipt:workerData.receipt,
 role:'common',
 generation:workerData.generation,
 systemRoot:workerData.systemRoot,
 platform:workerData.platform,
});

const handle=createResourceWorkerHandler({
 generation:workerData.generation,
 sampler,
 now:()=>performance.now(),
 timeOrigin:performance.timeOrigin,
 send:message=>parentPort.postMessage(message),
});

parentPort.on('message',message=>{void handle(message);});
