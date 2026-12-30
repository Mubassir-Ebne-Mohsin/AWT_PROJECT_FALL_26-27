"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.REGIONAL_ENGINE_V2_VERSION = void 0;
exports.executeRegionalV2Model = executeRegionalV2Model;
exports.simulateRegionalV2 = simulateRegionalV2;
exports.simulateRegionalExperimentV2 = simulateRegionalExperimentV2;
exports.simulateRegionLabScenarioV2 = simulateRegionLabScenarioV2;
const dns_failover_1 = require("./dns-failover");
const autoscale_controller_1 = require("./autoscale-controller");
const node_crypto_1 = require("node:crypto");
const node_perf_hooks_1 = require("node:perf_hooks");
const arrivals_1 = require("../arrivals");
const component_resources_1 = require("../component-resources");
const engine_1 = require("../engine");
const heap_1 = require("../heap");
const random_1 = require("../random");
const regional_runtime_1 = require("../regional-runtime");
const circuit_breaker_1 = require("./circuit-breaker");
const retry_budget_1 = require("./retry-budget");
const connection_pool_1 = require("./connection-pool");
const scenario_v2_1 = require("./scenario-v2");
exports.REGIONAL_ENGINE_V2_VERSION = "region-lab-regions-v2";
const makeCounter = () => ({
    offered: 0,
    successes: 0,
    failures: 0,
    attempts: 0,
    reasons: {
        QUEUE_FULL: 0,
        RATE_LIMITED: 0,
        DEADLINE: 0,
        UNAVAILABLE: 0,
        POOL_QUEUE_FULL: 0,
        POOL_TIMEOUT: 0,
        CIRCUIT_OPEN: 0,
    },
    latencies: [],
});
function executeRegionalV2Model(rawInput, options = {}) {
    const input = structuredClone(rawInput);
    (0, scenario_v2_1.canonicalV2)(input);
    const limits = {
        ...engine_1.FOUNDATION_LIMITS,
    };
    for (const [k, v] of Object.entries(options.limits ?? {})) {
        const key = k;
        if (!Object.hasOwn(limits, key) ||
            !Number.isSafeInteger(v) ||
            v < 1 ||
            v > limits[key]) {
            throw new engine_1.FoundationError("INVALID_INPUT", "Limits may only be lowered");
        }
        limits[key] = v;
    }
    const clock = options.clock ?? (() => node_perf_hooks_1.performance.now());
    const heap = options.heapUsed ?? (() => process.memoryUsage().heapUsed);
    const startWall = clock();
    const startHeap = heap();
    const events = new heap_1.EventHeap();
    const w = input.workload;
    const end = w.warmupMs + w.durationMs;
    const stop = end + w.drainMs;
    let now = 0;
    let sequence = 0;
    let processed = 0;
    let calls = 0;
    let background = 0;
    let observations = 0;
    let roots = 0;
    let jobIds = 0;
    let warmup = 0;
    let peakPending = 0;
    const live = new Set();
    const contexts = new Set();
    const total = makeCounter();
    const origins = new Map(w.origins.map((o) => [o.id, makeCounter()]));
    const operations = new Map(w.operations.map((o) => [o.id, makeCounter()]));
    const measuring = () => now >= w.warmupMs && now < end;
    const clipped = (a, b) => Math.max(0, Math.min(b, end) - Math.max(a, w.warmupMs));
    const workBlocked = (ctx) => ctx.done || now >= ctx.deadline;
    function guard() {
        if (options.signal?.aborted)
            throw new engine_1.FoundationError("CANCELLED", "Regional V2 calculation cancelled");
        if (clock() - startWall > limits.maxWallTimeMs)
            throw new engine_1.FoundationError("DEADLINE_EXCEEDED", "Regional V2 execution deadline exceeded");
        if (calls + background > limits.maxLiveCalls ||
            events.size > limits.maxPendingEvents ||
            observations > limits.maxObservations ||
            heap() - startHeap > limits.maxHeapGrowthBytes ||
            (calls + background + events.size) * 1024 + observations * 16 >
                limits.maxHeapGrowthBytes) {
            throw new engine_1.FoundationError("BUDGET_EXCEEDED", "Regional V2 execution budget exceeded");
        }
    }
    function schedule(at, priority, run) {
        if (!Number.isFinite(at) || at < now)
            throw new engine_1.FoundationError("NUMERICAL_ERROR", "Invalid event time");
        events.push({ time: at, priority, sequence: sequence++, run });
        peakPending = Math.max(peakPending, events.size);
        guard();
    }
    const admission = (0, scenario_v2_1.estimateRegionalEventsV2)(input, {
        mode: "baseline",
        repetitions: 1,
    });
    const effectiveEstimate = options.poolFaultHooks?.skipPoolAdmissionEvents
        ? admission.estimatedEventsV1SingleSide - 100
        : admission.estimatedEventsV1SingleSide -
            100 +
            admission.poolEventsPerSide +
            admission.breakerEventsPerSide + admission.autoscaleEventsPerSide + admission.dnsEventsPerSide;
    if (effectiveEstimate > limits.maxEvents) {
        throw new engine_1.FoundationError("BUDGET_EXCEEDED", "Expanded V2 regional demand exceeds admission budget");
    }
    guard();
    const poolResources = [];
    const autoscalers = new Map();
    const breakerResources = [];
    const retryBudgetCoordinator = new retry_budget_1.RetryBudgetCoordinator(input.retryBudgets, w.warmupMs, end);
    const enabledBreakerByEdgeOp = new Map();
    for (const b of input.circuitBreakers) {
        const res = new circuit_breaker_1.CircuitBreakerResource(b, w.warmupMs, end, stop, () => now, schedule);
        breakerResources.push(res);
        if (b.enabled) {
            for (const opId of b.scope.operationIds) {
                enabledBreakerByEdgeOp.set(b.scope.edgeId + ">" + opId, res);
            }
        }
    }
    const nodes = new Map(input.nodes.map((definition) => {
        const n = {
            definition,
            pools: definition.type === "client" ||
                definition.type === "queue" ||
                definition.type === "connection_pool"
                ? []
                : Array.from({ length: definition.replicas }, () => ({
                    busy: 0,
                    waiting: [],
                })),
            offered: 0,
            completed: 0,
            failed: 0,
            rejected: 0,
            limited: 0,
            hits: 0,
            misses: 0,
            bypasses: 0,
            busyMs: 0,
            peakBusy: 0,
            peakQueue: 0,
            late: 0,
            jobs: [],
            accepted: 0,
            jobCompleted: 0,
            dropped: 0,
            deadLettered: 0,
            deliveries: 0,
            redeliveries: 0,
            inFlight: 0,
            delayed: 0,
            maxJobAgeMs: 0,
            commits: 0,
            applies: 0,
            applyQueue: [],
            applying: false,
            lagSum: 0,
            maxLag: 0,
        };
        if (definition.type === "gateway" || definition.type === "external") {
            n.bucket = new component_resources_1.TokenBucket(definition.properties.rateLimitRps, definition.properties.rateLimitBurstRequests);
        }
        if (definition.type === "storage") {
            n.bandwidth = new component_resources_1.SharedBandwidth((definition.properties.aggregateBandwidthMbps * 1000000) / 8 / 1000, () => now, (at, fn) => schedule(at, 1, fn));
        }
        if (definition.type === "connection_pool") {
            const res = new connection_pool_1.ConnectionPoolResource(definition.id, definition.targetDbNodeId, definition.properties, input.seed, w.warmupMs, w.durationMs, end, () => now, schedule, (delta) => {
                background += delta;
                guard();
            }, options.poolFaultHooks, (delta) => {
                observations += delta;
                guard();
            });
            n.connectionPool = res;
            poolResources.push(res);
        }
        return [definition.id, n];
    }));
    let abortedCalls = 0;
    const net = new regional_runtime_1.RegionalRuntime((input.dnsFailover?.enabled && !input.dnsFailover.cohorts.some(c => c.respectsApplicationFallback) ? { ...input, routing: [] } : input), () => now, schedule, (ids, down) => {
        if (down) {
            for (const c of [...live]) {
                if (c.state !== "done" && ids.includes(c.node.definition.id)) {
                    finishCall(c, "UNAVAILABLE");
                }
            }
        }
        else {
            for (const id of ids) {
                const n = nodes.get(id);
                const d = n.definition;
                if (d.type === "gateway" || d.type === "external") {
                    n.bucket = new component_resources_1.TokenBucket(d.properties.rateLimitRps, d.properties.rateLimitBurstRequests);
                }
            }
        }
    }, (delta) => {
        background += delta;
        guard();
    });
    const dns = input.dnsFailover?.enabled ? new dns_failover_1.DnsFailover(input.dnsFailover, input, () => now, schedule, id => net.available(id), (region, op, root, measured) => net.route(region, op, root, measured), delta => { background += delta; guard(); }) : null;
    function transit(from, to, bytes, key, done) {
        net.transfer(from, to, bytes, key, done);
    }
    const edges = (node, op) => input.edges.filter((e) => e.from === node && e.operationIds.includes(op));
    const scheduleShape = new arrivals_1.ArrivalSchedule(w);
    function peaks(n) {
        if (!measuring())
            return;
        if (n.connectionPool) {
            n.connectionPool.recordPeaks();
            return;
        }
        n.peakBusy = Math.max(n.peakBusy, n.pools.reduce((s, p) => s + p.busy, 0));
        n.peakQueue = Math.max(n.peakQueue, n.definition.type === "queue"
            ? n.jobs.length
            : n.pools.reduce((s, p) => s + p.waiting.length, 0));
    }
    for (const config of input.autoscaleControllers) {
        const n = nodes.get(config.targetNodeId);
        if (!config.enabled)
            continue;
        n.pools.forEach((p, i) => { p.replicaIndex = i; p.replicaState = "READY"; });
        const find = (id) => n.pools.find(p => p.replicaIndex === id);
        const controller = new autoscale_controller_1.AutoscaleController(config, n.definition.type === "client" ? 0 : n.definition.replicas, n.definition.properties.serviceSlotsPerReplica, input.seed, w.warmupMs, end, stop, () => now, schedule, {
            load: id => { const p = find(id); return { busy: p?.busy ?? 0, queued: p?.waiting.length ?? 0 }; },
            spawn: id => { n.pools.push({ busy: 0, waiting: [], replicaIndex: id, replicaState: "STARTING" }); guard(); },
            ready: id => { const p = find(id); p.replicaState = "READY"; drain(n, p); },
            drain: id => { const p = find(id); p.replicaState = "DRAINING"; drain(n, p); },
            terminate: (id, force) => {
                const p = find(id);
                if (!p)
                    return 0;
                p.replicaState = "TERMINATED";
                let aborted = 0;
                if (force)
                    for (const c of [...live])
                        if (c.pool === p && c.node === n && c.state !== "done") {
                            aborted++;
                            finishCall(c, "UNAVAILABLE");
                        }
                n.pools = n.pools.filter(x => x !== p);
                return aborted;
            },
        }, () => { observations++; guard(); });
        autoscalers.set(config.targetNodeId, controller);
    }
    const ctxActiveLeases = new Map();
    function endContext(ctx, error) {
        if (ctx.done)
            return;
        ctx.done = true;
        ctx.dnsCancel?.(error === "DEADLINE");
        ctx.dnsCancel = undefined;
        contexts.delete(ctx);
        ctx.finish(error);
        for (const pw of [...ctx.poolWaiters]) {
            ctx.poolWaiters.delete(pw);
            pw.cancelOnRootDeadline();
        }
        if (error === "DEADLINE") {
            for (const ba of [...ctx.breakerAttempts]) {
                ctx.breakerAttempts.delete(ba);
                ba.complete("DEADLINE");
            }
        }
        if (options.poolFaultHooks?.releaseLeaseOnRootDeadline) {
            const releases = ctxActiveLeases.get(ctx);
            if (releases) {
                for (const rel of [...releases]) {
                    releases.delete(rel);
                    rel();
                }
            }
        }
        for (const c of [...ctx.calls]) {
            if (c.state === "queued" || c.state === "children") {
                finishCall(c, error ?? "DEADLINE");
            }
        }
    }
    function expire(ctx) {
        if (ctx.done)
            return;
        if (ctx.key.startsWith("root:") && ctx.attempt > 0) {
            retryBudgetCoordinator.onDeadlineExpiry(ctx.origin, ctx.operation.id, ctx.measured);
        }
        endContext(ctx, "DEADLINE");
        for (const c of [...ctx.calls]) {
            if (c.state === "queued" || c.state === "children") {
                finishCall(c, "DEADLINE");
            }
        }
    }
    function drain(n, pool) {
        if (!net.available(n.definition.id) || pool.replicaState === "STARTING" || pool.replicaState === "TERMINATED")
            return;
        const def = n.definition;
        while (pool.busy < def.properties.serviceSlotsPerReplica &&
            pool.waiting.length) {
            const c = pool.waiting.shift();
            if (c.state !== "queued")
                continue;
            if (workBlocked(c.ctx))
                finishCall(c, "DEADLINE");
            else
                startCall(c);
        }
        peaks(n);
        if (n.definition.type === "worker") {
            for (const q of nodes.values()) {
                if (q.definition.type === "queue" &&
                    input.edges.some((e) => e.from === q.definition.id && e.to === n.definition.id)) {
                    pump(q);
                }
            }
        }
    }
    function finishCall(c, error) {
        if (c.state === "done")
            return;
        if (error === "UNAVAILABLE" && !net.available(c.node.definition.id)) {
            abortedCalls++;
        }
        const queued = c.state === "queued";
        c.state = "done";
        live.delete(c);
        c.ctx.calls.delete(c);
        calls--;
        if (c.childPoolWaiters) {
            for (const pw of [...c.childPoolWaiters]) {
                c.childPoolWaiters.delete(pw);
                c.ctx.poolWaiters.delete(pw);
                pw.cancelOnRootDeadline();
            }
        }
        if (c.preForwardBreakerCancels) {
            for (const cancel of [...c.preForwardBreakerCancels]) {
                c.preForwardBreakerCancels.delete(cancel);
                cancel();
            }
        }
        if (queued) {
            const i = c.pool.waiting.indexOf(c);
            if (i >= 0)
                c.pool.waiting.splice(i, 1);
        }
        else {
            c.pool.busy--;
            autoscalers.get(c.node.definition.id)?.observe();
            c.node.busyMs += clipped(c.started, now);
        }
        if (c.ctx.measured) {
            if (error)
                c.node.failed++;
            else
                c.node.completed++;
        }
        c.callback(error);
        if (!queued)
            drain(c.node, c.pool);
        autoscalers.get(c.node.definition.id)?.settleIdle();
    }
    function replicate(primary, c) {
        primary.commits++;
        for (const n of nodes.values()) {
            if (n.definition.type === "replica" &&
                n.definition.primaryNodeId === primary.definition.id) {
                background++;
                const commit = {
                    committedAt: now,
                    id: primary.commits,
                    measured: c.ctx.measured,
                    ready: false,
                };
                n.applyQueue.push(commit);
                transit(primary.definition.region, n.definition.region, c.ctx.operation.requestBytes, "commit:" + primary.commits + ":" + n.definition.id, () => {
                    commit.ready = true;
                    apply(n);
                });
                apply(n);
            }
        }
    }
    function apply(n) {
        if (n.applying ||
            !n.applyQueue.length ||
            !n.applyQueue[0].ready ||
            n.definition.type !== "replica")
            return;
        const commit = n.applyQueue[0];
        n.applying = true;
        const delay = (0, random_1.sample)(n.definition.properties.replicationApplyTime, input.seed, "apply", n.definition.id, commit.id);
        schedule(now + delay, 1, () => {
            n.applyQueue.shift();
            n.applying = false;
            background--;
            n.applies++;
            n.lagSum += now - commit.committedAt;
            n.maxLag = Math.max(n.maxLag, now - commit.committedAt);
            apply(n);
        });
    }
    function enterConnectionPool(ctx, poolNode, path, callback, parentCall) {
        const def = poolNode.definition;
        if (def.type !== "connection_pool" || !poolNode.connectionPool) {
            throw new engine_1.FoundationError("NUMERICAL_ERROR", "Expected connection_pool");
        }
        if (workBlocked(ctx)) {
            callback("DEADLINE");
            return;
        }
        if (ctx.measured)
            poolNode.offered++;
        const dbEdge = input.edges.find((e) => e.from === def.id &&
            e.to === def.targetDbNodeId &&
            e.operationIds.includes(ctx.operation.id));
        if (!dbEdge) {
            if (ctx.measured)
                poolNode.failed++;
            callback("UNAVAILABLE");
            return;
        }
        const targetDb = nodes.get(def.targetDbNodeId);
        let callbackFired = false;
        const finishCaller = (err) => {
            if (callbackFired)
                return;
            callbackFired = true;
            if (ctx.measured) {
                if (err)
                    poolNode.failed++;
                else
                    poolNode.completed++;
            }
            callback(err);
        };
        let waiterHandle = null;
        const detachWaiter = () => {
            if (!waiterHandle)
                return;
            ctx.poolWaiters.delete(waiterHandle);
            parentCall?.childPoolWaiters?.delete(waiterHandle);
            waiterHandle = null;
        };
        waiterHandle = poolNode.connectionPool.acquire({
            ctxDeadlineMs: ctx.deadline,
            measured: ctx.measured,
            onFail: (reason) => {
                detachWaiter();
                if (ctx.measured && reason === "POOL_QUEUE_FULL") {
                    poolNode.rejected++;
                }
                finishCaller(reason);
            },
            onGrant: (lease) => {
                detachWaiter();
                let leaseReleased = false;
                const releaseOnce = () => {
                    if (leaseReleased && !options.poolFaultHooks?.allowDoubleRelease) {
                        return;
                    }
                    leaseReleased = true;
                    ctxActiveLeases.get(ctx)?.delete(releaseOnce);
                    lease.release();
                };
                if (options.poolFaultHooks?.releaseLeaseOnRootDeadline) {
                    let set = ctxActiveLeases.get(ctx);
                    if (!set) {
                        set = new Set();
                        ctxActiveLeases.set(ctx, set);
                    }
                    set.add(releaseOnce);
                }
                const edgePath = path + "/" + dbEdge.id;
                const dbBreaker = enabledBreakerByEdgeOp.get(dbEdge.id + ">" + ctx.operation.id);
                let dbBreakerAttempt = null;
                if (dbBreaker) {
                    dbBreakerAttempt = dbBreaker.admit(ctx.measured);
                    if (!dbBreakerAttempt) {
                        releaseOnce();
                        finishCaller("CIRCUIT_OPEN");
                        return;
                    }
                    ctx.breakerAttempts.add(dbBreakerAttempt);
                }
                const completeDbBreaker = (err) => {
                    if (!dbBreakerAttempt)
                        return;
                    const handle = dbBreakerAttempt;
                    dbBreakerAttempt = null;
                    ctx.breakerAttempts.delete(handle);
                    handle.complete(err);
                };
                const forwardToDb = () => {
                    if (workBlocked(ctx)) {
                        transit(targetDb.definition.region, def.region, 0, ctx.key + ":" + ctx.attempt + ":" + edgePath + ":pool-abort-return", () => {
                            completeDbBreaker("DEADLINE");
                            releaseOnce();
                            finishCaller("DEADLINE");
                        });
                        return;
                    }
                    enter(ctx, def.targetDbNodeId, edgePath, (dbErr) => {
                        transit(targetDb.definition.region, def.region, ctx.operation.responseBytes, ctx.key + ":" + ctx.attempt + ":" + edgePath + ":return", () => {
                            completeDbBreaker(dbErr);
                            releaseOnce();
                            finishCaller(dbErr);
                        });
                    });
                };
                transit(def.region, targetDb.definition.region, ctx.operation.requestBytes, ctx.key + ":" + ctx.attempt + ":" + edgePath + ":forward", forwardToDb);
            },
        });
        if (waiterHandle) {
            ctx.poolWaiters.add(waiterHandle);
            if (parentCall) {
                if (!parentCall.childPoolWaiters) {
                    parentCall.childPoolWaiters = new Set();
                }
                parentCall.childPoolWaiters.add(waiterHandle);
            }
        }
    }
    function dispatch(c) {
        if (workBlocked(c.ctx)) {
            if (c.ctx.measured)
                c.node.late++;
            finishCall(c, "DEADLINE");
            return;
        }
        let out = edges(c.node.definition.id, c.ctx.operation.id);
        if (out.length && out[0].dispatch === "weighted_one") {
            out = [
                (0, random_1.choose)(out, (e) => e.weight, (0, random_1.uniform)(input.seed, "dispatch", c.ctx.key, c.attempt, c.path)),
            ];
        }
        if (!out.length) {
            finishCall(c, null);
            return;
        }
        c.state = "children";
        c.remaining = out.length;
        for (const e of out) {
            if (c.ctx.done)
                break;
            const target = nodes.get(e.to);
            const source = c.node.definition;
            const breaker = e.mode === "sync"
                ? enabledBreakerByEdgeOp.get(e.id + ">" + c.ctx.operation.id)
                : undefined;
            let breakerAttempt = null;
            if (breaker) {
                breakerAttempt = breaker.admit(c.ctx.measured);
                if (!breakerAttempt) {
                    finishCall(c, "CIRCUIT_OPEN");
                    break;
                }
                c.ctx.breakerAttempts.add(breakerAttempt);
            }
            const completeBreaker = (err) => {
                if (!breakerAttempt)
                    return;
                const handle = breakerAttempt;
                breakerAttempt = null;
                c.ctx.breakerAttempts.delete(handle);
                handle.complete(err);
            };
            const cancelPreForward = () => {
                if (!breakerAttempt)
                    return;
                const handle = breakerAttempt;
                breakerAttempt = null;
                c.ctx.breakerAttempts.delete(handle);
                if (c.ctx.done && now >= c.ctx.deadline) {
                    handle.complete("DEADLINE");
                }
                else {
                    handle.detach();
                }
            };
            if (breakerAttempt) {
                if (!c.preForwardBreakerCancels) {
                    c.preForwardBreakerCancels = new Set();
                }
                c.preForwardBreakerCancels.add(cancelPreForward);
            }
            const forward = () => {
                c.preForwardBreakerCancels?.delete(cancelPreForward);
                if (c.ctx.done || c.state === "done") {
                    cancelPreForward();
                    return;
                }
                const callback = (error) => {
                    const returned = () => {
                        completeBreaker(error);
                        if (c.state === "done")
                            return;
                        if (error)
                            finishCall(c, error);
                        else if (--c.remaining === 0)
                            finishCall(c, null);
                    };
                    transit(target.definition.region, source.region, c.ctx.operation.responseBytes, c.ctx.key +
                        ":" +
                        c.attempt +
                        ":" +
                        c.path +
                        "/" +
                        e.id +
                        ":return", returned);
                };
                if (e.mode === "async") {
                    enqueueJob(target, c.ctx, callback);
                }
                else if (target.definition.type === "connection_pool") {
                    enterConnectionPool(c.ctx, target, c.path + "/" + e.id, callback, c);
                }
                else {
                    enter(c.ctx, e.to, c.path + "/" + e.id, callback);
                }
            };
            transit(source.region, target.definition.region, c.ctx.operation.requestBytes, c.ctx.key + ":" + c.attempt + ":" + c.path + "/" + e.id + ":forward", forward);
        }
    }
    function startCall(c) {
        const def = c.node.definition;
        const p = def.properties;
        c.state = "processing";
        c.started = now;
        c.pool.busy++;
        autoscalers.get(c.node.definition.id)?.observe();
        peaks(c.node);
        const hit = (def.type === "cache" || def.type === "cdn") &&
            c.ctx.operation.kind === "read" &&
            (0, random_1.uniform)(input.seed, "hit", c.ctx.key, c.attempt, c.path) <
                def.properties.hitRatio;
        if (def.type === "cache" || def.type === "cdn") {
            if (c.ctx.measured) {
                if (c.ctx.operation.kind === "write")
                    c.node.bypasses++;
                else if (hit)
                    c.node.hits++;
                else
                    c.node.misses++;
            }
        }
        const distribution = hit && "hitTime" in p
            ? p.hitTime
            : "serviceTime" in p
                ? p.serviceTime
                : c.ctx.operation.kind === "read"
                    ? p.readServiceTime
                    : p.writeServiceTime;
        const delay = (0, random_1.sample)(distribution, input.seed, "service", c.ctx.key, c.attempt, c.path);
        const process = () => {
            if (c.state === "done")
                return;
            schedule(now + delay, 1, () => {
                if (c.state === "done")
                    return;
                if (def.type === "db" && c.ctx.operation.kind === "write") {
                    replicate(c.node, c);
                }
                if (c.node.bandwidth) {
                    c.node.bandwidth.add(c.ctx.operation.requestBytes + c.ctx.operation.responseBytes, () => dispatch(c));
                }
                else if (hit) {
                    if (workBlocked(c.ctx)) {
                        if (c.ctx.measured)
                            c.node.late++;
                        finishCall(c, "DEADLINE");
                    }
                    else {
                        finishCall(c, null);
                    }
                }
                else {
                    dispatch(c);
                }
            });
        };
        if (c.transportFrom) {
            transit(c.transportFrom, def.region, c.ctx.operation.requestBytes, c.ctx.key + ":" + c.attempt + ":job-forward", process);
        }
        else {
            process();
        }
    }
    function available(n, allowWait) {
        if (!net.available(n.definition.id))
            return undefined;
        const def = n.definition;
        let best = Infinity;
        let selected;
        for (const p of n.pools) {
            if (p.replicaState && p.replicaState !== "READY")
                continue;
            if ((p.busy < def.properties.serviceSlotsPerReplica ||
                (allowWait && p.waiting.length < def.properties.waitingCapacity)) &&
                p.busy + p.waiting.length < best) {
                selected = p;
                best = p.busy + p.waiting.length;
            }
        }
        return selected;
    }
    function enter(ctx, id, path, callback, transportFrom) {
        if (workBlocked(ctx)) {
            callback("DEADLINE");
            return;
        }
        const n = nodes.get(id);
        if (n.definition.type === "connection_pool") {
            enterConnectionPool(ctx, n, path, callback);
            return;
        }
        if (ctx.measured)
            n.offered++;
        if (!net.available(id)) {
            if (ctx.measured)
                n.failed++;
            callback("UNAVAILABLE");
            return;
        }
        if (n.bucket && !n.bucket.take(now)) {
            if (ctx.measured) {
                n.limited++;
                n.failed++;
            }
            callback("RATE_LIMITED");
            return;
        }
        const pool = available(n, true);
        if (!pool) {
            if (ctx.measured) {
                n.rejected++;
                n.failed++;
            }
            callback("QUEUE_FULL");
            return;
        }
        const c = {
            ctx,
            node: n,
            pool,
            path,
            attempt: ctx.attempt,
            state: "queued",
            started: now,
            callback,
            remaining: 0,
            transportFrom,
        };
        calls++;
        live.add(c);
        ctx.calls.add(c);
        guard();
        if (pool.busy <
            n.definition.properties.serviceSlotsPerReplica) {
            startCall(c);
        }
        else {
            pool.waiting.push(c);
            peaks(n);
        }
    }
    function retain(q, job) {
        if (q.definition.type !== "queue")
            throw new engine_1.FoundationError("NUMERICAL_ERROR", "Expected queue");
        if (q.jobs.length >= q.definition.properties.maxDepthJobs) {
            if (q.definition.properties.overflowPolicy === "reject_new")
                return false;
            const discarded = q.jobs.shift();
            if (discarded.delayed) {
                q.delayed--;
                discarded.delayed = false;
            }
            background--;
            q.dropped++;
        }
        q.jobs.push(job);
        peaks(q);
        return true;
    }
    function enqueueJob(q, parent, callback) {
        if (q.definition.type !== "queue")
            throw new engine_1.FoundationError("NUMERICAL_ERROR", "Expected async queue");
        if (parent.measured)
            q.offered++;
        const ctx = {
            ...parent,
            key: "job:" + jobIds++,
            deadline: Infinity,
            done: false,
            calls: new Set(),
            poolWaiters: new Set(),
            breakerAttempts: new Set(),
            attempt: 0,
            finish: () => undefined,
        };
        const job = {
            id: jobIds,
            ctx,
            acceptedAt: now,
            attempts: 0,
            ready: false,
            delayed: false,
        };
        if (!retain(q, job)) {
            if (parent.measured) {
                q.rejected++;
                q.failed++;
            }
            callback("QUEUE_FULL");
            return;
        }
        background++;
        q.accepted++;
        const delay = (0, random_1.sample)(q.definition.properties.ackTime, input.seed, "ack", job.id, q.definition.id);
        schedule(now + delay, 1, () => {
            if (parent.measured)
                q.completed++;
            callback(null);
            job.ready = true;
            pump(q);
        });
    }
    function pump(q) {
        const definition = q.definition;
        if (definition.type !== "queue")
            return;
        const e = input.edges.find((edge) => edge.from === q.definition.id);
        const worker = nodes.get(e.to);
        while (q.jobs.length && available(worker, false)) {
            if (!q.jobs[0].ready)
                return;
            const job = q.jobs.splice(0, 1)[0];
            const ctx = {
                ...job.ctx,
                calls: new Set(),
                poolWaiters: new Set(),
                breakerAttempts: new Set(),
                done: false,
            };
            job.attempts++;
            ctx.attempt = job.attempts;
            ctx.done = false;
            ctx.deadline = now + ctx.operation.deadlineMs;
            contexts.add(ctx);
            q.inFlight++;
            q.deliveries++;
            q.maxJobAgeMs = Math.max(q.maxJobAgeMs, now - job.acceptedAt);
            ctx.finish = (error) => {
                q.inFlight--;
                if (!error) {
                    background--;
                    q.jobCompleted++;
                }
                else if (job.attempts >= definition.properties.maxDeliveryAttempts) {
                    background--;
                    q.deadLettered++;
                }
                else {
                    job.ready = false;
                    job.delayed = true;
                    if (!retain(q, job)) {
                        background--;
                        q.dropped++;
                        return;
                    }
                    q.delayed++;
                    q.redeliveries++;
                    schedule(now + definition.properties.redeliveryDelayMs, 3, () => {
                        if (!q.jobs.includes(job))
                            return;
                        q.delayed--;
                        job.delayed = false;
                        job.ready = true;
                        pump(q);
                    });
                }
            };
            const deadline = ctx.deadline;
            schedule(deadline, 0, () => expire(ctx));
            enter(ctx, e.to, q.definition.id + "/" + e.id + ":" + job.attempts, (error) => {
                const ack = () => {
                    if (!ctx.done)
                        endContext(ctx, error);
                };
                transit(worker.definition.region, q.definition.region, 0, ctx.key + ":" + ctx.attempt + ":job-ack", ack);
            }, q.definition.region);
            peaks(q);
        }
    }
    function root(id) {
        const origin = (0, random_1.choose)(w.origins, (o) => o.shareBps, (0, random_1.uniform)(input.seed, "origin", id));
        const operation = (0, random_1.choose)(w.operations, (o) => o.shareBps, (0, random_1.uniform)(input.seed, "operation", id));
        const measured = measuring();
        const arrived = now;
        const groups = [total, origins.get(origin.id), operations.get(operation.id)];
        if (measured) {
            groups.forEach((c) => c.offered++);
            options.onRootEvent?.({
                kind: "offered",
                arrivedMs: arrived - w.warmupMs,
            });
        }
        else {
            warmup++;
        }
        const ctx = {
            key: "root:" + id,
            origin: origin.id,
            operation,
            measured,
            deadline: now + operation.deadlineMs,
            done: false,
            calls: new Set(),
            poolWaiters: new Set(),
            breakerAttempts: new Set(),
            attempt: 0,
            finish: (error) => {
                if (measured) {
                    options.onRootEvent?.({
                        kind: "outcome",
                        arrivedMs: arrived - w.warmupMs,
                        latencyMs: now - arrived,
                        error,
                    });
                    for (const c of groups) {
                        if (error) {
                            c.failures++;
                            c.reasons[error]++;
                        }
                        else {
                            c.successes++;
                            observations++;
                            guard();
                            c.latencies.push(now - arrived);
                        }
                    }
                }
            },
        };
        contexts.add(ctx);
        const attempt = () => {
            if (workBlocked(ctx))
                return;
            ctx.attempt++;
            if (ctx.attempt === 1) {
                retryBudgetCoordinator.onFirstAttempt(origin.id, operation.id, now, measured);
            }
            if (measured) {
                groups.forEach((c) => c.attempts++);
                options.onRootEvent?.({
                    kind: "attempt",
                    arrivedMs: arrived - w.warmupMs,
                });
            }
            const receive = (error) => {
                if (ctx.done)
                    return;
                if (!error) {
                    endContext(ctx, null);
                    return;
                }
                const retryDecision = retryBudgetCoordinator.evaluateRetry({
                    originRegion: origin.id,
                    operationId: operation.id,
                    idempotent: operation.idempotent,
                    attempt: ctx.attempt,
                    maxAttempts: operation.retry.maxAttempts,
                    baseBackoffMs: operation.retry.baseBackoffMs,
                    maxBackoffMs: operation.retry.maxBackoffMs,
                    error,
                    nowMs: now,
                    deadlineMs: ctx.deadline,
                    measured,
                    seed: input.seed,
                    rootKey: ctx.key,
                });
                if (retryDecision.kind === "granted") {
                    schedule(retryDecision.retryAtMs, 3, attempt);
                    return;
                }
                if (retryDecision.kind !== "no_budget") {
                    endContext(ctx, error);
                    return;
                }
                if (error === "DEADLINE" ||
                    error === "CIRCUIT_OPEN" ||
                    ctx.attempt >= operation.retry.maxAttempts ||
                    now >= ctx.deadline) {
                    endContext(ctx, error);
                }
                else {
                    const r = operation.retry;
                    const delay = Math.min(r.maxBackoffMs, r.baseBackoffMs * 2 ** (ctx.attempt - 1)) *
                        (1 +
                            (2 * (0, random_1.uniform)(input.seed, "retry", id, ctx.attempt) - 1) *
                                r.jitterRatio);
                    const at = now + Math.min(r.maxBackoffMs, delay);
                    if (at < ctx.deadline)
                        schedule(at, 3, attempt);
                }
            };
            const dispatchSelected = (selected) => {
                if (ctx.done || now >= ctx.deadline)
                    return;
                if (!selected) {
                    receive("UNAVAILABLE");
                    return;
                }
                const target = nodes.get(selected);
                const send = () => enter(ctx, selected, selected + ":" + ctx.attempt, (error) => {
                    transit(target.definition.region, origin.id, operation.responseBytes, ctx.key + ":" + ctx.attempt + ":client-return", () => receive(error));
                });
                transit(origin.id, target.definition.region, operation.requestBytes, ctx.key + ":" + ctx.attempt + ":client-forward", send);
            };
            if (dns)
                ctx.dnsCancel = dns.resolve(origin.id, operation.id, ctx.key, ctx.deadline, measured, selected => { ctx.dnsCancel = undefined; dispatchSelected(selected); });
            else
                dispatchSelected(net.route(origin.id, operation.id, ctx.key, measured));
        };
        schedule(ctx.deadline, 0, () => expire(ctx));
        attempt();
    }
    let intensity = w.arrival === "constant_rate"
        ? 0.5
        : -Math.log((0, random_1.uniform)(input.seed, "arrival", 0));
    function arrival() {
        const at = scheduleShape.atMass(intensity);
        if (at === null || at >= end)
            return;
        const id = roots++;
        schedule(at, 3, () => {
            root(id);
            intensity +=
                w.arrival === "constant_rate"
                    ? 1
                    : -Math.log((0, random_1.uniform)(input.seed, "arrival", roots));
            arrival();
        });
    }
    schedule(w.warmupMs, 2, () => {
        nodes.forEach(peaks);
        retryBudgetCoordinator.observeWarmupStart();
    });
    if (poolResources.length > 0) {
        schedule(end, 2, () => {
            for (const p of poolResources)
                p.captureEndState();
        });
    }
    arrival();
    while (events.peek() && events.peek().time <= stop) {
        if (++processed > limits.maxEvents) {
            throw new engine_1.FoundationError("BUDGET_EXCEEDED", "Regional V2 event limit exceeded");
        }
        guard();
        const event = events.pop();
        now = event.time;
        event.run();
        for (const n of nodes.values()) {
            if (n.definition.type === "queue")
                pump(n);
        }
    }
    for (const c of live) {
        if (c.state !== "queued")
            c.node.busyMs += clipped(c.started, stop);
    }
    const poolTelemetryMap = new Map();
    const connectionPools = [];
    for (const p of poolResources) {
        const t = p.finalize(stop);
        poolTelemetryMap.set(p.poolId, t);
        connectionPools.push(t);
    }
    connectionPools.sort((a, b) => (a.poolId < b.poolId ? -1 : 1));
    const circuitBreakers = breakerResources
        .map((b) => b.finalize(stop))
        .sort((a, b) => (a.breakerId < b.breakerId ? -1 : 1));
    const autoscaleControllers = input.autoscaleControllers.map(a => autoscalers.get(a.targetNodeId)?.finalize() ?? { controllerId: a.id, targetNodeId: a.targetNodeId, evaluations: 0, scaleUpDecisions: 0, scaleDownDecisions: 0, replicasStarted: 0, replicasReady: 0, replicasDrainedClean: 0, replicasForceTerminated: 0, callsAbortedOnForceDrain: 0, minReadyReplicas: nodes.get(a.targetNodeId).pools.length, maxReadyReplicas: nodes.get(a.targetNodeId).pools.length, endReplicas: { desired: nodes.get(a.targetNodeId).pools.length, ready: nodes.get(a.targetNodeId).pools.length, starting: 0, draining: 0 }, timelineTruncated: false, droppedTimelineEntries: 0, timeline: [] });
    const retryBudgets = retryBudgetCoordinator.finalizeAll();
    function summarize(c, scope) {
        options.onSamples?.(scope, c.latencies);
        c.latencies.sort((a, b) => a - b);
        const q = (p) => c.latencies[Math.ceil(c.successes * p) - 1];
        const p50Ms = c.successes ? q(0.5) : null;
        const p95Ms = c.successes >= 1000 ? q(0.95) : null;
        const p99Ms = c.successes >= 10000 ? q(0.99) : null;
        const unresolvedRequests = c.offered - c.successes - c.failures;
        const errorRateRatio = c.offered ? c.failures / c.offered : null;
        if (unresolvedRequests < 0 ||
            c.attempts < c.offered ||
            c.attempts > c.offered * 3) {
            throw new engine_1.FoundationError("NUMERICAL_ERROR", "Root conservation violated");
        }
        return {
            offeredRequests: c.offered,
            successfulRequests: c.successes,
            failedRequests: c.failures,
            unresolvedRequests,
            attempts: c.attempts,
            failures: c.reasons,
            errorRateRatio,
            latency: {
                count: c.successes,
                meanMs: c.successes
                    ? c.latencies.reduce((a, b) => a + b, 0) / c.successes
                    : null,
                p50Ms,
                p95Ms,
                p99Ms,
            },
            verdict: unresolvedRequests
                ? "indeterminate"
                : (errorRateRatio !== null &&
                    errorRateRatio > input.targets.errorBudgetRatio) ||
                    (p95Ms !== null && p95Ms > input.targets.p95Ms)
                    ? "fail"
                    : p95Ms === null
                        ? "indeterminate"
                        : "pass",
        };
    }
    for (const n of nodes.values()) {
        if (n.definition.type === "queue" &&
            n.accepted !==
                n.jobCompleted + n.dropped + n.deadLettered + n.jobs.length + n.inFlight) {
            throw new engine_1.FoundationError("NUMERICAL_ERROR", "Queue job conservation violated");
        }
    }
    const global = summarize(total, "global");
    const originsOut = Object.fromEntries([...origins].map(([k, c]) => [k, summarize(c, "origin:" + k)]));
    const operationsOut = Object.fromEntries([...operations].map(([k, c]) => [k, summarize(c, "operation:" + k)]));
    const checkVerdict = (s, p95Ms, errorBudgetRatio) => {
        if ((s.errorRateRatio !== null && s.errorRateRatio > errorBudgetRatio) ||
            (s.latency.p95Ms !== null && s.latency.p95Ms > p95Ms))
            return "fail";
        if (s.unresolvedRequests || s.latency.p95Ms === null)
            return "indeterminate";
        return "pass";
    };
    let verdict = checkVerdict(global, input.targets.p95Ms, input.targets.errorBudgetRatio);
    for (const t of input.regionalTargets) {
        const s = originsOut[t.region];
        const v = checkVerdict(s, t.p95Ms, t.errorBudgetRatio);
        if (v === "fail")
            verdict = "fail";
        else if (v === "indeterminate" && verdict !== "fail")
            verdict = "indeterminate";
    }
    const warnings = [...nodes.values()]
        .filter((n) => n.definition.type === "queue" &&
        (n.jobs.length ||
            n.inFlight ||
            n.delayed ||
            n.dropped ||
            n.deadLettered))
        .map((n) => "Background queue requires attention: " + n.definition.id);
    if (input.outage) {
        for (const r of input.routing) {
            if ([r.primaryEntryNodeId, ...r.fallbackEntryNodeIds].every((id) => input.outage.affectedNodeIds.includes(id))) {
                warnings.push("No surviving entry candidate for " +
                    r.originRegion +
                    ">" +
                    r.operationId);
            }
        }
    }
    const output = {
        regional: {
            ...net.result(),
            ...(dns ? dns.routingResult() : {}),
            abortedCalls,
            storedObservations: observations,
        },
        engineVersion: exports.REGIONAL_ENGINE_V2_VERSION,
        stage: "uncalibrated-regional-v2",
        inputHash: (0, node_crypto_1.createHash)("sha256").update(JSON.stringify(input)).digest("hex"),
        warmupOfferedRequests: warmup,
        summary: {
            ...global,
            verdict,
        },
        origins: originsOut,
        operations: operationsOut,
        nodes: [...nodes].map(([id, n]) => {
            const d = n.definition;
            if (d.type === "connection_pool") {
                const pt = poolTelemetryMap.get(id);
                return {
                    id,
                    type: d.type,
                    offeredCalls: n.offered,
                    completedCalls: n.completed,
                    failedCalls: n.failed,
                    rejectedCalls: n.rejected,
                    rateLimitedCalls: 0,
                    cacheHits: 0,
                    cacheMisses: 0,
                    cacheBypasses: 0,
                    utilizationRatio: pt.occupancyRatio,
                    peakBusySlots: pt.peakInUse,
                    peakQueueDepth: pt.peakWaiting,
                    lateCompletions: 0,
                    queue: null,
                    replication: null,
                };
            }
            const utilizationRatio = d.type === "client" || d.type === "queue"
                ? null
                : n.busyMs /
                    (autoscalers.has(d.id) ? Math.max(1, autoscalers.get(d.id).allocatedSlotMs()) : (w.durationMs * d.replicas * d.properties.serviceSlotsPerReplica));
            if (utilizationRatio !== null &&
                (!Number.isFinite(utilizationRatio) ||
                    utilizationRatio < 0 ||
                    utilizationRatio > 1 + 1e-9)) {
                throw new engine_1.FoundationError("NUMERICAL_ERROR", "Invalid utilization");
            }
            return {
                id,
                type: d.type,
                offeredCalls: n.offered,
                completedCalls: n.completed,
                failedCalls: n.failed,
                rejectedCalls: n.rejected,
                rateLimitedCalls: n.limited,
                cacheHits: n.hits,
                cacheMisses: n.misses,
                cacheBypasses: n.bypasses,
                utilizationRatio,
                peakBusySlots: n.peakBusy,
                peakQueueDepth: n.peakQueue,
                lateCompletions: n.late,
                queue: d.type === "queue"
                    ? {
                        accounting: "all accepted jobs including warmup",
                        accepted: n.accepted,
                        completed: n.jobCompleted,
                        dropped: n.dropped,
                        deadLettered: n.deadLettered,
                        deliveries: n.deliveries,
                        redeliveries: n.redeliveries,
                        waiting: n.jobs.length - n.delayed,
                        inFlight: n.inFlight,
                        delayed: n.delayed,
                        maxStartedJobAgeMs: n.maxJobAgeMs,
                    }
                    : null,
                replication: d.type === "replica"
                    ? {
                        appliedCommits: n.applies,
                        pendingCommits: n.applyQueue.length,
                        meanCommitToApplyMs: n.applies ? n.lagSum / n.applies : null,
                        maxCommitToApplyMs: n.applies ? n.maxLag : null,
                    }
                    : null,
            };
        }),
        extensions: {
            connectionPools,
            circuitBreakers,
            retryBudgets,
            autoscaleControllers,
            dnsFailover: dns?.result() ?? null,
        },
        diagnostics: {
            processedEvents: processed,
            peakPendingEvents: peakPending,
            estimatedEvents: effectiveEstimate,
            remainingCalls: live.size,
            remainingBackgroundWork: background,
            pendingEvents: events.size,
        },
        warnings,
        limitations: [
            "Directed network matrix is an explicit measured or assumed input; no geographic accuracy inferred",
            "Application-deployment outages only; connection pools are not outage targets and no DB promotion, network partition is modeled",
            "Connection pool extension models bounded lease acquisition, setup, reuse, timeout and idle eviction; no PgBouncer protocol or SQL transaction semantics",
            "Circuit breaker extension models rolling-window failure tripping, open-state short-circuiting and bounded half-open probes; no adaptive concurrency or production calibration",
            "Autoscaling models past-only READY busy-slot utilization, bounded startup/drain and cooldown; no CPU/RAM or Kubernetes HPA equivalence",
            "Shared retry budget extension models token-gated extra attempts with deterministic jitter precedence and zero timer overhead; uncalibrated model estimates",
            "Uncalibrated V2 model estimates; Stage 8 controlled fixture calibration does not extend to M3a connection pools, M3b circuit breakers, M3c retry budgets, or M3d autoscaling",
        ],
    };
    applyTwoPassResultByteGate(output, [output.extensions], limits.maxResultBytes, "Regional V2 result exceeds size limit");
    guard();
    return output;
}
function applyTwoPassResultByteGate(output, extSides, maxResultBytes, errorMessage) {
    if (Buffer.byteLength(JSON.stringify(output)) <= maxResultBytes) {
        return;
    }
    let omittedAny = false;
    for (const ext of extSides) {
        const d = ext.dnsFailover;
        if (d?.timeline.length) {
            d.droppedTimelineEntries += d.timeline.length;
            d.timeline = [];
            d.timelineTruncated = true;
            d.timelineOmittedForBudget = true;
            omittedAny = true;
        }
        for (const a of ext.autoscaleControllers ?? []) {
            if (a.timeline.length) {
                a.droppedTimelineEntries += a.timeline.length;
                a.timeline = [];
                a.timelineTruncated = true;
                a.timelineOmittedForBudget = true;
                omittedAny = true;
            }
        }
        if (!ext.circuitBreakers)
            continue;
        for (const cb of ext.circuitBreakers) {
            if (cb.stateTimeline.length > 0) {
                cb.droppedTimelineEntries += cb.stateTimeline.length;
                cb.stateTimeline = [];
                cb.timelineTruncated = true;
                cb.timelineOmittedForBudget = true;
                omittedAny = true;
            }
        }
    }
    if (omittedAny && Buffer.byteLength(JSON.stringify(output)) <= maxResultBytes) {
        return;
    }
    throw new engine_1.FoundationError("BUDGET_EXCEEDED", errorMessage);
}
function simulateRegionalV2(value, options = {}) {
    const parsed = scenario_v2_1.regionalInputV2Schema.safeParse(value);
    if (!parsed.success) {
        throw new engine_1.FoundationError("INVALID_INPUT", parsed.error.issues
            .slice(0, 8)
            .map((i) => i.message)
            .join("; "));
    }
    return executeRegionalV2Model(parsed.data, options);
}
function simulateRegionalExperimentV2(value, mode, repetitions = 1, options = {}) {
    if (!["baseline", "outage", "paired"].includes(mode) ||
        !Number.isInteger(repetitions) ||
        repetitions < 1 ||
        repetitions > 5) {
        throw new engine_1.FoundationError("INVALID_INPUT", "Invalid experiment mode/repetitions");
    }
    const parsed = scenario_v2_1.regionalInputV2Schema.safeParse(value);
    if (!parsed.success) {
        throw new engine_1.FoundationError("INVALID_INPUT", "Invalid regional V2 experiment");
    }
    if (mode !== "baseline" && !parsed.data.outage) {
        throw new engine_1.FoundationError("INVALID_INPUT", "Outage mode requires an outage");
    }
    const clock = options.clock ?? (() => node_perf_hooks_1.performance.now());
    const heap = options.heapUsed ?? (() => process.memoryUsage().heapUsed);
    const started = clock();
    const initialHeap = heap();
    let remaining = options.limits?.maxEvents ?? engine_1.FOUNDATION_LIMITS.maxEvents;
    const maxObservations = options.limits?.maxObservations ?? engine_1.FOUNDATION_LIMITS.maxObservations;
    let remainingObservations = maxObservations;
    let observations = 0;
    const wall = options.limits?.maxWallTimeMs ?? engine_1.FOUNDATION_LIMITS.maxWallTimeMs;
    const runs = [];
    const extSides = [];
    for (let i = 0; i < repetitions; i++) {
        const seed = i === 0
            ? parsed.data.seed
            : (0, node_crypto_1.createHash)("sha256")
                .update(JSON.stringify([parsed.data.seed, "replicate", i]))
                .digest()
                .readUInt32BE(0);
        const sides = {};
        for (const side of mode === "paired"
            ? ["baseline", "outage"]
            : [mode]) {
            const left = Math.floor(wall - (clock() - started));
            if (left < 1) {
                throw new engine_1.FoundationError("DEADLINE_EXCEEDED", "Experiment wall budget exceeded");
            }
            if (remaining < 1) {
                throw new engine_1.FoundationError("BUDGET_EXCEEDED", "Experiment event budget exceeded");
            }
            const sideInput = {
                ...parsed.data,
                seed,
                outage: side === "baseline" ? null : parsed.data.outage,
            };
            const result = executeRegionalV2Model(sideInput, {
                ...options,
                limits: {
                    ...options.limits,
                    maxEvents: remaining,
                    maxObservations: Math.max(1, remainingObservations),
                    maxWallTimeMs: left,
                },
            });
            remaining -= result.diagnostics.processedEvents;
            observations += result.regional.storedObservations;
            remainingObservations -= result.regional.storedObservations;
            if (observations > maxObservations ||
                heap() - initialHeap >
                    (options.limits?.maxHeapGrowthBytes ??
                        engine_1.FOUNDATION_LIMITS.maxHeapGrowthBytes)) {
                throw new engine_1.FoundationError("BUDGET_EXCEEDED", "Experiment retained memory/observation limit exceeded");
            }
            sides[side] = result;
            extSides.push(result.extensions);
        }
        runs.push({ repetition: i, seed, ...sides });
    }
    const extBytes = Buffer.byteLength(JSON.stringify(extSides));
    if (extBytes > scenario_v2_1.M3A_LIMITS.maxExtensionAggregateBytes) {
        throw new engine_1.FoundationError("BUDGET_EXCEEDED", "V2 extension telemetry exceeds 384 KiB aggregate allowance");
    }
    const output = {
        engineVersion: exports.REGIONAL_ENGINE_V2_VERSION,
        mode,
        repetitions: runs,
        processedEvents: (options.limits?.maxEvents ?? engine_1.FOUNDATION_LIMITS.maxEvents) - remaining,
    };
    applyTwoPassResultByteGate(output, extSides, options.limits?.maxResultBytes ?? engine_1.FOUNDATION_LIMITS.maxResultBytes, "Experiment aggregate result too large");
    if (clock() - started > wall) {
        throw new engine_1.FoundationError("DEADLINE_EXCEEDED", "Experiment wall budget exceeded");
    }
    return output;
}
function simulateRegionLabScenarioV2(value, options = {}) {
    const { scenario, input } = (0, scenario_v2_1.adaptRegionalScenarioV2)(value);
    const result = simulateRegionalExperimentV2(input, scenario.runOptions.mode, scenario.runOptions.repetitions, options);
    const numericalManifest = (0, scenario_v2_1.stripVisualMetadataV2)(scenario);
    const sortedProfiles = [...scenario.profiles].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : a.version - b.version);
    const output = {
        ...result,
        scenarioHash: (0, node_crypto_1.createHash)("sha256")
            .update(JSON.stringify(numericalManifest))
            .digest("hex"),
        provenance: sortedProfiles.map((p) => ({
            id: p.id,
            version: p.version,
            origin: p.origin,
            provenance: p.provenance,
        })),
    };
    const allExtSides = [];
    for (const rep of result.repetitions) {
        if (rep.baseline)
            allExtSides.push(rep.baseline.extensions);
        if (rep.outage)
            allExtSides.push(rep.outage.extensions);
    }
    applyTwoPassResultByteGate(output, allExtSides, options.limits?.maxResultBytes ?? engine_1.FOUNDATION_LIMITS.maxResultBytes, "Scenario V2 result exceeds aggregate limit");
    return output;
}
