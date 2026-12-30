const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process'),{pathToFileURL}=require('node:url');
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE',audit=path.join(root,'docs/audit/region-lab-calibration-2026-11-28/lp1-native-integration-20261203');
const bind='timing-r2-lp1-native-binding.mjs',worker='timing-r2-lp1-native-persist-worker.mjs',persist='timing-r2-lp1-native-persistence.mjs';
const cases=[
 ['M01-registration',bind,"check(reg.format==='stressforge-lp1-native-registration-v1'&&reg.state==='independently-reviewed'&&reg.packetSha256===packetHash&&reg.runId===RUN,'LP1_REGISTRATION_PENDING');","check(true,'LP1_REGISTRATION_PENDING');",'NI02'],
 ['M02-owner-receipt',bind,"check(receipt.format==='stressforge-lp1-native-owner-receipt-v1'&&receipt.runId===RUN&&receipt.packetSha256===packetHash&&receipt.sourceInventorySha256===inventory&&receipt.nativeExecutionAuthorized===true&&receipt.attemptsAuthorized===1&&receipt.automaticRetry===false&&receipt.rebuildAuthorized===false,'LP1_EXACT_OWNER_RECEIPT_REQUIRED');","check(true,'LP1_EXACT_OWNER_RECEIPT_REQUIRED');",'NI02'],
 ['M03-source-pin',bind,"check(/^[a-f0-9]{64}$/.test(h)&&fileSha(root,p)===h,'LP1_SOURCE_PIN:'+p);","check(true,'LP1_SOURCE_PIN:'+p);",'NI02'],
 ['M04-host-gate',bind,"check(Number.isFinite(host?.availableMiB)&&host.availableMiB>=BOUNDS.minPreflightMiB&&Number.isSafeInteger(host.logicalCpus)&&host.logicalCpus>=BOUNDS.minCpus,'LP1_HOST_NOT_READY');","check(true,'LP1_HOST_NOT_READY');",'NI03'],
 ['M05-marker',bind,"fs.writeFileSync(path.join(output,NAMESPACE.marker),bytes,{flag:'wx'});","/* mutation: omit start marker */",'NI04'],
 ['M06-one-transport',bind,"check(!spawned,'LP1_TRANSPORT_ALREADY_USED');","check(true,'LP1_TRANSPORT_ALREADY_USED');",'NI04'],
 ['M07-runtime',bind,"check(same(packet.runtime,runtime()),'LP1_RUNTIME_CHANGED');","check(true,'LP1_RUNTIME_CHANGED');",'NI02'],
 ['M08-cleanup-debt',persist,"if(phase?.cleanupProof?.cleanupComplete!==true||phase?.cleanupProof?.unresolvedContainers!==0)","if(false)",'NI10'],
 ['M09-byte-hash',worker,"digest(bytes)===manifest.files[file].sha256","true",'NI11'],
 ['M10-timeout-result',persist,"{verified:false,error:'LP1_PERSISTENCE_TIMEOUT'}","{verified:true}",'NI09'],
 ['M11-unknown-power',persist,"s.acPower!==true||s.reasons?.some","s.reasons?.some",'NI15'],
 ['M12-drop-accounting','timing-r2-lp1-native-observer.mjs',"this.lp1DroppedBytes+=Math.max(0,length-(this.lpBytes-before))","this.lp1DroppedBytes+=0",'NI16'],
 ['M13-wire-proof-replay',worker,'if(attribution){','if(false){','NI17'],
 ['M14-child-start-error','timing-r2-lp1-native-observer.mjs',"this.fault('LP1_CHILD_START_ERROR');this.triggerProtocolFault('LP1_CHILD_START_ERROR');","/* mutation: ignore async child error */",'NI18'],
 ['M15-partial-start-debt','timing-r2-lp1-native-phase1.mjs','brokerStarted ||= broker.lp1StartAttempted === true || broker.child !== null;','/* mutation: forget partial start */','NI19'],
 ['M16-sample-wire-link',worker,'b.launched===Number.isFinite(sample.queryLaunchRequestedAt)&&','true&&','NI20'],
 ['M17-wire-power',worker,'parsed.acPower===sample.acPower','true','NI21']
];
fs.mkdirSync(path.join(audit,'mutations-v5'),{recursive:true});const results=[];
for(const[id,file,from,to,pattern]of cases){const spec=path.join(audit,'mutations-v5',id+'.json');fs.writeFileSync(spec,JSON.stringify({file,from,to,pattern}));const r=spawnSync(process.execPath,['--import',pathToFileURL(path.join(__dirname,'lp1-mutation-hook.mjs')).href,'--test','--test-name-pattern',pattern,'calibration/region-lab/test/timing-r2-lp1-native-integration.test.mjs'],{cwd:root,encoding:'utf8',env:{...process.env,SF_LP1_MUTATION_FILE:spec},timeout:30000,windowsHide:true});const out=r.stdout+r.stderr;fs.writeFileSync(path.join(audit,'mutations-v5',id+'.log'),out);const caught=r.status===1&&!r.error&&/AssertionError|ERR_ASSERTION/.test(out)&&!out.includes('MUTATION_ANCHOR_MISSING');results.push({id,caught,exitCode:r.status,timedOut:r.error?.code==='ETIMEDOUT'});console.log(id+': '+(caught?'ASSERTION_CAUGHT':'NOT_CAUGHT'));}
fs.writeFileSync(path.join(audit,'mutation-results-v5.json'),JSON.stringify({nativeExecuted:false,results},null,2));if(results.some(r=>!r.caught))process.exitCode=1;
