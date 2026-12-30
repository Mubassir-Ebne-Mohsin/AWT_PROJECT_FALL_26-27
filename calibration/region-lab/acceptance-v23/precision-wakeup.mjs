/**
 * Additive V23 high-capacity bounded yielding wakeup driver.
 * Preserves frozen precision-wakeup-v18.mjs untouched while raising maxRegistrations
 * from 4,096 (V18 2,000-request echo limit) to 250,000 for 22-second multi-extension reference cells.
 */
export const PRECISION_LIMITS_V23 = Object.freeze({
  lookaheadMs: 20,
  maxFutureMs: 30000,
  maxActive: 64,
  maxRegistrations: 250000,
  pollsPerWake: 25000,
  callbacksPerWake: 50000,
});

export function createPrecisionWakeupV23(io, overrides = {}) {
  for (const key of ['now', 'setTimer', 'clearTimer', 'setImmediate', 'clearImmediate']) {
    if (typeof io?.[key] !== 'function') throw Error('WAKEUP_IO:' + key);
  }
  const limits = {...PRECISION_LIMITS_V23, ...overrides};
  for (const [key, value] of Object.entries(limits)) {
    if (!(key in PRECISION_LIMITS_V23) || !Number.isSafeInteger(value) || value < 1 || value > PRECISION_LIMITS_V23[key]) {
      throw Error('WAKEUP_LIMIT:' + key);
    }
  }
  let last = -Infinity;
  let originMs = null;
  let closed = false;
  let polls = 0;
  let callbacks = 0;
  let registrations = 0;
  let peakActive = 0;
  let fallbackWakeups = 0;
  let firstFallback = null;
  let lastFallback = null;
  const pending = new Set();

  function now() {
    const t = io.now();
    if (!Number.isFinite(t) || t < last) throw Error('WAKEUP_CLOCK');
    last = t;
    originMs ??= t;
    return t;
  }
  function close() {
    if (closed) return;
    closed = true;
    for (const task of [...pending]) task.cancel();
  }
  function at(deadline, fn) {
    if (closed) throw Error('WAKEUP_CLOSED');
    const initial = now();
    if (!Number.isFinite(deadline) || deadline - initial > limits.maxFutureMs || typeof fn !== 'function') {
      throw Error('WAKEUP_ARGUMENT');
    }
    if (pending.size >= limits.maxActive) throw Error('WAKEUP_ACTIVE_LIMIT');
    if (registrations >= limits.maxRegistrations) throw Error('WAKEUP_REGISTRATION_LIMIT');
    const registration = ++registrations;
    let cancelled = false;
    let handle = null;
    let kind = null;
    let generation = 0;
    let localPolls = 0;
    let localCallbacks = 0;
    const task = {cancel};
    pending.add(task);
    peakActive = Math.max(peakActive, pending.size);

    function cancel() {
      if (cancelled) return;
      cancelled = true;
      generation++;
      if (handle !== null) {
        if (kind === 'timer') io.clearTimer(handle);
        else io.clearImmediate(handle);
      }
      handle = null;
      pending.delete(task);
    }
    function schedule(type, delay = 0) {
      const g = ++generation;
      kind = type;
      const callback = () => {
        if (cancelled || closed || g !== generation) return;
        handle = null;
        generation++;
        wake();
      };
      try {
        handle = type === 'timer' ? io.setTimer(callback, delay) : io.setImmediate(callback);
      } catch (error) {
        close();
        throw error;
      }
    }
    function wake() {
      try {
        callbacks++;
        if (++localCallbacks > limits.callbacksPerWake) throw Error('WAKEUP_CALLBACK_BUDGET');
        const observed = now();
        const remaining = deadline - observed;
        if (remaining > 0) {
          if (remaining > limits.lookaheadMs) schedule('timer', remaining - limits.lookaheadMs);
          else if (localPolls < limits.pollsPerWake) {
            localPolls++;
            polls++;
            schedule('immediate');
          } else {
            fallbackWakeups++;
            const transition = {
              registration,
              reason: 'PER_WAKE_POLL_LIMIT',
              observedMs: observed - originMs,
              deadlineMs: deadline - originMs,
              localPolls,
              totalPolls: polls,
            };
            firstFallback ??= transition;
            lastFallback = transition;
            schedule('timer', Math.max(1, remaining));
          }
          return;
        }
        cancel();
        fn();
      } catch (error) {
        close();
        throw error;
      }
    }
    const remaining = deadline - initial;
    if (remaining > limits.lookaheadMs) schedule('timer', remaining - limits.lookaheadMs);
    else schedule('immediate');
    return cancel;
  }

  return Object.freeze({
    now,
    at,
    close,
    diagnostics: () =>
      Object.freeze({
        active: pending.size,
        peakActive,
        registrations,
        immediatePolls: polls,
        callbacks,
        fallbackWakeups,
        firstFallback: firstFallback && Object.freeze({...firstFallback}),
        lastFallback: lastFallback && Object.freeze({...lastFallback}),
        originMs,
        maxRegistrations: limits.maxRegistrations,
        closed,
      }),
  });
}
