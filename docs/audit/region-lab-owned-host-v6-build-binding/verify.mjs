import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

// Read-only review tooling. No compiler, native loader, process or service imports.
export const ROOT='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE';
export const EXPECTED_PACKET_SHA256='c97a9f2ae9b9dca77e378d77ca9615f730a4796c82e9bb85dfe85f10ed5a0da5';
const ORIGINAL_SHA256='071361ccdd11a1db4c416911dc7e8f976fce65fe3665155376263c37179e7cb8';
const INVENTORY_SHA256='b16a18017f82ce3d29f203dcadc18d254e29cc54c15f21b00d567800682a794c';
const DIRECTORY='C:/Users/mubas/AppData/Local/Temp/stressforge-rl-v6-build-cf9023812dc34787a6d2a93ceee089ce';
const ORIGINAL_PATH='calibration/region-lab/pilots/owned-host-v6-source/build-plan.json';
export function check(ok,code){if(!ok)throw Error(code);}
function canonical(v){return Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;}
export const hash=v=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const readJson=p=>{check(fs.statSync(p).size<=262144,'JSON_SIZE');return JSON.parse(fs.readFileSync(p,'utf8'));};
export async function digest(p){const h=createHash('sha256');for await(const b of fs.createReadStream(p,{highWaterMark:65536}))h.update(b);return h.digest('hex');}
export function validatePlan(p,original,{exists=fs.existsSync}={}){
 check(p?.format==='RL_SV_V6_BOUND_BUILD_ONLY_1'&&p.id==='rl-sv-owned-host-v6-build-only-1','PACKET_ID');
 check(equal(p.originalPlan,{path:ORIGINAL_PATH,sha256:ORIGINAL_SHA256}),'ORIGINAL_BINDING');
 check(equal(p.source,{path:original.sourcePath,sha256:original.sourceSha256}),'SOURCE_BINDING');
 check(equal(p.compiler,original.compiler)&&equal(p.references,original.references),'TOOLCHAIN_BINDING');
 check(equal(p.authorization,{build:false,nativeLoading:false,physicalExecution:false,attemptsAuthorized:0})&&p.buildAttemptConsumed===false&&p.nativeCompiled===false&&p.nativeLoaded===false&&p.physicalExecuted===false,'INACTIVE_ONLY');
 check(equal(p.output,{parent:'C:/Users/mubas/AppData/Local/Temp',directory:DIRECTORY,file:DIRECTORY+'/stressforge-owned-host-v6.dll',directoryExistsAtReview:false,overwriteExisting:false,createOnlyAfterSeparateAuthorization:true}),'EXACT_OUTPUT');
 check(!exists(p.output.directory)&&!exists(p.output.file),'OUTPUT_ALREADY_EXISTS');
 const args=original.arguments.map(x=>x.startsWith('/out:')?'/out:'+p.output.file:x);
 check(equal(p.invocation,{executable:original.compiler.path,arguments:args,workingDirectory:DIRECTORY,useShellExecute:false,loadCandidateAfterBuild:false}),'EXACT_INVOCATION');
 check(equal(p.limits,{compilerWallMs:60000,cleanupMs:30000,automaticRetry:false,minAvailableBeforeMiB:2048,minAvailableDuringMiB:1536,minCpus:4,acRequired:true,monitorIntervalMs:500,monitorMaxGapMs:1000,maxArtifactBytes:67108864}),'UNCHANGED_LIMITS');
 check(Array.isArray(p.executorRequirements)&&p.executorRequirements.length===7,'EXECUTOR_REQUIREMENTS');
 check(Array.isArray(p.protectedFiles)&&p.protectedFiles.length===224&&p.protectedInventorySha256===INVENTORY_SHA256&&hash(p.protectedFiles)===INVENTORY_SHA256,'PRESERVATION_INVENTORY');
 return true;
}
function noReparseAncestors(value){let current=path.resolve(value);for(;;){if(fs.existsSync(current))check(!fs.lstatSync(current).isSymbolicLink(),'REPARSE_ANCESTOR');const parent=path.dirname(current);if(parent===current)break;current=parent;}}
export async function verifyReadOnly(file=new URL('./bound-plan.json',import.meta.url)){
 check(await digest(file)===EXPECTED_PACKET_SHA256,'PACKET_HASH');
 check(await digest(ROOT+'/'+ORIGINAL_PATH)===ORIGINAL_SHA256,'ORIGINAL_PLAN_HASH');
 const p=readJson(file),original=readJson(ROOT+'/'+ORIGINAL_PATH);
 validatePlan(p,original);
 noReparseAncestors(p.output.directory);
 check(fs.statSync(p.output.parent).isDirectory(),'TEMP_PARENT');
 for(const e of [p.compiler,...p.references])check(await digest(e.path)===e.sha256,'TOOLCHAIN_HASH:'+e.path);
 for(const e of p.protectedFiles){check(!path.win32.isAbsolute(e.path)&&!e.path.split('/').includes('..'),'PROTECTED_PATH');check(await digest(ROOT+'/'+e.path)===e.sha256,'PROTECTED_HASH:'+e.path);}
 return {format:'RL_SV_V6_BOUND_BUILD_REVIEW_1',status:'INVOCATION_REVIEWED_INACTIVE',packetSha256:EXPECTED_PACKET_SHA256,protectedFilesVerified:p.protectedFiles.length,toolchainFilesVerified:3,outputDirectory:p.output.directory,outputDirectoryAbsent:true,authorizationActive:false,compilerInvocations:0,nativeLoads:0,physicalExecutions:0,executorExecuted:false,limitsEnforcedAtRuntime:false,limitations:['Read-only binding review, not execution of an enforcing build supervisor.','Compiler success, produced DLL and native behavior remain unverified.']};
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 check(process.argv.length===3&&process.argv[2]==='--verify-readonly','READONLY_ARGUMENT_REQUIRED');
 console.log(JSON.stringify(await verifyReadOnly()));
}
