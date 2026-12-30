/** Syntax-valid source-fault mutation checker for the Stage 8 M4 same-host typed integration.
 * Mutates only temporary copies in os.tmpdir(); never modifies repo files, compiles native binaries,
 * or launches Workers/PostgreSQL. */
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';

const ROOT=resolve(fileURLToPath(new URL('../../..',import.meta.url)));
const LIB_DIR=join(ROOT,'calibration','region-lab','lib');
const NATIVE_DIR=join(ROOT,'calibration','region-lab','native');
const TEST_FILE=join(ROOT,'calibration','region-lab','test','pgcpu1-typed-host-v2','typed-host.test.mjs');
const REVIEW_TEST_FILE=join(ROOT,'calibration','region-lab','test','pgcpu1-typed-host-v2','review-corrections.test.mjs');
const AUDIT_DIR=join(ROOT,'docs','audit','region-lab-calibration-2026-11-28','pgcpu1-typed-host-20261206');

const NEW_MJS=[
 'pgcpu1-acquisition-private-pipe-v6.mjs',
 'pgcpu1-acquisition-host-provider-v6.mjs',
 'pgcpu1-coverage-provider-lifecycle-v6.mjs',
 'pgcpu1-observer-provider-bridge-v3.mjs',
 'pgcpu1-typed-runtime-collector-v2.mjs',
 'pgcpu1-typed-campaign-session-v3.mjs',
 'pgcpu1-typed-ownership-v2.mjs',
 'pgcpu1-observed-coordinator-v3.mjs',
 'pgcpu1-typed-campaign-result-v2.mjs',
 'pgcpu1-saved-cell-verifier-v2.mjs',
 'pgcpu1-typed-parent-entry-v2.mjs',
 'pgcpu1-typed-campaign-cell-v3.mjs',
 'pgcpu1-observed-campaign-v4.mjs'
];
const NEW_MJS_SET=new Set(NEW_MJS);

const FAULTS=[
 // Area 1: Private acquisition facade & observation/QPC bindings
 {id:'F01-drop-readiness-descriptor-protocol',file:'pgcpu1-typed-campaign-session-v3.mjs',
  find:"coordinatorOwnership:'typed-acquisition-v1',",replace:"coordinatorOwnership:'legacy-broker-v5',"},
 {id:'F02-skip-arm-before-create',file:'pgcpu1-observer-provider-bridge-v3.mjs',
  find:"demand(armed.has(request.launchKey)&&armed.get(request.launchKey).profile===request.profile,'OBSERVER_BRIDGE_UNARMED_CREATE');",replace:"/* fault: skip arm check */"},
 {id:'F03-allow-non-monotonic-qpc-sample',file:'pgcpu1-acquisition-private-pipe-v6.mjs',
  find:"if(n<lastSampledQpc)n=lastSampledQpc;",replace:"n=0n;"},

 // Area 2: Owned directory & held PostgreSQL descendant adoption
 {id:'F04-ignore-port-occupied-in-prepare-dir',file:'pgcpu1-acquisition-host-provider-v6.mjs',
  find:"r.ownerSha256===expectedMarker.sha256&&pathKey(r.dataDir)===pathKey(p.cluster.dataDir)&&r.portFree===true",replace:"r.ownerSha256===expectedMarker.sha256&&pathKey(r.dataDir)===pathKey(p.cluster.dataDir)"},
 {id:'F05-skip-held-descendant-verified-flag',file:'pgcpu1-acquisition-host-provider-v6.mjs',
  find:"same(r.ancestor,ancestor)&&r.heldDescendantVerified===true&&",replace:"same(r.ancestor,ancestor)&&"},
 {id:'F06-ignore-pg-image-sha-mismatch',file:'pgcpu1-acquisition-host-provider-v6.mjs',
  find:"r.identity.imageSha256===p.postgresImage.sha256&&",replace:"true&&"},
 {id:'F07-ignore-listener-absent-on-stop',file:'pgcpu1-acquisition-host-provider-v6.mjs',
  find:"r.pidFileAbsent===true&&r.listenerAbsent===true&&r.postmasterExited===true",replace:"r.pidFileAbsent===true&&r.postmasterExited===true"},

 // Area 3: Bounded power-output capture & per-helper Job evidence
 {id:'F08-weaken-power-output-1024-cap',file:'pgcpu1-acquisition-host-provider-v6.mjs',
  find:"demand(Number.isSafeInteger(maxBytes)&&maxBytes>0&&maxBytes<=1024,'PROVIDER_POWER_CAP');",replace:"demand(Number.isSafeInteger(maxBytes)&&maxBytes>0&&maxBytes<=65536,'PROVIDER_POWER_CAP');"},
 {id:'F09-allow-non-power-lease-output-read',file:'pgcpu1-acquisition-host-provider-v6.mjs',
  find:"demand(slot&&slot.profile==='power-helper'&&slot.identity&&same(slot.identity,identity),'PROVIDER_POWER_LEASE');",replace:"demand(slot&&slot.identity&&same(slot.identity,identity),'PROVIDER_POWER_LEASE');"},
 {id:'F10-ignore-helper-active-processes',file:'pgcpu1-acquisition-host-provider-v6.mjs',
  find:"r.verified===true&&r.activeProcesses===0&&r.limitViolations===0",replace:"r.verified===true&&r.limitViolations===0"},

 // Area 4: Preparation & emergency evidence
 {id:'F11-demand-live-baseline-for-ephemeral',file:'pgcpu1-typed-runtime-collector-v2.mjs',
  find:"if(ephemeral.includes(identity.role)){",replace:"if(false&&ephemeral.includes(identity.role)){"},
 {id:'F12-ignore-unpinned-module-in-ephemeral-finalize',file:'pgcpu1-typed-runtime-collector-v2.mjs',replaceAll:true,
  find:"['module','unload'].includes(event.kind)",replace:"false&&['module','unload'].includes(event.kind)"},
 {id:'F13-allow-emergency-stop-before-fence',file:'pgcpu1-acquisition-host-provider-v6.mjs',
  find:"if(request.profile==='emergency-stop')demand(normalFenced?.normalCapabilityRevoked===true,'PROVIDER_EMERGENCY_UNFENCED');",replace:"/* fault: allow emergency before fence */"},
 {id:'F14-allow-normal-stop-after-fence',file:'pgcpu1-acquisition-host-provider-v6.mjs',
  find:"if(mode==='normal')demand(!normalFenced,'PROVIDER_NORMAL_STOP_FENCED');",replace:"/* fault: allow normal stop after fence */"},
 {id:'F15-accept-fake-original-unavailable',file:'pgcpu1-acquisition-host-provider-v6.mjs',
  find:"r.normalCapabilityRevoked===true&&r.originalFileUnavailable===false&&",replace:"r.normalCapabilityRevoked===true&&"},

 // Area 5: Typed coordinator ownership & saved-cell / result verification
 {id:'F16-accept-legacy-broker-registration',file:'pgcpu1-typed-ownership-v2.mjs',
  find:"if(role==='broker'||b.kind==='win32-broker-custodian'||Object.hasOwn(b,'brokerVersion')||Object.hasOwn(b,'protocolVersion')){",replace:"if(false&&role==='broker'){"},
 {id:'F17-skip-coordinator-typed-ownership-check',file:'pgcpu1-observed-coordinator-v3.mjs',
  find:"dependencies.ownershipProtocol===TYPED_OWNERSHIP_PROTOCOL&&",replace:"true&&"},
 {id:'F18-skip-saved-cell-ownership-format',file:'pgcpu1-saved-cell-verifier-v2.mjs',
  find:"check(a.format==='pgcpu1-typed-collector-v3'&&a.coordinatorOwnership===TYPED_OWNERSHIP_PROTOCOL,'FORMAT');",replace:"check(a.format==='pgcpu1-typed-collector-v3','FORMAT');"},

 // Native C# 5 source TEXT invariants
 {id:'F19-native-kernel-handle-list-leak',file:'pgcpu1-acquisition-kernel-v5.cs',native:true,
  find:'int attrCount = spec.CaptureOutput ? 2 : 1;',replace:'int attrCount = 2;'},
 {id:'F20-native-host-relabel-legacy-broker',file:'pgcpu1-acquisition-private-host-v5.cs',native:true,
  find:'"originalFileUnavailable", false',replace:'"originalFileUnavailable", true'},

 // Review-correction F1-F5 targeted faults
 {id:'F21-f1-clone-source-closure-in-descriptor',file:'pgcpu1-typed-campaign-session-v3.mjs',
  find:'sourceBinding:sourceBinding??null',replace:'sourceBinding:sourceBinding?structuredClone(sourceBinding):null'},
 {id:'F22-f2-ignore-normal-shutdown-required',file:'pgcpu1-acquisition-host-provider-v6.mjs',
  find:"const normalOk=mode==='normal'?(r.normalShutdownInvoked===true&&r.normalShutdownExitCode===0):(r.normalShutdownInvoked===false&&r.normalShutdownExitCode===null);",replace:"const normalOk=true;"},
 {id:'F23-f2-native-fallback-flag-hidden',file:'pgcpu1-acquisition-private-host-v5.cs',native:true,
  find:'fallbackJobTerminated = true;',replace:'fallbackJobTerminated = false;'},
 {id:'F24-f3-skip-canonical-marker-pin',file:'pgcpu1-acquisition-host-provider-v6.mjs',
  find:"demand(expectedMarker.sha256===p.cluster.markerSha256,'PROVIDER_MARKER_PIN');",replace:"/* fault: skip marker pin */"},
 {id:'F25-f3-skip-adopt-marker-fileid',file:'pgcpu1-acquisition-host-provider-v6.mjs',
  find:"r.markerFileId===preparedMarkerFileId&&r.identity.imageSha256===p.postgresImage.sha256",replace:"r.identity.imageSha256===p.postgresImage.sha256"},
 {id:'F26-f4-default-worker-exit-code-zero',file:'pgcpu1-typed-campaign-session-v3.mjs',
  find:'exitCode:exitRec&&exitRec.threadId===worker.identity.threadId&&Number.isSafeInteger(exitRec.code)?exitRec.code:null,',replace:'exitCode:0,'},
 {id:'F27-f4-default-unresolved-rpc-zero',file:'pgcpu1-typed-campaign-session-v3.mjs',
  find:'let unresolvedRpc=null;',replace:'let unresolvedRpc=0;'},
 {id:'F28-f5-synthesize-verified-without-emergency-evidence',file:'pgcpu1-typed-parent-entry-v2.mjs',
  find:"emergencyProofSummary={verified:false,pending:true,reason:'EMERGENCY_EVIDENCE_PENDING',originalFileUnavailable:false,normalCapabilityRevoked:true,proofSha256:null,completedMs};",replace:"emergencyProofSummary={verified:true,pending:false,reason:'EMERGENCY_EVIDENCE_PENDING',originalFileUnavailable:false,normalCapabilityRevoked:true,proofSha256:sha(enc(emergencyRun)),completedMs};"}
];

function rewriteImports(src){
 return src.replace(/(from\s+['"])\.\/(pgcpu1-[^'"]+\.mjs)(['"])/g,(m,pre,name,post)=>{
  if(NEW_MJS_SET.has(name))return m;
  return `${pre}${pathToFileURL(join(LIB_DIR,name)).href}${post}`;
 });
}

const results=[];
for(const fault of FAULTS){
 const dir=mkdtempSync(join(tmpdir(),'sf-typed-host-fault-'));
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
  for(const csName of ['pgcpu1-acquisition-kernel-v5.cs','pgcpu1-acquisition-private-host-v5.cs']){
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
   TYPED_HOST_PIPE_URL:pathToFileURL(join(tmpLib,'pgcpu1-acquisition-private-pipe-v6.mjs')).href,
   TYPED_HOST_PROVIDER_URL:pathToFileURL(join(tmpLib,'pgcpu1-acquisition-host-provider-v6.mjs')).href,
   TYPED_HOST_SESSION_URL:pathToFileURL(join(tmpLib,'pgcpu1-typed-campaign-session-v3.mjs')).href,
   TYPED_HOST_ENTRY_URL:pathToFileURL(join(tmpLib,'pgcpu1-typed-parent-entry-v2.mjs')).href,
   TYPED_HOST_OWNERSHIP_URL:pathToFileURL(join(tmpLib,'pgcpu1-typed-ownership-v2.mjs')).href,
   TYPED_HOST_COORDINATOR_URL:pathToFileURL(join(tmpLib,'pgcpu1-observed-coordinator-v3.mjs')).href,
   TYPED_HOST_SAVED_URL:pathToFileURL(join(tmpLib,'pgcpu1-saved-cell-verifier-v2.mjs')).href,
   TYPED_HOST_RESULT_URL:pathToFileURL(join(tmpLib,'pgcpu1-typed-campaign-result-v2.mjs')).href,
   TYPED_HOST_CELL_URL:pathToFileURL(join(tmpLib,'pgcpu1-typed-campaign-cell-v3.mjs')).href,
   TYPED_HOST_CAMPAIGN_URL:pathToFileURL(join(tmpLib,'pgcpu1-observed-campaign-v4.mjs')).href,
   TYPED_HOST_KERNEL_CS_PATH:join(tmpNative,'pgcpu1-acquisition-kernel-v5.cs'),
   TYPED_HOST_PRIVATE_CS_PATH:join(tmpNative,'pgcpu1-acquisition-private-host-v5.cs')
  };
  const run=spawnSync(process.execPath,['--test',TEST_FILE,REVIEW_TEST_FILE],{encoding:'utf8',env,timeout:30000});
  const combined=(run.stdout||'')+(run.stderr||'');
  const failed=run.status!==0;
  const timedOut=Boolean(run.error&&run.error.code==='ETIMEDOUT')||run.signal!==null;
  const cancelled=/cancelled [1-9]/.test(combined);
  const syntaxValid=!/SyntaxError/.test(combined);
  const detected=failed&&!timedOut&&!cancelled&&syntaxValid;
  results.push({id:fault.id,file:fault.file,native:Boolean(fault.native),exitCode:run.status,detected,timedOut,cancelled,syntaxValid});
  if(!detected)console.error(`UNDETECTED FAULT ${fault.id}:\n${combined.slice(0,1200)}`);
 }finally{
  rmSync(dir,{recursive:true,force:true});
 }
}

const detectedCount=results.filter(r=>r.detected).length;
mkdirSync(AUDIT_DIR,{recursive:true});
const report={
 format:'pgcpu1-typed-host-source-faults-v2',
 total:results.length,
 detected:detectedCount,
 missed:results.length-detectedCount,
 allSyntaxValid:results.every(r=>r.syntaxValid),
 zeroTimeouts:results.every(r=>!r.timedOut),
 zeroCancelled:results.every(r=>!r.cancelled),
 complete:false,
 physicalQualified:false,
 results
};
writeFileSync(join(AUDIT_DIR,'source-faults.json'),JSON.stringify(report,null,2)+'\n','utf8');
console.log(JSON.stringify({total:report.total,detected:report.detected,missed:report.missed,allSyntaxValid:report.allSyntaxValid,zeroTimeouts:report.zeroTimeouts,zeroCancelled:report.zeroCancelled}));
if(detectedCount!==results.length)process.exit(1);
