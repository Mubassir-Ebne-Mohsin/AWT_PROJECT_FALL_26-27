/** Syntax-valid source-fault mutation checker for the R1/R2 corrected stack (V3/V4/V6/V7).
 * Mutates only temporary copies in os.tmpdir(); explicitly distinguishes JS behavioral faults
 * (each checked with node --check) from native C# TEXT assertions; never overwrites prior audit files. */
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';

const ROOT=resolve(fileURLToPath(new URL('../../..',import.meta.url)));
const LIB_DIR=join(ROOT,'calibration','region-lab','lib');
const NATIVE_DIR=join(ROOT,'calibration','region-lab','native');
const TEST_FILE=join(ROOT,'calibration','region-lab','test','pgcpu1-typed-host-v3','r1-r2-corrections.test.mjs');
const AUDIT_DIR=join(ROOT,'docs','audit','region-lab-calibration-2026-11-28','pgcpu1-typed-host-r1-r2-20261206');

const NEW_MJS=[
 'pgcpu1-normal-stop-profile-v1.mjs',
 'pgcpu1-acquisition-private-pipe-v7.mjs',
 'pgcpu1-acquisition-host-provider-v7.mjs',
 'pgcpu1-coverage-capture-v4.mjs',
 'pgcpu1-coverage-provider-lifecycle-v7.mjs',
 'pgcpu1-observer-provider-bridge-v4.mjs',
 'pgcpu1-message-transport-v2.mjs',
 'pgcpu1-typed-runtime-worker-v2.mjs',
 'pgcpu1-typed-campaign-session-v4.mjs',
 'pgcpu1-typed-parent-entry-v3.mjs',
 'pgcpu1-typed-campaign-result-v3.mjs',
 'pgcpu1-typed-campaign-cell-v4.mjs',
 'pgcpu1-observed-campaign-v5.mjs'
];
const NEW_MJS_SET=new Set(NEW_MJS);

const FAULTS=[
 // R1 / F2: Declared, armed, observed, retained pgctl-stop normal shutdown
 {id:'R1-01-skip-normal-stop-contract-hash',file:'pgcpu1-acquisition-private-pipe-v7.mjs',
  find:"demand(result.planSha256===p.planSha256&&result.normalStopSha256===ns.normalStopSha256&&result.complete===false&&result.nativePending===true,'PIPE_PLAN_ACK');",
  replace:"demand(result.planSha256===p.planSha256&&result.complete===false&&result.nativePending===true,'PIPE_PLAN_ACK');"},
 {id:'R1-02-skip-normal-stop-lease-check-in-provider',file:'pgcpu1-acquisition-host-provider-v7.mjs',
  find:"demand(stopSlot&&stopSlot.profile==='pgctl-stop'&&stopSlot.identity,'PROVIDER_NORMAL_STOP_LEASE');",
  replace:"/* fault: skip normal stop lease check */"},
 {id:'R1-03-ignore-normal-stop-fallback-flag',file:'pgcpu1-acquisition-host-provider-v7.mjs',
  find:"demand(r.mode===mode&&normalOk&&markerOk&&r.fallbackJobTerminated===false&&r.stopped===true&&r.pidFileAbsent===true&&r.listenerAbsent===true&&r.postmasterExited===true,'PROVIDER_STOP_PROOF');",
  replace:"demand(r.mode===mode&&normalOk&&markerOk&&r.stopped===true&&r.pidFileAbsent===true&&r.listenerAbsent===true&&r.postmasterExited===true,'PROVIDER_STOP_PROOF');"},
 {id:'R1-04-skip-pgctl-stop-tdh-cleanup-root-join',file:'pgcpu1-coverage-capture-v4.mjs',
  find:"const n=lifetimes.find(x=>key(x.identity)===key(d));demand(n,'CAPTURE_UNKNOWN_IDENTITY');",
  replace:"const n=lifetimes.find(x=>key(x.identity)===key(d));if(!n)continue;"},
 {id:'R1-05-drop-pgctl-stop-job-count-check',file:'pgcpu1-coverage-provider-lifecycle-v7.mjs',
  find:"demand(allExpectedJobs.length===history.length&&input.histories.length===history.length,'LIFECYCLE_JOB_COUNT');",
  replace:"/* fault: drop job count check */"},
 {id:'R1-06-skip-normal-stop-journal-validation',file:'pgcpu1-typed-parent-entry-v3.mjs',
  find:"const normalStopOk=plannedEmergency||Boolean(normalStopProof?.metadataConsistent===true&&stopped?.normalShutdownInvoked===true&&stopped.normalShutdownExitCode===0&&stopped.fallbackJobTerminated===false&&stopped.normalStopLaunchKey===normalStopProof.launchKey&&same(stopped.normalStopIdentity,normalStopProof.identity));",
  replace:"const normalStopOk=true;"},
 {id:'R1-07-native-reintroduce-using-disposed-normal-stop',file:'pgcpu1-acquisition-private-host-v6.cs',native:true,
  find:'Need(stopLease.ProfileId == "pgctl-stop", "NORMAL_STOP_PROFILE");',
  replace:'using (HeldLaunch stopLease2 = null) { } Need(stopLease.ProfileId == "pgctl-stop", "NORMAL_STOP_PROFILE");'},
 {id:'R1-08-native-hide-fallback-termination-flag',file:'pgcpu1-acquisition-private-host-v6.cs',native:true,
  find:'fallbackJobTerminated = true;',
  replace:'fallbackJobTerminated = false;'},

 // R2 / F4: Real PgCpu1MessageTransport V1 observed expected-close adapter
 {id:'R2-01-globally-clear-failed-on-unexpected-close',file:'pgcpu1-message-transport-v2.mjs',
  find:"if(!this.#expectedCloseArmed){\n       this.#unexpectedClose=true;",
  replace:"if(false&&!this.#expectedCloseArmed){\n       this.#unexpectedClose=true;"},
 {id:'R2-02-ignore-messageerror-protocol-failure',file:'pgcpu1-message-transport-v2.mjs',
  find:"this.#protocolFailure=true;\n      this.#failureReason??='MESSAGE_ERROR';",
  replace:"this.#protocolFailure=false;\n      this.#failureReason??='MESSAGE_ERROR';"},
 {id:'R2-03-skip-identity-check-on-expected-close',file:'pgcpu1-message-transport-v2.mjs',
  find:"check(sameIdentity(identity,this.#expectedIdentity),'IDENTITY');",
  replace:"/* fault: skip identity check */"},
 {id:'R2-04-skip-port-close-join-timeout',file:'pgcpu1-message-transport-v2.mjs',
  find:"this.#portCloseJoinTimedOut=true;\n      this.#failureReason??='PORT_CLOSE_JOIN_TIMEOUT';",
  replace:"this.#portCloseJoinTimedOut=false;\n      this.#failureReason??='PORT_CLOSE_JOIN_TIMEOUT';"},
 {id:'R2-05-do-not-arm-expected-close-before-terminate',file:'pgcpu1-typed-runtime-worker-v2.mjs',
  find:"clients.transport.beginExpectedClose({identity,deadlineParentMs:cutoff});",
  replace:"/* fault: skip beginExpectedClose before terminate */"},
 {id:'R2-06-default-worker-exit-code-zero',file:'pgcpu1-typed-campaign-session-v4.mjs',
  find:"exitCode:exitRec&&exitRec.threadId===worker.identity.threadId&&Number.isSafeInteger(exitRec.code)?exitRec.code:null,",
  replace:"exitCode:0,"},
 {id:'R2-07-ignore-transport-failed-in-session-scope',file:'pgcpu1-typed-campaign-session-v4.mjs',
  find:"t.transportEvidenceVerified===true&&t.transportFailed===false&&t.portClosed===true",
  replace:"t.transportEvidenceVerified===true&&t.portClosed===true"},

 // Preserved F1/F3/F5 checks on V3/V4/V7
 {id:'F1-clone-source-binding-in-session-v4',file:'pgcpu1-typed-campaign-session-v4.mjs',
  find:'sourceBinding:sourceBinding??null',
  replace:'sourceBinding:sourceBinding?structuredClone(sourceBinding):null'},
 {id:'F3-skip-adopt-marker-fileid-in-provider-v7',file:'pgcpu1-acquisition-host-provider-v7.mjs',
  find:'r.markerFileId===preparedMarkerFileId&&r.identity.imageSha256===p.postgresImage.sha256',
  replace:'r.identity.imageSha256===p.postgresImage.sha256'},
 {id:'F5-synthesize-emergency-verified-in-entry-v3',file:'pgcpu1-typed-parent-entry-v3.mjs',
  find:"emergencyProofSummary={verified:false,pending:true,reason:'EMERGENCY_EVIDENCE_PENDING',originalFileUnavailable:false,normalCapabilityRevoked:true,proofSha256:null,completedMs};",
  replace:"emergencyProofSummary={verified:true,pending:false,reason:'EMERGENCY_EVIDENCE_PENDING',originalFileUnavailable:false,normalCapabilityRevoked:true,proofSha256:sha(enc(emergencyRun)),completedMs};"}
];

function rewriteImports(src){
 return src.replace(/(from\s+['"])\.\/(pgcpu1-[^'"]+\.mjs)(['"])/g,(m,pre,name,post)=>{
  if(NEW_MJS_SET.has(name))return m;
  return `${pre}${pathToFileURL(join(LIB_DIR,name)).href}${post}`;
 });
}

const results=[];
for(const fault of FAULTS){
 const dir=mkdtempSync(join(tmpdir(),'sf-typed-host-v3-fault-'));
 try{
  const tmpLib=join(dir,'lib'),tmpNative=join(dir,'native');
  mkdirSync(tmpLib,{recursive:true});mkdirSync(tmpNative,{recursive:true});
  for(const name of NEW_MJS){
   let src=readFileSync(join(LIB_DIR,name),'utf8');
   if(!fault.native&&name===fault.file){
    if(!src.includes(fault.find))throw Error(`Mutation target missing for ${fault.id} in ${name}`);
    src=fault.replaceAll?src.replaceAll(fault.find,fault.replace):src.replace(fault.find,fault.replace);
   }
   writeFileSync(join(tmpLib,name),rewriteImports(src),'utf8');
  }
  for(const csName of ['pgcpu1-acquisition-kernel-v6.cs','pgcpu1-acquisition-private-host-v6.cs']){
   let src=readFileSync(join(NATIVE_DIR,csName),'utf8');
   if(fault.native&&csName===fault.file){
    if(!src.includes(fault.find))throw Error(`Mutation target missing for ${fault.id} in ${csName}`);
    src=fault.replaceAll?src.replaceAll(fault.find,fault.replace):src.replace(fault.find,fault.replace);
   }
   writeFileSync(join(tmpNative,csName),src,'utf8');
  }
  if(!fault.native){
   const syn=spawnSync(process.execPath,['--check',join(tmpLib,fault.file)],{encoding:'utf8',timeout:15000});
   if(syn.status!==0)throw Error(`Mutated JS failed syntax check for ${fault.id}: ${syn.stderr}`);
  }
  const env={
   ...process.env,
   TYPED_HOST_V3_NORMAL_STOP_URL:pathToFileURL(join(tmpLib,'pgcpu1-normal-stop-profile-v1.mjs')).href,
   TYPED_HOST_V3_PIPE_URL:pathToFileURL(join(tmpLib,'pgcpu1-acquisition-private-pipe-v7.mjs')).href,
   TYPED_HOST_V3_PROVIDER_URL:pathToFileURL(join(tmpLib,'pgcpu1-acquisition-host-provider-v7.mjs')).href,
   TYPED_HOST_V3_CAPTURE_URL:pathToFileURL(join(tmpLib,'pgcpu1-coverage-capture-v4.mjs')).href,
   TYPED_HOST_V3_LIFECYCLE_URL:pathToFileURL(join(tmpLib,'pgcpu1-coverage-provider-lifecycle-v7.mjs')).href,
   TYPED_HOST_V3_BRIDGE_URL:pathToFileURL(join(tmpLib,'pgcpu1-observer-provider-bridge-v4.mjs')).href,
   TYPED_HOST_V3_TRANSPORT_URL:pathToFileURL(join(tmpLib,'pgcpu1-message-transport-v2.mjs')).href,
   TYPED_HOST_V3_WORKER_URL:pathToFileURL(join(tmpLib,'pgcpu1-typed-runtime-worker-v2.mjs')).href,
   TYPED_HOST_V3_SESSION_URL:pathToFileURL(join(tmpLib,'pgcpu1-typed-campaign-session-v4.mjs')).href,
   TYPED_HOST_V3_ENTRY_URL:pathToFileURL(join(tmpLib,'pgcpu1-typed-parent-entry-v3.mjs')).href,
   TYPED_HOST_V3_RESULT_URL:pathToFileURL(join(tmpLib,'pgcpu1-typed-campaign-result-v3.mjs')).href,
   TYPED_HOST_V3_CELL_URL:pathToFileURL(join(tmpLib,'pgcpu1-typed-campaign-cell-v4.mjs')).href,
   TYPED_HOST_V3_CAMPAIGN_URL:pathToFileURL(join(tmpLib,'pgcpu1-observed-campaign-v5.mjs')).href,
   TYPED_HOST_V3_KERNEL_CS_PATH:join(tmpNative,'pgcpu1-acquisition-kernel-v6.cs'),
   TYPED_HOST_V3_PRIVATE_CS_PATH:join(tmpNative,'pgcpu1-acquisition-private-host-v6.cs')
  };
  const run=spawnSync(process.execPath,['--test',TEST_FILE],{encoding:'utf8',env,timeout:30000});
  const combined=(run.stdout||'')+(run.stderr||'');
  const failed=run.status!==0;
  const timedOut=Boolean(run.error&&run.error.code==='ETIMEDOUT')||run.signal!==null;
  const cancelled=/cancelled [1-9]/.test(combined);
  const syntaxValid=!/SyntaxError/.test(combined);
  const importError=/ERR_MODULE_NOT_FOUND|ERR_IMPORT_ATTRIBUTE|ERR_UNSUPPORTED_ESM_URL_SCHEME/.test(combined);
  const detected=failed&&!timedOut&&!cancelled&&syntaxValid&&!importError;
  results.push({id:fault.id,file:fault.file,kind:fault.native?'native-text-only':'js-behavioral',exitCode:run.status,detected,timedOut,cancelled,syntaxValid,importError});
  if(!detected)console.error(`UNDETECTED FAULT ${fault.id}:\n${combined.slice(0,1200)}`);
 }finally{
  rmSync(dir,{recursive:true,force:true});
 }
}

const jsFaults=results.filter(r=>r.kind==='js-behavioral');
const nativeTextFaults=results.filter(r=>r.kind==='native-text-only');
const detectedCount=results.filter(r=>r.detected).length;
mkdirSync(AUDIT_DIR,{recursive:true});
const report={
 format:'pgcpu1-typed-host-r1-r2-source-faults-v1',
 total:results.length,
 detected:detectedCount,
 missed:results.length-detectedCount,
 jsBehavioralTotal:jsFaults.length,
 jsBehavioralDetected:jsFaults.filter(r=>r.detected).length,
 nativeTextOnlyTotal:nativeTextFaults.length,
 nativeTextOnlyDetected:nativeTextFaults.filter(r=>r.detected).length,
 allSyntaxValid:results.every(r=>r.syntaxValid),
 zeroTimeouts:results.every(r=>!r.timedOut),
 zeroCancelled:results.every(r=>!r.cancelled),
 zeroImportErrors:results.every(r=>!r.importError),
 complete:false,
 physicalQualified:false,
 results
};
writeFileSync(join(AUDIT_DIR,'source-faults.json'),JSON.stringify(report,null,2)+'\n','utf8');
console.log(JSON.stringify({total:report.total,detected:report.detected,missed:report.missed,jsBehavioral:`${report.jsBehavioralDetected}/${report.jsBehavioralTotal}`,nativeTextOnly:`${report.nativeTextOnlyDetected}/${report.nativeTextOnlyTotal}`,allSyntaxValid:report.allSyntaxValid,zeroTimeouts:report.zeroTimeouts,zeroCancelled:report.zeroCancelled}));
if(detectedCount!==results.length)process.exit(1);
