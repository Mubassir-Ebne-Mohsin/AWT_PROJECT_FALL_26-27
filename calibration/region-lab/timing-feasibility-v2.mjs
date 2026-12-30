import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {workspace} from './lib/protocol.mjs';
import {authorization,resourceGate} from './lib/timing-r1-core.mjs';
import {GuardedHostSamplerV2,scrubEnv} from './lib/timing-r1-native-v2.mjs';
import {readAuthoritativeRunState,runTimingCampaignV2,verifySavedTimingRunV2} from './lib/timing-r1-campaign-v2.mjs';

const here=path.dirname(fileURLToPath(import.meta.url)),args=process.argv.slice(2);
const heapFlag=process.execArgv.find(a=>a.startsWith('--max-old-space-size='));
if(!heapFlag||Number(heapFlag.split('=')[1])>192){
 const child=spawnSync(process.execPath,['--max-old-space-size=192',fileURLToPath(import.meta.url),...args],{env:scrubEnv(process.env),stdio:'inherit',windowsHide:true});
 process.exit(child.status??2);
}

const defaultOutputRoot=path.join(workspace,'timing-feasibility-runs');
const requestedRunId=args[0]==='--measure'&&args.length===2?args[1]:null;

try{
 if(!args.length||args[0]==='--help'){
  console.log('Timing feasibility r1 V2 CLI: --preflight; --verify <saved-directory>; --measure <timing-r1-run-id>. Engineering approval cannot authorize physical measurement.');
 }else if(args.length===1&&args[0]==='--preflight'){
  const receipt=JSON.parse(fs.readFileSync(path.join(here,'approval.timing-feasibility-r1.json'),'utf8'));
  authorization(receipt,{physical:true});
  const sampler=new GuardedHostSamplerV2({kind:'physical',receipt,containment:null,role:'parent',generation:'cli-preflight'});
  let sample;
  try{sample=await sampler.sample({tickOffsetMs:0,preflight:true});}finally{await sampler.close();}
  const gate=resourceGate(sample,{during:false});
  console.log(JSON.stringify({allowed:sample.valid&&gate.allowed,reasons:[...new Set([...sample.reasons,...gate.reasons])],powerUnverified:gate.powerUnverified,started:false,attemptConsumed:false},null,2));
  if(!sample.valid||!gate.allowed)process.exitCode=2;
 }else if(args.length===2&&args[0]==='--verify'){
  console.log(JSON.stringify(verifySavedTimingRunV2(path.resolve(args[1])),null,2));
 }else if(args.length===2&&args[0]==='--measure'){
  const receipt=JSON.parse(fs.readFileSync(path.join(here,'approval.timing-feasibility-r1.json'),'utf8'));
  const result=await runTimingCampaignV2({runId:args[1],receipt,kind:'physical'});
  console.log(JSON.stringify(result,null,2));
  if(result.classification==='inconclusive')process.exitCode=2;
 }else{
  throw new Error('TIMING_R1_UNSUPPORTED_CLI_ARGS');
 }
}catch(error){
 const diskState=readAuthoritativeRunState({outputRoot:defaultOutputRoot,runId:requestedRunId});
 const auth=error?.authoritativeState??null;
 const started=Boolean(auth?.started||diskState.started);
 const attemptConsumed=Boolean(auth?.attemptConsumed||diskState.attemptConsumed);
 console.log(JSON.stringify({
  allowed:false,
  started,
  attemptConsumed,
  priorAttemptConsumed:diskState.priorAttemptConsumed,
  runDirectory:auth?.runDirectory??diskState.runDirectory,
  partialEvidencePreserved:Boolean(auth?.partialEvidencePreserved||diskState.partialEvidencePreserved),
  error:error?.message??'TIMING_R1_CLI_REFUSED',
 },null,2));
 process.exitCode=2;
}
