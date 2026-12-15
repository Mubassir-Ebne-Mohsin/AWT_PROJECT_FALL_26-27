// Byte-reading/source-proposal generator only. No child processes, activation or native loading.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=process.cwd(),source=path.join(root,'calibration/region-lab/stage9-qualification'),audit=path.join(root,'docs/audit/region-lab-stage9-m4-private-bootstrap-20261211');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');const write=(n,v)=>fs.writeFileSync(path.join(audit,n),JSON.stringify(v,null,2)+'\n');
(async()=>{
  fs.mkdirSync(audit,{recursive:true});
  const {bootstrapCasesV9,bootstrapLimitsV9}=await import('file:///'+path.join(source,'bootstrap-permit-v9.mjs').replaceAll('\\','/'));
  const {clockLimitsV8}=await import('file:///'+path.join(source,'windows-clock-binding-v8.mjs').replaceAll('\\','/'));
  const files=new Map(),pin=p=>{p=path.resolve(p);const result={path:p,sha256:sha(fs.readFileSync(p))};files.set(p,result);return result;};
  const old=JSON.parse(fs.readFileSync(path.join(root,'docs/audit/region-lab-stage9-m4-wire-takeover-20261211/source-inventory.json')));
  for(const f of old.files){const actual=pin(path.join(root,f.path));if(actual.sha256!==f.sha256)throw Error('FROZEN_PIN_CHANGED:'+f.path);}
  for(const name of fs.readdirSync(source))if(name.endsWith('.mjs'))pin(path.join(source,name));
  const shim=pin(path.join(root,'docs/audit/region-lab-stage9-m4-wire-takeover-20261211/build-2/WindowsWireShimV8.exe'));
  const node=pin(process.execPath),power=pin(path.join(root,'calibration/region-lab/native/timing-r2-win32-power-status-v2.exe'));
  pin(path.join(root,'calibration/region-lab/native/timing-r2-win32-power-status-v2.cs'));
  const manifestPath=path.join(root,'docs/audit/region-lab-stage9-m4-wire-takeover-20261211/build-2/binary-manifest.json');pin(manifestPath);
  const manifest=JSON.parse(fs.readFileSync(manifestPath));for(const f of [...manifest.compilerSupport,...manifest.references]){const actual=pin(f.path);if(actual.sha256!==f.sha256)throw Error('BUILD_RUNTIME_CHANGED');}
  const entry=pin(path.join(source,'bootstrap-entry-v9.mjs')),frame=pin(path.join(source,'managed-wire-frame-v8.mjs'));
  const kernel=pin(path.join(source,'native/WindowsJobKernelV8.cs')),main=pin(path.join(source,'native/WindowsWireShimV8Build2.cs'));
  pin(path.join(audit,'Run-BootstrapQualification.ps1'));pin(__filename);
  const runId='s9-m4-bootstrap-v9-20261211-screen1';
  const profiles=bootstrapCasesV9.map((_,i)=>({runId:runId+'-'+i,nonce:sha('stressforge-private-bootstrap-v9:'+runId+':'+i).slice(0,32),shim,node,entry,arguments:[],environment:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows'},nativeSources:{kernelSha256:kernel.sha256,shimSha256:main.sha256},build:{compiler:'frozen authorized build2 / no rebuild',framework:'.NET Framework 4.8',architecture:'x64',outputs:[shim.path]},dependencies:[],protocol:{wire:8,held:6,frameSha256:frame.sha256}}));
  const packet={format:'S9_M4_BOOTSTRAP_V9_PROPOSAL',status:'INACTIVE_REVIEW_ONLY',runId,attemptsAuthorized:1,automaticRetry:false,rebuild:false,workloadLaunch:false,productionCalibrated:false,cases:bootstrapCasesV9,limits:bootstrapLimitsV9,clockLimits:clockLimitsV8,shim,node,power,profiles,pins:[...files.values()].sort((a,b)=>a.path.localeCompare(b.path)),qualificationScope:'PRIVATE_ABI_BOOTSTRAP_EMPTY_JOB_ONLY_NOT_14_CELL_RUNTIME_LOAD_CAMPAIGN',gate:'ALL_FIVE_CASES_AND_HOST_SAMPLES_PASS_NO_RETRIES',powerObservation:'PRE_POST_AND_1000MS_SAMPLED_NOT_CONTINUOUS',limitations:['Shim identity is pinned self-attestation on its private pipe matched to the held ChildProcess PID; no independent parent GetProcessTimes proof.','Node/libuv process handle termination is used, never a numeric PID kill.','Parent timers are not OS realtime scheduling or survival proof under parent death/host stalls.','Empty Job policy and lifecycle only; no workload process, process-limit saturation, memory pressure or descendant emergency exercise.','Clock mapping uses proposed V8 diagnostic drift limits, not numerical accuracy acceptance.','Seven-byte parent writes may be coalesced by the OS; input framing semantics only.','The prior 14-cell runtime/load/HTTP/overhead qualification remains pending.'],receiptActivated:false,nativeExecuted:false};
  write('runtime-qualification.proposed.json',packet);
  const packetBytes=fs.readFileSync(path.join(audit,'runtime-qualification.proposed.json')),packetSha256=sha(packetBytes);
  write('receipt.inactive.json',{format:'S9_M4_BOOTSTRAP_V9_OWNER_RECEIPT',status:'INACTIVE',mode:'PHYSICAL',packetSha256,runId,attemptsAuthorized:1,automaticRetry:false,rebuild:false,workloadLaunch:false,ownerAuthorization:null});
  write('activation-plan.proposed.json',{status:'NOT_AUTHORIZED',packetSha256,runId,receiptTemplateSha256:sha(fs.readFileSync(path.join(audit,'receipt.inactive.json'))),activeReceiptPath:path.join(audit,'receipt.active.json'),outputRoot:path.join(audit,'runs'),attemptConsumed:'Exclusive run directory/attempt.json before embedded host eligibility checks; failed preflight consumes the attempt.',forbidden:['rebuild','automatic retry','workload launch','14-cell runtime/load campaign','18-cell diagnostic','full numerical campaign'],steps:['Owner approves exact packet and activation-plan bytes.','Create active receipt from exact inactive template with explicit owner authorization text; do not overwrite any active receipt.','Use pinned Node CLI --measure with exact packet/hash/receipt/output root.','Verify the completed run with --verify-run and review raw evidence.']});
  write('source-inventory.json',{files:packet.pins.filter(p=>p.path.startsWith(source)),preservedOldPins:old.files.length});
  console.log(JSON.stringify({packetSha256,pins:packet.pins.length,caseCount:packet.cases.length,attemptsConsumed:0,nativeExecuted:false}));
})();
