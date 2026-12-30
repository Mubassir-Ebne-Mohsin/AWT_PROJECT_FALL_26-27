import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {scrubEnv} from './lib/timing-r1-native-v3.mjs';
import {workspace} from './lib/protocol.mjs';
import {readAuthoritativeRunState,verifySavedTimingRunV3} from './lib/timing-r1-campaign-v3.mjs';
import {physicalPreflightV4,runTimingCampaignV4} from './lib/timing-r1-harness-v4.mjs';

const here=path.dirname(fileURLToPath(import.meta.url)),args=process.argv.slice(2);
const heap=process.execArgv.find(a=>a.startsWith('--max-old-space-size='));
if(!heap||Number(heap.split('=')[1])>192){
 const child=spawnSync(process.execPath,['--max-old-space-size=192',fileURLToPath(import.meta.url),...args],{env:scrubEnv(process.env),stdio:'inherit',windowsHide:true});
 process.exit(child.status??2);
}
try{
 const receipt=()=>JSON.parse(fs.readFileSync(path.join(here,'approval.timing-feasibility-r1.json'),'utf8'));
 const containmentReceipt=()=>JSON.parse(fs.readFileSync(path.join(here,'approval.timing-feasibility-r1-win32-containment-v4.json'),'utf8'));
 if(!args.length||(args.length===1&&args[0]==='--help'))console.log('Timing-r1 V4: --preflight; --verify <saved-directory>; --measure <timing-r1-run-id>. Physical preflight/measurement require separate timing authorization.');
 else if(args.length===2&&args[0]==='--verify')console.log(JSON.stringify(verifySavedTimingRunV3(path.resolve(args[1]))));
 else if(args.length===1&&args[0]==='--preflight'){const sample=await physicalPreflightV4(receipt(),{containmentReceipt:containmentReceipt()});console.log(JSON.stringify(sample));if(sample.valid!==true||sample.cleanupComplete!==true)process.exitCode=2;}
 else if(args.length===2&&args[0]==='--measure'){
  const result=await runTimingCampaignV4({runId:args[1],receipt:receipt(),containmentReceipt:containmentReceipt()});
  console.log(JSON.stringify(result));if(result.classification==='inconclusive')process.exitCode=2;
 }else throw new Error('TIMING_R1_UNSUPPORTED_CLI_ARGS');
}catch(error){
 const state=readAuthoritativeRunState({outputRoot:path.join(workspace,'timing-feasibility-runs'),runId:args[0]==='--measure'?args[1]:null});
 console.log(JSON.stringify({...state,error:error.message,allowed:false}));process.exitCode=2;
}
