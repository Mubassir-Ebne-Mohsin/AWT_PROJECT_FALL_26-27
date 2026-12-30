import {parentPort,workerData} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {authorization} from './timing-r1-core.mjs';
import {GuardedHostSamplerV2} from './timing-r1-native-v2.mjs';
import {createResourceWorkerHandlerV2} from './timing-r1-workers-v2.mjs';

// Physical worker entry (V2): refuses execution unless explicit physical authorization is present.
// GuardedHostSamplerV2 further fails closed unless a verifiable OS containment provider is supplied.
authorization(workerData?.receipt,{physical:true});

const sampler=new GuardedHostSamplerV2({
 kind:'physical',
 receipt:workerData.receipt,
 containment:null,
 role:'common',
 generation:workerData.generation,
 systemRoot:workerData.systemRoot,
 platform:workerData.platform,
});

const handle=createResourceWorkerHandlerV2({
 generation:workerData.generation,
 sampler,
 now:()=>performance.now(),
 timeOrigin:performance.timeOrigin,
 setTimer:setTimeout,
 clearTimer:clearTimeout,
 send:message=>parentPort.postMessage(message),
});

parentPort.on('message',message=>{void handle(message);});
