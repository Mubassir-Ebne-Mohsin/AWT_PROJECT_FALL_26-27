import {EventEmitter} from 'node:events';
import {PG_STABILITY_SHA} from '../lib/pg-stability-core.mjs';
export function rawFixture(plan,{value=1,dependence=false}={}){
 const raw={kind:'synthetic-pg-stability-r1',proposalSha256:PG_STABILITY_SHA,runId:'synthetic-pg',cellId:plan.cell.cellId,planSha256:plan.sha256,anchorParent:1000,endParent:19000,workerClockEnd:20000,parentTimeOrigin:1,workerTimeOrigin:2,workerGeneration:'g1',beginRoundTripMs:.1,prewarm:{queryCount:2,connectionIds:['c1','c2']},outstandingPeak:2,admittedPeak:2,collectorFailure:null,openJobs:0,cleanupComplete:true,poolErrors:[],clients:[],queries:[],admitted:[],events:[{type:'connect'},{type:'connect'}],memory:Array.from({length:19},(_,i)=>({elapsedMs:i*1000,availableMiB:4096,acPower:true,parentRssMiB:32,workerRssMiB:32}))};
 const free=[0,0],seq=[0,0];for(const root of plan.roots){const slot=root.id%2,received=2000+root.scheduledMs+.1,acquire=Math.max(received+.01,free[slot]),duration=value+(dependence?(root.id%2)*.5:0),q={runId:raw.runId,cellId:raw.cellId,rootId:root.id,jobId:`r${root.id}`,workerGeneration:'g1',connectionId:'c'+(slot+1),acquisitionSequence:++seq[slot],receivedWorker:received,acquireBeginWorker:received,poolAcquireEventWorker:acquire,acquireEndWorker:acquire+.01,queryBeginWorker:acquire+.02,queryEndWorker:acquire+.02+duration,releaseBeginWorker:acquire+.03+duration,releaseEndWorker:acquire+.04+duration,outcome:'success'};
  free[slot]=q.releaseEndWorker;const sent=1000+root.scheduledMs+.1;q.doneParent=sent+q.releaseEndWorker-received+.05;const c={id:root.id,scheduledParent:1000+root.scheduledMs,sentParent:sent,clientTerminalParent:q.doneParent,status:'success'};
  raw.clients.push(c);raw.queries.push(q);raw.admitted.push(root.id);raw.events.push({type:'acquire',workerGeneration:'g1',connectionId:q.connectionId,acquisitionSequence:q.acquisitionSequence,atWorker:acquire},{type:'release',workerGeneration:'g1',connectionId:q.connectionId,acquisitionSequence:q.acquisitionSequence,atWorker:q.releaseBeginWorker+.005});
 }
 return raw;
}
export class FakePool extends EventEmitter{
 constructor(){super();this.clients=[];this.idle=[];this.pending=[];this.sql=[];this.ended=false;}
 get idleCount(){return this.idle.length;}get waitingCount(){return this.pending.length;}
 connect(){if(this.ended)return Promise.reject(Error('closed'));return new Promise(resolve=>{let c=this.idle.pop();if(!c&&this.clients.length<2){c={};this.clients.push(c);this.emit('connect',c);}if(c)this.issue(c,resolve);else this.pending.push(resolve);});}
 issue(c,resolve){let released=false;this.emit('acquire',c);c.query=async(sql,params)=>{this.sql.push({sql,params});if(this.failQuery)throw Error('synthetic failure');return{rows:[]};};c.release=()=>{if(released)throw Error('double release');released=true;this.emit('release',null,c);const next=this.pending.shift();if(next)this.issue(c,next);else this.idle.push(c);};resolve(c);}
 async end(){this.ended=true;}
}
export class VirtualTime{
 constructor(){this.t=0;this.next=0;this.events=new Map();}
 now=()=>this.t;
 set=(fn,ms)=>{const id=++this.next;this.events.set(id,{at:this.t+ms,fn});return id;};
 clear=id=>this.events.delete(id);
 async drive(promise){let completed=false,result,error;promise.then(v=>{completed=true;result=v;},e=>{completed=true;error=e;});for(let i=0;i<100000&&!completed;i++){for(let j=0;j<12;j++)await Promise.resolve();if(completed)break;const first=[...this.events].sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];if(!first){await new Promise(r=>setImmediate(r));continue;}this.events.delete(first[0]);this.t=first[1].at;first[1].fn();}if(!completed)throw Error('virtual scheduler did not finish');if(error)throw error;return result;}
}
export class FakeEndpoint{
 constructor(plan,time,{late=false}={}){this.plan=plan;this.time=time;this.synthetic=true;this.options={runId:'synthetic-pg'};this.queries=[];this.admitted=0;this.peak=0;this.late=late;this.fixture=rawFixture(plan);}
 async start(){return{prewarm:{queryCount:2,connectionIds:['c1','c2']},timeOrigin:1};}
 async begin(){}async memory(){return{rssMiB:32};}
 send(job){const root=this.plan.roots[job.rootId],row=this.fixture.queries[job.rootId];const delay=this.late&&root.scheduledMs>=5000&&!this.madeLate?1100:1;if(delay===1100)this.madeLate=true;
  this.admitted++;this.peak=Math.max(this.peak,this.admitted);this.onMessage({type:'admitted',rootId:job.rootId});this.time.set(()=>{this.admitted--;this.onMessage({type:'query-terminal',record:{...row,receivedWorker:this.time.now()+2000-delay,acquireBeginWorker:this.time.now()+2000-delay,poolAcquireEventWorker:this.time.now()+2000-delay,acquireEndWorker:this.time.now()+2000-delay+.01,queryBeginWorker:this.time.now()+2000-delay+.02,queryEndWorker:this.time.now()+2000-.02,releaseBeginWorker:this.time.now()+2000-.01,releaseEndWorker:this.time.now()+2000}});},delay);
 }
 async close(){return{openJobs:this.admitted,poolErrors:[],admittedPeak:this.peak,workerClockEnd:this.time.now()+2000};}async terminate(){this.terminated=true;}
}
