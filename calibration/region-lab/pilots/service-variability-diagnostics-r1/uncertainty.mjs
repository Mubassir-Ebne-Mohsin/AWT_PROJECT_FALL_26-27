export function check(ok,code){if(!ok)throw Error(code);}
export const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
export function quantile(a,p){check(a.length>0&&p>0&&p<=1,'QUANTILE_ARGUMENT');return [...a].sort((x,y)=>x-y)[Math.ceil(p*a.length)-1];}
export function moments(a){check(a.length>=2&&a.length<=20000&&a.every(Number.isFinite),'SAMPLE_ARGUMENT');const m=mean(a);const sd=Math.sqrt(a.reduce((s,x)=>s+(x-m)**2,0)/(a.length-1));return{n:a.length,mean:m,sd,cv:m===0?null:sd/m};}
export function correlation(a,lag){check(Number.isInteger(lag)&&lag>0,'LAG_ARGUMENT');if(a.length<=lag+1)return null;const x=a.slice(0,-lag),y=a.slice(lag),mx=mean(x),my=mean(y);let cov=0,vx=0,vy=0;for(let i=0;i<x.length;i++){cov+=(x[i]-mx)*(y[i]-my);vx+=(x[i]-mx)**2;vy+=(y[i]-my)**2;}return vx&&vy?cov/Math.sqrt(vx*vy):null;}
export function rng(seed){let state=seed>>>0;check(state!==0,'ZERO_DIAGNOSTIC_SEED');return()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return(state>>>0)/4294967296;};}
export function circularIndices(n,block,next,visit){let drawn=0;while(drawn<n){const u=next();check(Number.isFinite(u)&&u>=0&&u<1,'RNG_RANGE');const start=Math.floor(u*n);for(let j=0;j<block&&drawn<n;j++,drawn++)visit((start+j)%n);}}
function setup(n,block,reps,seed,minBlocks){check(n>=2&&n<=20000&&Number.isInteger(block)&&block>=1&&block<=512&&Number.isInteger(reps)&&reps>=8&&reps<=256&&minBlocks===8,'BOOTSTRAP_BOUNDS');return{status:Math.floor(n/block)>=minBlocks?'EXPLORATORY':'INSUFFICIENT_BLOCKS',blockRoots:block,nominalBlocks:Math.floor(n/block),replicates:reps,seed:seed>>>0,conditionalOnly:true,acceptanceEffect:'NONE'};}
const range=a=>({low:quantile(a,.025),high:quantile(a,.975)});
export function blockQuantiles(values,block,reps,seed,minBlocks=8){
 check(values.every(v=>Number.isFinite(v)&&v>=0),'LATENCY_SAMPLE');const meta=setup(values.length,block,reps,seed,minBlocks);if(meta.status!=='EXPLORATORY')return meta;
 const order=values.map((v,i)=>({v,i})).sort((a,b)=>a.v-b.v||a.i-b.i),ranks=new Uint32Array(values.length);order.forEach((v,i)=>ranks[v.i]=i);
 const counts=new Uint32Array(values.length),next=rng(seed),med=[],tail=[];const k50=Math.ceil(values.length*.5),k95=Math.ceil(values.length*.95);
 for(let rep=0;rep<reps;rep++){counts.fill(0);circularIndices(values.length,block,next,i=>counts[ranks[i]]++);let cumulative=0,p50=null;for(let rank=0;rank<counts.length;rank++){cumulative+=counts[rank];if(p50===null&&cumulative>=k50)p50=order[rank].v;if(cumulative>=k95){med.push(p50);tail.push(order[rank].v);break;}}}
 return{...meta,p50Ms:range(med),p95Ms:range(tail)};
}
export function blockFit(vectors,block,reps,seed,minBlocks=8){
 check(vectors.app.length===vectors.stub.length&&vectors.app.length===vectors.hold.length,'PAIRED_FIT_LENGTH');for(const a of Object.values(vectors))check(a.every(v=>Number.isFinite(v)&&v>0),'FIT_SAMPLE');
 const n=vectors.app.length,meta=setup(n,block,reps,seed,minBlocks);if(meta.status!=='EXPLORATORY')return meta;
 const next=rng(seed),draws={appMean:[],appCv:[],stubMean:[],holdMean:[]};
 for(let rep=0;rep<reps;rep++){let sum=0,sum2=0,stub=0,hold=0;circularIndices(n,block,next,i=>{const v=vectors.app[i];sum+=v;sum2+=v*v;stub+=vectors.stub[i];hold+=vectors.hold[i];});const m=sum/n;draws.appMean.push(m);draws.appCv.push(Math.sqrt(Math.max(0,(sum2-sum*sum/n)/(n-1)))/m);draws.stubMean.push(stub/n);draws.holdMean.push(hold/n);}
 return{...meta,...Object.fromEntries(Object.entries(draws).map(([k,v])=>[k,range(v)]))};
}
export function timingVectors(rows){return{app:rows.map(r=>r.serviceEndMs-r.serviceStartMs),stub:rows.map(r=>r.stubEndMs-r.stubStartMs),hold:rows.map(r=>r.appReleaseMs-r.serviceStartMs)};}
export function cohort(plan,rows,fit=false){return rows.filter(r=>{const t=fit?r.serviceStartMs:r.scheduledMs;return t!==null&&t>=plan.warmupMs&&t<plan.warmupMs+plan.measurementMs;});}
export function replaySavedFifo(plan,rows,service){
 check(rows.every(r=>r.outcome==='SUCCESS'),'FIFO_REPLAY_REQUIRES_ALL_SUCCESS');let free=0;const lat=[];
 for(const r of rows){free=Math.max(free,r.scheduledMs)+service(r);if(r.scheduledMs>=plan.warmupMs&&r.scheduledMs<plan.warmupMs+plan.measurementMs)lat.push(free-r.scheduledMs);}
 return{p50Ms:quantile(lat,.5),p95Ms:quantile(lat,.95),diagnosticOnly:true};
}
