import {spawnSync} from "node:child_process";
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {runPgDiagnostic,verifySavedDiagnostic} from './lib/pg-stability-campaign.mjs';
import {gate} from './lib/pg-stability-core.mjs';import {readHost} from './lib/pg-stability-native.mjs';
const here=path.dirname(fileURLToPath(import.meta.url)),args=process.argv.slice(2);
const heapFlag=process.execArgv.find(a=>a.startsWith("--max-old-space-size="));if(!heapFlag||Number(heapFlag.split("=")[1])>192){const env={};for(const key of["TEMP","TMP","SystemRoot"])if(process.env[key])env[key]=process.env[key];const child=spawnSync(process.execPath,["--max-old-space-size=192",fileURLToPath(import.meta.url),...args],{env,stdio:"inherit",windowsHide:true});process.exit(child.status??2);}
try{
 if(!args.length||args[0]==='--help')console.log('PostgreSQL diagnostic: --preflight; --verify <saved-directory>; --measure <pg-stability-run-id>. Engineering approval cannot authorize measurements.');
 else if(args.length===1&&args[0]==='--preflight'){
  const receipt=JSON.parse(fs.readFileSync(path.join(here,'approval.postgres-stability-r1.json'))),result=gate(receipt,await readHost());console.log(JSON.stringify({...result,started:false},null,2));if(!result.allowed)process.exitCode=2;
 }else if(args.length===2&&args[0]==='--verify')console.log(JSON.stringify(verifySavedDiagnostic(path.resolve(args[1])),null,2));
 else if(args.length===2&&args[0]==='--measure'){
  const receipt=JSON.parse(fs.readFileSync(path.join(here,'approval.postgres-stability-r1.json')));const result=await runPgDiagnostic({runId:args[1],receipt});console.log(JSON.stringify(result,null,2));if(result.classification==='inconclusive')process.exitCode=2;
 }else throw new Error('Unsupported diagnostic command');
}catch{console.error('PostgreSQL diagnostic did not complete; inspect preserved local evidence. No automatic retry.');process.exitCode=2;}
