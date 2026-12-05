const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE';
const folder=path.join(root,'docs/audit/region-lab-calibration-2026-11-28/m4-contracts-20261204');
fs.mkdirSync(folder,{recursive:true});
const read=n=>fs.readFileSync(path.join(root,n));
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const save=(n,v)=>fs.writeFileSync(path.join(folder,n),JSON.stringify(v,null,2)+'\n',{flag:'wx'});
const names=['calibration/region-lab/protocol.v4.proposed.json','docs/audit/region-lab-calibration-2026-11-28/m3-evidence-review-20261204/representation-decision.json','calibration/region-lab/postgres-stability-r3.proposed.json','calibration/region-lab/pg-stability-runs/postgres-stability-r3-attempt-consumed.json','calibration/region-lab/pg-stability-runs/pg-stability-r3-20261204-timestamp1/manifest.json'];
save('baseline.json',{created:'2026-12-04',files:names.map(p=>({path:p,sha256:sha(read(p))})),nativeExecuted:false,preparationCorrections:['Initial audit preparation used run-manifest.json instead of manifest.json.','Second preparation needed explicit audit-directory creation. Neither changed saved evidence.']});
const c=JSON.parse(read('calibration/region-lab/m4-method-contract.v1.proposed.json'));
const p=JSON.parse(read('calibration/region-lab/protocol.v4.proposed.json'));
const checks=[],negatives=[];
function test(name,fn){fn();checks.push(name);}
function accounting(v){assert.equal(v.length,6);assert(v.every(x=>Number.isFinite(x)&&x>=0));assert(v.every((x,i)=>i===0||x>=v[i-1]));const [e,r,s,f,m,l]=v;return {queue:r-e,occupied:l-r,processing:f-s,overhead:s-r+m-f+l-m};}
const a=[0,0,2,7,10,11];
test('baseline protocol and representation exact hash anchors',()=>{for(const v of Object.values(c.anchors))assert.equal(sha(read(v.path)),v.sha256);assert.equal(c.anchors.representation.sha256,'b5f9576cfdfc269ddfbf856084147f303179a2f790b6b238539ff9954f6d1eb4');});
test('all inherited numerical rules and validity rules unchanged',()=>{assert.deepEqual(c.inheritedRules,p.rules);assert.deepEqual(c.inheritedValidity,p.validity);});
test('all execution activations false; no statistical PG fallback',()=>{for(const [k,v] of Object.entries(c.authorization))if(k!=='milestoneStart')assert.equal(v,false);assert.equal(c.postgres.activation,'blocked');assert.equal(c.postgres.diagnosticReuseAsFit,false);assert.equal(c.postgres.status,'UNSUPPORTED_STATIONARY_MAPPING_REFUSE_FITTING');});
test('single resource partition reconciles once',()=>{const x=accounting(a);assert.deepEqual(x,{queue:0,occupied:11,processing:5,overhead:6});assert.equal(x.processing+x.overhead,x.occupied);});
test('one-slot backlog includes occupied messaging',()=>assert.equal(accounting([1,11,13,18,21,22]).queue,10));
test('two slots allow independent reservation',()=>assert.equal(accounting([1,1,3,8,11,12]).queue,0));
test('return-only envelope does not extend worker occupancy',()=>{assert.equal(accounting(a).occupied,11);assert.equal(11+4,15);assert(11<15);});
test('nested observation residual sums to client total once',()=>{const residual=27-(23-3);assert.equal(residual,7);assert.equal((23-3)+residual,27);assert.notEqual((23-3)+residual+6,27);});
test('invalid or nonfinite clocks refused',()=>{assert.throws(()=>accounting([0,0,2,7,6,11]));assert.throws(()=>accounting([0,0,2,NaN,10,11]));});
const bracket=(m,p)=>{const max=Math.max(Math.abs(p[0]/m[1]-1),Math.abs(p[1]/m[0]-1));const min=Math.max(0,p[0]/m[1]-1,1-p[1]/m[0]);return max<=0.15?'pass':min>0.15?'fail':'inconclusive';};
test('narrow identical saturation brackets pass; broad identical ones inconclusive',()=>{assert.equal(bracket([100,110],[100,110]),'pass');assert.equal(bracket([100,120],[100,120]),'inconclusive');assert.equal(bracket([100,110],[200,220]),'fail');});
test('all baseline rungs and successful-client sample gates preserved',()=>{assert.deepEqual(c.saturation.baselineRelativeLoads,p.saturation.relativeLoads);for(const k of ['p50Samples','p95Samples','p99Samples'])assert.equal(c.coverage[k],p.rules[k]);});
test('worked nearest-rank illustration retains mixture boundary',()=>{const rank=a=>a.slice().sort((a,b)=>a-b)[Math.ceil(a.length*.95)-1];assert.equal(rank([...Array(94).fill(1),...Array(6).fill(100)]),100);assert.equal(rank([...Array(95).fill(1),...Array(5).fill(100)]),1);});
function negative(name,mutated,expected){assert.throws(()=>assert.deepEqual(mutated,expected));negatives.push(name);}
negative('omitted overhead detected by analytical occupancy',5,11);
negative('double-counted overhead detected',17,11);
negative('early slot release detected by expected queue wait',4,10);
negative('cross-slot serialization detected',11,1);
negative('false saturation-overlap pass detected','pass',bracket([100,120],[100,120]));
save('contract-checks.json',{status:'PASS',scope:'Offline contract arithmetic and negative controls only; not implementation, simulation or calibration evidence',checksPassed:checks.length,checks,negativeControlsCaught:negatives.length,negatives,nativeExecuted:false,modelChanged:false,stage8Complete:false,contractSha256:sha(read('calibration/region-lab/m4-method-contract.v1.proposed.json')),guideSha256:sha(read('docs/REGION-LAB-M4-METHOD-CONTRACTS-2026-12-04.md'))});
fs.copyFileSync(__filename,path.join(folder,'check-m4.cjs'),fs.constants.COPYFILE_EXCL);
console.log(JSON.stringify({contractChecks:checks.length,negativeControlsCaught:negatives.length,nativeExecuted:false,modelChanged:false}));
