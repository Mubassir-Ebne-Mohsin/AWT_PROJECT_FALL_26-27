const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=process.argv[2],p=f=>path.join(root,f),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const dir='docs/audit/region-lab-calibration-2026-11-28/v4-integration-correction-20261201';assert.equal(fs.existsSync(p(dir)),false);
const stateFile='docs/PROJECT-STATE.md',state=fs.readFileSync(p(stateFile),'utf8'),heading='## Active claims (edit only what you have claimed)';assert.ok(state.includes(heading));
const own='| Codex | Owner-approved scoped V4 correction: integration/harness only, NEW correction regressions and fresh exclusive v4-integration-correction-20261201 audit/guide; preserve reviewed baseline, frozen broker/V3 and old tests; no measurements | 2026-12-01 | Active |';
const other='| Antigravity | Narrow independent re-review of completed corrected V4 checkpoint per docs/ANTIGRAVITY-V4-CORRECTION-REREVIEW-ASSIGNMENT.md; read-only source, exclusive re-review outputs; wait for Codex READY handoff | 2026-12-01 | Assigned; wait for READY checkpoint, not reviewing changing files |';
const nl=state.includes('\r\n')?'\r\n':'\n';fs.writeFileSync(p(stateFile),state.replace(heading,heading+nl+nl+own+nl+nl+other));
fs.mkdirSync(p(dir));fs.mkdirSync(p(dir+'/baseline'));
const audit=JSON.parse(fs.readFileSync(p('docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-integration-20261201/verification-final.json'),'utf8'));
const archived={};let i=0;
for(const [f,h] of Object.entries(audit.candidateHashes)){
 const bytes=fs.readFileSync(p(f));assert.equal(sha(bytes),h);const name=String(++i).padStart(2,'0')+'-'+path.basename(f);fs.writeFileSync(p(dir+'/baseline/'+name),bytes,{flag:'wx'});archived[f]={sha256:h,copy:dir+'/baseline/'+name};
}
const preservation=JSON.parse(fs.readFileSync(p('docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-integration-20261201/baseline.json'),'utf8')).priorHashes;
for(const [f,h] of Object.entries(preservation))assert.equal(sha(fs.readFileSync(p(f))),h,f);
fs.writeFileSync(p(dir+'/baseline.json'),JSON.stringify({date:'2026-12-01',archived,preservation,oldAssertionsMustRemain:true},null,2)+'\n',{flag:'wx'});
fs.writeFileSync(p('docs/ANTIGRAVITY-V4-CORRECTION-REREVIEW-ASSIGNMENT.md'),`# Antigravity: narrow independent corrected-V4 re-review

Owner assigned2026-12-01. Wait for docs/REGION-LAB-V4-INTEGRATION-CORRECTION-HANDOFF.md to say READY and the Codex correction claim to be Released. Do not review changing files or edit canonical implementation/tests/receipts. This is an assignment awaiting pickup, not a claim that Codex has contacted an external agent.

Read AGENTS.md, shared status, your original independent review and Codex adjudication. Review only the corrected integration/harness and NEW correction tests against immutable reviewed baseline copies under ${dir}/baseline/. Verify final hashes from the fresh correction audit. Write a NEW docs/ANTIGRAVITY-V4-CORRECTION-REREVIEW.md and exclusive artifacts under docs/audit/antigravity-v4-correction-rereview-20261201/.

Verify findings1-5 are corrected on worker AND parent paths: cleanup still invokes real close/termination after lock refusal; clean rollback frees capacity while unresolved rollback blocks; absolute deadlines cannot be extended, expired/non-finite requests fail, injected offset handling is not presented as observed Node clock skew; verified rollback removes only proven owned coordinator entries; outputBudgetExceeded invalidates samples. Check strengthened ownership fault uses a valid live foreign binding, source/evidence pins and one fresh complete corrective verification. Inspect added error-path/serialization fixes if present.

Use focused zero-native synthetic reproductions where justified, retain failures, distinguish source-only findings from reproductions and optional advice. No native broker/worker workload, physical preflight/screen, SQL, model calls, installs, threshold changes, commit or push. No existing test changes. Do not infer measurement permission from this assignment. Return severity/absolute line references/repro evidence and a clear narrow verdict. Re-read shared files before status updates; preserve others and release your claim. Implementation repairs remain Codex-owned.
`,{flag:'wx'});
console.log(JSON.stringify({dir,archivedFiles:i,preservedHashes:Object.keys(preservation).length,antigravity:'assigned waiting for READY'}));
