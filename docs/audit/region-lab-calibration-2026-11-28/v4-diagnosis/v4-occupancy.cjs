const fs=require('fs');
const base='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/runs/stage8-v4-20261129-125605/';
const stats=a=>{a=a.filter(Number.isFinite).sort((a,b)=>a-b);return {count:a.length,mean:a.reduce((s,x)=>s+x,0)/a.length,p50:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1]};};
const rows=[];
for(const name of ['cache-fit','replicas-fit','pool-fit','cache-heldout-2-seed1103','cache-heldout-2-seed2207','cache-heldout-2-seed3301','replicas-heldout-2-seed1103','replicas-heldout-2-seed3301']){
 let d=JSON.parse(fs.readFileSync(base+'raw/'+name+'.json','utf8'));const w=d.cell.timing.warmupMs,end=w+d.cell.timing.durationMs;
 const ids=new Set(d.raw.records.filter(r=>r.scheduledMs>=w&&r.scheduledMs<end).map(r=>r.id));
 const stages=d.metrics.stageRecords.filter(r=>ids.has(r.rootId));const ipc=new Map(stages.filter(r=>r.nodeId==='ipc').map(r=>[r.rootId,r]));const row={name,nodes:{}};
 for(const node of new Set(stages.filter(r=>r.kind==='worker-cpu').map(r=>r.nodeId))){const a=stages.filter(r=>r.nodeId===node).sort((a,b)=>a.startedMs-b.startedMs);
 row.nodes[node]={processing:stats(a.map(r=>r.processingMs)),occupiedRoundtrip:stats(a.map(r=>{const i=ipc.get(r.rootId);return i?i.completedMs-i.startedMs:NaN;})),ipcResidual:stats(a.map(r=>{const i=ipc.get(r.rootId);return i?i.completedMs-i.startedMs-r.processingMs:NaN;})),queuedInterjobGap:stats(a.slice(1).map((r,i)=>r.queueWaitMs>1?r.startedMs-a[i].completedMs:NaN))};}
 rows.push(row);d=null;global.gc?.();
}
fs.writeFileSync(__dirname+'/v4-occupancy-summary.json',JSON.stringify(rows,null,2));console.log(JSON.stringify(rows,null,2));
