import {parentPort,workerData} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {authorization,ensure} from './timing-r1-core.mjs';
import {defaultWin32ContainmentBackendV3,GuardedHostSamplerV3,WorkerContainmentBridgeV3} from './timing-r1-native-v3.mjs';
import {createResourceWorkerHandlerV3} from './timing-r1-workers-v3.mjs';

// Physical worker entry (V3):
// 1. Refuses execution unless explicit physical authorization is present.
// 2. Connects to the parent's ParentContainmentCoordinatorV3 over the transferred MessageChannel port
//    rather than passing a null containment backend.
// 3. Uses defaultWin32ContainmentBackendV3 unless an owner-approved backend module URL is explicitly supplied;
//    without an approved OS Job-Object backend, GuardedHostSamplerV3 fails closed before any spawn.
authorization(workerData?.receipt,{physical:true});
ensure(workerData?.containmentPort,'CONTAINMENT_PORT_REQUIRED');

let backend=defaultWin32ContainmentBackendV3();
if(typeof workerData.containmentBackendUrl==='string'&&workerData.containmentBackendUrl.length>0){
 const mod=await import(workerData.containmentBackendUrl);
 ensure(typeof mod.createContainmentBackend==='function','CONTAINMENT_BACKEND_FACTORY');
 backend=mod.createContainmentBackend({receipt:workerData.receipt,systemRoot:workerData.systemRoot,platform:workerData.platform});
}

const bridge=new WorkerContainmentBridgeV3({
 port:workerData.containmentPort,
 backend,
 receipt:workerData.receipt,
 kind:'physical',
 role:'common',
 generation:workerData.generation,
 now:()=>performance.now(),
 timeOrigin:performance.timeOrigin,
 setTimer:setTimeout,
 clearTimer:clearTimeout,
});

const sampler=new GuardedHostSamplerV3({
 kind:'physical',
 receipt:workerData.receipt,
 containment:bridge,
 role:'common',
 generation:workerData.generation,
 systemRoot:workerData.systemRoot,
 platform:workerData.platform,
 now:()=>performance.now(),
 timeOrigin:performance.timeOrigin,
});

const handle=createResourceWorkerHandlerV3({
 generation:workerData.generation,
 sampler,
 now:()=>performance.now(),
 timeOrigin:performance.timeOrigin,
 setTimer:setTimeout,
 clearTimer:clearTimeout,
 send:message=>parentPort.postMessage(message),
 onClose:()=>bridge.close(),
});

parentPort.on('message',message=>{void handle(message);});
