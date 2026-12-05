import fs from 'node:fs';
import {qualificationPlans} from '../lib/pgcpu1-qualification-review-binding-v1.mjs';
import {pgCpu1Hash as hash} from '../lib/pgcpu1-spec-v1.mjs';
import {createPgCpu1TestAuthority,PGCPU1_EXECUTION_PATHS} from '../lib/pgcpu1-execution-authority-v1.mjs';
const methodBytes=fs.readFileSync(new URL('../m4-postgres-cpu1-method.proposed.json',import.meta.url)),method=JSON.parse(methodBytes),protocol=fs.readFileSync(new URL('../protocol.v4.proposed.json',import.meta.url));
const planBytes=Buffer.from(JSON.stringify(qualificationPlans(),null,2)+'\n');const encoded=x=>Buffer.from(JSON.stringify(x)+'\n');
export function authorityFixture(edit=()=>{},configure=()=>{}){
 const data=new Map(),states=new Map(),writes=[],root='C:/pgcpu1-test';
 const rolePaths={method:'method',protocol:'protocol',plans:'plans','native-inventory':'native-inventory','source-closure':'source-closure',node:'node',authority:'calibration/region-lab/lib/pgcpu1-execution-authority-v1.mjs','worker-entry':'calibration/region-lab/lib/pgcpu1-authorized-thread-entry-v1.mjs','launch-binding':'calibration/region-lab/lib/pgcpu1-authorized-launch-v1.mjs','managed-cluster':'calibration/region-lab/lib/pgcpu1-authorized-cluster-v1.mjs','broker-binary':'broker.exe','helper-binary':'helper.exe','broker-source':'broker.cs','helper-source':'helper.cs'};
 const inputs=Object.entries(rolePaths).map(([role,path])=>{const b=role==='method'?methodBytes:role==='protocol'?protocol:role==='plans'?planBytes:Buffer.from(role);data.set(path,b);return {role,path,sha256:hash(b),bytes:b.length};});
 const runtime={version:'test',platform:'win32',arch:'x64',nodeSha256:hash(data.get('node'))};
 const p={format:'pgcpu1-qualification-execution-package-v1',phase:'qualification-only',reviewStatus:'SOURCE_ACCEPTED',blockers:[],compilationAuthorized:false,fittingAuthorized:false,automaticRetry:false,runId:'pgcpu1-qual-source-test',methodSha256:hash(methodBytes),protocolSha256:hash(protocol),validity:method.unchangedAcceptance.validity,workload:method.workload,qualification:method.qualification,runtime,inputs};configure({data,p});edit(p);
 const pb=encoded(p),g={format:'pgcpu1-qualification-registration-v1',packetSha256:hash(pb),runId:p.runId,nonce:'a'.repeat(32),attemptsAuthorized:1,automaticRetry:false,plansSha256:hash(planBytes)},gb=encoded(g),r={format:'pgcpu1-qualification-owner-receipt-v1',ownerAuthorized:true,nativeExecutionAuthorized:true,attemptsAuthorized:1,automaticRetry:false,compilationAuthorized:false,fittingAuthorized:false,runId:p.runId,packetSha256:hash(pb),registrationSha256:hash(gb)},rb=encoded(r);
 const pins={packetSha256:hash(pb),registrationSha256:hash(gb),receiptSha256:hash(rb)};data.set(PGCPU1_EXECUTION_PATHS.packet,pb);data.set(PGCPU1_EXECUTION_PATHS.receipt,rb);data.set(PGCPU1_EXECUTION_PATHS.registration,gb);
 const io={root,read:p=>{if(!data.has(p))throw Error('missing:'+p);return data.get(p);},readState:p=>{if(!states.has(p))throw Error('missing-state:'+p);return states.get(p);},existsState:p=>states.has(p),createState:(p,b)=>{if(states.has(p))throw Error('EEXIST');writes.push(p);states.set(p,Buffer.from(b));}};
 const make=()=>createPgCpu1TestAuthority({io,pins,runtime,ownerPid:400});return {io,pins,runtime,data,states,writes,make};
}
