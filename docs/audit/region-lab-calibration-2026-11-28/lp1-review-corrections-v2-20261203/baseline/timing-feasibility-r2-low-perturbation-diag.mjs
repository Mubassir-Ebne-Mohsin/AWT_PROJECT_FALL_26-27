/** Engineering-only LP1 source verifier. No physical entry point or active receipt support. */
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
export const LP1_CONTRACT='calibration/region-lab/low-perturbation-observation.lp1.proposed.json';
export const LP1_CONTRACT_SHA='c1b51ef518629f3cd12beadc73e2022703139c35b847b00a1df15aa5de38e079';
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const requireCondition=(ok,message)=>{if(!ok)throw new Error(message);};
export function verifyLP1EngineeringSource({manifest,repoRoot=root}={}){
 requireCondition(hash(path.join(repoRoot,LP1_CONTRACT))===LP1_CONTRACT_SHA,'LP1_CONTRACT_CHANGED');
 const contract=JSON.parse(fs.readFileSync(path.join(repoRoot,LP1_CONTRACT),'utf8'));
 requireCondition(manifest?.format==='stressforge-lp1-engineering-source-v1','LP1_MANIFEST_FORMAT');
 requireCondition(manifest.executable===false&&manifest.nativeExecutionAuthorized===false&&manifest.attemptsAuthorized===0,'LP1_ENGINEERING_ONLY');
 const required=[...Object.keys(contract.baseline.sourcePins),...contract.newSourceScope].sort();
 requireCondition(JSON.stringify(Object.keys(manifest.sourcePins??{}).sort())===JSON.stringify(required),'LP1_SOURCE_CLOSURE_MEMBERS');
 for(const [rel,pin]of Object.entries(manifest.sourcePins)){
  requireCondition(/^[0-9a-f]{64}$/.test(pin)&&hash(path.join(repoRoot,rel))===pin,'LP1_SOURCE_HASH:'+rel);
  if(own(contract.baseline.sourcePins,rel))requireCondition(pin===contract.baseline.sourcePins[rel],'LP1_BASELINE_PIN_CHANGED:'+rel);
 }
 for(const [rel,pin]of Object.entries(contract.baseline.preservedHistoryPins))requireCondition(hash(path.join(repoRoot,rel))===pin,'LP1_HISTORY_HASH:'+rel);
 for(const key of ['powerStatusHelperExe','jobBrokerV4Exe']){const b=contract.baseline.reusedFrozenBinaries[key];requireCondition(hash(path.join(repoRoot,b.file))===b.sha256,'LP1_FROZEN_BINARY_HASH:'+key);}
 return {verified:true,pinnedFiles:required.length,executable:false,nativeExecuted:false};
}
const own=(x,k)=>Object.prototype.hasOwnProperty.call(x,k);
export function executeLP1EngineeringCli(argv=[]){
 if(argv.length!==2||argv[0]!=='--verify-source')return {allowed:false,exitCode:2,error:'LP1_ENGINEERING_ONLY_NO_REGISTERED_PHYSICAL_PACKET'};
 try{return {allowed:true,exitCode:0,...verifyLP1EngineeringSource({manifest:JSON.parse(fs.readFileSync(path.resolve(root,argv[1]),'utf8'))})};}
 catch(error){return {allowed:false,exitCode:2,error:error.message};}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){const result=executeLP1EngineeringCli(process.argv.slice(2));console.log(JSON.stringify(result));process.exitCode=result.exitCode;}
