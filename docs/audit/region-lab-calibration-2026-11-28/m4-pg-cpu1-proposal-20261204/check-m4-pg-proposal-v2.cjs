const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE';
const read=n=>fs.readFileSync(path.join(root,n));
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const name='calibration/region-lab/m4-postgres-cpu1-method.proposed.json';
const p=JSON.parse(read(name)),v4=JSON.parse(read('calibration/region-lab/protocol.v4.proposed.json'));
const old=JSON.parse(read('calibration/region-lab/postgres-stability-r1.proposed.json'));
const snapshot=JSON.parse(fs.readFileSync(path.join(__dirname,'m4-pg-proposal-snapshot.json'),'utf8'));
function direct(n,a,m){let s=0n;for(let g=1n;g<=n;g++)s+=(g*a)%m;return s;}
function quotient(n,a,m){let floors=0n;for(let k=1n;k<=a*n/m;k++)floors+=n-(k*m+a-1n)/a+1n;return a*n*(n+1n)/2n-m*floors;}
const expected=quotient(200000n,48271n,2147483647n).toString();
const checks=[
 ['non-executable with no implementation/fitting/measurement authorization',q=>{assert.equal(q.status,'PROPOSED_NOT_APPROVED_NOT_EXECUTABLE');for(const k of ['executable','implementationAuthorized','nativeExecutionAuthorized','fittingAuthorized','automaticRetry'])assert.equal(q[k],false);assert.equal(q.attemptsAuthorized,0);}],
 ['exact fixed SQL expression, cardinality and checksum',q=>{assert.equal(q.workload.sql,'SELECT sum((g * 48271::bigint) % 2147483647::bigint)::text AS checksum FROM pg_catalog.generate_series(1::bigint, $1::bigint) AS series(g)');assert.deepEqual(q.workload.parameters,['200000']);assert.equal(q.workload.expectedChecksum,expected);assert.equal(q.workload.expectedRows,1);}],
 ['old stationary rejection and digest retained',q=>{assert.equal(q.historicalDecision.status,'UNSUPPORTED_STATIONARY_MAPPING_REFUSE_FITTING');assert.equal(sha(read(q.historicalDecision.path)),q.historicalDecision.sha256);}],
 ['accuracy and resource rules exactly inherited',q=>{assert.deepEqual(q.unchangedAcceptance.rules,v4.rules);assert.deepEqual(q.unchangedAcceptance.validity,v4.validity);assert.equal(sha(read(q.unchangedAcceptance.path)),q.unchangedAcceptance.sha256);}],
 ['two genuine clients, bounded FIFO queue and fixed settings',q=>{assert.equal(q.allocator.clients,2);assert.equal(q.allocator.waitingCapacity,128);assert(q.allocator.discipline.startsWith('FIFO'));assert.deepEqual(q.workload.settings,{jit:'off',max_parallel_workers_per_gather:'0',work_mem:'16MB',statement_timeout:'2000ms'});}],
 ['nine unique balanced qualification cells',q=>{assert.equal(q.qualification.cells.length,9);assert.equal(new Set(q.qualification.cells.map(c=>c.cellId)).size,9);const rates=q.qualification.cells.reduce((m,c)=>(m[c.seed]??=[]).push(c.rps)&&m,{});assert.deepEqual(Object.values(rates).map(a=>a.slice().sort((a,b)=>a-b)),[[8,64,256],[8,64,256],[8,64,256]]);}],
 ['qualification schedule and sample support fixed',q=>{assert.equal(q.qualification.warmupMs,10000);assert.equal(q.qualification.durationMs,60000);assert.equal(q.qualification.deadlineMs,1000);assert.equal(q.qualification.drainMs,3000);assert.equal(q.qualification.cooldownMs,5000);assert.equal(q.qualification.scheduledWorkMs,702000);assert.equal(q.qualification.minimumCompleteGlobalSpans,400);assert.equal(q.qualification.minimumCompletePerConnectionSpans,200);}],
 ['descriptive numerical refusal thresholds are not weakened',q=>{for(const k of ['meanRelative','meanAbsoluteFloorMs','p95Relative','p95AbsoluteFloorMs'])assert.equal(q.qualification.stabilityRules[k],old.analysis.descriptiveStabilityRules[k]);}],
 ['single query and three mandatory stability metrics are unambiguous',q=>{assert.deepEqual(q.qualification.requiredStabilityMetrics,['queryElapsed','leaseLower','leaseUpper']);assert.equal(q.qualification.stabilityRules.arithmetic,'abs(high-low)<=max(absoluteFloor,relative*abs(low)); inclusive boundary. Apply independently to queryElapsed, leaseLower and leaseUpper for the one CPU query, pooled and per-client in every repetition. leaseLower is a mandatory diagnostic stability gate, not fitted service demand.');}],
 ['qualification, fitting and held-out seeds disjoint',q=>{const a=new Set(q.qualification.cells.map(c=>c.seed));assert(!a.has(q.candidateFitting.seed));for(const seed of q.candidateAcceptance.repetitions)assert(!a.has(seed)&&seed!==q.candidateFitting.seed);assert.equal(new Set(q.candidateAcceptance.repetitions).size,3);}],
 ['fitting-only generative primary loads and prospective fixed duration',q=>{assert.deepEqual(q.candidateAcceptance.primaryLoadMultipliers,[0.4,0.75]);assert.equal(q.candidateAcceptance.timing.durationMs,120000);assert.equal(q.candidateAcceptance.timing.deadlineMs,1000);assert.equal(q.candidateAcceptance.notACampaignPacket,true);assert(q.candidateAcceptance.coveragePrecondition.includes('1250'));assert(q.candidateAcceptance.outOfDomain.includes('no clipping'));}],
];
for(const [,fn]of checks)fn(p);
assert.equal(direct(200000n,48271n,2147483647n).toString(),expected);
for(const n of [1n,17n,50000n])assert.equal(direct(n,48271n,2147483647n),quotient(n,48271n,2147483647n));
const controls=[
 ['enable-execution',q=>q.executable=true],['enable-implementation',q=>q.implementationAuthorized=true],
 ['relax-p95',q=>q.unchangedAcceptance.rules.p95Relative=.25],['relax-RAM',q=>q.unchangedAcceptance.validity.minFreeMemoryMiB=1024],
 ['alter-query-cardinality',q=>q.workload.parameters=['1000']],['wrong-checksum',q=>q.workload.expectedChecksum='0'],
 ['drop-qualification-cell',q=>q.qualification.cells.pop()],['fitting-seed-leakage',q=>q.candidateFitting.seed=q.qualification.cells[0].seed],
 ['weaken-per-client-sample-gate',q=>q.qualification.minimumCompletePerConnectionSpans=100],
 ['enable-retry',q=>q.automaticRetry=true],['weaken-diagnostic-mean',q=>q.qualification.stabilityRules.meanRelative=.10],
 ['silent-primary-duration-change',q=>q.candidateAcceptance.timing.durationMs=30000],
 ['omit-lower-stability-gate',q=>q.qualification.requiredStabilityMetrics=['queryElapsed','leaseUpper']],
 ['stale-two-query-arithmetic',q=>q.qualification.stabilityRules.arithmetic=old.analysis.descriptiveStabilityRules.arithmetic],
];
for(const [name,edit]of controls){const q=structuredClone(p);edit(q);assert.throws(()=>{for(const [,fn]of checks)fn(q);},undefined,name);}
for(const pin of snapshot.pins)assert.equal(sha(read(pin.path)),pin.sha256,pin.path);
const audit=path.join(root,'docs/audit/region-lab-calibration-2026-11-28/m4-pg-cpu1-proposal-20261204');fs.mkdirSync(audit,{recursive:true});
fs.writeFileSync(path.join(audit,'offline-spec-checks-v2.json'),JSON.stringify({scope:'Corrected proposal consistency, arithmetic and negative controls only; no SQL/native/model execution or supported-fit claim',checksPassed:checks.length,checks:checks.map(([n])=>n),checksumOracles:'direct BigInt and quotient-block arithmetic agree',checksum:expected,negativeControlsCaught:controls.length,negativeControls:controls.map(([n])=>n),priorPinsPreserved:snapshot.pins.length,proposalSha256:sha(read(name)),guideSha256:sha(read('docs/REGION-LAB-M4-POSTGRES-CPU1-PROPOSAL-2026-12-04.md')),reviewCorrection:'Single query; queryElapsed/leaseLower/leaseUpper all mandatory mean/p95 diagnostic gates, numerical tolerances unchanged. Initial draft/review/checks retained.',liveSqlExecuted:false,nativeExecuted:false,fitting:false,stage8Complete:false},null,2)+'\n',{flag:'wx'});
fs.copyFileSync(__filename,path.join(audit,'check-m4-pg-proposal-v2.cjs'),fs.constants.COPYFILE_EXCL);
console.log(JSON.stringify({checks:checks.length,negativeControls:controls.length,checksum:expected,pinsPreserved:snapshot.pins.length,liveSqlExecuted:false}));
