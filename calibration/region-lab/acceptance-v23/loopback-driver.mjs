/**
 * V23 precision-wakeup monotonic runtime, bounded loopback HTTP provider (with async socket drain),
 * and one-ahead open-loop async root capture.
 * Fixes V21 run1's WAKEUP_REGISTRATION_LIMIT by:
 * 1) Backing physical scheduling with createPrecisionWakeupV23 (maxRegistrations: 250,000),
 * 2) Draining due-now (first.at <= wallNow()) jobs via coalesced setImmediate without consuming timer registrations,
 * 3) Waiting up to socketCloseDrainMs (500 ms) for Node TCP socket 'close' callbacks during stop()/force().
 */
import * as nodeHttp from 'node:http';
import {randomBytes} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {validatePlan} from '../stage9-qualification/analysis.mjs';
import {bestEffort} from '../stage9-qualification/reference-io.mjs';
import {createPrecisionWakeupV23} from './precision-wakeup.mjs';
import {acceptanceLimitsV23} from './contract.mjs';

export function createPrecisionSchedulerV23({
  wakeup,
  scope,
  scheduleImmediate = fn => {
    const h = setImmediate(fn);
    return () => clearImmediate(h);
  },
}) {
  if (!wakeup || typeof wakeup.now !== 'function' || typeof wakeup.at !== 'function') {
    throw Error('INVALID_PRECISION_WAKEUP');
  }
  let origin = wakeup.now();
  let epochStarted = false;
  let turnTime = null;
  let previous = 0;
  let nextId = 0;
  let executed = 0;
  let pumping = false;
  let immediateCancel = null;
  let immediateDrains = 0;
  let alarmCancel = null;
  let alarmAt = Infinity;
  let fatal = null;
  let closed = false;
  const jobs = new Map();
  const fatalListeners = new Set();

  const wallNow = () => {
    const t = wakeup.now() - origin;
    if (!Number.isFinite(t) || t < previous) throw Error('LIVE_CLOCK_REVERSED');
    previous = t;
    return t;
  };
  const now = () => turnTime ?? wallNow();
  const runTurn = fn => {
    if (turnTime !== null) return fn();
    turnTime = wallNow();
    try {
      return fn();
    } finally {
      turnTime = null;
    }
  };
  const ordered = () => [...jobs.values()].sort((a, b) => a.at - b.at || a.priority - b.priority || a.id - b.id);
  const cancelAlarm = () => {
    if (alarmCancel) {
      try { alarmCancel(); } catch {}
      alarmCancel = null;
      alarmAt = Infinity;
    }
  };
  const cancelImmediate = () => {
    if (immediateCancel) {
      try { immediateCancel(); } catch {}
      immediateCancel = null;
    }
  };
  const fail = error => {
    if (fatal) return;
    fatal = error;
    cancelAlarm();
    cancelImmediate();
    for (const fn of [...fatalListeners]) {
      try { fn(error); } catch {}
    }
  };
  function arm() {
    if (closed || fatal || pumping) return;
    const first = ordered()[0];
    if (!first) {
      cancelAlarm();
      cancelImmediate();
      return;
    }
    if (first.at <= wallNow()) {
      cancelAlarm();
      if (!immediateCancel) {
        immediateDrains++;
        immediateCancel = scheduleImmediate(() => {
          immediateCancel = null;
          pump();
        });
      }
      return;
    }
    if (alarmCancel !== null && alarmAt === first.at) return;
    cancelAlarm();
    try {
      alarmAt = first.at;
      alarmCancel = wakeup.at(origin + first.at, pump);
    } catch (error) {
      alarmCancel = null;
      alarmAt = Infinity;
      fail(error);
    }
  }
  function pump() {
    alarmCancel = null;
    alarmAt = Infinity;
    if (closed || fatal || pumping) return;
    pumping = true;
    try {
      while (!closed && !fatal) {
        const first = ordered()[0];
        if (!first || first.at > wallNow()) break;
        jobs.delete(first.id);
        if (++executed > 500000) throw Error('LIVE_EXECUTION_BUDGET');
        const result = runTurn(first.fn);
        if (result && typeof result.then === 'function') result.catch(fail);
      }
    } catch (error) {
      fail(error);
    } finally {
      pumping = false;
      arm();
    }
  }

  return Object.freeze({
    scope,
    physicalProvenanceVerified: false,
    now,
    wallNow,
    runTurn,
    startWorkloadEpoch() {
      if (epochStarted || jobs.size || executed || closed) throw Error('LIVE_EPOCH_ALREADY_ACTIVE');
      origin = wakeup.now();
      previous = 0;
      epochStarted = true;
    },
    at(at, fn, priority = 3) {
      if (closed || fatal || !Number.isFinite(at) || at < 0 || typeof fn !== 'function' || !Number.isInteger(priority) || priority < 0 || priority > 3) {
        throw Error('INVALID_LIVE_TIMER');
      }
      if (jobs.size >= 200000) throw Error('LIVE_PENDING_BUDGET');
      const id = nextId++;
      jobs.set(id, {id, at, fn, priority});
      arm();
      return () => {
        if (jobs.delete(id)) arm();
      };
    },
    onFatal(fn) {
      if (typeof fn !== 'function') throw Error('INVALID_FATAL_OBSERVER');
      fatalListeners.add(fn);
      return () => fatalListeners.delete(fn);
    },
    pending: () => jobs.size,
    assertHealthy() {
      if (fatal) throw fatal;
    },
    close() {
      closed = true;
      cancelAlarm();
      cancelImmediate();
      jobs.clear();
      fatalListeners.clear();
      wakeup.close?.();
    },
    diagnostics: () => ({
      pending: jobs.size,
      alarmActive: alarmCancel !== null,
      immediateActive: immediateCancel !== null,
      immediateDrains,
      closed,
      executed,
      fatal: fatal?.message ?? null,
      wakeups: wakeup.diagnostics ? wakeup.diagnostics() : null,
    }),
  });
}

export function createPhysicalPrecisionSchedulerV23() {
  const wakeup = createPrecisionWakeupV23({
    now: () => performance.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: clearTimeout,
    setImmediate,
    clearImmediate,
  });
  return createPrecisionSchedulerV23({wakeup, scope: 'PHYSICAL_PRECISION_SCHEDULER_V23'});
}

export function createLoopbackProviderV23({
  http = nodeHttp,
  clock,
  makeWorkload,
  token = randomBytes(32).toString('hex'),
  scope = 'PHYSICAL_LOOPBACK_V23',
  maxSockets = acceptanceLimitsV23.maxSockets,
  maxRequests = acceptanceLimitsV23.maxRequests,
  maxBodyBytes = acceptanceLimitsV23.maxBodyBytes,
  maxReplyBytes = acceptanceLimitsV23.maxReplyBytes,
  sleep = ms => new Promise(r => setTimeout(r, ms)),
  wallClockNow = () => performance.now(),
}) {
  if (
    !Number.isInteger(maxSockets) || maxSockets < 1 || maxSockets > 64 ||
    !Number.isInteger(maxRequests) || maxRequests < 1 || maxRequests > maxSockets ||
    !Number.isInteger(maxBodyBytes) || maxBodyBytes < 1 || maxBodyBytes > 4096 ||
    !Number.isInteger(maxReplyBytes) || maxReplyBytes < 1 || maxReplyBytes > 16384 ||
    typeof makeWorkload !== 'function' || typeof token !== 'string' || token.length < 16
  ) {
    throw Error('INVALID_LIVE_PROVIDER_CONFIG');
  }
  return Object.freeze({
    scope,
    physicalProvenanceVerified: false,
    async prepare({publishOwned}) {
      let server = null;
      let agent = null;
      let logical = null;
      let listening = false;
      let serverClosed = true;
      let closing = false;
      let port = null;
      let serverClosePromise = null;
      let acquisitionPending = true;
      let ownershipViolation = false;
      let peakInFlight = 0;
      const listenAbort = new AbortController();
      const turn = fn => (clock.runTurn ? clock.runTurn(fn) : fn());
      const sockets = new Set();
      const tracked = new WeakSet();
      const clientRequests = new Set();
      const serverRequests = new Set();
      const faults = [];
      const ownedTimers = new Set();

      const track = socket => {
        if (!socket || tracked.has(socket)) return;
        tracked.add(socket);
        sockets.add(socket);
        socket.once('close', () => sockets.delete(socket));
      };
      const at = (time, fn, priority) => {
        let cancel;
        cancel = clock.at(time, () => {
          ownedTimers.delete(cancel);
          fn();
        }, priority);
        ownedTimers.add(cancel);
        return () => {
          if (ownedTimers.has(cancel)) {
            cancel();
            ownedTimers.delete(cancel);
          }
        };
      };
      const closeServer = () => {
        if (!server || serverClosed) return Promise.resolve();
        if (serverClosePromise) return serverClosePromise;
        serverClosePromise = new Promise((resolve, reject) => {
          server.close(error => {
            if (error) {
              if (error.code === 'ERR_SERVER_NOT_RUNNING' && !acquisitionPending && server.address() === null) {
                listening = false;
                serverClosed = true;
                resolve();
                return;
              }
              serverClosePromise = null;
              reject(error);
              return;
            }
            listening = false;
            serverClosed = true;
            resolve();
          });
        });
        return serverClosePromise;
      };
      const drainSockets = async () => {
        const cutoff = wallClockNow() + acceptanceLimitsV23.socketCloseDrainMs;
        while ((sockets.size || clientRequests.size || serverRequests.size) && wallClockNow() < cutoff) {
          await sleep(5);
        }
      };

      const session = {
        scope,
        physicalProvenanceVerified: false,
        address: () => (port === null ? null : {host: '127.0.0.1', port}),
        faults: () => [...faults],
        send(root, done) {
          if (closing || !listening || !logical || typeof done !== 'function') throw Error('LIVE_PROVIDER_NOT_READY');
          if (clientRequests.size >= maxRequests) throw Error('LIVE_CLIENT_CAPACITY');
          const body = Buffer.from(JSON.stringify({token, root}));
          if (body.length > maxBodyBytes) throw Error('LIVE_REQUEST_BYTES');
          let finished = false;
          let req;
          let publishedMs = null;
          const finish = (error, response) => {
            if (finished) return;
            finished = true;
            clientRequests.delete(req);
            if (error) faults.push(error.message);
            try {
              done({
                ...(error ? {outcome: 'error', reason: error.message} : response),
                transportPublishedMs: publishedMs,
                transportObservedMs: clock.wallNow?.() ?? clock.now(),
              });
            } catch (err) {
              faults.push('CLIENT_CALLBACK:' + err.message);
              void session.force().catch(e => faults.push('CLIENT_CALLBACK_FORCE:' + e.message));
            }
          };
          req = http.request(
            {
              host: '127.0.0.1',
              port,
              path: '/root',
              method: 'POST',
              agent,
              headers: {'content-type': 'application/json', 'content-length': body.length},
            },
            res => {
              let size = 0;
              const chunks = [];
              res.on('data', chunk => {
                const b = Buffer.from(chunk);
                size += b.length;
                if (size > maxReplyBytes) {
                  res.destroy();
                  req.destroy();
                  finish(Error('LIVE_REPLY_BYTES'));
                  return;
                }
                chunks.push(b);
              });
              res.on('error', error => finish(error));
              res.on('aborted', () => finish(Error('LIVE_REPLY_ABORTED')));
              res.on('end', () => {
                if (finished) return;
                try {
                  if (res.statusCode !== 200) throw Error('LIVE_HTTP_STATUS');
                  const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                  if (!value || value.id !== root.id || !['success', 'error'].includes(value.outcome)) {
                    throw Error('LIVE_REPLY_PROTOCOL');
                  }
                  finish(null, {outcome: value.outcome, reason: value.reason ?? null});
                } catch (error) {
                  finish(error);
                }
              });
            }
          );
          clientRequests.add(req);
          if (clientRequests.size > peakInFlight) peakInFlight = clientRequests.size;
          req.on('socket', track);
          req.on('error', error => finish(error));
          req.on('close', () => {
            if (!finished) finish(Error('LIVE_REQUEST_CLOSED'));
          });
          publishedMs = clock.wallNow?.() ?? clock.now();
          req.end(body);
        },
        async stop() {
          closing = true;
          listenAbort.abort();
          let failure;
          try {
            turn(() => logical?.stop());
          } catch (error) {
            failure = error;
          }
          agent?.destroy();
          for (const socket of sockets) {
            try { socket.destroy(); } catch {}
          }
          server?.closeAllConnections?.();
          await closeServer();
          await drainSockets();
          if (failure) throw failure;
        },
        async force() {
          closing = true;
          listenAbort.abort();
          let failure;
          try {
            bestEffort([
              () => turn(() => logical?.force()),
              ...[...ownedTimers].map(cancel => () => {
                cancel();
                ownedTimers.delete(cancel);
              }),
              ...[...clientRequests].map(req => () => req.destroy()),
              ...[...sockets].map(socket => () => socket.destroy()),
              () => agent?.destroy(),
              () => server?.closeAllConnections?.(),
            ]);
          } catch (error) {
            failure = error;
          }
          await closeServer();
          await drainSockets();
          if (failure) throw failure;
        },
        accounting() {
          const proof = turn(() => logical?.accounting?.());
          return {
            verified: !acquisitionPending && !ownershipViolation && serverClosed && (!logical || proof?.verified === true),
            acquisitionClosed: closing && !acquisitionPending && !ownershipViolation && serverClosed,
            processes: 0,
            requests: clientRequests.size + serverRequests.size + (proof?.requests ?? 0),
            sockets: sockets.size,
            timers: ownedTimers.size + (proof?.timers ?? 0),
            peakInFlight,
            serverClosed,
            listening,
            scope,
            acquisitionPending,
            ownershipViolation,
            physicalProvenanceVerified: false,
          };
        },
      };

      publishOwned(session);
      clock.onFatal?.(error => {
        faults.push('CLOCK:' + error.message);
        void session.force().catch(e => faults.push('CLOCK_FORCE:' + e.message));
      });
      try {
        agent = new http.Agent({keepAlive: true, maxSockets, maxTotalSockets: maxSockets, maxFreeSockets: 8});
        server = http.createServer((req, res) => {
          if (closing || req.method !== 'POST' || req.url !== '/root') {
            res.writeHead(closing ? 503 : 404);
            res.end();
            return;
          }
          if (serverRequests.size >= maxRequests) {
            res.writeHead(503);
            res.end();
            return;
          }
          serverRequests.add(req);
          let size = 0;
          const chunks = [];
          let ended = false;
          const release = () => serverRequests.delete(req);
          res.once('close', release);
          res.once('finish', release);
          req.on('error', error => {
            faults.push(error.message);
            release();
            res.destroy();
          });
          req.on('data', chunk => {
            if (ended) return;
            const b = Buffer.from(chunk);
            size += b.length;
            if (size > maxBodyBytes) {
              ended = true;
              faults.push('LIVE_SERVER_REQUEST_BYTES');
              req.destroy();
              res.destroy();
              release();
              return;
            }
            chunks.push(b);
          });
          req.on('end', () => {
            if (ended) return;
            ended = true;
            try {
              const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
              if (value?.token !== token || !value.root || typeof value.root.id !== 'string') {
                throw Error('LIVE_ROOT_AUTH');
              }
              if (!logical) throw Error('LIVE_WORKLOAD_NOT_READY');
              turn(() =>
                logical.send(value.root, response => {
                  if (res.destroyed) return;
                  if (
                    !response ||
                    !['success', 'error'].includes(response.outcome) ||
                    (response.reason != null && (typeof response.reason !== 'string' || response.reason.length > 96))
                  ) {
                    throw Error('LIVE_LOGICAL_REPLY_PROTOCOL');
                  }
                  const bytes = Buffer.from(
                    JSON.stringify({id: value.root.id, outcome: response.outcome, reason: response.reason ?? null})
                  );
                  if (bytes.length > maxReplyBytes) {
                    faults.push('LIVE_SERVER_REPLY_BYTES');
                    res.destroy();
                    return;
                  }
                  res.writeHead(200, {'content-type': 'application/json', 'content-length': bytes.length});
                  res.end(bytes);
                })
              );
            } catch (error) {
              faults.push(error.message);
              if (!res.destroyed) {
                res.writeHead(400);
                res.end();
              }
            }
          });
        });
        server.maxConnections = maxSockets;
        server.requestTimeout = 5000;
        server.headersTimeout = 5000;
        server.on('connection', track);
        server.on('error', error => faults.push('SERVER:' + error.message));
        serverClosed = false;
        await new Promise((resolve, reject) => {
          const failed = error => {
            server.removeListener('listening', ready);
            reject(error);
          };
          const ready = () => {
            server.removeListener('error', failed);
            resolve();
          };
          server.once('error', failed);
          server.once('listening', ready);
          server.listen({host: '127.0.0.1', port: 0, exclusive: true, signal: listenAbort.signal});
        });
        listening = true;
        if (closing) {
          await closeServer();
          throw Error('PREPARE_CANCELLED_AFTER_LISTEN');
        }
        const address = server.address();
        if (!address || typeof address !== 'object' || !Number.isInteger(address.port) || address.port < 1) {
          throw Error('LIVE_BIND_ADDRESS');
        }
        port = address.port;
        clock.startWorkloadEpoch?.();
        const returned = turn(() =>
          makeWorkload({
            now: clock.now,
            at,
            emit: () => {},
            publishOwned: value => {
              if (logical) {
                ownershipViolation = true;
                throw Error('DUPLICATE_LOGICAL_OWNERSHIP');
              }
              logical = value;
            },
          })
        );
        if (returned && typeof returned.then === 'function') {
          ownershipViolation = true;
          returned.catch(() => {});
          throw Error('ASYNC_WORKLOAD_FACTORY_FORBIDDEN');
        }
        if (returned !== logical) {
          ownershipViolation = true;
          throw Error('LOGICAL_OWNERSHIP_MISMATCH');
        }
        if (
          !logical ||
          typeof logical.send !== 'function' ||
          typeof logical.stop !== 'function' ||
          typeof logical.force !== 'function' ||
          typeof logical.accounting !== 'function'
        ) {
          throw Error('INVALID_LIVE_WORKLOAD');
        }
        return session;
      } catch (error) {
        faults.push('PREPARE:' + error.message);
        throw error;
      } finally {
        acquisitionPending = false;
      }
    },
  });
}

export function collectRootsV23(plan, session, clock, {signal} = {}) {
  plan = structuredClone(plan);
  const planSha256 = validatePlan(plan);
  const stopMs = plan.warmupMs + plan.measurementMs + plan.drainMs;
  if (typeof session?.send !== 'function' || typeof clock?.at !== 'function' || typeof clock?.now !== 'function') {
    throw Error('INVALID_ASYNC_CAPTURE_BINDING');
  }
  const wall = () => clock.wallNow?.() ?? clock.now();
  const rows = new Map(plan.arrivals.map(a => [a.id, {id: a.id, sentMs: null, observedMs: null, outcome: 'unsent'}]));
  const timers = new Set();
  const raw = [];
  const problems = [];
  let closed = false;
  let resolveDone;
  const done = new Promise(resolve => { resolveDone = resolve; });
  const note = s => {
    if (problems.length < 1024) problems.push(s);
    else if (problems.at(-1) !== 'PROBLEM_BUDGET') problems.push('PROBLEM_BUDGET');
  };
  const at = (time, fn, priority) => {
    let cancel;
    cancel = clock.at(time, () => {
      timers.delete(cancel);
      fn();
    }, priority);
    timers.add(cancel);
    return () => {
      if (timers.has(cancel)) {
        cancel();
        timers.delete(cancel);
      }
    };
  };
  const append = row => {
    if (raw.length >= plan.arrivals.length * 2) {
      note('RAW_RESPONSE_BUDGET');
      return;
    }
    raw.push(structuredClone(row));
  };
  const terminalTime = () => {
    try {
      const value = wall();
      if (!Number.isFinite(value) || value < 0) throw Error('INVALID_CAPTURE_CLOCK');
      return value;
    } catch (error) {
      note('TERMINAL_CLOCK:' + error.message);
      return null;
    }
  };
  const complete = () => {
    if (closed) return;
    closed = true;
    for (const cancel of [...timers]) {
      try {
        cancel();
        timers.delete(cancel);
      } catch (error) {
        note('CAPTURE_TIMER_CANCEL:' + error.message);
      }
    }
    try {
      signal?.removeEventListener('abort', abort);
      unsubscribe?.();
    } catch (error) {
      note('CAPTURE_OBSERVER_RELEASE:' + error.message);
    }
    const stopped = terminalTime();
    resolveDone(
      Object.freeze({
        scope: 'ASYNC_ROOT_CAPTURE_V23_NOT_ACCEPTANCE',
        acceptance: false,
        physicalProvenanceVerified: false,
        cleanupComplete: false,
        planSha256,
        roots: [...rows.values()].map(r => ({...r})),
        rawResponses: structuredClone(raw),
        problems: [...problems],
        captureStoppedMs: stopped,
        pendingCaptureTimers: timers.size,
      })
    );
  };
  const abort = () => {
    note('CAPTURE_CANCELLED');
    const now = terminalTime();
    for (const row of rows.values()) {
      if (row.outcome === 'pending') {
        row.outcome = 'error';
        row.observedMs = now;
      }
    }
    complete();
  };
  let unsubscribe;
  if (signal?.aborted) {
    abort();
    return done;
  }
  signal?.addEventListener('abort', abort, {once: true});
  unsubscribe = clock.onFatal?.(error => {
    note('CLOCK_FATAL:' + error.message);
    abort();
  });
  try {
    let nextIndex = 0;
    const publish = () => {
      if (closed || nextIndex >= plan.arrivals.length) return;
      const targetMs = plan.arrivals[nextIndex].scheduledMs;
      at(
        Math.max(targetMs, wall()),
        () => {
          if (closed) return;
          while (!closed && nextIndex < plan.arrivals.length && wall() >= plan.arrivals[nextIndex].scheduledMs) {
            const arrival = plan.arrivals[nextIndex++];
            const row = rows.get(arrival.id);
            const deadline = arrival.scheduledMs + arrival.deadlineMs;
            const now = wall();
            if (now >= deadline) {
              note('MISSED_PUBLICATION:' + arrival.id);
              continue;
            }
            row.sentMs = now;
            row.outcome = 'pending';
            const cancelDeadline = at(
              deadline,
              () => {
                if (row.outcome === 'pending') {
                  row.outcome = 'timeout';
                  row.observedMs = wall();
                }
              },
              0
            );
            try {
              session.send(arrival, response => {
                if (closed) return;
                const observed = wall();
                const published = response?.transportPublishedMs;
                const reported = response?.transportObservedMs;
                const valid =
                  response &&
                  ['success', 'error'].includes(response.outcome) &&
                  Number.isFinite(published) &&
                  Number.isFinite(reported) &&
                  published >= arrival.scheduledMs &&
                  published <= reported &&
                  reported <= observed;
                const late = row.outcome !== 'pending' || observed > deadline;
                append({
                  id: arrival.id,
                  observedWallMs: observed,
                  publishedMs: published ?? null,
                  reportedObservedMs: reported ?? null,
                  outcome: response?.outcome ?? null,
                  late,
                  valid,
                });
                if (!valid) {
                  note('INVALID_TRANSPORT_EVIDENCE:' + arrival.id);
                  if (row.outcome === 'pending') {
                    row.outcome = 'error';
                    row.observedMs = observed;
                    cancelDeadline();
                  }
                  return;
                }
                if (row.outcome !== 'pending') {
                  if (row.outcome !== 'timeout') note('DUPLICATE_RESPONSE:' + arrival.id);
                  return;
                }
                row.sentMs = published;
                row.observedMs = observed;
                row.outcome = observed > deadline ? 'timeout' : response.outcome;
                cancelDeadline();
              });
            } catch (error) {
              cancelDeadline();
              note('PUBLICATION_UNCONFIRMED:' + arrival.id + ':' + error.message);
              row.sentMs = null;
              row.observedMs = null;
              row.outcome = 'unsent';
            }
          }
          if (!closed && nextIndex < plan.arrivals.length) publish();
        },
        3
      );
    };
    publish();
    at(
      stopMs,
      () => {
        for (const row of rows.values()) {
          if (row.outcome === 'pending') {
            row.outcome = 'timeout';
            row.observedMs = wall();
            note('DEADLINE_CALLBACK_MISSING:' + row.id);
          }
        }
        complete();
      },
      3
    );
  } catch (error) {
    note('CAPTURE_SETUP:' + error.message);
    abort();
  }
  return done;
}
