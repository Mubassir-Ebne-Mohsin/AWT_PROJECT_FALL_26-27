import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {OccupiedCpuTrace,mapOccupiedCpuSynthetic} from './lib/occupied-cpu-r1.mjs';
const here=path.dirname(fileURLToPath(import.meta.url)),args=process.argv.slice(2);
if(args.length===0||args[0]==='--help'){
 console.log('Synthetic engineering only: node calibration/region-lab/occupied-cpu-engineering.mjs --synthetic --compiled-dir <private-build-directory>');
}else{
 if(args.length!==3||args[0]!=='--synthetic'||args[1]!=='--compiled-dir')throw new Error('Only an explicit synthetic engineering run is supported; no measurements or acceptance campaigns');
 const approval=JSON.parse(fs.readFileSync(path.join(here,'approval.occupied-cpu-r1.json'),'utf8'));
 if(approval.engineering!==true||approval.measurements!==false)throw new Error('Engineering-only approval required');
 const build=path.resolve(args[2]),marker=JSON.parse(fs.readFileSync(path.join(build,'occupied-cpu-build.json'),'utf8'));
 if(marker.purpose!=='synthetic-occupied-cpu-engineering'||marker.proposalSha256!==approval.proposalSha256)throw new Error('Private engineering build binding required');
 const backend=path.resolve(here,'../../nest-boilerplate/nest-boilerplate'),require=createRequire(path.join(backend,'package.json'));
 require('tsconfig-paths').register({baseUrl:build,paths:{'@/*':['*']}});
 process.env.NODE_PATH=path.join(backend,"node_modules")+(process.env.NODE_PATH?path.delimiter+process.env.NODE_PATH:"");require("node:module").Module._initPaths();
 const {simulateRegionalOccupiedCpuR1}=require(path.join(build,'modules/region-lab/engine/occupied-cpu-engine.js'));
 const {regionalFixture}=require(path.join(build,'modules/region-lab/engine/regional.fixture.js'));
 let now=0;const trace=new OccupiedCpuTrace({family:'single',sessionId:'synthetic-cli',clockId:'logical',workerClockId:'logical',clock:()=>now});
 for(let i=0;i<200;i++){const id=trace.enqueue(i,'job-'+i,'app');trace.reserve(id,'generation1-slot1');const b=now+.1,e=b+10;now=e;trace.processed(id,b,e,'logical');now+=.1;trace.release(id);}
 const profile=mapOccupiedCpuSynthetic(trace.snapshot()),input=regionalFixture();
 input.nodes=input.nodes.filter(n=>!['app_eu','users_eu'].includes(n.id));input.edges=input.edges.filter(e=>e.from==='app');input.workload.origins=input.workload.origins.slice(0,1);input.routing=input.routing.slice(0,1);input.routing[0].fallbackEntryNodeIds=[];
 input.workload.warmupMs=0;input.workload.durationMs=1000;input.workload.drainMs=3000;input.workload.schedule=[{atMs:0,multiplier:1},{atMs:1000,multiplier:1}];
 for(const o of input.workload.operations){o.requestBytes=0;o.responseBytes=0;o.deadlineMs=1000;o.retry.maxAttempts=1;}
 input.network=input.network.filter(n=>n.from==='us-east'&&n.to==='us-east');input.network[0].oneWayDelay={kind:'constant',valueMs:0};
 const app=input.nodes.find(n=>n.id==='app');app.properties.serviceSlotsPerReplica=1;input.nodes.find(n=>n.id==='db').properties.readServiceTime={kind:'constant',valueMs:.01};
 const result=simulateRegionalOccupiedCpuR1({format:'stressforge-region-occupied-cpu-engineering-v1',evidenceKind:'synthetic-engineering',family:'single',input,arrivalPlan:[{id:0,scheduledMs:0},{id:1,scheduledMs:1e-6}],bindings:profile.bindings,fitHash:profile.fitHash,clientChannels:{app:{observationDelay:{kind:'empirical',samplesMs:Array(200).fill(.3)}}}});
 console.log(JSON.stringify({kind:'synthetic-engineering',engineVersion:result.engineVersion,successful:result.summary.successfulRequests,meanLatencyMs:result.summary.latency.meanMs,remainingCalls:result.diagnostics.remainingCalls,measurements:false,acceptance:false,productionCalibrated:false},null,2));
}
