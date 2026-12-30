/**
 * Independent controlled-extension reference workload runner for V22 acceptance cells.
 * Composes ONLY the frozen independent reference primitives under stage9-qualification/.
 * NEVER imports the production simulator, TypeScript, Zod, or exact-family-mapping-v3.mjs.
 */
import {validatePlan} from '../stage9-qualification/analysis.mjs';
import {createReferencePool, createReferenceService} from '../stage9-qualification/reference-resources-live-v2.mjs';
import {createReferenceBreaker, createReferenceRetryBudget} from '../stage9-qualification/reference-policies.mjs';
import {createReferenceFleet} from '../stage9-qualification/reference-scaling.mjs';
import {createScopedReferenceDns} from '../stage9-qualification/reference-dns-v3.mjs';
import {referenceIo, bestEffort} from '../stage9-qualification/reference-io.mjs';
import {acceptanceLimitsV22} from './contract.mjs';

function assertCellSpec(spec) {
  if (!spec || typeof spec !== 'object') throw Error('INVALID_CELL_SPEC');
  const planSha256 = validatePlan(spec.plan);
  if (spec.planSha256 !== planSha256 || !/^[a-f0-9]{64}$/.test(spec.mappingSha256 ?? '')) {
    throw Error('CELL_SPEC_BINDING');
  }
  if (!spec.reference || spec.reference.family !== spec.plan.family) {
    throw Error('CELL_SPEC_REFERENCE');
  }
  if (spec.reference.dns) {
    if (
      !spec.dnsContext ||
      !Array.isArray(spec.dnsContext.routing) ||
      !Array.isArray(spec.dnsContext.operations) ||
      !spec.dnsContext.dnsFailover
    ) {
      throw Error('CELL_SPEC_DNS_CONTEXT');
    }
  }
  return planSha256;
}

export function createIndependentReferenceCellV22({spec, runtime, scope}) {
  const planSha256 = assertCellSpec(spec);
  if (!['OFFLINE_REFERENCE_V22', 'PHYSICAL_REFERENCE_V22'].includes(scope)) {
    throw Error('INVALID_REFERENCE_SCOPE');
  }
  if (!runtime || typeof runtime.at !== 'function') throw Error('INVALID_REFERENCE_RUNTIME');
  const plan = structuredClone(spec.plan);
  const config = structuredClone(spec.reference);
  const dnsContext = spec.dnsContext ? structuredClone(spec.dnsContext) : null;
  let finalSnapshot = null;
  let used = false;
  let journalBytes = 0;
  const journal = [];

  const record = (kind, data) => {
    const row = {kind, ...data};
    journalBytes += Buffer.byteLength(JSON.stringify(row));
    if (journal.length >= acceptanceLimitsV22.maxJournalRows || journalBytes > acceptanceLimitsV22.maxRawFileBytes) {
      throw Error('REFERENCE_JOURNAL_BUDGET');
    }
    journal.push(structuredClone(row));
  };

  function prepare({publishOwned, now}) {
    if (used) throw Error('REFERENCE_FACTORY_SINGLE_USE');
    used = true;
    let closing = false;
    let pool = null;
    let db = null;
    let dns = null;
    let breaker = null;
    let retry = null;
    let routeEntry = 'primary';
    let routeEpoch = 0;
    const fleets = {};
    const roots = new Map();
    const seenRoots = new Set();
    const expectedRoots = new Map(plan.arrivals.map(a => [a.id, a]));
    const orphans = new Set();
    const appQueues = {primary: [], secondary: []};
    const pumpQueued = {primary: false, secondary: false};
    const totals = {roots: 0, attempts: 0, terminal: 0, success: 0, failed: 0};

    const c = referenceIo({
      now,
      at: (at, fn, priority) => runtime.at(at, fn, priority),
      emit: event => record(event.kind, {detail: event}),
    });
    const available = (id, t) => id !== 'primary' || !config.outage || t < config.outage.startMs || t >= config.outage.endMs;
    const port = (entry, defaultPriority) => ({
      now,
      at: (at, fn, priority = defaultPriority) => runtime.at(at, fn, priority),
      emit: event => {
        record(event.kind, {detail: {...event, component: entry, entry: event.entry ?? entry}});
        if (!closing && fleets[entry] && ['replica-ready', 'replica-call-end'].includes(event.kind)) {
          queuePump(entry);
        }
      },
    });
    const transfer = fn => c.at(now(), fn, 1);
    const cancelHandles = (attempt, preserveProcessing = false) => {
      attempt?.waitHandle?.cancel();
      attempt?.dbHandle?.cancel();
      if (!preserveProcessing) attempt?.cancelApp?.();
      attempt?.dnsHandle?.cancel();
    };
    const removeQueued = attempt => {
      if (!attempt?.entry) return;
      const q = appQueues[attempt.entry];
      const i = q.indexOf(attempt);
      if (i >= 0) q.splice(i, 1);
    };
    const finishRoot = (root, error) => {
      if (root.done) return;
      root.done = true;
      root.cancelDeadline?.();
      const attempt = root.active;
      if (attempt) {
        attempt.done = true;
        removeQueued(attempt);
        const processing = attempt.phase === 'processing';
        attempt.dnsHandle?.cancel(error === 'DEADLINE');
        attempt.dnsHandle = null;
        cancelHandles(attempt, processing);
        if (error === 'DEADLINE') attempt.breakerHandle?.complete('DEADLINE');
        else attempt.breakerHandle?.abandon();
        if (!processing) attempt.appLease?.release();
        else orphans.add(attempt);
      }
      roots.delete(root.id);
      totals.terminal++;
      if (error) totals.failed++;
      else totals.success++;
      c.emit('reference-root-terminal', {id: root.id, error, attempts: root.attempt});
      root.callback({outcome: error ? 'error' : 'success', reason: error});
    };
    const finishAttempt = (attempt, error) => {
      if (attempt.done || attempt.root.done) return;
      attempt.done = true;
      removeQueued(attempt);
      cancelHandles(attempt);
      if (attempt.breakerHandle) {
        attempt.breakerHandle.complete(error);
        attempt.breakerHandle = null;
      }
      attempt.appLease?.release();
      const root = attempt.root;
      transfer(() => {
        if (root.done) return;
        if (error && retry && !closing && now() < root.deadline) {
          const decision = retry.retry({
            id: root.id,
            attempt: root.attempt,
            deadlineMs: root.deadline,
            delayMs: config.backoffMs,
            idempotent: true,
            maxAttempts: config.maxAttempts,
            error,
          });
          if (decision.granted) {
            root.active = null;
            c.at(decision.atMs, () => begin(root), 3);
            return;
          }
        }
        finishRoot(root, error);
      });
    };
    const downstream = attempt => {
      if (attempt.done || attempt.root.done) return;
      if (breaker && attempt.entry === 'primary') {
        attempt.breakerHandle = breaker.admit(attempt.id);
        if (!attempt.breakerHandle) {
          finishAttempt(attempt, 'CIRCUIT_OPEN');
          return;
        }
      }
      transfer(() => {
        if (attempt.done || attempt.root.done) {
          attempt.breakerHandle?.abandon();
          attempt.breakerHandle = null;
          return;
        }
        attempt.waitHandle = pool.acquire({id: attempt.id, deadlineMs: attempt.root.deadline}, result => {
          if (result.error) {
            transfer(() => finishAttempt(attempt, result.error));
            return;
          }
          const lease = result.lease;
          if (attempt.done || attempt.root.done) {
            lease.release();
            return;
          }
          transfer(() => {
            if (attempt.done || attempt.root.done) {
              lease.release();
              return;
            }
            attempt.dbHandle = db.submit({id: attempt.id, deadlineMs: attempt.root.deadline}, outcome => {
              transfer(() => {
                lease.release();
                transfer(() => finishAttempt(attempt, outcome.error));
              });
            });
          });
        });
      });
    };
    const admitApp = attempt => {
      if (attempt.done || attempt.root.done) return true;
      if (!available(attempt.entry, now())) {
        finishAttempt(attempt, 'UNAVAILABLE');
        return true;
      }
      const lease = fleets[attempt.entry].enter({
        id: attempt.id + '-' + attempt.admission++,
        onAbort: reason => finishAttempt(attempt, reason),
      });
      if (!lease) return false;
      attempt.appLease = lease;
      attempt.phase = 'processing';
      c.emit('reference-app-enter', {id: attempt.id, entry: attempt.entry, replica: lease.replica});
      attempt.cancelApp = c.at(
        now() + config.appMs,
        () => {
          orphans.delete(attempt);
          attempt.phase = 'children';
          if (attempt.done || attempt.root.done) {
            attempt.appLease?.release();
            return;
          }
          downstream(attempt);
        },
        1
      );
      return true;
    };
    function queuePump(entry) {
      if (closing || pumpQueued[entry] || !appQueues[entry].length) return;
      pumpQueued[entry] = true;
      c.at(
        now(),
        () => {
          pumpQueued[entry] = false;
          const q = appQueues[entry];
          while (q.length) {
            const attempt = q[0];
            if (attempt.done || attempt.root.done) {
              q.shift();
              continue;
            }
            if (!admitApp(attempt)) break;
            if (q[0] === attempt) q.shift();
          }
        },
        2
      );
    }
    const selected = (attempt, result) => {
      if (attempt.done || attempt.root.done) return;
      if (result.error) {
        finishAttempt(attempt, result.error);
        return;
      }
      attempt.entry = result.entry;
      if (!fleets[attempt.entry]) throw Error('INVALID_REFERENCE_ENTRY');
      if (!available(attempt.entry, now())) {
        finishAttempt(attempt, 'UNAVAILABLE');
        return;
      }
      const q = appQueues[attempt.entry];
      if (!q.length && admitApp(attempt)) return;
      if (q.length >= config.appQueue) {
        finishAttempt(attempt, 'QUEUE_FULL');
        return;
      }
      q.push(attempt);
      queuePump(attempt.entry);
      c.emit('reference-app-wait', {id: attempt.id, entry: attempt.entry});
    };
    function begin(root) {
      if (root.done || closing) return;
      if (now() >= root.deadline) {
        finishRoot(root, 'DEADLINE');
        return;
      }
      root.attempt++;
      totals.attempts++;
      const attempt = {
        id: root.id + '_a' + root.attempt,
        root,
        entry: null,
        done: false,
        admission: 0,
        appLease: null,
        waitHandle: null,
        dbHandle: null,
        dnsHandle: null,
        breakerHandle: null,
        cancelApp: null,
      };
      root.active = attempt;
      c.emit('reference-attempt', {id: root.id, attempt: root.attempt});
      if (dns) {
        attempt.dnsHandle = dns.resolve(
          {id: attempt.id, cohortId: 'cohort', operationId: 'read', deadlineMs: root.deadline},
          answer => transfer(() => selected(attempt, answer))
        );
      } else {
        transfer(() => selected(attempt, {entry: routeEntry, error: null}));
      }
    }
    const snapshot = () => {
      const ps = pool?.snapshot();
      const ds = db?.snapshot();
      const bs = breaker?.snapshot();
      const ns = dns?.snapshot();
      const fs = Object.fromEntries(Object.entries(fleets).map(([id, f]) => [id, f.snapshot()]));
      return {
        scope,
        physicalProvenanceVerified: false,
        config: structuredClone(config),
        totals: {...totals},
        roots: roots.size,
        orphanProcessing: orphans.size,
        pool: ps,
        db: ds,
        breaker: bs,
        retry: retry?.snapshot(),
        dns: ns,
        fleets: fs,
        driverTimers: c.size(),
        appWaiting: appQueues.primary.length + appQueues.secondary.length,
      };
    };
    const session = {
      scope,
      physicalProvenanceVerified: false,
      send(arrival, callback) {
        const expected = expectedRoots.get(arrival?.id);
        if (
          closing ||
          !expected ||
          seenRoots.has(arrival.id) ||
          typeof callback !== 'function' ||
          Object.keys(arrival).sort().join('|') !== 'deadlineMs|id|scheduledMs' ||
          arrival.scheduledMs !== expected.scheduledMs ||
          arrival.deadlineMs !== expected.deadlineMs
        ) {
          throw Error('INVALID_REFERENCE_ROOT');
        }
        if (now() < expected.scheduledMs || now() >= expected.scheduledMs + expected.deadlineMs) {
          throw Error('REFERENCE_SEND_OUTSIDE_WINDOW');
        }
        seenRoots.add(arrival.id);
        if (totals.roots >= 100000) throw Error('REFERENCE_ROOT_BUDGET');
        const root = {
          id: arrival.id,
          arrived: arrival.scheduledMs,
          deadline: arrival.scheduledMs + arrival.deadlineMs,
          attempt: 0,
          done: false,
          callback,
          active: null,
          cancelDeadline: null,
        };
        roots.set(root.id, root);
        totals.roots++;
        root.cancelDeadline = c.at(root.deadline, () => finishRoot(root, 'DEADLINE'), 0);
        retry?.first({id: root.id, arrivedMs: root.arrived});
        begin(root);
      },
      stop() {
        closing = true;
        bestEffort([
          () => c.clear(),
          ...[...roots.values()].map(root => () => finishRoot(root, 'CANCELLED')),
          () => dns?.stop(),
          () => breaker?.stop(),
          () => retry?.stop(),
          ...Object.values(fleets).map(f => () => f.stop()),
          () => pool?.stop(),
          () => db?.stop(),
        ]);
        finalSnapshot = snapshot();
      },
      force() {
        closing = true;
        bestEffort([
          () => c.clear(),
          ...[...roots.values()].map(root => () => finishRoot(root, 'CANCELLED')),
          () => dns?.force(),
          () => breaker?.force(),
          () => retry?.stop(),
          () => pool?.force(),
          () => db?.force(),
          ...Object.values(fleets).map(f => () => f.force()),
          () => orphans.clear(),
        ]);
        finalSnapshot = snapshot();
      },
      accounting() {
        const s = snapshot();
        const p = s.pool;
        const d = s.db;
        const n = s.dns;
        const b = s.breaker;
        const replicas = Object.values(s.fleets);
        const requests =
          s.roots +
          s.orphanProcessing +
          s.appWaiting +
          (p ? p.inUse + p.waiting + p.connecting : 0) +
          (d ? d.busy + d.waiting : 0) +
          (n ? n.pending + n.inFlight : 0) +
          (b ? b.inFlight : 0) +
          replicas.reduce((sum, f) => sum + f.activeCalls + f.starting + f.draining, 0);
        const timers =
          s.driverTimers +
          (p?.liveTimers ?? 0) +
          (d?.liveTimers ?? 0) +
          (n?.liveTimers ?? 0) +
          (b?.liveTimers ?? 0) +
          replicas.reduce((sum, f) => sum + f.liveTimers, 0);
        return {
          verified: true,
          scope: 'REFERENCE_INTERNAL_ACCOUNTING_V22',
          processes: 0,
          requests,
          sockets: 0,
          timers,
        };
      },
      snapshot,
    };
    publishOwned(session);
    pool = createReferencePool(config.pool, port('pool', 1));
    db = createReferenceService(config.db, port('db', 1));
    if (config.breaker) breaker = createReferenceBreaker(config.breaker, port('breaker', 2));
    if (config.retry) {
      retry = createReferenceRetryBudget(config.retry, port('retry', 2), {
        warmupMs: plan.warmupMs,
        endMs: config.endMs,
      });
    }
    for (const entry of ['primary', 'secondary']) {
      fleets[entry] = createReferenceFleet(config[entry], {
        ...port(entry, 2),
        available: t => available(entry, t),
      });
    }
    if (config.dns) {
      const dnsMappingShim = {
        draft: {
          routing: dnsContext.routing,
          workload: {operations: dnsContext.operations},
          extensions: {dnsFailover: dnsContext.dnsFailover},
        },
        reference: config,
      };
      dns = createScopedReferenceDns(dnsMappingShim, {
        ...port('dns', 2),
        available,
        applicationRoute: () => routeEntry,
      });
    }
    if (config.outage) {
      const {startMs, endMs} = config.outage;
      const applicationClocks = !config.dns || config.dns.cohorts.some(co => co.respectsFallback);
      const observe = recovered => {
        const epoch = ++routeEpoch;
        if (!applicationClocks) return;
        c.at(
          now() + config.route.detectionMs,
          () => {
            if (epoch !== routeEpoch || closing) return;
            c.emit('reference-app-route-observed', {recovered});
            const at = now() + (recovered ? config.route.failbackMs : config.route.switchMs);
            if (at <= config.stopMs) {
              c.at(
                at,
                () => {
                  if (epoch !== routeEpoch || closing) return;
                  if (!recovered || config.route.returnOnRecovery) {
                    routeEntry = recovered ? 'primary' : 'secondary';
                  }
                  c.emit('reference-app-route-switch', {entry: routeEntry});
                },
                2
              );
            }
          },
          2
        );
      };
      c.at(
        startMs,
        () => {
          observe(false);
          for (const root of [...roots.values()]) {
            if (root.active?.entry === 'primary' && !root.active.done) {
              finishAttempt(root.active, 'UNAVAILABLE');
            }
          }
          for (const attempt of [...orphans]) {
            if (attempt.entry === 'primary') {
              orphans.delete(attempt);
              attempt.cancelApp?.();
              attempt.appLease?.release();
              c.emit('reference-orphan-aborted', {id: attempt.id});
            }
          }
          c.emit('reference-outage-start');
        },
        0
      );
      c.at(
        endMs,
        () => {
          observe(true);
          c.emit('reference-outage-end');
          queuePump('primary');
        },
        0
      );
    }
    const boundary = kind => c.emit('reference-boundary', {boundary: kind, state: snapshot()});
    c.at(plan.warmupMs, () => boundary('warm'), 2);
    c.at(config.endMs, () => boundary('end'), 3);
    c.at(config.stopMs, () => boundary('stop'), 3);
    return session;
  }

  Object.defineProperty(prepare, 'evidence', {
    value: () => ({
      scope,
      physicalProvenanceVerified: false,
      acceptance: false,
      referenceVersion: 'SCOPED_REFERENCE_V3',
      mappingSha256: spec.mappingSha256,
      planSha256,
      journal: structuredClone(journal),
      snapshot: structuredClone(finalSnapshot),
    }),
  });
  return Object.freeze(prepare);
}
