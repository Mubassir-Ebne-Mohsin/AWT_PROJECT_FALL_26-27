/** Copied frozen test transport/clock only; no native imports. */
import EventEmitter from 'node:events';
const FROZEN_HELPER_SHA='f515a59e89febb1f1b77d66579a52bd26ce1be597cbee2331bed9d59606deb94';
function createVirtualClock(startMs = 688.6) {
  let nowMs = startMs;
  let nextId = 0;
  let pumping = false;
  const timers = new Map();

  const pump = () => {
    if (pumping) return;
    pumping = true;
    queueMicrotask(async () => {
      try {
        while (timers.size > 0) {
          await new Promise((r) => setImmediate(r));
          if (timers.size === 0) break;
          let earliest = null;
          for (const t of timers.values()) {
            if (!earliest || t.dueAt < earliest.dueAt || (t.dueAt === earliest.dueAt && t.id < earliest.id)) {
              earliest = t;
            }
          }
          if (!earliest) break;
          timers.delete(earliest.id);
          if (earliest.dueAt > nowMs) nowMs = earliest.dueAt;
          earliest.fn();
        }
      } finally {
        pumping = false;
        if (timers.size > 0) pump();
      }
    });
  };

  return {
    now: () => nowMs,
    advance: (ms) => {
      nowMs += ms;
    },
    setTimer: (fn, ms) => {
      const id = ++nextId;
      const delay = Math.max(0, Number.isFinite(ms) ? ms : 0);
      timers.set(id, { id, dueAt: nowMs + delay, fn });
      pump();
      return id;
    },
    clearTimer: (id) => {
      timers.delete(id);
    },
  };
}

function createFakeBrokerV4Process({
  mode = 'power-status-v2',
  helperSha = FROZEN_HELPER_SHA,
  advanceClock,
  sampleBehavior = () => ({}),
  chunkSize = null,
  wireSuffix = '\n',
  padJsonWhitespace = false,
  emitRawHook = null,
}) {
  const child = new EventEmitter();
  child.pid = 74100;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  const activeJobs = new Map();
  let jobSeq = 0;
  let closed = false;
  let rx = '';
  const helloTick = 100_000;
  const freq = 10_000_000;

  const serializeObj = (obj) => {
    if (!padJsonWhitespace) return JSON.stringify(obj);
    const json=JSON.stringify(obj);let quoted=false,escaped=false,result='';
    for(const ch of json){
      if(quoted){result+=ch;if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch==='"')quoted=false;}
      else if(ch==='"'){quoted=true;result+=ch;}
      else result+=ch===','||ch===':'?' '+ch+' ':ch;
    }return result;
  };

  const emitRawBytes = (buf) => {
    if (closed) return;
    queueMicrotask(() => {
      if (closed) return;
      if (Number.isSafeInteger(chunkSize) && chunkSize > 0 && buf.length > chunkSize) {
        for (let i = 0; i < buf.length; i += chunkSize) {
          child.stdout.emit('data', buf.subarray(i, Math.min(buf.length, i + chunkSize)));
        }
      } else {
        child.stdout.emit('data', buf);
      }
    });
  };

  const emitObj = (obj, customSuffix = wireSuffix) => {
    const rawStr = serializeObj(obj) + customSuffix;
    emitRawBytes(Buffer.from(rawStr, 'utf8'));
  };

  const handleLine = (line) => {
    const msg = JSON.parse(line);
    if (typeof emitRawHook === 'function') {
      const handled = emitRawHook({ msg, emitRawBytes, emitObj, activeJobs, child });
      if (handled === true) return;
    }

    if (msg.type === 'hello') {
      advanceClock(0.4);
      emitObj({
        reqId: msg.reqId,
        ok: true,
        type: 'hello-ack',
        protocolVersion: 5,
        brokerVersion: 4,
        emergencyCleanupProofSupported: true,
        mode,
        pinnedHelperSha256: helperSha,
        sessionId: msg.sessionId,
        brokerPid: child.pid,
        brokerHelloTick: helloTick,
        brokerTickFrequency: freq,
      });
      return;
    }

    if (msg.type === 'set-cleanup-cutoff') {
      advanceClock(0.2);
      emitObj({
        reqId: msg.reqId,
        ok: true,
        expiredBeforeReceipt: false,
        brokerCutoffTicks: helloTick + freq * 5,
      });
      return;
    }

    if (msg.type === 'launch') {
      const sampleIdx = jobSeq;
      const jobId = `job-${++jobSeq}`;
      const pid = 9100 + jobSeq;
      activeJobs.set(jobId, {
        jobId,
        sampleIdx,
        pid,
        scopeId: msg.scopeId,
        verifyCalls: 0,
      });
      advanceClock(sampleIdx === 0 ? 50.0 : 2.5);
      emitObj({
        reqId: msg.reqId,
        ok: true,
        state: 'suspended',
        jobId,
        scopeId: msg.scopeId,
        pid,
        identityToken: `stageb-p1-session:${jobId}:${pid}`,
        preExecutionBound: true,
        survivesWorkerTermination: true,
      });
      return;
    }

    if (msg.type === 'resume') {
      const job = activeJobs.get(msg.jobId);
      if (!job) {
        emitObj({ reqId: msg.reqId, ok: false, reason: 'UNKNOWN_OR_CLOSED_JOB' });
        return;
      }
      advanceClock(job.sampleIdx === 0 ? 10.6 : 1.4);
      emitObj({ reqId: msg.reqId, ok: true, state: 'running', jobId: msg.jobId, pid: job.pid });

      const behavior = sampleBehavior(job.sampleIdx, job) ?? {};
      if (behavior.hangJobExit === true) {
        return; // never emit job-exited to exercise HOST_QUERY_TIMEOUT!
      }
      queueMicrotask(() => {
        advanceClock(behavior.execMs ?? 34.2);
        const stdout = behavior.stdout ?? 'Online\n';
        const stderr = behavior.stderr ?? '';
        const ev = {
          type: 'job-exited',
          jobId: job.jobId,
          scopeId: job.scopeId,
          pid: job.pid,
          exitCode: behavior.exitCode ?? 0,
          stdout,
          stderr,
          outputBytes: Buffer.byteLength(stdout + stderr, 'utf8'),
          outputBudgetExceeded: behavior.outputBudgetExceeded === true,
        };
        emitObj(ev);
        if (behavior.emitDuplicateJobExited === true) {
          emitObj(ev);
        }
      });
      return;
    }

    if (msg.type === 'terminate') {
      const job = activeJobs.get(msg.jobId);
      if (!job) {
        emitObj({ reqId: msg.reqId, ok: true, jobId: msg.jobId, alreadyClosed: true });
        return;
      }
      advanceClock(0.8);
      emitObj({ reqId: msg.reqId, ok: true, jobId: msg.jobId, terminated: true, inBudget: true });
      return;
    }

    if (msg.type === 'verify') {
      const job = activeJobs.get(msg.jobId);
      if (!job) {
        emitObj({
          reqId: msg.reqId,
          ok: false,
          exited: false,
          verified: false,
          descendantsChecked: false,
          rootExited: false,
          remainingPids: [],
          reason: 'UNKNOWN_OR_CLOSED_JOB',
        });
        return;
      }
      job.verifyCalls += 1;
      const behavior = sampleBehavior(job.sampleIdx, job) ?? {};
      const custom = typeof behavior.onVerify === 'function' ? behavior.onVerify({ reqId: msg.reqId, job }) : null;
      if (custom) {
        if (custom.hangVerify === true) return; // never reply to exercise verify timeout!
        advanceClock(custom.delayMs ?? 0.8);
        if (custom.closeJob === true) activeJobs.delete(msg.jobId);
        if (typeof custom.rawBuffer !== 'undefined') {
          emitRawBytes(custom.rawBuffer);
        } else {
          emitObj(custom.reply);
        }
        return;
      }
      advanceClock(0.8);
      activeJobs.delete(msg.jobId);
      emitObj({
        reqId: msg.reqId,
        ok: true,
        jobId: msg.jobId,
        exited: true,
        verified: true,
        descendantsChecked: true,
        rootExited: true,
        assignedCount: 0,
        remainingPids: [],
        reason: null,
      });
      return;
    }

    if (msg.type === 'shutdown') {
      const unresolved = activeJobs.size;
      const empty = unresolved === 0;
      activeJobs.clear();
      advanceClock(1.0);
      emitObj({
        reqId: msg.reqId,
        ok: true,
        shutdown: true,
        expiredBeforeOrDuringShutdown: false,
        inBudgetVerified: empty,
        allVerifiedEmpty: empty,
        unresolvedCount: unresolved,
      });
      queueMicrotask(() => {
        if (!closed) {
          closed = true;
          child.emit('close', 0, null);
        }
      });
    }
  };

  child.stdin = {
    write(chunk) {
      if (closed) return;
      rx += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      let nl;
      while ((nl = rx.indexOf('\n')) !== -1) {
        const line = rx.slice(0, nl).replace(/\r$/, '');
        rx = rx.slice(nl + 1);
        if (line.length > 0) handleLine(line);
      }
    },
    end() {
      if (!closed) {
        closed = true;
        queueMicrotask(() => child.emit('close', 0, null));
      }
    },
    destroy() {
      this.end();
    },
  };

  return child;
}


export {createVirtualClock,createFakeBrokerV4Process};
