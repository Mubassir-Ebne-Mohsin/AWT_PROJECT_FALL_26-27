const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const Module = require('node:module');
const root = process.cwd();
require(path.join(root, 'web/tests/register.cjs'));
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function(name,...args) {
  return originalResolve.call(this, name.startsWith('@/modules/') ? path.join(root,'nest-boilerplate/nest-boilerplate/src',name.slice(2)) : name,...args);
};
const base = path.join(root,'nest-boilerplate/nest-boilerplate/src/modules/region-lab');
const schema = require(path.join(base,'engine/v2/scenario-v2.ts'));
const engine = require(path.join(base,'engine/v2/regional-engine-v2.ts'));
const ts = require(path.join(root,'web/node_modules/typescript'));
const fixtureFile = path.join(base,'engine/v2/connection-pool.spec.ts');
const source = fs.readFileSync(fixtureFile,'utf8');
const fixtureText = source.slice(source.indexOf('function makeBaseV1Scenario()'),source.indexOf('function assertPoolConservation('));
const fixtureModule = new Module(fixtureFile,module);
fixtureModule.filename = fixtureFile;
fixtureModule.paths = Module._nodeModulePaths(path.dirname(fixtureFile));
fixtureModule._compile(ts.transpileModule('const DEFAULT_CONNECTION_POOL_PROPERTIES = '+JSON.stringify(schema.DEFAULT_CONNECTION_POOL_PROPERTIES)+';\n'+fixtureText+'\nmodule.exports={makeBaseV1Scenario,makePoolV2Scenario}',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText, fixtureFile);
const { makeBaseV1Scenario,makePoolV2Scenario } = fixtureModule.exports;
const record = { scope:'Independent offline actual-source review; no native/Workers/SQL/services', findings:{} };
const inventory = JSON.parse(fs.readFileSync(path.join(root,'docs/audit/region-lab-stage9-m3a-20261208/m3a-verification.json')));
record.pins = [];
for (const section of [inventory.contractPins, inventory.preservedPins, ...Object.values(inventory.m3aFiles)]) {
  for (const [file,pin] of Object.entries(section)) {
    if (!pin || !pin.sha256) continue;
    const bytes = fs.readFileSync(path.join(root,file));
    const hash = crypto.createHash('sha256').update(bytes).digest('hex');
    record.pins.push({file,sha256:hash,match:hash===pin.sha256,bytesMatch:bytes.length===pin.bytes});
  }
}
function run(s, options={}) { return engine.simulateRegionLabScenarioV2(s,options); }
// Every root times out while its granted DB lease remains occupied, so no successful-root observations exist.
const failed = makePoolV2Scenario({maxConnections:16,initialReadyConnections:16},s=>{s.workload.operations[0].deadlineMs=5;});
const {ConnectionPoolResource}=require(path.join(base,'engine/v2/connection-pool.ts'));
const originalFinalize=ConnectionPoolResource.prototype.finalize;
let rawPoolSamples=0;
ConnectionPoolResource.prototype.finalize=function(...args){rawPoolSamples+=this.acquireWaitSamples.length+this.leaseDurationSamples.length;return originalFinalize.apply(this,args)};
const r = run(failed,{limits:{maxObservations:1}});
ConnectionPoolResource.prototype.finalize=originalFinalize;
const b=r.repetitions[0].baseline;
record.findings.observationBudget={configuredCap:1,successfulRoots:b.summary.successfulRequests,failedRoots:b.summary.failedRequests,reportedObservations:b.regional.storedObservations,poolCalls:b.extensions.connectionPools[0].calls,acquired:b.extensions.connectionPools[0].acquiredImmediate+b.extensions.connectionPools[0].acquiredAfterWait,poolWaitAndLeaseSamplesExpected:2*(b.extensions.connectionPools[0].acquiredImmediate+b.extensions.connectionPools[0].acquiredAfterWait),returnedWithoutBudgetError:true};
record.findings.observationBudget.rawPoolSamplesObservedAtFinalize=rawPoolSamples;
try {run(makePoolV2Scenario(),{limits:{maxObservations:1}});record.findings.observationBudget.successfulRootControlRejected=false;} catch(e){record.findings.observationBudget.successfulRootControlRejected=true;record.findings.observationBudget.controlError={code:e.code,message:e.message};}
// Scope for additional independent source counterexamples below.
require(process.env.M3A_REVIEW_EXTRA || path.join(__dirname,'m3a-extra.cjs'))({record,run,makePoolV2Scenario,makeBaseV1Scenario,schema,engine,base,root});
record.additionalReviewPins=['nest-boilerplate/nest-boilerplate/src/modules/region-lab/region.dto.ts','nest-boilerplate/nest-boilerplate/src/modules/region-lab/region.controller.ts','nest-boilerplate/nest-boilerplate/src/modules/region-lab/region-store.service.ts','nest-boilerplate/nest-boilerplate/src/app.module.ts'].map(file=>({file,sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')}));
fs.writeFileSync(process.argv[2],JSON.stringify(record,null,2)+'\n');
console.log(JSON.stringify({pins:record.pins.length,pinFailures:record.pins.filter(p=>!p.match||!p.bytesMatch),findings:record.findings},null,2));
