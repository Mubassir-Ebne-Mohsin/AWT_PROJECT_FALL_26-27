import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const root=process.argv[2],p=f=>path.join(root,f),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const read=f=>JSON.parse(fs.readFileSync(p(f),'utf8'));
const base='docs/audit/region-lab-calibration-2026-11-28/v4-integration-correction-20261201/';
const verify=read(base+'verification-v3.json');assert.equal(verify.status,'passed');assert.deepEqual(verify.counts,{tests:102,pass:102,fail:0});assert.equal(verify.faults.filter(f=>f.caught).length,6);
for(const [f,h] of Object.entries(verify.candidateHashes))assert.equal(sha(fs.readFileSync(p(f))),h,f);
const baseline=read(base+'baseline.json');for(const [f,h] of Object.entries(baseline.preservation))assert.equal(sha(fs.readFileSync(p(f))),h,f);
const {timingSourcesV4}=await import(pathToFileURL(p('calibration/region-lab/lib/timing-r1-harness-v4.mjs')));
const sources=timingSourcesV4();
const receipt=read('calibration/region-lab/approval.timing-feasibility-r1.json');assert.equal(receipt.measurementExecution,'deferred_pending_separate_authorization');assert.equal(receipt.attemptsAuthorized,0);assert.equal(receipt.attemptConsumed,false);
const ready={date:'2026-12-01',status:'READY_FOR_NARROW_INDEPENDENT_REREVIEW',verification:base+'verification-v3.json',verificationSha256:sha(fs.readFileSync(p(base+'verification-v3.json'))),counts:verify.counts,faultsCaught:6,
 sourceInventory:sources,sourcePins:Object.keys(sources).length,reviewedBaselineCopies:baseline.archived,priorHashesVerified:64,
 existingTestsEdited:false,frozenBrokerRebuilt:false,physicalPreflightExecuted:false,physicalTimingScreenExecuted:false,measurementAuthorization:receipt,stage8Complete:false};
fs.writeFileSync(p(base+'ready.json'),JSON.stringify(ready,null,2)+'\n',{flag:'wx'});
const guide='docs/REGION-LAB-V4-INTEGRATION-CORRECTION-HANDOFF.md';
fs.writeFileSync(p(guide),`# Corrected V4 integration checkpoint

Status: READY_FOR_NARROW_INDEPENDENT_REREVIEW. Date2026-12-01. Owner-requested corrective engineering complete; Antigravity re-review remains outstanding. Verification SHA256 ${ready.verificationSha256}.

## Corrected scope

1. Broker cutoff-lock rejection no longer bypasses resource/echo/parent close. closeAfterBrokerLockV4 records lock failure and still invokes the original close path. Preflight also closes the sampler in finally; collector exceptions invoke endpoint close before restoring methods. Broker cleanup stays invalid on refusal rather than masking it.
2. A resource launch that rolls back cleanly releases its busy slot only if no owned/coordinator entry or new unresolved rollback remains. Unverified rollback keeps capacity blocked and cleanup invalid.
3. Absolute per-query requests are validated for finite/non-expired values and conservatively capped by parent-now+5000ms and the established immutable cell cutoff. The original absolute requested timestamp is retained when smaller, so delayed requests do not get a fresh duration. The injected+2ms test is robustness coverage, not evidence of real Node clock skew. Cell cutoff identity/expiry remains unchanged. Inspect this contract in narrow review; it does not authorize a methodology change for measurement.
4. A V4 backend boundary composes rollback callbacks on both parent and worker paths. It removes a coordinator entry only for matching scope and verified complete exit proof; failed/missing proof retains ownership. Frozen V3 sampler/coordinator and broker adapter remain untouched.
5. Broker outputBudgetExceeded becomes QUERY_OUTPUT_BUDGET, including remote completion messages, so truncated output cannot produce a valid power sample. Both parent/common host-sample paths have regressions.
6. A well-formed common scope with a different live parent-container ID is rejected before any backend verify. Removing the guard now causes unexpected acceptance/operation, caught with AssertionError rather than undefined-entry TypeError. The source inventory includes broker synthetic/native/positive-budget tests, correction tests, both relevant loader scripts and correction runner.

Additional scoped hygiene: cyclic/oversized worker messages fail fast and invalidate the session; synchronous postMessage errors settle pending RPCs; parent-sampler generation includes cell position, and construction failure closes its broker session. Optional comments not physically exercised remain subject to independent review rather than blanket claims.

## Fresh verification

102/102 synthetic/regression tests pass in one complete fresh final run: core16, V3 harness24, host sampler18, integration14, NEW corrections12 and broker V2 synthetic18. Six deliberate in-memory assertion faults caught: cleanup short-circuit, busy slot retained, verified ghost retained, ignored output marker, missing deadline cap and valid foreign-container mismatch accepted. Three changed/new ESM files pass syntax/scoped ESLint.64 frozen/prior hashes match, all six reviewed original files archived before edits and unchanged existing test assertions retained.

Full TAP/fault output: ${base}verification-v3.json. Exact current${ready.sourcePins}-file source inventory and candidate hashes: ${base}ready.json. Archived reviewed baseline: baseline.json and baseline/. Source/test changes are limited to timing-r1-integration-v4.mjs, timing-r1-harness-v4.mjs and NEW timing-r1-integration-v4-correction.test.mjs; all other V4 source and existing tests remain as reviewed. New correction runner/loader and audit outputs are additive.

Initial verification.json retains a timeout from the new cyclic-message test: its receiving MessagePort was not started. Fixed that new fixture and confirmed it alone. verification-v2.json retains102 passing tests but a cleanup mutation that escaped as Error rather than AssertionError. Strengthened only the NEW fixture to mimic collector all-settled close handling, and asserted the clean second launch explicitly. Final verification-v3.json reruns the complete suite and all faults cleanly. No previous test or evidence was weakened, deleted or overwritten.

## Antigravity task and boundaries

Follow docs/ANTIGRAVITY-V4-CORRECTION-REREVIEW-ASSIGNMENT.md. The checkpoint is now stable; inspect ready.json hashes, compare baseline copies and independently check findings1-6, especially negative proof handling, delayed/expired deadline semantics, parent cleanup and genuine ownership fault behavior. Use exclusive new review artifacts. Do not modify canonical code or run native workloads. Return an evidence-backed verdict; no independent approval is claimed here.

Timing receipt remains deferred/0 attempts/unconsumed. Frozen broker source/binary/provenance, V3 modules, original failed measurements, earlier protocols/receipts and Antigravity review artifacts remain intact. No compilation, physical preflight, nine-cell screen, SQL, application-service change, commit or push. All work uncommitted. Prior non-executable measurement draft remains historical with provisional old pins and must be replaced by a new reviewed final package after re-review. Stage8 incomplete.
`,{flag:'wx'});
const own='| Codex | Owner-approved scoped V4 correction: integration/harness only, NEW correction regressions and fresh exclusive v4-integration-correction-20261201 audit/guide; preserve reviewed baseline, frozen broker/V3 and old tests; no measurements | 2026-12-01 | Active |';
const other='| Antigravity | Narrow independent re-review of completed corrected V4 checkpoint per docs/ANTIGRAVITY-V4-CORRECTION-REREVIEW-ASSIGNMENT.md; read-only source, exclusive re-review outputs; wait for Codex READY handoff | 2026-12-01 | Assigned; wait for READY checkpoint, not reviewing changing files |';
const note='**2026-12-01 Codex scoped V4 correction READY for Antigravity narrow re-review:** Preserved all six reviewed baseline snapshots; corrected lock-failure cleanup, clean/unresolved busy-slot handling, conservative absolute per-query caps, verified rollback ghosts on parent/worker paths, and truncated-output invalidity. Added12 NEW regressions and stronger valid foreign-container fault/source inventory; existing tests/frozen broker/V3 unchanged. Fresh complete verification102/102 passes,6 assertion faults caught,3 ESM syntax/lint clean,64 prior hashes preserved. Initial new MessagePort fixture timeout and mutation assertion improvement retained in separate failed audits; final verification-v3.json is fresh, not reused. Guide docs/REGION-LAB-V4-INTEGRATION-CORRECTION-HANDOFF.md READY with current source pins/hashes. Antigravity assignment docs/ANTIGRAVITY-V4-CORRECTION-REREVIEW-ASSIGNMENT.md now ready for pickup (not started by Codex). No native workload, physical preflight/screen, SQL, compilation, service changes, commit/push. Codex claim released; correction uncommitted, review still required before final registration; Stage8 incomplete.';
for(const f of ['docs/PROJECT-STATE.md','docs/HANDOFF-LOG.md','docs/STRESSFORGE-PROGRESS-REPORT.md']){
 const before=fs.readFileSync(p(f),'utf8'),nl=before.includes('\r\n')?'\r\n':'\n',i=before.indexOf('\n');let next=before.slice(0,i+1)+nl+note+nl+nl+before.slice(i+1);
 if(f==='docs/PROJECT-STATE.md'){assert.ok(before.includes(own));next=next.replace(own,own.replace('| Active |','| Released;102 tests/6 faults pass; READY for narrow independent re-review |'));if(next.includes(other))next=next.replace(other,other.replace('| Assigned; wait for READY checkpoint, not reviewing changing files |','| Assigned; READY handoff available; awaiting Antigravity pickup |'));}
 fs.writeFileSync(p(f),next);
}
for(const name of ['start-v4-correction.cjs','patch-v4-correction.cjs','finish-v4-correction.mjs'])fs.copyFileSync(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1')),name),p(base+name),fs.constants.COPYFILE_EXCL);
const paths=[guide,'docs/ANTIGRAVITY-V4-CORRECTION-REREVIEW-ASSIGNMENT.md',...Object.keys(verify.candidateHashes),...fs.readdirSync(p(base)).filter(f=>f!=='baseline'&&f!=='manifest.json').map(f=>base+f),...Object.values(baseline.archived).map(v=>v.copy)];
fs.writeFileSync(p(base+'manifest.json'),JSON.stringify(Object.fromEntries([...new Set(paths)].map(f=>[f,sha(fs.readFileSync(p(f)))])),null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({guide,ready:base+'ready.json',sourcePins:ready.sourcePins,tests:102,faults:6,antigravity:'READY for pickup',measurements:false}));
