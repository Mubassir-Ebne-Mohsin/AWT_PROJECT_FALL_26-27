// Fresh registration only. Never invokes a native executable, activates a receipt or edits the consumed attempt.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=process.cwd(),directory=path.join(root,'docs/audit/region-lab-stage9-m4-v10-powershell-20261212'),previous=path.join(root,'docs/audit/region-lab-stage9-m4-bootstrap-corrections-20261211');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex'),write=(n,x)=>fs.writeFileSync(path.join(directory,n),JSON.stringify(x,null,2)+'\n',{flag:'wx'});
(async()=>{
  const previousBytes=fs.readFileSync(path.join(previous,'runtime-qualification.proposed.json'));
  if(sha(previousBytes)!=='ab7ceb83a77a101e4bbde4206784508fda379e38d7bd1d72acccab6d603ce860')throw Error('PREVIOUS_PACKET_CHANGED');
  const packet=JSON.parse(previousBytes),oldRun=path.join(previous,'runs',packet.runId),oldAttemptBytes=fs.readFileSync(path.join(oldRun,'attempt.json')),oldAttempt=JSON.parse(oldAttemptBytes);
  if(!oldAttempt.attemptConsumed||oldAttempt.attempt!==1||oldAttempt.packetSha256!==sha(previousBytes))throw Error('CONSUMED_LINEAGE');
  for(const p of packet.pins)if(sha(fs.readFileSync(p.path))!==p.sha256)throw Error('FROZEN_PIN_CHANGED:'+p.path);
  const pin=p=>({path:p,sha256:sha(fs.readFileSync(p))});
  const additions=[pin(path.join(directory,'Run-StandaloneBootstrap.ps1')),pin(__filename),pin(path.join(previous,'runtime-qualification.proposed.json')),pin(path.join(oldRun,'attempt.json')),pin(path.join(root,'docs/audit/region-lab-stage9-m4-v10-screen-20261212/outcome.json'))];
  const runId='s9-m4-bootstrap-v10-20261212-screen2';packet.runId=runId;
  packet.profiles.forEach((p,i)=>{p.runId=runId+'-'+i;p.nonce=sha('stressforge-private-bootstrap-v10:'+runId+':'+i).slice(0,32);});
  packet.pins=[...packet.pins,...additions].sort((a,b)=>a.path.localeCompare(b.path));
  const {verifyBootstrapPacketV10}=await import(require('node:url').pathToFileURL(path.join(root,'calibration/region-lab/stage9-qualification/bootstrap-permit-v10.mjs')).href);
  const verification=verifyBootstrapPacketV10(packet);write('runtime-qualification.proposed.json',packet);
  const packetSha256=sha(fs.readFileSync(path.join(directory,'runtime-qualification.proposed.json')));
  write('receipt.inactive.json',{format:'S9_M4_BOOTSTRAP_V10_OWNER_RECEIPT',status:'INACTIVE',mode:'PHYSICAL',packetSha256,runId,attemptsAuthorized:1,automaticRetry:false,rebuild:false,workloadLaunch:false,ownerAuthorization:null});
  write('activation-plan.proposed.json',{status:'NOT_AUTHORIZED',packetSha256,runId,receiptTemplateSha256:sha(fs.readFileSync(path.join(directory,'receipt.inactive.json'))),activeReceiptPath:path.join(directory,'receipt.active.json'),outputRoot:path.join(directory,'runs'),launcherPath:path.join(directory,'Run-StandaloneBootstrap.ps1'),launcherSha256:sha(fs.readFileSync(path.join(directory,'Run-StandaloneBootstrap.ps1'))),attemptConsumed:'Frozen CLI creates exclusive attempt record before embedded host checks, including failed checks. Advisory PowerShell RAM/CPU checks do not invoke the measured CLI and do not consume its ledger.',forbidden:['rebuild','automatic retry','gate changes','workload child','old receipt or ledger reuse','14-cell runtime/load campaign','18-cell diagnostic','full numerical campaign'],steps:['Owner approves this exact fresh packet/activation plan.','Create only the new active receipt from this inactive template; preserve the consumed screen1.','Owner closes Codex/unused apps, plugs into AC and invokes the standalone PowerShell launcher once with -Execute.','Launcher performs advisory checks, then invokes the unchanged measured CLI once.','Preserve raw outputs and return them for review.']});
  const oldProfiles=JSON.parse(previousBytes).profiles;
  const strip=p=>{const x=structuredClone(p);delete x.runId;delete x.nonce;return x;};
  if(packet.profiles.some((p,i)=>JSON.stringify(strip(p))!==JSON.stringify(strip(oldProfiles[i]))))throw Error('PROFILE_PARAMETERS_CHANGED');
  write('registration-diff.json',{previousPacketSha256:sha(previousBytes),previousAttemptSha256:sha(oldAttemptBytes),previousAttemptConsumed:true,packetSha256,runId,changed:['runId','profile runIds and fresh nonces','five added provenance/launcher/generator pins'],unchanged:['all 137 prior pins','all scenario/workload settings','all executable/runtime/native bytes','RAM/CPU/AC gates','all five cases','all timing/coverage limits','one-attempt no-retry rules'],priorPinsPreserved:JSON.parse(previousBytes).pins.length,newPins:packet.pins.length,verification,receiptActivated:false,attemptsConsumed:0});
  console.log(JSON.stringify({packetSha256,activationPlanSha256:sha(fs.readFileSync(path.join(directory,'activation-plan.proposed.json'))),runId,pins:packet.pins.length,receiptActivated:false,attemptsConsumed:0}));
})();
