import fs from 'node:fs';
import {saturationBracket,compareSaturation} from 'file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/lib/analysis.mjs';
const base='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/runs/stage8-v4-20261129-125605/';
const read=p=>JSON.parse(fs.readFileSync(base+p,'utf8'));
const plan=read('derived-validation-plan.json');const rows=[];
for(const family of ['single','replicas','pool'])for(const seed of [1103,2207,3301]){
 const cells=plan.cells.filter(c=>c.phase==='saturation'&&c.family===family&&c.seed===seed);
 const measured=[],predicted=[];
 for(const c of cells){let m=read('raw/'+c.cellId+'.json');measured.push({offeredRps:c.rps,errorRatio:m.summary.errorRatio,valid:m.validity.valid});m=null;global.gc?.();let p=read('predictions/'+c.cellId+'.json');predicted.push({offeredRps:c.rps,errorRatio:p.summary.errorRatio,valid:true});p=null;global.gc?.();}
 const reference=plan.references[family].absoluteRps,m=saturationBracket(measured,reference),p=saturationBracket(predicted,reference);
 rows.push({family,seed,measured,predicted,measuredBracket:m,predictedBracket:p,comparison:compareSaturation(m,p)});
}
fs.writeFileSync(new URL('./v4-saturation-summary.json',import.meta.url),JSON.stringify(rows,null,2));
console.log(JSON.stringify(rows.map(r=>({family:r.family,seed:r.seed,m:r.measuredBracket,p:r.predictedBracket,status:r.comparison.status,checks:r.comparison.checks,measuredErrors:r.measured.map(x=>x.errorRatio),predictedErrors:r.predicted.map(x=>x.errorRatio)})),null,2));
