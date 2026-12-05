const fs=require('fs'),crypto=require('crypto'),assert=require('assert/strict');
const b='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/runs/stage8-v4-20261129-125605/';
const read=p=>JSON.parse(fs.readFileSync(b+p,'utf8'));
const u=(seed,...keys)=>(crypto.createHash('sha256').update(JSON.stringify([seed,...keys])).digest().readUInt32BE(0)+.5)/4294967296;
const rows=[];
for(const family of ['cache','replicas'])for(const seed of [1103,2207,3301]){
 const name=family+'-heldout-2-seed'+seed;let d=read('raw/'+name+'.json');
 const times=new Map(d.raw.records.map(r=>[r.id,r.scheduledMs]));
 const bins=Array.from({length:8},(_,i)=>({fromMs:i*5000,physical:family==='cache'?{hit:0,miss:0}:{one:0,two:0},model:family==='cache'?{hit:0,miss:0}:{one:0,two:0}}));
 const actualOrder=d.metrics.stageRecords.filter(r=>r.nodeId==='controller');
 actualOrder.forEach((r,ordinal)=>{const time=times.get(r.rootId),bin=bins[Math.floor(time/5000)];if(!bin)return;
 if(family==='cache'){
 const ph=(crypto.createHash('sha256').update('stage8-physical-cache:'+ordinal).digest().readUInt32BE(0)+.5)/4294967296<.8;
 const mh=u(seed,'hit','root:'+r.rootId,1,'controller:1/e_controller_app/e_app_cache')<.8;
 bin.physical[ph?'hit':'miss']++;bin.model[mh?'hit':'miss']++;
 }else{
 const ph=crypto.createHash('sha256').update('stage8-physical-replica:'+ordinal).digest().readUInt32BE(0)%2;
 const mh=u(seed,'dispatch','root:'+r.rootId,1,'controller:1')<.5?0:1;
 bin.physical[ph===0?'one':'two']++;bin.model[mh===0?'one':'two']++;
 }});
 const counts=(side,key)=>bins.slice(2).reduce((s,x)=>s+x[side][key],0);
 const summary=d.summary;d=null;global.gc?.();let p=read('predictions/'+name+'.json');
 if(family==='cache')assert.equal(counts('model','hit'),p.result.nodes.find(n=>n.id==='cache').cacheHits);
 else {assert.equal(counts('model','one'),p.result.nodes.find(n=>n.id==='app-1').offeredCalls);assert.equal(counts('model','two'),p.result.nodes.find(n=>n.id==='app-2').offeredCalls);}
 rows.push({name,note:'Reconstructed deterministic decisions only, not a simulation or refit; physical ordinal follows saved controller-stage order. Model counts cross-checked against saved node counters.',bins,measuredSuccesses:summary.successful,predictedSuccesses:p.summary.successful});p=null;global.gc?.();
}
fs.writeFileSync(__dirname+'/v4-decisions-summary.json',JSON.stringify(rows,null,2));
console.log(JSON.stringify(rows,null,2));
