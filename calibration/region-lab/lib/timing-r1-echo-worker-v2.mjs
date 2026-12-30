import {parentPort,workerData} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {authorization} from './timing-r1-core.mjs';
import {createEchoWorkerHandlerV2} from './timing-r1-workers-v2.mjs';

// Physical worker entry (V2): refuses execution unless explicit physical authorization is present.
authorization(workerData?.receipt,{physical:true});

const handle=createEchoWorkerHandlerV2({
 generation:workerData.generation,
 now:()=>performance.now(),
 timeOrigin:performance.timeOrigin,
 send:message=>parentPort.postMessage(message),
});

parentPort.on('message',message=>{handle(message);});
