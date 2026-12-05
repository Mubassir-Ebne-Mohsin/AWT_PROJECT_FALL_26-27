import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/';
let source=fs.readFileSync(root+'calibration/region-lab/test/timing-r2-low-perturbation-diag.test.mjs','utf8').split("test('LP01")[0];
source=source.replace(/from '(\.\.\/[^']+)'/g,(_,p)=>"from '"+new URL(p,pathToFileURL(root+'calibration/region-lab/test/fixture.mjs')).href+"'");
source+=`
const summarize=r=>({classification:cls(r),fault:r.broker.lpFault,launches:r.rpc.filter(x=>x.type==='launch').length,cleanup:r.phase.cleanupProof.cleanupComplete,reasons:r.phase.samples[0]?.reasons,proof:r.phase.observation.proofs?.[0]?.raw});
for(const variant of [{assignedCount:2,remainingPids:[]},{assignedCount:1,remainingPids:[]}]){
 const r=await run({behavior:i=>i!==0?{}:{onVerify:({reqId,job})=>job.verifyCalls!==1?null:{reply:{reqId,ok:true,jobId:job.jobId,exited:false,verified:true,descendantsChecked:true,rootExited:true,reason:'OWNED_TREE_REMAINS',...variant}}}});
 console.log('EMPTY_OWNED_LIST',JSON.stringify(summarize(r)));
}
const cap=await import(new URL('../lib/timing-r2-low-perturbation-observer.mjs','${pathToFileURL(root+'calibration/region-lab/test/fixture.mjs').href}'));
const r=await run({limits:{serializedBytes:cap.LP1_MIN_SERIALIZED_BYTES}});
console.log('EXACT_MIN_CAP',JSON.stringify({min:cap.LP1_MIN_SERIALIZED_BYTES,size:Buffer.byteLength(JSON.stringify(r.phase.observation)),retained:r.broker.rawWire().length,classification:cls(r)}));
`;
await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
