import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {ROOT,prepareM3PhysicalBinding,safeM3Path,validateM3Proposal} from './lib/timing-r2-m3-binding.mjs';
import {hashR2} from './lib/timing-r2-core.mjs';
import {runM3Campaign} from './lib/timing-r2-m3-campaign.mjs';
export async function executeM3Cli(args){try{
 if(args.length===2&&args[0]==='--verify-engineering'){const m=JSON.parse(fs.readFileSync(safeM3Path(ROOT,args[1])));if(m.format!=='stressforge-r2-m3-engineering-v1'||m.nativeExecutionAuthorized!==false||m.attemptsAuthorized!==0)throw new Error('M3_ENGINEERING_MANIFEST');for(const[p,h]of Object.entries(m.sourcePins))if(hashR2(fs.readFileSync(safeM3Path(ROOT,p)))!==h)throw new Error('M3_ENGINEERING_PIN:'+p);return {exitCode:0,verified:true,sourceCount:Object.keys(m.sourcePins).length,nativeExecuted:false};}
 if(args.length===2&&args[0]==='--verify-packet'){return {exitCode:0,...validateM3Proposal(JSON.parse(fs.readFileSync(safeM3Path(ROOT,args[1])))),nativeExecuted:false};}
 if(args.length===1&&args[0]==='--measure'){if(!process.execArgv.includes('--max-old-space-size=192'))throw new Error('M3_PARENT_HEAP_FLAG');const b=prepareM3PhysicalBinding();return {exitCode:0,...await runM3Campaign(b)};}
 throw new Error('M3_UNSUPPORTED_CLI');
 }catch(e){return {exitCode:2,error:e.message,stage8Complete:false};}}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){const r=await executeM3Cli(process.argv.slice(2));console.log(JSON.stringify(r));process.exitCode=r.exitCode;}
