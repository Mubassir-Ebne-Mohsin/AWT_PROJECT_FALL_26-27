const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const repo=process.argv[2],p=f=>path.join(repo,f),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const dir='docs/audit/region-lab-calibration-2026-11-28/positive-budget-native-20261130';
const read=f=>JSON.parse(fs.readFileSync(p(f),'utf8'));
const baseline=read(dir+'/baseline.json');
for(const [f,h] of Object.entries(baseline.priorHashes))assert.equal(sha(fs.readFileSync(p(f))),h,f);
const native=read(dir+'/native-evidence.json'),run=read(dir+'/test-run.json');
assert.equal(run.status,0);assert.match(run.stdout,/# pass 3\r?\n/);
assert.equal(native.native.status,'passed');assert.ok(native.native.cleanup.every(x=>x.dead));
assert.equal(native.validatorFaults.length,5);assert.equal(native.nativeSourceClampingFault.caught,true);
const file='calibration/region-lab/test/timing-r1-win32-positive-budget.test.mjs';
const {Linter}=require(p('nest-boilerplate/nest-boilerplate/node_modules/eslint'));
const lint=new Linter().verify(fs.readFileSync(p(file),'utf8'),[{files:['**/*.mjs'],languageOptions:{ecmaVersion:'latest',sourceType:'module',globals:Object.fromEntries(['process','Buffer','setTimeout','structuredClone'].map(x=>[x,'readonly']))},rules:{'no-unused-vars':'error','no-undef':'error','no-unreachable':'error','no-dupe-keys':'error'}}],{filename:file});
assert.equal(lint.length,0,JSON.stringify(lint));
const post={date:'2026-11-30',status:'passed',tests:3,validatorFaultsCaught:5,staticNativeWaitFaultsCaught:1,
 shutdownWriteRemainingMs:native.native.shutdownWrites[0].remainingMs,
 shutdownWriteToExitMs:native.native.completedAtMs-native.native.shutdownWrites[0].atMs,
 completedBeforeDeadlineByMs:native.native.parentDeadlineMs-native.native.completedAtMs,
 nativeReply:native.native.shutdownReply,ownedPidsConfirmedDead:native.native.cleanup,
 priorHashesVerified:Object.keys(baseline.priorHashes).length,lint,
 newTestSha256:sha(fs.readFileSync(p(file))),nativeEvidenceSha256:sha(fs.readFileSync(p(dir+'/native-evidence.json'))),testRunSha256:sha(fs.readFileSync(p(dir+'/test-run.json'))),
 frozenBrokerRebuilt:false,physicalTimingCampaignExecuted:false,stage8Complete:false};
fs.writeFileSync(p(dir+'/verification.json'),JSON.stringify(post,null,2)+'\n',{flag:'wx'});
for(const name of ['install-positive-budget-test.cjs','run-positive-budget-test.cjs','finish-positive-budget.cjs'])fs.copyFileSync(path.join(__dirname,name),p(dir+'/'+name),fs.constants.COPYFILE_EXCL);
const guide='docs/REGION-LAB-POSITIVE-BUDGET-NATIVE-VERIFICATION.md';
fs.writeFileSync(p(guide),`# Focused positive-budget native shutdown verification

2026-11-30. Completed the user-requested focused test closing the coverage gap in ANTIGRAVITY-WIN32-BROKER-V2-NATIVE-REVIEW.md. No existing broker source, adapter, binary or test changed. New test: ${file}.

## Recorded outcome

Three checks pass: real native positive-budget shutdown, five deliberately invalid proof variants rejected with AssertionError, and native source clamping guard rejecting an in-memory fixed2000ms-per-job wait mutation. The latter is a static source contract check, not execution of a modified native binary. Scoped syntax and lint checks pass.

Two existing hardcoded10-second test_slow_exit_for_cutoff jobs were alive before shutdown. The exact frozen binary3981d195... received a shutdown RPC (recorded reqId7) with ${post.shutdownWriteRemainingMs.toFixed(4)}ms left in a250ms parent cleanup window. Native acknowledgment reported shutdown:true, expiredBeforeOrDuringShutdown:false, allVerifiedEmpty:true, inBudgetVerified:true and unresolvedCount:0. Adapter completion/process exit occurred ${(post.shutdownWriteToExitMs).toFixed(4)}ms after dispatch, ${(post.completedBeforeDeadlineByMs).toFixed(4)}ms before the parent deadline. Both job PIDs and broker PID independently confirmed dead. Actual command write and native acknowledgment establish the positive-budget native path rather than the prior fully-expired adapter-only EOF path.

Fault variants: no native dispatch, expired dispatch, late proof receipt, invalid native proof and unresolved ownership. They are pure proof-validator faults against a valid fixture. All five fail with AssertionError. The static guard also catches removal of GetRemainingWaitMsLocked from per-job shutdown waits. This check does not force a kernel wait to consume the entire budget or establish arbitrary scheduler behavior. It supplies the previously missing controlled native positive-budget path, alongside preserved synthetic/expired-entry checks.

The run passed on its first attempt; no retry or threshold adjustment.45 frozen/prior artifact hashes reverified before/after. Frozen C# source/binary/provenance, all prior native/synthetic tests and saved evidence remain unchanged. Timing receipt remains deferred, zero attempts and unconsumed. No rebuild, SQL, application-service changes, nine-cell timing campaign, commit or push. All new work local/uncommitted.

## Evidence and next step

${dir}/native-evidence.json records timestamps, raw acknowledgment, owned PID exit checks, faults and hashes. test-run.json retains complete TAP output; verification.json records lint/preservation and summary. baseline.json preserves pre-run hashes. Helper scripts retained for review; never overwrite existing evidence. To rerun the test, supply a fresh exclusive STRESSFORGE_POSITIVE_BUDGET_EVIDENCE path and run node --test --test-concurrency=1 --test-reporter=tap ${file}, only under the applicable isolated-native authorization.

The identified native checklist gap is closed. Next is separately scoped timing-harness integration engineering with the verified frozen V2 backend; then review integrated source pins, resource accounting, lifecycle and deadline evidence before separate owner authorization of the nine-cell timing screen. Stage8 remains incomplete and production accuracy is not established by containment tests.
`,{flag:'wx'});
const shared=['docs/PROJECT-STATE.md','docs/HANDOFF-LOG.md','docs/STRESSFORGE-PROGRESS-REPORT.md'];
const note='**2026-11-30 Codex owner-requested positive-budget native shutdown verification PASSED:** Added new timing-r1-win32-positive-budget.test.mjs; existing files/binary untouched.3/3 checks pass: real native shutdown of two live hardcoded slow-exit jobs entered with245.4239ms remaining in250ms window, native empty/in-budget acknowledgment and broker exit72.5876ms after dispatch (172.8363ms before deadline), both jobs+broker dead; five invalid proof AssertionError faults and one static fixed2000ms-per-job wait fault caught. Syntax/scoped lint clean;45 prior hashes unchanged. First attempt passed, no retries/rebuilds. Guide docs/REGION-LAB-POSITIVE-BUDGET-NATIVE-VERIFICATION.md; exclusive evidence under docs/audit/region-lab-calibration-2026-11-28/positive-budget-native-20261130/. Native coverage gap closed; next separately scoped harness integration engineering, then separate timing authorization. Timing receipt deferred/0 attempts unchanged; no campaign, SQL, application-service changes, commit/push. New test/guide/evidence uncommitted; claim released; Stage8 incomplete.';
const claim='| Codex | Owner-requested focused positive-budget native shutdown regression: new timing-r1-win32-positive-budget.test.mjs and exclusive positive-budget-native-20261130 audit/shared status; preserve all broker binaries, sources and prior tests/evidence | 2026-11-30 | Active |';
const state=fs.readFileSync(p(shared[0]),'utf8');assert.ok(state.includes(claim),'Missing active owner-requested claim');
for(const f of shared){const old=fs.readFileSync(p(f),'utf8'),nl=old.includes('\r\n')?'\r\n':'\n',i=old.indexOf('\n');let updated=old.slice(0,i+1)+nl+note+nl+nl+old.slice(i+1);if(f===shared[0])updated=updated.replace(claim,claim.replace('| Active |','| Released;3 checks pass; positive-budget native coverage closed; integration next |'));fs.writeFileSync(p(f),updated);}
console.log(JSON.stringify({guide,evidence:dir+'/verification.json',...post}));
