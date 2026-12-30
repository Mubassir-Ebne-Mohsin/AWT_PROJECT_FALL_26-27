import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/';
let source=fs.readFileSync(root+'test/timing-r2-low-perturbation-diag.test.mjs','utf8').split("test('LP01")[0];
source=source.replace(/from '(\.\.\/[^']+)'/g,(_,p)=>"from '"+new URL(p,pathToFileURL(root+'test/fixture.mjs')).href+"'");
source+=`
const summarize=(r)=>({classification:cls(r),fault:r.broker.lpFault,launches:r.rpc.filter(x=>x.type==='launch').length,cleanup:r.phase.cleanupProof.cleanupComplete,reasons:r.phase.samples[0]?.reasons});
const wrongPid=await run({rawHook:({msg,child})=>{if(msg.type==='resume'){const original=child.stdout.emit;child.stdout.emit=function(type,buf,...args){if(type==='data'){const m=JSON.parse(buf);if(m.state==='running'){m.pid=999999;buf=Buffer.from(JSON.stringify(m)+'\\n');child.stdout.emit=original;}}return Reflect.apply(original,this,[type,buf,...args]);};}return false;}});
console.log('WRONG_RESUME_PID',JSON.stringify(summarize(wrongPid)));
const h3=await run({behavior:i=>i!==0?{}:{onVerify:({reqId,job})=>job.verifyCalls!==1?null:{reply:{reqId,ok:false,jobId:job.jobId,exited:true,verified:false,descendantsChecked:false,rootExited:true,assignedCount:0,remainingPids:[],reason:'JOB_QUERY_FAILED'}}}});
console.log('CONTRADICTORY_H3',JSON.stringify(summarize(h3)));
const disagree=await run({behavior:failure('H1',0),beforeInterpret:({broker})=>{for(const e of broker.lpEntries){if(e.direction!=='in')continue;const m=JSON.parse(e.bytes);if(m.reason==='OWNED_TREE_REMAINS'){m.assignedCount=2;m.remainingPids.push(m.remainingPids[0]+1);e.bytes=Buffer.from(JSON.stringify(m)+'\\n');}}}});
console.log('RAW_BASE_DISAGREEMENT',JSON.stringify(summarize(disagree)));
const output=await run({limits:{serializedBytes:200}});console.log('OUTPUT_CAP',JSON.stringify({cap:200,actual:Buffer.byteLength(JSON.stringify(output.phase.observation)),fault:output.broker.lpFault}));
`;
await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
