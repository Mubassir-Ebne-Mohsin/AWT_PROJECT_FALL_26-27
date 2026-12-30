import {parentPort,workerData} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {authorization} from './timing-r1-core.mjs';
import {createEchoWorkerHandler} from './timing-r1-workers.mjs';

// Physical worker entry: refuses execution unless explicit physical authorization is present.
authorization(workerData?.receipt,{physical:true});

const handle=createEchoWorkerHandler({
 generation:workerData.generation,
 now:()=>performance.now(),
 timeOrigin:performance.timeOrigin,
 send:message=>parentPort.postMessage(message),
});

parentPort.on('message',message=>{handle(message);});
