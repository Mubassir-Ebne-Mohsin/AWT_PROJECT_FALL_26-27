import {parentPort,workerData} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {authorization,ensure} from './timing-r1-core.mjs';
import {GuardedHostSamplerV3} from './timing-r1-native-v3.mjs';
import {createResourceWorkerHandlerV3} from './timing-r1-workers-v3.mjs';
import {ResourceBrokerProxyV4} from './timing-r1-integration-v4.mjs';

authorization(workerData?.receipt,{physical:true});
ensure(workerData?.containmentPort,'CONTAINMENT_PORT_REQUIRED');
const proxy=new ResourceBrokerProxyV4({port:workerData.containmentPort});
const sampler=new GuardedHostSamplerV3({kind:'physical',receipt:workerData.receipt,containment:proxy,
 role:'common',generation:workerData.generation,systemRoot:workerData.systemRoot,platform:workerData.platform,
 now:()=>performance.now(),timeOrigin:performance.timeOrigin});
const handle=createResourceWorkerHandlerV3({generation:workerData.generation,sampler,
 now:()=>performance.now(),timeOrigin:performance.timeOrigin,setTimer:setTimeout,clearTimer:clearTimeout,
 send:m=>parentPort.postMessage(m),onClose:()=>proxy.close()});
parentPort.on('message',message=>{void handle(message);});
