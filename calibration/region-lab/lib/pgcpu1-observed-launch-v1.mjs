import {Worker,MessageChannel} from 'node:worker_threads';
import {PgCpu1MessageTransport} from './pgcpu1-message-transport-v1.mjs';
import {attachPgCpu1PowerService} from './pgcpu1-power-port-v1.mjs';
import {createPgCpu1ParentBrokerCutoff} from './pgcpu1-parent-broker-cutoff-v1.mjs';
import {assertPgCpu1CellPermit,issuePgCpu1ChildTicket,closePgCpu1Cell,pgCpu1CellInput,pgCpu1ChildRevocationBuffer} from './pgcpu1-execution-authority-v1.mjs';
import {pgCpu1Hash} from './pgcpu1-spec-v1.mjs';
const check=(v,c)=>{if(!v)throw new Error(`PGCPU1_LAUNCH_${c}`);};
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[a-z0-9-]{16,80}$/.test(x);

/** Concrete Worker/MessageChannel and frozen V5 method bindings. Real Worker
 * construction is closed by the existing physical gate; tests inject Worker.
 * Cluster preparation is separate from the 5s launch phase and must be recorded. */
export function createPgCpu1ObservedLaunch({executionPermit,mode,context,ownerPid,launchToken,broker,cluster,binding,inventoryBytes,inventorySha256,readBytes,entryPath,entrySha256,brokerSha256,rootIds,now,WorkerClass=Worker,MessageChannelClass=MessageChannel,setTimer=setTimeout,clearTimer=clearTimeout,verifyBinding,runtimeHooks}){
  check(runtimeHooks&&['intent','bind','helperStart','helperEnd','beforeExposure','afterDrain','close'].every(k=>typeof runtimeHooks[k]==='function'),'RUNTIME_HOOKS');
  const authority=assertPgCpu1CellPermit(executionPermit,{action:'launch',native:WorkerClass===Worker,context});const entry=pgCpu1CellInput(executionPermit,'worker-entry');check(entrySha256===entry.sha256&&entryPath===entry.absolutePath,'ENTRY_PIN');check(inventorySha256===pgCpu1CellInput(executionPermit,'native-inventory').sha256&&binding.manifestSha256===pgCpu1CellInput(executionPermit,'source-closure').sha256&&JSON.stringify(rootIds)===JSON.stringify(executionPermit.plan.roots.map(r=>r.id)),'CONFIGURATION_PIN');check((authority.testOnly||WorkerClass===Worker)&&ownerPid===executionPermit.ownerPid&&launchToken===executionPermit.launchToken,'AUTHORITY_IDENTITY');
  check(mode==='source-engineering'&&id(launchToken)&&sha(entrySha256)&&sha(brokerSha256)&&sha(inventorySha256)&&typeof readBytes==='function'&&pgCpu1Hash(readBytes(entryPath))===entrySha256&&broker.now===now&&typeof verifyBinding==='function'&&cluster&&broker.provenance?.brokerBinarySha256===brokerSha256&&broker.provenance?.helperBinarySha256===binding.runtime.helperSha256,'CONFIG');
  const threads=new Map(),helpers=new Map(),powerServices=[];const cleanupTasks=[];let meta=null,closing=false,cutoff=null,stopped=null,stopPromise=null,verifyPromise=null,brokerIdentity=null,brokerExit=null,sequence=0,lock=null,launchStarted=false;
  const clock=()=>{const t=now();check(Number.isFinite(t)&&t>=0&&t<=1e9,'CLOCK');return t;};
  const active=()=>check(!closing,'CLOSING');
  const helperProof=(b,p)=>{check(p?.ok===true&&p.exited===true&&p.verified===true&&p.rootExited===true&&p.descendantsChecked===true&&p.assignedCount===0&&p.inBudget===true&&p.pid===b.pid&&p.containerId===b.containerId&&p.identityToken===b.identityToken&&p.reason===null&&Array.isArray(p.remainingPids)&&p.remainingPids.length===0,'HELPER_EXIT');};
  const runPower=async request=>{
    active();assertPgCpu1CellPermit(executionPermit,{action:'helper',native:WorkerClass===Worker,context});check(clock()<request.deadlineParentMs,'POWER_DEADLINE');let output='',stderr='',entry=null,outputFault=false;
    const captureKey=`power-${++sequence}`;await runtimeHooks.intent('power-helper',{key:captureKey,scopeToken:context.scopeToken},{deadlineParentMs:request.deadlineParentMs});active();
    const handle=await broker.launchContainedQuery({scopeId:`${context.generation}-power-${sequence}`,profile:'power_status_v2_exact',role:'common',generation:context.generation,deadlineAt:request.deadlineParentMs,cleanupDeadlineEpochMs:null,
      onPreResume:async b=>{active();check(clock()<request.deadlineParentMs,'LATE_PRE_RESUME');const owned={...b,preExecutionBound:true};meta.registerHelper(request.requestId,owned);entry={requestId:request.requestId,binding:owned,handle:null,proof:null};helpers.set(b.scopeId,entry);entry.captureImageId=await runtimeHooks.helperStart(captureKey,owned,{deadlineParentMs:request.deadlineParentMs});active();},
      onChunk:(stream,chunk)=>{if(outputFault)return;if(typeof chunk!=='string'||!['stdout','stderr'].includes(stream)||Buffer.byteLength(output)+Buffer.byteLength(stderr)+Buffer.byteLength(chunk)>1024){outputFault=true;return;}if(stream==='stdout')output+=chunk;else stderr+=chunk;}
    });
    check(entry&&handle.pid===entry.binding.pid&&handle.containerId===entry.binding.containerId&&handle.identityToken===entry.binding.identityToken,'HANDLE');entry.handle=handle;
    const completion=await handle.completion;const proof=await handle.verifyExited({deadlineAt:cutoff??request.deadlineParentMs});helperProof(entry.binding,proof);if(!entry.proof){meta.finishHelper(request.requestId,entry.binding.scopeId,proof);entry.proof=structuredClone(proof);}
    await runtimeHooks.helperEnd(entry.captureImageId,proof,{deadlineParentMs:cutoff??request.deadlineParentMs});
    check(!outputFault&&completion?.exitCode===0&&completion.outputBudgetExceeded===false&&completion.protocolFault===false&&stderr===''&&/^Online(?:\r?\n)?$/.test(output),'POWER_RESULT');
    return {acPower:'Online',helperSha256:binding.runtime.helperSha256,proof:structuredClone(proof),binding:structuredClone(entry.binding),completion:structuredClone(completion),stdout:output,stderr,parentDomain:context.parentDomain,observedParentMs:clock()};
  };
  const startThread=async(role)=>{
    active();assertPgCpu1CellPermit(executionPermit,{action:role,native:WorkerClass===Worker,context});const channel=new MessageChannelClass(),power=role==='sampler'?new MessageChannelClass():null,nonce=`${launchToken}-${role}`;
    const captureKey=role==='worker'?'sql-worker':'resource-worker';await runtimeHooks.intent(captureKey,{key:captureKey,scopeToken:context.scopeToken},{deadlineParentMs:clock()+5000});active();
    const worker=new WorkerClass(entryPath,{workerData:{nonce,context:{...context,role}},env:{}});const cachedId=worker.threadId;
    check(Number.isSafeInteger(cachedId)&&cachedId>0,'THREAD_ID');const persistentRole=role==='worker'?'sql-worker':'resource-worker';
    const record={worker,threadId:cachedId,ownerPid,nonce,role:persistentRole,transport:null,exit:null,port:channel.port1,powerPort:power?.port1};threads.set(persistentRole,record);
    worker.once('exit',exitCode=>{record.exit={kind:'node-thread-exit',role:persistentRole,threadId:cachedId,ownerPid,launchToken:nonce,exitObserved:true,exitCode,unresolvedRpc:0};record.transport?.observeExit();});
    worker.on('error',()=>{record.error=true;});
    meta.registerPersistent(persistentRole,{kind:'node-thread',ownerPid,threadId:cachedId,launchToken:nonce,entrySha256,generation:context.generation,scopeToken:context.scopeToken});
    await runtimeHooks.bind(captureKey,{kind:'node-thread',ownerPid,threadId:cachedId,launchToken:nonce,entrySha256,generation:context.generation,scopeToken:context.scopeToken},{deadlineParentMs:clock()+5000});active();
    const wireContext={...context,role,remoteDomain:`${role}-clock`};record.transport=new PgCpu1MessageTransport({port:channel.port1,nonce,context:wireContext});
    if(power)powerServices.push(attachPgCpu1PowerService({port:power.port1,nonce,context:wireContext,runPower}));
    const ready=new Promise((resolve,reject)=>{worker.once('message',m=>{try{check(!closing&&m?.type==='pgcpu1-thread-ready'&&m.nonce===nonce&&m.threadId===cachedId&&m.ownerPid===ownerPid&&m.role===role&&m.generation===context.generation&&m.scopeToken===context.scopeToken,'READY');resolve();}catch(e){reject(e);}});worker.once('error',()=>reject(new Error('PGCPU1_LAUNCH_THREAD_ERROR')));worker.once('exit',()=>reject(new Error('PGCPU1_LAUNCH_EARLY_EXIT')));});
    worker.postMessage({type:'pgcpu1-activate',nonce,ticket:issuePgCpu1ChildTicket(executionPermit,{role,threadId:cachedId,nonce}),revocationBuffer:pgCpu1ChildRevocationBuffer(executionPermit),configuration:{nonce,context:wireContext,inventoryBytes,inventorySha256,ownerPid,expectedThreadId:cachedId,rootIds,helperSha256:binding.runtime.helperSha256},port:channel.port2,powerPort:power?.port2},[channel.port2,...(power?[power.port2]:[])]);
    await ready;return record.transport;
  };
  const tier=(label,fn)=>{const record={label,source:'pending',wrapper:'pending'};cleanupTasks.push(record);let timer=null,done=false,rearms=0,resolve;const wrapped=new Promise(r=>resolve=r);const finish=(ok,value)=>{if(done)return;done=true;if(timer!==null){try{clearTimer(timer);}catch{ok=false;}}record.wrapper=ok?'success':'error';resolve({ok,value});};const expire=()=>{try{if(clock()<cutoff&&++rearms<=32){timer=setTimer(expire,cutoff-clock());return;}}catch{}finish(false);};try{timer=setTimer(expire,Math.max(0,cutoff-clock()));}catch{finish(false);}Promise.resolve().then(()=>{check(clock()<cutoff,'TIER_DEADLINE');return fn();}).then(value=>{record.source='fulfilled';record.late=done;try{finish(clock()<cutoff,value);}catch{finish(false);}},()=>{record.source='rejected';finish(false);});return wrapped;};
  const stopScope=options=>{
    assertPgCpu1CellPermit(executionPermit,{action:'cleanup',context});let closeError=null;try{closePgCpu1Cell(executionPermit);}catch(e){closeError=e;cleanupTasks.push({label:'close-marker',source:'rejected',wrapper:'error'});}check(options.scopeToken===context.scopeToken&&cutoff===options.cutoffParentMs&&clock()<cutoff,'STOP_CONTEXT');closing=true;
    if(!stopPromise)stopPromise=(async()=>{
      await Promise.allSettled([...threads.values()].map(r=>r.transport?.waitUntilIdle({deadlineParentMs:cutoff-500,now:clock,setTimer,clearTimer})));
      const helperTasks=[...helpers.values()].filter(e=>!e.proof).map(e=>tier('helper',async()=>{if(e.handle)await e.handle.terminateOwnedTree({deadlineAt:cutoff});else await broker.terminateJob(e.binding.containerId,{deadlineAt:cutoff});const raw=e.handle?await e.handle.verifyExited({deadlineAt:cutoff}):await broker.verifyJob(e.binding.containerId,{deadlineAt:cutoff});const p=e.handle?raw:{...raw,pid:e.binding.pid,identityToken:e.binding.identityToken};helperProof(e.binding,p);if(!e.proof){meta.finishHelper(e.requestId,e.binding.scopeId,p);e.proof=p;}if(e.captureImageId)await runtimeHooks.helperEnd(e.captureImageId,p,{deadlineParentMs:cutoff});return p;}));
      const threadTasks=[...threads.values()].map(r=>tier('thread:'+r.role,async()=>{if(!r.exit){const exitCode=await r.worker.terminate();check(r.exit&&r.exit.exitCode===exitCode,'THREAD_EXIT_EVENT');}r.port.close();r.powerPort?.close();return r.exit;}));
      const pgTask=tier('postgres',()=>cluster.stop({cutoffParentMs:cutoff}));
      const brokerTask=tier('broker',()=>broker.shutdown({cleanupDeadlineEpochMs:broker.timeOrigin+cutoff}));
      const results=await Promise.all([...helperTasks,...threadTasks,pgTask,brokerTask]);const pgResult=results.at(-2),brokerResult=results.at(-1);
      powerServices.forEach(p=>p.close());if(!brokerResult.ok)broker.destroyStdinForEof?.();check(results.every(r=>r.ok)&&brokerExit&&brokerExit.exitCode===0,'CLEANUP_COMPONENT');
      const postgres=pgResult.value,shutdown=brokerResult.value;
      stopped={...context,cutoffParentMs:cutoff,observedParentMs:clock(),unresolvedContainers:0,threads:[...threads.values()].map(r=>({...r.exit,unresolvedRpc:r.transport.snapshot().pendingIds.length})),broker:{...brokerIdentity,childExitObserved:true,exitCode:brokerExit.exitCode,shutdown},postgres};
      if(closeError)throw closeError;return {scopeToken:context.scopeToken,runId:context.runId,cutoffParentMs:cutoff,stopped:true};
    })();return stopPromise;
  };
  const verifyScope=async options=>{check(options.scopeToken===context.scopeToken&&options.cutoffParentMs===cutoff&&stopPromise,'VERIFY_CONTEXT');await stopPromise;check(clock()<cutoff&&[...helpers.values()].every(h=>h.proof)&&powerServices.every(s=>s.snapshot().activeIds.length===0),'UNRESOLVED');return structuredClone(stopped);};
  return {ownerPid,verifyBinding,runtimeHooks,
    async launch(m){check(!launchStarted&&!closing&&m.context.runId===context.runId&&m.binding.manifestSha256===binding.manifestSha256,'LAUNCH_CONTEXT');launchStarted=true;meta=m;
      check(cluster.identity?.kind==='managed-postgres','PREPARED_CLUSTER');m.registerPersistent('postgres',cluster.identity);
      active();await runtimeHooks.intent('broker',{key:'broker',scopeToken:context.scopeToken},{deadlineParentMs:clock()+5000});active();broker.start();check(broker.child&&Number.isSafeInteger(broker.pid)&&broker.pid>0,'BROKER_PROCESS');broker.child.once('exit',code=>{brokerExit={pid:broker.pid,exitCode:code};});
      const hello=await broker.hello(launchToken);active();check(hello?.brokerPid===broker.pid&&hello.protocolVersion===6&&hello.brokerVersion===5&&hello.sessionId===launchToken,'BROKER_HELLO');
      brokerIdentity={kind:'win32-broker-custodian',pid:broker.pid,launchToken,sessionId:launchToken,binarySha256:brokerSha256,protocolVersion:6,brokerVersion:5,generation:context.generation,scopeToken:context.scopeToken};m.registerPersistent('broker',brokerIdentity);await runtimeHooks.bind('broker',brokerIdentity,{deadlineParentMs:clock()+5000});active();
      lock=createPgCpu1ParentBrokerCutoff({broker,now,parentDomain:context.parentDomain,brokerParentDomain:context.parentDomain});
      const worker=await startThread('worker');active();const sampler=await startThread('sampler');active();
      return {manifestSha256:binding.manifestSha256,parentOwnedBrokerCount:1,resourceWorkerBrokerCount:0,workerSend:r=>worker.send(r),samplerSend:r=>sampler.send(r),stopOwned:o=>stopScope({...context,...o}),verifyOwned:o=>verifyScope({...context,...o})};
    },
    lockCutoff(options){check(options.scopeToken===context.scopeToken&&options.parentDomain===context.parentDomain&&(cutoff===null||cutoff===options.cutoffParentMs),'CUTOFF');cutoff=options.cutoffParentMs;closing=true;check(lock,'BROKER_NOT_READY');return lock(options);},
    stopScope,verifyScope,snapshot:()=>({closing,cutoffParentMs:cutoff,threads:[...threads.values()].map(r=>({threadId:r.threadId,ownerPid:r.ownerPid,role:r.role,exit:r.exit})),helperCount:helpers.size,activeHelpers:[...helpers.values()].filter(h=>!h.proof).length,cleanupTasks:structuredClone(cleanupTasks),brokerIdentity,brokerExit,cluster:cluster.snapshot?.()??null,activeHelperScopes:[...helpers.values()].filter(h=>!h.proof).map(h=>structuredClone(h.binding)),physicalExecutionAuthorized:false})
  };
}
