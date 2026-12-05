const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process'),assert=require('node:assert/strict');
const root=process.argv[2],p=f=>path.join(root,f),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const base='docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-integration-20261201/';
const read=f=>JSON.parse(fs.readFileSync(p(f),'utf8'));
const results=read(base+'verification-final.json');assert.equal(results.status,'passed');assert.equal(results.faults.length,4);
for(const [f,h] of Object.entries(results.candidateHashes))assert.equal(sha(fs.readFileSync(p(f))),h,f);
const baseline=read(base+'baseline.json');for(const [f,h] of Object.entries(baseline.priorHashes))assert.equal(sha(fs.readFileSync(p(f))),h,f);
const cliChecks=[];
for(const arg of ['--help','--preflight']){
 const run=cp.spawnSync(process.execPath,['--max-old-space-size=192','calibration/region-lab/timing-feasibility-v4.mjs',arg],{cwd:root,encoding:'utf8',windowsHide:true,timeout:10000});
 assert.equal(run.status,arg==='--help'?0:2,run.stdout+run.stderr);
 if(arg==='--preflight')assert.match(run.stdout,/PHYSICAL_NOT_AUTHORIZED/);
 cliChecks.push({arg,status:run.status,stdout:run.stdout,stderr:run.stderr});
}
fs.writeFileSync(p(base+'cli-checks.json'),JSON.stringify(cliChecks,null,2)+'\n',{flag:'wx'});
for(const name of ['install-v4-integration.cjs','fix-v4-integration.cjs','refine-v4-checks.cjs','finalize-v4-checks.cjs','finish-v4-integration.cjs'])fs.copyFileSync(path.join(__dirname,name),p(base+name),fs.constants.COPYFILE_EXCL);
const guide='docs/REGION-LAB-TIMING-R1-V4-INTEGRATION.md';
fs.writeFileSync(p(guide),`# Timing-r1 V4 harness integration engineering

2026-12-01. Additive engineering checkpoint complete; physical timing not executed or authorized. Existing V3 harness/validator/scheduler, broker source/binary and prior audits remain unchanged. User resumed next sequential Stage8 task.

## Architecture and files

- calibration/region-lab/lib/timing-r1-integration-v4.mjs: TimingBrokerSessionV4 owns exactly one frozen power-query-mode broker per preflight/cell, its parent coordinator and an immutable shared cleanup lock. ResourceBrokerProxyV4 runs in the resource worker and communicates over the transferred MessagePort; it never creates another broker. Parent verifies the fixed POWER_COMMAND specification, resource scope ownership and parent registration before explicit resume. Normal per-query deadlines do not lock the whole-cell cleanup cutoff. Closure includes unresolved requests/containers/rollbacks and requires the actual broker shutdown proof within that same cutoff.
- calibration/region-lab/lib/timing-r1-resource-worker-v4.mjs: preserves V3 worker-owned periodic monitoring and sampler semantics, replacing its unavailable native backend with the parent-broker proxy. All worker-to-parent command/response/completion overhead remains included; no compensation is subtracted.
- calibration/region-lab/lib/timing-r1-harness-v4.mjs: preflight, cell-worker creation, collector cleanup wrapper, source inventory and campaign dependencies. Reuses the reviewed V3 scheduler, full validator, host sampler, resource handler, worker endpoints and saved-run ledger. One broker is present in all three modes; baseline still omits the extra parent sampler and common resource monitoring still originates in the resource worker. Source inventory statically pins the V4 modules/tests/runner, exact containment proposal/receipt, frozen source/executable and provenance plus V3 dependencies. Runtime metadata discloses process inventory. Broker cleanup failure or raw bounds failure clears raw.cleanupComplete so the existing full validator cannot accept the cell. Raw cleanup duration includes broker shutdown/exit; existing5000ms limit stays intact.
- calibration/region-lab/timing-feasibility-v4.mjs: bounded192MiB CLI exposing --help, --preflight, --verify and --measure. Current deferred receipt rejects physical preflight/measurement before broker spawn or attempt consumption. V3 artifact kind/format remains compatible; on-disk registration/report carry integrationVersion4 and the exact containment proposal SHA. Reusing saved-byte verification is explicitly byte integrity only, not acceptance or numerical verification.
- calibration/region-lab/test/timing-r1-integration-v4.test.mjs:14 new synthetic integration tests, including actual MessageChannel transport, ownership/registration, cleanup cutoff, source pins and CLI denial. These tests use a synthetic broker and do not establish physical timing feasibility or exercise the complete integrated physical worker campaign.

## Verification and evidence

14/14 new integration tests pass;42/42 preserved regressions pass (24 V3 harness +18 broker V2 synthetic). Four in-memory AssertionError fault checks caught: mutable cleanup cutoff, removed resource ownership guard, ignored broker cleanup failure, and falsely accepted broker shutdown. Five new ESM files pass node --check and scoped ESLint, zero errors/warnings.64 frozen/prior hashes unchanged. No broker compilation, native integration workload, nine-cell screen, database operation, application service change, commit or push. Measurement receipt remains deferred/zero attempts/unconsumed.

Evidence directory: ${base}. baseline.json retains pre-edit hashes; verification.json records initial Windows --import path failure; verification-v2.json retains complete56 passing tests/four caught faults and lint-global failure; verification-final.json reuses those passing suites/faults while rerunning syntax/lint/preservation after runner-only fixes. Initial wrapper reference-restoration failure (13/14) is retained in initial-failure.json and fixed in implementation without changing the assertion. Immutable copies of prior runner attempts are preserved. run-checks.cjs refuses to overwrite its exclusive output; a fresh output revision is required for another verification. Helper scripts and CLI denial/help output are retained. Final candidate hashes are in verification-final.json. No existing tests were edited.

## Limits and next step

This is an engineering checkpoint for independent review, not acceptance. The real integrated worker/preflight/cell path has not been physically exercised; authorization and resource gates remain deliberately active. Review parent-broker routing, one-broker inventory, message/deadline handling, lifecycle/exception cleanup, raw accounting and source registration before requesting a separately authorized nine-cell screen. No claim is made that this host will meet5ms p99 or50ms maximum dispatch lateness. Changes to methodology must be prospectively registered/reapproved; no thresholds or historical evidence were changed. Stage8 remains incomplete.

All five new source/test files, this guide and new audit directory are local/uncommitted. Claim released for review; remaining Stage8 work follows the established sequence.
`,{flag:'wx'});
const shared=['docs/PROJECT-STATE.md','docs/HANDOFF-LOG.md','docs/STRESSFORGE-PROGRESS-REPORT.md'];
const claim='| Codex | Owner-resumed V4 harness integration engineering: new integration/harness/resource-worker/CLI and integration tests, exclusive timing-r1-v4-integration-20261201 evidence/shared status; preserve frozen V3 sources, broker binary and all prior evidence; no physical screen | 2026-12-01 | Active |';
assert.ok(fs.readFileSync(p(shared[0]),'utf8').includes(claim));
const note='**2026-12-01 Codex V4 timing harness integration engineering complete for review (synthetic only):** Added TimingBrokerSessionV4/ResourceBrokerProxyV4, V4 resource worker, harness wrapper/source pins and CLI, plus14 integration tests. One parent broker shared by common-worker and parent samplers; parent registration before resume; per-query deadlines separated from immutable cell cleanup; broker exit counted within same5000ms cutoff and failure invalidates existing full validator.14 new +42 preserved tests pass,4 deliberate faults caught, five new ESM syntax/lint clean,64 prior hashes unchanged. Actual MessageChannel tested with synthetic broker; integrated physical worker/cell path NOT exercised. CLI --preflight/--measure refuse current deferred receipt before native activity/consumption. Initial method-reference bug fixed; Windows loader/lint-global runner failures retained; only lint/preservation rerun after runner-only correction. Guide docs/REGION-LAB-TIMING-R1-V4-INTEGRATION.md; exclusive audit timing-r1-v4-integration-20261201/ with final hashes. No existing source/test/evidence edit, broker rebuild, native screen, SQL, service changes, commit/push. Five new files/guide/evidence uncommitted; claim released; independent integration review next, separate timing authorization thereafter; Stage8 incomplete.';
for(const f of shared){const before=fs.readFileSync(p(f),'utf8'),nl=before.includes('\r\n')?'\r\n':'\n',i=before.indexOf('\n');let updated=before.slice(0,i+1)+nl+note+nl+nl+before.slice(i+1);if(f===shared[0])updated=updated.replace(claim,claim.replace('| Active |','| Released;56 synthetic tests/4 faults pass; integration review before any physical screen |'));fs.writeFileSync(p(f),updated);}
const manifestFiles=[guide,...Object.keys(results.candidateHashes),...fs.readdirSync(p(base)).filter(f=>f!=='manifest.json').map(f=>base+f)];
fs.writeFileSync(p(base+'manifest.json'),JSON.stringify(Object.fromEntries(manifestFiles.map(f=>[f,sha(fs.readFileSync(p(f)))])),null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({guide,evidence:base+'verification-final.json',tests:56,faultsCaught:4,priorHashesVerified:64,status:'engineering_complete_for_review',physicalCampaignExecuted:false}));
