import fs from 'node:fs';import crypto from 'node:crypto';import {pathToFileURL} from 'node:url';
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/';
const rel='calibration/region-lab/test/timing-r2-low-perturbation-diag.test.mjs',p=root+rel,all=fs.readFileSync(p,'utf8');
const archive=root+'docs/audit/region-lab-calibration-2026-11-28/lp1-review-corrections-v3-20261203/baseline/';
const v2=fs.readFileSync(archive+'timing-r2-low-perturbation-diag.test.mjs');
console.log('LP01_LP19_PREFIX_IDENTICAL',Buffer.from(all).subarray(0,v2.length).equals(v2));
const manifestFile='calibration/region-lab/lp1-engineering-source.v3.proposed.json',manifest=JSON.parse(fs.readFileSync(root+manifestFile));
console.log('MANIFEST_SHA256',crypto.createHash('sha256').update(fs.readFileSync(root+manifestFile)).digest('hex'));
console.log('INVENTORY',manifest.sourceInventorySha256);
for(const f of ['calibration/region-lab/lib/timing-r2-low-perturbation-observer.mjs',rel]){const actual=crypto.createHash('sha256').update(fs.readFileSync(root+f)).digest('hex');console.log('REVIEWED_PIN',f,actual,actual===manifest.sourcePins[f]);}
let source=all.split("test('LP01")[0]+all.slice(all.indexOf("test('LP20"));
source=source.replace(/from '(\.\.\/[^']+)'/g,(_,p)=>"from '"+new URL(p,pathToFileURL(root+rel)).href+"'");
source+=`
test('Independent narrow fallback exception and H1/H2/H3 controls',async()=>{
 for(const kind of ['H1','H2','H3']){const r=await run({behavior:failure(kind,0)});assert.equal(r.broker.lpFault,null);assert(cls(r).startsWith(kind+'_'));closed(r);console.log('CONTROL',kind,cls(r));}
 for(const variant of [{rootExited:true,assignedCount:0},{rootExited:false,assignedCount:0,foreign:true},{rootExited:false,assignedCount:0,duplicate:true}]){
  const r=await run({behavior:i=>i!==0?{}:{onVerify:({reqId,job})=>job.verifyCalls!==1?null:{reply:{reqId,ok:true,jobId:job.jobId,exited:false,verified:true,descendantsChecked:true,rootExited:variant.rootExited,assignedCount:0,remainingPids:variant.foreign?[job.pid+1]:variant.duplicate?[job.pid,job.pid]:[job.pid],reason:'OWNED_TREE_REMAINS'}}}});
  assert.equal(cls(r),'INVALID_OR_INCOMPLETE_DIAGNOSTIC');assert.equal(r.broker.lpFault.reason,'LP1_VERIFY_LIST_INCONSISTENT');closed(r);console.log('NARROW_EXCEPTION_REJECTS',JSON.stringify(variant),r.broker.lpFault.reason);
 }
});
`;
await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
