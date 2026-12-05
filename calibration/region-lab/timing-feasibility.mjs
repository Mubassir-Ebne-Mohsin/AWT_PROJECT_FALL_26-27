import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {authorization,resourceGate} from './lib/timing-r1-core.mjs';
import {GuardedHostSampler,scrubEnv} from './lib/timing-r1-native.mjs';
import {runTimingCampaign,verifySavedTimingRun} from './lib/timing-r1-campaign.mjs';

const here=path.dirname(fileURLToPath(import.meta.url)),args=process.argv.slice(2);
const heapFlag=process.execArgv.find(a=>a.startsWith('--max-old-space-size='));
if(!heapFlag||Number(heapFlag.split('=')[1])>192){
 const child=spawnSync(process.execPath,['--max-old-space-size=192',fileURLToPath(import.meta.url),...args],{env:scrubEnv(process.env),stdio:'inherit',windowsHide:true});
 process.exit(child.status??2);
}

try{
 if(!args.length||args[0]==='--help'){
  console.log('Timing feasibility r1 CLI: --preflight; --verify <saved-directory>; --measure <timing-r1-run-id>. Engineering approval cannot authorize physical measurement.');
 }else if(args.length===1&&args[0]==='--preflight'){
  const receipt=JSON.parse(fs.readFileSync(path.join(here,'approval.timing-feasibility-r1.json'),'utf8'));
  authorization(receipt,{physical:true});
  const sampler=new GuardedHostSampler({kind:'physical',receipt,role:'parent',generation:'cli-preflight'});
  let sample;
  try{sample=await sampler.sample({tickOffsetMs:0,preflight:true});}finally{await sampler.close();}
  const gate=resourceGate(sample,{during:false});
  console.log(JSON.stringify({allowed:sample.valid&&gate.allowed,reasons:[...new Set([...sample.reasons,...gate.reasons])],powerUnverified:gate.powerUnverified,started:false,attemptConsumed:false},null,2));
  if(!sample.valid||!gate.allowed)process.exitCode=2;
 }else if(args.length===2&&args[0]==='--verify'){
  console.log(JSON.stringify(verifySavedTimingRun(path.resolve(args[1])),null,2));
 }else if(args.length===2&&args[0]==='--measure'){
  const receipt=JSON.parse(fs.readFileSync(path.join(here,'approval.timing-feasibility-r1.json'),'utf8'));
  const result=await runTimingCampaign({runId:args[1],receipt,kind:'physical'});
  console.log(JSON.stringify(result,null,2));
  if(result.classification==='inconclusive')process.exitCode=2;
 }else{
  throw new Error('TIMING_R1_UNSUPPORTED_CLI_ARGS');
 }
}catch(error){
 console.log(JSON.stringify({allowed:false,started:false,attemptConsumed:false,error:error?.message??'TIMING_R1_CLI_REFUSED'},null,2));
 process.exitCode=2;
}
