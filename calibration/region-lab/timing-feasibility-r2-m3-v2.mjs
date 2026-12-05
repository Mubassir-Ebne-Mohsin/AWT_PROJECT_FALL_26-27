// V2 (additive) derived from frozen timing-feasibility-r2-m3.mjs; see docs/REGION-LAB-M3-CLEANUP-PROOF-V2-2026-12-03.md. Only the listed identity/import lines differ.
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {ROOT,prepareM3PhysicalBinding,safeM3Path,validateM3Proposal,verifyM3Engineering} from './lib/timing-r2-m3-binding-v2.mjs';
import {hashR2} from './lib/timing-r2-core.mjs';
import {verifyM3SavedRun} from './lib/timing-r2-m3-verifier-v2.mjs';
import {readAuthoritativeRunStateR2} from './lib/timing-r2-package-binding.mjs';
import {runM3Campaign} from './lib/timing-r2-m3-campaign-v2.mjs';
export async function executeM3Cli(args){try{
 if(args.length===2&&args[0]==='--verify-engineering'){const m=JSON.parse(fs.readFileSync(safeM3Path(ROOT,args[1])));return {exitCode:0,...verifyM3Engineering(m)};}
 if(args.length===2&&args[0]==='--verify-packet'){return {exitCode:0,...validateM3Proposal(JSON.parse(fs.readFileSync(safeM3Path(ROOT,args[1])))),nativeExecuted:false};}
 if(args.length===2&&args[0]==='--verify-run'){return {exitCode:0,...verifyM3SavedRun(safeM3Path(ROOT,args[1]))};}
 if(args.length===1&&args[0]==='--measure'){if(!process.execArgv.includes('--max-old-space-size=192'))throw new Error('M3_PARENT_HEAP_FLAG');const b=prepareM3PhysicalBinding(),controller=new AbortController(),abort=()=>controller.abort();process.once('SIGINT',abort);process.once('SIGTERM',abort);try{const result=await runM3Campaign(b,{signal:controller.signal});return {exitCode:result.classification==='timing_screen_passed_on_this_host_once'?0:2,...result};}finally{process.removeListener('SIGINT',abort);process.removeListener('SIGTERM',abort);}}
 throw new Error('M3_UNSUPPORTED_CLI');
 }catch(e){return {exitCode:2,error:e.message,stage8Complete:false,...readAuthoritativeRunStateR2()};}}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){const r=await executeM3Cli(process.argv.slice(2));console.log(JSON.stringify(r));process.exitCode=r.exitCode;}
