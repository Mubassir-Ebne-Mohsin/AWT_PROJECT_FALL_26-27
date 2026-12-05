import {parentPort,workerData} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {authorization} from './timing-r1-core.mjs';
import {createEchoWorkerHandlerV3} from './timing-r1-workers-v3.mjs';

// Physical worker entry (V3): refuses execution unless explicit physical authorization is present.
authorization(workerData?.receipt,{physical:true});

const handle=createEchoWorkerHandlerV3({
 generation:workerData.generation,
 now:()=>performance.now(),
 timeOrigin:performance.timeOrigin,
 send:message=>parentPort.postMessage(message),
});

parentPort.on('message',message=>{handle(message);});
