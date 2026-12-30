const fs=require('fs'),assert=require('assert/strict'),crypto=require('crypto'),path=require('path');
const root=__dirname,repo='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE';
const staged=path.join(root,'occupied-cpu-r1.proposed.json');const proposal=fs.existsSync(staged)?staged:repo+'/calibration/region-lab/occupied-cpu-r1.proposed.json';const p=JSON.parse(fs.readFileSync(proposal));
const checks=[];function check(name,fn){fn();checks.push(name);}
check('proposal_only_no_measurement_or_old_data_execution',()=>{
assert.equal(p.status,'proposed-not-approved-not-executable');for(const k of ['physicalMeasurements','acceptanceCampaign','oldDataRefit','oldPredictionReplay','commitPushDeploy'])assert.equal(p.authorization[k],false);});
check('versioned_private_boundary_and_unchanged_rules',()=>{assert.equal(p.implementationBoundary.unchangedAcceptanceAndResourceRules,true);assert.ok(p.implementationBoundary.privateEntry.includes('OccupiedCpuR1'));assert.ok(p.implementationBoundary.publicScenarioApiAndHostedBehavior.includes('reject'));});
check('affected_cpu_coverage_excludes_postgres',()=>{assert.deepEqual(Object.keys(p.affectedResources),['single','replicas','cache','queue','external','failover']);assert.equal(p.affectedResources.pool,undefined);assert.deepEqual(p.affectedResources.cache,['backend']);});
check('single_empirical_demand_and_unchanged_budgets',()=>{assert.equal(p.futureFittingContract.minimumSamples,200);assert.equal(p.futureFittingContract.maximumSamples,10000);assert.equal(p.futureFittingContract.maximumSpanMs,60000);assert.ok(p.futureFittingContract.sampling.includes('Do not sample processingMs'));});
const valid=t=>['q','s','b','e','f','end'].every(k=>Number.isFinite(t[k]))&&t.q>=0&&t.q<=t.s&&t.s<=t.b&&t.b<=t.e&&t.e<=t.f&&t.f<=t.end;
const t={q:0,s:1,b:1.1,e:11.1,f:11.2,end:12};
check('analytical_span_order_and_partition',()=>{assert.ok(valid(t));assert.ok(Math.abs((t.f-t.s)-((t.e-t.b)+(t.b-t.s)+(t.f-t.e)))<1e-12);});
check('malformed_span_counterexamples_rejected',()=>{assert.ok(!valid({...t,b:.5}));assert.ok(!valid({...t,f:Infinity}));assert.ok(!valid({...t,f:13}));});
check('one_job_timing_reference',()=>{const occupied=10.2,clientOnly=.3;assert.equal(occupied+clientOnly,10.5);});
check('fifo_and_two_slot_analytical_reference',()=>{assert.equal(10*10.2+.3,102.3);assert.equal(Math.ceil(10/2)*10.2+.3,51.3);});
check('release_before_children_reference',()=>{const occupied=10,child=100;assert.equal(occupied*2+child,120);assert.notEqual((occupied+child)*2,120);});
check('client_complement_excludes_server_internal_ipc',()=>{const elapsed=20,serverHandler=18,occupiedWorker=10.2;assert.equal(elapsed-serverHandler,2);assert.notEqual(elapsed-serverHandler-occupiedWorker,2);assert.equal(p.clientBoundary.unchanged,true);});
check('seven_named_engineering_faults_and_eleven_future_suites',()=>{assert.equal(p.requiredFaults.length,7);assert.equal(new Set(p.requiredFaults).size,7);assert.equal(p.engineeringChecks.length,11);});
let mutationDetected=false;try{assert.equal(10*10.2+.3,10*10+.3);}catch{mutationDetected=true;}
check('deliberate_processing_only_reference_fault_detected',()=>assert.equal(mutationDetected,true));
const run=repo+'/calibration/region-lab/runs/stage8-v4-20261129-125605/';
const sourceManifest=JSON.parse(fs.readFileSync(run+'source-manifest.json'));
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
check('all_94_registered_source_bytes_unchanged',()=>{assert.equal(Object.keys(sourceManifest.files).length,94);for(const [f,h]of Object.entries(sourceManifest.files))assert.equal(hash(repo+'/'+f),h,f);});
check('parent_protocol_and_failed_report_unchanged',()=>{assert.equal(hash(repo+'/calibration/region-lab/protocol.v4.proposed.json'),p.parentProtocolSha256);const prior=JSON.parse(fs.readFileSync(repo+'/docs/audit/region-lab-calibration-2026-11-28/stage8-v4-20261129-125605-review.json'));assert.equal(hash(run+'report.json'),prior.reportSha256);assert.equal(hash(run+'measurements.json'),prior.measurementsSha256);});
const result={proposalId:p.id,proposalSha256:hash(proposal),checksPassed:checks.length,checks,qualification:'Proposal invariants and synthetic arithmetic only; proposed engine behavior has not been implemented or verified.',physicalMeasurements:false,modelReplay:false,profileRefit:false,sourceChanges:false,approvalCreated:false,stage8Complete:false};
fs.writeFileSync(path.join(root,'occupied-cpu-proposal-checks.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
