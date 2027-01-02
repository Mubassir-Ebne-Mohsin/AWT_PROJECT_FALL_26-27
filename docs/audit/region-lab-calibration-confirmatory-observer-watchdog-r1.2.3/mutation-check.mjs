// Offline only. Import hooks mutate exactly one candidate module in memory in a
// disposable Node test runner, never writing the module or touching prior packets.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';

const here = path.dirname(fileURLToPath(import.meta.url));
const folder = path.resolve(here, '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3');
const targets = {
  P: 'parent-watchdog.mjs',
  R: 'runner.mjs',
  V: 'v6-host-adapter.mjs',
  S: 'storage-store.mjs',
  G: 'verifier-gate.mjs',
};
const resolveTarget = code => code === 'G' ? path.join(here, targets[code]) : path.join(folder, targets[code]);
const test = path.join(here,'watchdog.test.mjs');
const rules = { heapMiB:256, concurrency:1, baselineTimeoutMs:180000, syntaxTimeoutMs:30000, targetedTimeoutMs:120000 };
const runNode = promisify(execFile);
const digest = f => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const mutants = [
 [
  "deadline-arm",
  1,
  "P",
  "arm(workEnd);",
  "arm(workEnd + 1);"
 ],
 [
  "progress-extension",
  1,
  "P",
  "if (event.kind === 'progress') return;",
  "if (event.kind === 'progress') return arm(now + RULES.maxEngineWallMs);"
 ],
 [
  "early-wakeup",
  1,
  "P",
  "if (clock.nowMs() < deadline) return arm(deadline);",
  "if (false) return arm(deadline);"
 ],
 [
  "work-strict",
  2,
  "P",
  "if (now > workEnd)",
  "if (now >= workEnd)"
 ],
 [
  "late-receipt",
  2,
  "P",
  "if (now > workEnd)",
  "if (now > workEnd + 1)"
 ],
 [
  "late-cleanup",
  3,
  "P",
  "if (clock.nowMs() > cleanupEnd) return finish(false);",
  "if (false) return finish(false);",
  "finish(clock.nowMs() <= cleanupEnd);",
  "finish(true);"
 ],
 [
  "drop-tree-check",
  3,
  "P",
  "if (!complete(proof)) {",
  "if (false) {"
 ],
 [
  "skip-termination",
  1,
  "P",
  "check(job.terminateTree() === true,",
  "check(true,"
 ],
 [
  "accept-stale",
  12,
  "P",
  "if (event?.token !== token) return;",
  "if (false) return;"
 ],
 [
  "ignore-final-drift",
  4,
  "P",
  "try { check(port.verify() === true, 'BINDING_UNVERIFIED'); } catch {",
  "try { /* omitted pin */ } catch {"
 ],
 [
  "late-grace-restart",
  2,
  "P",
  "Math.min(now, workEnd) + L.cleanupMaxMs",
  "now + L.cleanupMaxMs"
 ],
 [
  "unassign",
  3,
  "P",
  "job.assignedBeforeResume === true &&",
  "true &&"
 ],
 [
  "accept-crash",
  4,
  "P",
  "event.kind !== 'exit' || event.exitCode !== 0",
  "event.exitCode !== 0"
 ],
 [
  "v6-skip-duration",
  5,
  "R",
  "Number.isFinite(duration) && duration >= 0",
  "true"
 ],
 [
  "v6-skip-timeout",
  5,
  "R",
  "outcome.timedOut === false",
  "true"
 ],
 [
  "v6-skip-termination",
  5,
  "R",
  "outcome.terminationError === 0",
  "true"
 ],
 [
  "v6-host-90s",
  5,
  "V",
  "cleanupProof.cleanupDurationMs <= budget",
  "cleanupProof.cleanupDurationMs <= 90000"
 ],
 [
  "drop-clock-order",
  13,
  "P",
  "value >= 0 && value >= last",
  "value >= 0"
 ],
 [
  "allow-slot-overrun",
  9,
  "P",
  "now <= end,",
  "true,"
 ],
 [
  "discard-safety-lock",
  7,
  "R",
  "if (!observed.clean) retainStudyLock = true;",
  "if (!observed.clean) retainStudyLock = false;"
 ],
 [
  "grant-without-slot",
  13,
  "R",
  "(clock.assertOpen?.() ?? clock.nowMs())",
  "clock.nowMs()"
 ],
 [
  "dispatch-without-reserve",
  16,
  "R",
  "check(clock.end - clock.assertOpen() >= CONFIRMATORY_LIMITS.reserveOfflineWallMs,",
  "check(true,"
 ],
 [
  "uncertain-empty-proof",
  11,
  "P",
  "proof.jobEmptyVerified === true && proof.tempRemoved === true",
  "true"
 ],
 [
  "failure-as-success",
  10,
  "R",
  "if (!observed.ok) {",
  "if (false) {"
 ],
 [
  "skip-result-size",
  4,
  "P",
  "Buffer.byteLength(event.frame, 'utf8') > RULES.maxResultBytes",
  "false"
 ],
 [
  "drop-active-parent-timeout",
  1,
  "P",
  "if (state === 'WORK') return cleanup('ENGINE_WALL_EXCEEDED');",
  "if (state === 'WORK') return;"
 ],
 [
  "grant-restart-after-ambiguity",
  13,
  "R",
  "if (attemptStarted && deadlineFault(err)) {\n      retainStudyLock = true;",
  "if (attemptStarted && deadlineFault(err)) {\n      retainStudyLock = false;"
 ],
 [
  "phys-drop-clock-order",
  19,
  "R",
  "typeof value === 'number' && Number.isFinite(value) && value >= 0 && value >= last,",
  "typeof value === 'number' && Number.isFinite(value) && value >= 0,"
 ],
 [
  "phys-drop-clock-lock-retain",
  19,
  "R",
  "if (attemptConsumed && err?.message === 'PHYSICAL_CLOCK_INVALID') {\n      retainStudyLock = true;",
  "if (attemptConsumed && err?.message === 'PHYSICAL_CLOCK_INVALID') {\n      retainStudyLock = false;"
 ],
 [
  "v6-accept-inf-ram",
  19,
  "R",
  "Number.isFinite(outcome.minDuringAvailableMiB) &&",
  "true &&"
 ],
 [
  "preflight-reserve-drop-transcript",
  19,
  "R",
  "      const rejectTx = store.writeProcessTranscript(\n        slotId,\n        invocationId,\n        { status: 'REJECTED_PREFLIGHT', packetSha256, error: 'SLOT_PREFLIGHT_RESERVE_EXHAUSTED', wallMs: clock.nowMs() - startMs },\n        { attemptConsumedByThisInvocation: false }\n      );\n      return freeze({\n        status: 'REJECTED_PREFLIGHT',\n        attemptConsumed: false,\n        error: 'SLOT_PREFLIGHT_RESERVE_EXHAUSTED',\n        rejectedTranscriptSha256: rejectTx.sha256,\n      });",
  "      return freeze({\n        status: 'REJECTED_PREFLIGHT',\n        attemptConsumed: false,\n        error: 'SLOT_PREFLIGHT_RESERVE_EXHAUSTED',\n      });"
 ],
 [
  "phys-drop-pre-attempt-clock",
  20,
  "R",
  "      startedAt = clock.isoNow();\n      clock.nowMs();",
  "      startedAt = clock.isoNow();\n      /* omitted pre-attempt clock check */"
 ],
 [
  "phys-drop-precommit-attempt-clock",
  20,
  "S",
  "if (typeof preCommitCheck === 'function') preCommitCheck();",
  "/* omitted preCommitCheck */"
 ],
 [
  "phys-drop-pre-dispatch-clock",
  21,
  "R",
  "      for (const unit of admittedDispatchUnits) {\n        clock.nowMs();\n        const outcome = workerLauncher(unit);",
  "      for (const unit of admittedDispatchUnits) {\n        const outcome = workerLauncher(unit);"
 ],
 [
  "phys-drop-post-dispatch-clock",
  21,
  "R",
  "        const outcome = workerLauncher(unit);\n        clock.nowMs();\n        validateV6OutcomeAndCleanup(outcome);",
  "        const outcome = workerLauncher(unit);\n        validateV6OutcomeAndCleanup(outcome);"
 ],
 [
  "phys-accept-invalid-clock-nonfinite",
  20,
  "R",
  "typeof value === 'number' && Number.isFinite(value) && value >= 0 && value >= last,",
  "true,"
 ],
 [
  "phys-clear-clock-fault-latch",
  21,
  "R",
  "  function nowMs() {\n    if (fault) throw fault;",
  "  function nowMs() {\n    fault = null;"
 ],
 [
  "verifier-bypass-180s-gate",
  23,
  "G",
  "if (Number.isFinite(maxTimeoutMs) && parsed.durationMs > maxTimeoutMs) {",
  "if (false) {"
 ],
 [
  "verifier-restore-360s-timeout",
  23,
  "G",
  "candidateSuiteTimeoutMs: 180000,",
  "candidateSuiteTimeoutMs: 360000,"
 ],
 [
  "verifier-allow-duplicate-test-number",
  24,
  "G",
  "if (seenNumbers.has(num)) {\n      return { ok: false, reason: `TAP_DUPLICATE_TEST_NUMBER:${num}` };\n    }",
  "/* omitted duplicate test number check */"
 ],
 [
  "verifier-allow-bailout",
  24,
  "G",
  "if (/^\\s*Bail out!(?:\\s|$)/im.test(text)) {\n    return { ok: false, reason: 'TAP_BAIL_OUT_DETECTED' };\n  }",
  "/* omitted bailout check */"
 ],
 [
  "verifier-allow-nonsequential-order",
  24,
  "G",
  "if (orderedNumbers[i] !== i + 1) {\n      return { ok: false, reason: `TAP_TEST_ORDER_NONSEQUENTIAL:${i + 1}:${orderedNumbers[i]}` };\n    }",
  "/* omitted sequential order check */"
 ]
];

function replaceTarget(source,needle,replacement) {
  assert.equal(source.split(needle).length,2,'MUTATION_TARGET_DRIFT: '+needle);
  return source.replace(needle,()=>replacement);
}

const idx = process.env.SF_R12_TEST_MUTANT;
if (idx != null) {
  const [name,,target,from,to,second,other] = mutants[Number(idx)];
  const targetUrl = pathToFileURL(resolveTarget(target)).href;
  let loaded = 0;
  registerHooks({
    load(url,context,next) {
      if (url !== targetUrl) return next(url,context);
      const original = fs.readFileSync(fileURLToPath(url),'utf8').replaceAll('\r\n','\n');
      let source = replaceTarget(original,from,to);
      if(second) source = replaceTarget(source,second,other);
      assert.notEqual(source,original);
      ++loaded;
      return { format:'module',shortCircuit:true,source };
    },
  });
  process.on('exit',()=>console.log('R12_MUTATED '+name+' '+loaded));
} else if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const toPath = path.resolve(here, process.argv[2] ?? 'mutations.json');
  assert(path.dirname(toPath) === here && /^mutations(?:-run\d+)?\.json$/.test(path.basename(toPath)));
  assert(!fs.existsSync(toPath));
  const hashSources = ()=>Object.fromEntries([test,...Object.keys(targets).map(resolveTarget)].map(f=>[path.basename(f),digest(f)]));
  const before=hashSources();
  const args=['--max-old-space-size=256','--test','--test-isolation=none','--test-concurrency=1','--test-reporter=tap'];
  const output={ rules,before,results:[],baseline:false };
  try {
    const start=Date.now();
    const base=await runNode(process.execPath,[...args,test],{timeout:rules.baselineTimeoutMs,encoding:'utf8'});
    output.durationMs=Date.now()-start;
    assert.match(base.stdout,/^# pass 24\r?$/m);
    assert.match(base.stdout,/^# fail 0\r?$/m);
    output.baseline=true;
    for (const [index,[name,num,target]] of mutants.entries()) {
      const time=Date.now();
      const label='W'+String(num).padStart(2,'0');
      const command=['--import',pathToFileURL(fileURLToPath(import.meta.url)).href,...args,'--test-name-pattern=^'+label+'\\.',test];
      const syntax=await runNode(process.execPath,['--check',resolveTarget(target)],{timeout:rules.syntaxTimeoutMs});
      const v=await runNode(process.execPath,command,{
        env:{...process.env,SF_R12_TEST_MUTANT:String(index)},timeout:rules.targetedTimeoutMs,encoding:'utf8',
      }).catch(err=>err);
      const tap=v.stdout??'';
      const failure=tap.split(/\r?\n/).find(l=>l.startsWith('not ok '));
      const detected=v.code===1 && !v.killed && tap.includes('R12_MUTATED '+name+' 1') &&
        /^# tests 1\r?$/m.test(tap) && /^# fail 1\r?$/m.test(tap) &&
        failure?.includes(label+'.') && tap.includes('ERR_ASSERTION') && !tap.includes('SyntaxError');
      const kind=detected?'BEHAVIORAL':v.killed?'TIMEOUT':v.code==null?'SURVIVED':'INFRA_OR_WRONG_FAILURE';
      const proof=tap.split(/\r?\n/).filter(s=>/error: |actual: |expected: |code: |watchdog.test.mjs:\d+/.test(s)).map(l=>l.trim().slice(0,146)).slice(0,6);
      output.results.push({name,target:targets[target],label,kind,elapsedMs:Date.now()-time,failure,proof});
      console.log(name,kind);
    }
    assert.deepEqual(hashSources(),before);
    output.detected=output.results.filter(r=>r.kind==='BEHAVIORAL').length;
    assert.equal(output.detected,mutants.length);
  } catch (e) {
    output.error=String(e.message).slice(0,210);
    process.exitCode=1;
  } finally {
    fs.writeFileSync(toPath,JSON.stringify(output,null,2)+'\n',{flag:'wx'});
  }
}
