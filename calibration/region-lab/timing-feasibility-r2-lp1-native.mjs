/** Production entry point: no injected transport, caller overrides, builds or retries. */
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {ROOT,BASELINE,BASELINE_SHA,NEW_SOURCES,NAMESPACE,REGISTRATION,sha,safePath,createLP1ProductionEngine} from './lib/timing-r2-lp1-native-binding.mjs';
import {runLP1NativePhase1} from './lib/timing-r2-lp1-native-phase1.mjs';
import {boundedEvidenceWorker} from './lib/timing-r2-lp1-native-persistence.mjs';
export function verifyLP1NativeEngineering(file){
 const manifest=JSON.parse(fs.readFileSync(safePath(ROOT,file)));
 if(manifest.format!=='stressforge-lp1-native-engineering-v1'||manifest.executable!==false||manifest.nativeExecutionAuthorized!==false||manifest.attemptsAuthorized!==0)throw new Error('LP1_ENGINEERING_MANIFEST');
 if(sha(fs.readFileSync(safePath(ROOT,BASELINE)))!==BASELINE_SHA)throw new Error('LP1_BASELINE_CHANGED');
 const base=JSON.parse(fs.readFileSync(safePath(ROOT,BASELINE))),required=[...Object.keys(base.sourcePins),...NEW_SOURCES].sort();
 if(JSON.stringify(Object.keys(manifest.sourcePins).sort())!==JSON.stringify(required))throw new Error('LP1_CLOSURE_CHANGED');
 for(const[p,h]of Object.entries(manifest.sourcePins))if(sha(fs.readFileSync(safePath(ROOT,p)))!==h||(base.sourcePins[p]&&base.sourcePins[p]!==h))throw new Error('LP1_ENGINEERING_PIN:'+p);
 if(manifest.sourceInventorySha256!==sha(Buffer.from(JSON.stringify(Object.entries(manifest.sourcePins).sort(([a],[b])=>a.localeCompare(b))))))throw new Error('LP1_ENGINEERING_INVENTORY');
 const contract=JSON.parse(fs.readFileSync(safePath(ROOT,base.contractFile)));
 if(sha(fs.readFileSync(safePath(ROOT,base.contractFile)))!==base.contractSha256)throw new Error('LP1_CONTRACT_CHANGED');
 for(const[p,h]of Object.entries(contract.baseline.preservedHistoryPins))if(sha(fs.readFileSync(safePath(ROOT,p)))!==h)throw new Error('LP1_HISTORY_PIN');
 for(const key of ['powerStatusHelperExe','jobBrokerV4Exe']){const b=contract.baseline.reusedFrozenBinaries[key];for(const[p,h]of [[b.file,b.sha256],[b.sourceFile,b.sourceSha256],[b.buildProvenanceFile,b.buildProvenanceSha256]])if(sha(fs.readFileSync(safePath(ROOT,p)))!==h)throw new Error('LP1_BINARY_PIN');}
 return {verified:true,sourceCount:required.length,nativeExecuted:false};
}
export async function executeLP1NativeCli(args){
 try{
  if(args.length===2&&args[0]==='--verify-engineering')return {exitCode:0,...verifyLP1NativeEngineering(args[1])};
  if(args.length===2&&args[0]==='--verify'){
   if(args[1]!==NAMESPACE.output)throw new Error('LP1_OUTPUT_PATH');
   const result=await boundedEvidenceWorker({mode:'verify',output:safePath(ROOT,NAMESPACE.output)});return {exitCode:result.verified?0:2,...result,nativeExecuted:false};
  }
  if(args.length!==1||args[0]!=='--run')throw new Error('LP1_EXACT_CLI_REQUIRED');
  const registration=JSON.parse(fs.readFileSync(safePath(ROOT,REGISTRATION)));
  if(registration.state!=='independently-reviewed')throw new Error('LP1_PHYSICAL_REGISTRATION_PENDING');
  const controller=new AbortController(),abort=()=>controller.abort();
  process.once('SIGINT',abort);process.once('SIGTERM',abort);
  try{const binding=createLP1ProductionEngine({abortSignal:controller.signal}).verify();return await runLP1NativePhase1(binding);}
  finally{process.removeListener('SIGINT',abort);process.removeListener('SIGTERM',abort);}
 }catch(error){return {exitCode:2,error:error.message,stage8Accepted:false};}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){const result=await executeLP1NativeCli(process.argv.slice(2));console.log(JSON.stringify(result));process.exitCode=result.exitCode;}
