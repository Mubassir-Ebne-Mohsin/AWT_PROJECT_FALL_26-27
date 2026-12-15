const fs=require('fs'),path=require('path'),{spawnSync}=require('child_process'),crypto=require('crypto');
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE',src=path.join(root,'calibration/region-lab/stage9-qualification'),out=path.join(__dirname,'watchdog-fault-evidence');fs.mkdirSync(out,{recursive:true});
const names=fs.readdirSync(src).filter(n=>n.endsWith('.mjs')),sources=Object.fromEntries(names.map(n=>[n,fs.readFileSync(path.join(src,n),'utf8')]));
const W='external-watchdog-v4.mjs',E='watchdog-workload-endpoint-v4.mjs',P='watchdog-system-ports-v4.mjs',V='supervised-live-cell-v4.mjs';
const cases=[
 ['stall-detection-removed',W,[["if(helloSeen&&t-lastBeatMs>limits.heartbeatStaleMs){end('EVENT_LOOP_STALL');return;}","if(false){end('EVENT_LOOP_STALL');return;}"]]],
 ['stall-threshold-loosened',W,[["t-lastBeatMs>limits.heartbeatStaleMs","t-lastBeatMs>limits.heartbeatStaleMs*100"]]],
 ['acquisition-cutoff-removed',W,[["if(!acquired&&endReason===null)end('ACQUISITION_CUTOFF')","if(false)end('ACQUISITION_CUTOFF')"]]],
 ['execution-cutoff-removed',W,[["if(endReason===null)end('EXECUTION_CUTOFF')","if(false)end('EXECUTION_CUTOFF')"]]],
 ['unverified-snapshot-accepted',W,[["snap.verified!==true||",""]]],
 ['descendant-tracking-disabled',W,[["e.parentPid===p.pid&&e.createdAt>=p.createdAt","e.parentPid===p.pid&&false"]]],
 ['pid-reuse-ignores-creation-time',W,[["const key=e=>e.pid+':'+e.createdAt;","const key=e=>e.pid+'';"]]],
 ['contradictions-not-blocking-closure',W,[["processesClosed&&contradictions.length===0&&timers.size===0","processesClosed&&timers.size===0"]]],
 ['capacity-release-without-persistence',W,[["result.capacityMayBeReleased=closureVerified&&persisted;","result.capacityMayBeReleased=closureVerified;"]]],
 ['durable-ack-ignored',W,[["persisted=r?.durable===true;","persisted=true;"]]],
 ['intent-persist-failure-ignored',W,[["await bounded(()=>persist.record('intent',{runId,nonce,planSha256,cutoffs,selfPid}),Math.min(cutoffs.setupCutoffMs,t0+limits.persistMs),'INTENT_PERSIST');","await bounded(()=>persist.record('intent',{runId,nonce,planSha256,cutoffs,selfPid}),Math.min(cutoffs.setupCutoffMs,t0+limits.persistMs),'INTENT_PERSIST').catch(()=>{});"]]],
 ['foreign-nonce-accepted',W,[["if(m.runId!==runId||m.nonce!==nonce){counters.foreign++;return;}","if(m.runId!==runId){counters.foreign++;return;}"]]],
 ['pid-mismatch-ignored',W,[["if(rootPid===null||m.pid!==rootPid){contradictions.push('MESSAGE_PID_MISMATCH');end('OWNERSHIP_CONTRADICTION');return;}","if(rootPid===null||m.pid!==rootPid){return;}"]]],
 ['duplicate-sequence-accepted',W,[["if(m.seq<=seq){","if(m.seq<seq){"]]],
 ['late-done-after-force-unflagged',W,[["if(m.kind==='done'&&forced)contradictions.push('DONE_AFTER_FORCE');",""]]],
 ['child-unclean-claim-ignored',W,[["if(childDone&&childDone.claimsCleanup!==true){contradictions.push('CHILD_REPORTED_UNCLEAN');}",""]]],
 ['survivor-kill-skipped',W,[["if(survivors)for(const s of survivors)if(s.pid!==rootPid)try{","if(false)for(const s of survivors)if(s.pid!==rootPid)try{"]]],
 ['closure-without-empty-proof',W,[["if(alive.length===0){verified=true;break;}","{verified=true;break;}"]]],
 ['self-supervision-allowed',W,[["handle.pid===selfPid||",""]]],
 ['clock-invalid-ignored',W,[["if(!clockValid)verified=false;",""]]],
 ['marker-reconciliation-disabled',W,[["for(const e of entries)if(e.marker===nonce&&!tracked.has(key(e))){","for(const e of entries)if(false&&e.marker===nonce&&!tracked.has(key(e))){"]]],
 ['graceful-stop-not-sent',W,[["handle.send({v:1,kind:'stop',runId,nonce});",""]]],
 ['message-budget-ignored',W,[["if(++counters.messages>limits.maxMessages){contradictions.push('MESSAGE_BUDGET');end('MESSAGE_BUDGET');return;}","++counters.messages;"]]],
 ['endpoint-heartbeat-chain-broken',E,[["beat(Math.max(next+heartbeatIntervalMs,clock.now()));",""]]],
 ['endpoint-stop-ignores-run-id',E,[["m.runId===runId&&",""]]],
 ['port-kill-skips-identity-check',P,[["if(!snap.entries.some(e=>e.pid===pid&&e.createdAt===createdAt))return;",""]]],
 ['port-spawn-uses-shell',P,[["shell:false,detached:false","shell:true,detached:false"]]],
 ['declaration-limits-unchecked',V,[["!same(w.limits,watchdogLimits)||",""]]],
 ['acquired-phase-reported-early',V,[["endpoint.phase('acquiring');const owner=await provider.prepare(args);endpoint.phase('acquired');","endpoint.phase('acquiring');endpoint.phase('acquired');const owner=await provider.prepare(args);"]]],
 ['persistence-sink-diverged',V,[["fs.openSync(file,'wx')","fs.openSync(file,'w')"]]],
 ['snapshot-polling-every-heartbeat',W,[["if(lastSnapshotMs===null||t-lastSnapshotMs>=limits.snapshotIntervalMs)pollSnapshot();","pollSnapshot();"]]],
 ['orphan-parent-link-skipped',W,[["if(rootPid!==null&&![...tracked.values()].some(x=>x.root))for(const e of entries)if(e.parentPid===rootPid","if(false)for(const e of entries)if(e.parentPid===rootPid"]]],
 ['root-identity-gap-ignored',W,[["if(spawned&&![...tracked.values()].some(x=>x.root))contradictions.push('ROOT_IDENTITY_NEVER_ESTABLISHED');",""]]],
 ['ports-extra-args-unvalidated',P,[["extraArgs.some(a=>typeof a!=='string'||!/^--[a-z-]+=[^\\s\"']{1,260}$/.test(a))","false"]]],
 ['eval-ignores-closure','runtime-qualification-cases-v4.mjs',[["if(result.closureVerified!==x.closureVerified)failures.push('CLOSURE');",""]]],
 ['eval-ignores-descendants','runtime-qualification-cases-v4.mjs',[["if(x.minDescendantsSeen!==undefined&&(","if(false&&("]]],
 ['eval-detection-latency-unbounded','runtime-qualification-cases-v4.mjs',[["if(x.maxDetectionMs!==undefined&&!(","if(false&&!("]]],
 ['suite-continues-after-failure','runtime-qualification-cases-v4.mjs',[["if(!evaluation.pass)stopped=def.id;",""]]],
 ['gate-accepts-inactive-receipt','runtime-qualification-gate-v4.mjs',[["if(receipt.status!=='ACTIVE')throw Error('QUALIFICATION_RECEIPT_NOT_ACTIVE');",""]]],
 ['gate-allows-automatic-retry','runtime-qualification-gate-v4.mjs',[["receipt.automaticRetry!==false||",""]]],
 ['gate-skips-source-hash','runtime-qualification-gate-v4.mjs',[["if(sha(fs.readFileSync(inside(root,row.path)))!==row.sha256)throw Error('QUALIFICATION_SOURCE_CHANGED');",""]]],
 ['attempt-ledger-reusable','runtime-qualification-gate-v4.mjs',[["fs.openSync(permit.ledgerFile,'wx')","fs.openSync(permit.ledgerFile,'w')"]]],
 ['main-consumes-after-suite','runtime-qualification-main-v4.mjs',[["consumeQualificationAttempt(permit);\n  const evidenceDir","const evidenceDir"],["fs.writeFileSync(path.join(evidenceDir,'suite.json')","consumeQualificationAttempt(permit);fs.writeFileSync(path.join(evidenceDir,'suite.json')"]]],
 ['workload-lifetime-unbounded','runtime-qualification-workload-v4.mjs',[["host.after(workloadBounds.maxLifetimeMs,()=>host.exit(3));",""]]],
 ['workload-block-unbounded','runtime-qualification-workload-v4.mjs',[["host.block(workloadBounds.maxBlockMs)","host.block(1e9)"]]],
 ['workload-hang-mode-starts-endpoint','runtime-qualification-workload-v4.mjs',[["if(mode==='hang-before-hello')return;",""]]],
];
const tests=['external-watchdog-v4.test.mjs','external-watchdog-integration-v4.test.mjs','runtime-qualification-v4.test.mjs'];
function run(name,fault){const dir=path.join(out,name);fs.mkdirSync(dir,{recursive:true});for(const n of names){let code=sources[n];if(fault&&n===fault[1])for(const [from,to] of fault[2]){if(!code.includes(from))throw Error('FAULT_NOT_FOUND:'+name);code=code.split(from).join(to);}fs.writeFileSync(path.join(dir,n),code);}
 if(fault&&spawnSync(process.execPath,['--check',path.join(dir,fault[1])],{encoding:'utf8'}).status!==0)throw Error('INVALID_MUTANT:'+name);
 const r=spawnSync(process.execPath,['--test','--test-concurrency=1','--test-reporter=tap',...tests.map(n=>path.join(dir,n))],{encoding:'utf8',timeout:240000,maxBuffer:16*1024*1024}),log=(r.stdout||'')+(r.stderr||'');fs.writeFileSync(path.join(dir,'result.log'),log);
 return{name,exit:r.status,syntaxValid:true,pass:Number(log.match(/# pass (\d+)/)?.[1]||0),fail:Number(log.match(/# fail (\d+)/)?.[1]||0),assertions:(log.match(/code: 'ERR_ASSERTION'/g)||[]).length};}
const baseline=run('baseline');if(baseline.exit!==0)throw Error('BASELINE_FAILED:'+JSON.stringify(baseline));
const results=[];for(const c of cases){const r=run(c[0],c);results.push(r);console.log(JSON.stringify(r));}
const unchanged=names.every(n=>fs.readFileSync(path.join(src,n),'utf8')===sources[n]),detected=results.filter(r=>r.exit===1&&r.fail>0&&r.fail<=r.assertions).length,accepted=unchanged&&detected===cases.length;
fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({baseline,results,unchanged,detected,total:cases.length,accepted,undetected:results.filter(r=>!(r.exit===1&&r.fail>0&&r.fail<=r.assertions)).map(r=>r.name)},null,2)+'\n');
console.log(JSON.stringify({accepted,detected,total:cases.length,unchanged}));process.exitCode=accepted?0:1;
