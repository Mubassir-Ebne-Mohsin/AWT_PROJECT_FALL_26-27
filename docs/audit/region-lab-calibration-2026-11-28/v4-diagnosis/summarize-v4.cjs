const fs=require('fs'),path=require('path');
const base='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/runs/stage8-v4-20261129-125605';
const read=p=>JSON.parse(fs.readFileSync(path.join(base,p),'utf8'));
const stats=a=>{a=a.filter(Number.isFinite).sort((a,b)=>a-b);return {count:a.length,mean:a.reduce((s,x)=>s+x,0)/a.length,p50:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1],p99:a[Math.ceil(a.length*.99)-1]};};
const out=[];
for(const name of process.argv.slice(2)){
 let d=read('raw/'+name+'.json');const w=d.cell.timing.warmupMs,end=w+d.cell.timing.durationMs;
 const cohort=d.raw.records.filter(r=>r.scheduledMs>=w&&r.scheduledMs<end),ids=new Set(cohort.map(r=>r.id)),ok=new Set(cohort.filter(r=>r.status==='success').map(r=>r.id));
 const stages=d.metrics.stageRecords.filter(r=>ids.has(r.rootId));
 const byNode={};for(const n of new Set(stages.map(r=>r.nodeId))){const a=stages.filter(r=>r.nodeId===n);byNode[n]={processing:stats(a.map(r=>r.processingMs)),queue:stats(a.map(r=>r.queueWaitMs)),successfulRoots:new Set(a.filter(r=>ok.has(r.rootId)).map(r=>r.rootId)).size};}
 const cache={};for(const r of d.metrics.completions){if(ids.has(r.rootId)&&r.kind==='service'&&r.cache){cache[r.cache]??={serverResponses:0,clientSuccesses:0};cache[r.cache].serverResponses++;if(ok.has(r.rootId))cache[r.cache].clientSuccesses++;}}
 const item={name,measured:d.summary,byNode,cache,counters:d.metrics.counters};d=null;global.gc?.();
 let p=read('predictions/'+name+'.json');item.predicted=p.summary;item.predictedNodes=p.result.nodes.map(n=>({id:n.id,offered:n.offeredCalls,completed:n.completedCalls,cacheHits:n.cacheHits,cacheMisses:n.cacheMisses,utilization:n.utilizationRatio,queue:n.queue,late:n.lateCompletions}));
 item.predictedSuccessLatencyBands={under1:p.records.filter(r=>r.status==='success'&&r.completedMs-r.scheduledMs<1).length,over100:p.records.filter(r=>r.status==='success'&&r.completedMs-r.scheduledMs>100).length};
 p=null;global.gc?.();out.push(item);
 console.error(name+' summarized');
}
fs.writeFileSync(__dirname+'/stressforge-v4-diagnosis-summary.json',JSON.stringify(out,null,2));
console.log(JSON.stringify(out.map(x=>({name:x.name,measured:x.measured,predicted:x.predicted,byNode:x.byNode,cache:x.cache,predictedNodes:x.predictedNodes,predictedSuccessLatencyBands:x.predictedSuccessLatencyBands})),null,2));

