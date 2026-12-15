"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.currentWebData = exports.webDataPath = exports.currentAnalysis = exports.loadMeasurements = exports.analysisText = exports.dataPath = exports.VARIANTS = exports.RULES = void 0;
exports.exclusionReason = exclusionReason;
exports.predict = predict;
exports.crossing = crossing;
exports.analyzeConfig = analyzeConfig;
exports.expectations = expectations;
exports.buildAnalysis = buildAnalysis;
exports.buildWebData = buildWebData;
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const builders_1 = require("../modules/simulation/engine/builders");
const catalog_1 = require("../modules/simulation/engine/catalog");
const simulate_1 = require("../modules/simulation/engine/simulate");
const learn_fixtures_1 = require("./learn-fixtures");
exports.RULES = {
    maxPagesPerSec: 100,
    minAvailableMb: 1536,
    firstComparedLevel: 0.3,
    fitServiceTimeLevel: 0.1,
    breakingPointFactor: 3,
    breakingPointTolerance: 0.15,
};
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const finite = (x) => typeof x === "number" && Number.isFinite(x);
function exclusionReason(a) {
    if (!a.valid)
        return "the generator fell behind its schedule";
    if (finite(a.paging.maxPagesPerSec) && a.paging.maxPagesPerSec > exports.RULES.maxPagesPerSec)
        return `paging above ${exports.RULES.maxPagesPerSec} pages per second (${Math.round(a.paging.maxPagesPerSec)})`;
    if (finite(a.paging.minAvailableMb) && a.paging.minAvailableMb < exports.RULES.minAvailableMb)
        return `available memory below ${exports.RULES.minAvailableMb} MB (${Math.round(a.paging.minAvailableMb)})`;
    return null;
}
const finalOf = (s) => s.attempts[s.final];
function predict(capacity, serviceMs, rps) {
    const design = (0, builders_1.buildFromSpec)({ appReplicas: 1, db: false, appProps: { capacity, latency: serviceMs } });
    const sim = (0, simulate_1.simulate)(design, (0, catalog_1.normTraffic)({ rps, burst: 1, readRatio: 1 }));
    if (!sim.ok)
        throw new Error("the model could not be run for the calibration design");
    return { p50: sim.p50, p95: sim.p95, p99: sim.p99, errorRate: sim.errorRate };
}
function crossing(points, threshold) {
    for (let i = 0; i < points.length; i++) {
        if (points[i].value > threshold) {
            if (i === 0)
                return points[0].rps;
            const a = points[i - 1];
            const b = points[i];
            return a.rps + ((threshold - a.value) / (b.value - a.value)) * (b.rps - a.rps);
        }
    }
    return null;
}
function analyzeConfig(m, variant) {
    const exclusions = [];
    const kept = new Map();
    let total = 0;
    for (const r of m.repeats) {
        for (const s of r.steps) {
            total++;
            const a = finalOf(s);
            const reason = variant === "committed" ? exclusionReason(a) : a.valid ? null : "the generator fell behind its schedule";
            if (reason)
                exclusions.push({ repeat: r.index, level: s.level, reason });
            else
                kept.set(`${r.index}:${s.level}`, a);
        }
    }
    const at = (repeat, level) => kept.get(`${repeat}:${level}`);
    const serviceTimes = m.repeats.map((r) => at(r.index, exports.RULES.fitServiceTimeLevel)?.latency.p50).filter(finite);
    const heaviest = Math.max(...m.config.levels);
    const capacities = m.repeats
        .map((r) => {
        if (variant === "corrected") {
            const a = at(r.index, heaviest);
            return a ? a.serviceStats.served / ((a.endedAt - a.startedAt) / 1000) : undefined;
        }
        const best = r.steps.map((s) => at(r.index, s.level)?.achievedRps).filter(finite);
        return best.length ? Math.max(...best) : undefined;
    })
        .filter(finite);
    if (!serviceTimes.length || !capacities.length)
        throw new Error("no usable step to fit the model from");
    const serviceMs = mean(serviceTimes);
    const capacityRps = mean(capacities);
    const levels = m.config.levels;
    const stepRps = new Map(m.repeats[0].steps.map((s) => [s.level, s.rps]));
    const rows = levels.map((level) => {
        const rps = stepRps.get(level);
        const attempts = m.repeats.map((r) => at(r.index, level)).filter((a) => !!a);
        const pick = (f) => {
            const xs = attempts.map(f).filter(finite);
            return xs.length ? mean(xs) : null;
        };
        const p95s = attempts.map((a) => a.latency.p95).filter(finite);
        const measured = {
            p50: pick((a) => a.latency.p50),
            p95: pick((a) => a.latency.p95),
            p99: pick((a) => a.latency.p99),
            errorRate: pick((a) => a.errorRate),
            p95Min: p95s.length ? Math.min(...p95s) : null,
            p95Max: p95s.length ? Math.max(...p95s) : null,
        };
        const model = predict(capacityRps, serviceMs, rps);
        const diff = measured.p95 === null ? null : model.p95 - measured.p95;
        const spread = measured.p95Min !== null && measured.p95Max !== null && attempts.length > 1 ? measured.p95Max - measured.p95Min : null;
        return {
            level,
            rps,
            repeats: attempts.length,
            measured,
            model,
            p95DifferenceMs: diff,
            p95DifferencePercent: diff === null || !measured.p95 ? null : (diff / measured.p95) * 100,
            direction: diff === null ? null : diff > 0 ? "model higher" : diff < 0 ? "model lower" : "equal",
            meaningful: diff === null || spread === null ? null : Math.abs(diff) > spread,
            compared: level >= exports.RULES.firstComparedLevel && attempts.length > 0,
            censored: measured.errorRate !== null && measured.errorRate > 0.001,
        };
    });
    const thresholdMs = exports.RULES.breakingPointFactor * serviceMs;
    const measuredPoints = rows.filter((r) => r.measured.p95 !== null).map((r) => ({ rps: r.rps, value: r.measured.p95 }));
    const nominal = m.config.nominalCapacityRps;
    const modelPoints = [];
    for (let share = 0.05; share <= 1.3 + 1e-9; share += 0.005)
        modelPoints.push({ rps: nominal * share, value: predict(capacityRps, serviceMs, nominal * share).p95 });
    const measuredRps = crossing(measuredPoints, thresholdMs);
    const modelRps = crossing(modelPoints, thresholdMs);
    const compared = rows.filter((r) => r.compared && r.p95DifferenceMs !== null);
    return {
        variant,
        workers: m.config.workers,
        workMs: m.config.workMs,
        stepsTotal: total,
        stepsIncluded: kept.size,
        exclusions,
        fit: { serviceMs, capacityRps, repeatsForServiceTime: serviceTimes.length, repeatsForCapacity: capacities.length },
        rows,
        breakingPoint: { thresholdMs, measuredRps, modelRps, relativeDifference: measuredRps && modelRps ? Math.abs(modelRps - measuredRps) / measuredRps : null },
        summary: {
            comparedLevels: compared.length,
            modelHigher: compared.filter((r) => r.direction === "model higher").length,
            modelLower: compared.filter((r) => r.direction === "model lower").length,
            notMeaningful: compared.filter((r) => r.meaningful === false).length,
            unknownSpread: compared.filter((r) => r.meaningful === null).length,
            largestAbsoluteP95Ms: Math.max(...compared.map((r) => Math.abs(r.p95DifferenceMs))),
            largestRelativeP95: Math.max(...compared.map((r) => Math.abs(r.p95DifferencePercent))),
        },
    };
}
const rowAt = (c, level) => c.rows.find((r) => r.level === level);
const ms = (x) => (x === null || x === undefined ? "n/a" : x.toFixed(1));
function expectations(oneWorker, fourWorkers) {
    const out = [];
    const light = [0.1, 0.2].map((l) => rowAt(oneWorker, l)).filter((r) => !!r && r.measured.p95 !== null);
    out.push({
        id: 1,
        text: "With one worker, the model's p95 at light load (10% and 20% busy) is above the measured p95.",
        held: light.length ? light.every((r) => r.model.p95 > r.measured.p95) : null,
        evidence: light.map((r) => `${Math.round(r.level * 100)}%: model ${ms(r.model.p95)} ms, measured ${ms(r.measured.p95)} ms`).join("; "),
    });
    const mid = [0.5, 0.6, 0.7, 0.8].map((l) => rowAt(oneWorker, l)).filter((r) => !!r && r.measured.p50 !== null);
    const s = oneWorker.fit.serviceMs;
    out.push({
        id: 2,
        text: "With one worker at 50 to 80% busy, the model's waiting time (its p50 minus the service time) is above the measured waiting time.",
        held: mid.length ? mid.every((r) => r.model.p50 - s > r.measured.p50 - s) : null,
        evidence: mid.map((r) => `${Math.round(r.level * 100)}%: model wait ${ms(r.model.p50 - s)} ms, measured wait ${ms(r.measured.p50 - s)} ms`).join("; "),
    });
    const levels = [0.9, 0.95, 1.05, 1.2];
    const rows3 = levels.map((l) => rowAt(oneWorker, l));
    const ratios = [];
    for (let i = 1; i < rows3.length; i++) {
        const a = rows3[i - 1];
        const b = rows3[i];
        if (a && b && a.measured.p95 && b.measured.p95)
            ratios.push({ from: a.level, to: b.level, measured: b.measured.p95 / a.measured.p95, model: b.model.p95 / a.model.p95 });
    }
    out.push({
        id: 3,
        text: "Above 90% busy, the measured p95 rises at least as fast as the model's.",
        held: ratios.length === 3 ? ratios.every((r) => r.measured >= r.model) : null,
        evidence: ratios.map((r) => `${Math.round(r.from * 100)}% to ${Math.round(r.to * 100)}%: measured x${r.measured.toFixed(2)}, model x${r.model.toFixed(2)}`).join("; ") +
            (ratios.some((r) => rowAt(oneWorker, r.to)?.censored) ? " (above the limit the measured latencies cover only requests answered within the 3 s timeout)" : ""),
    });
    const b = fourWorkers.breakingPoint;
    out.push({
        id: 4,
        text: "With four workers, the load at which the p95 first exceeds three times the service time is within 15% of the model's.",
        held: b.relativeDifference === null ? null : b.relativeDifference <= exports.RULES.breakingPointTolerance,
        evidence: `measured ${b.measuredRps === null ? "never" : b.measuredRps.toFixed(1) + " rps"}, model ${b.modelRps === null ? "never" : b.modelRps.toFixed(1) + " rps"}${b.relativeDifference === null ? "" : `, difference ${(b.relativeDifference * 100).toFixed(1)}%`}`,
    });
    return out;
}
exports.VARIANTS = ["committed", "noExclusions", "corrected"];
function buildAnalysis(one, four) {
    const oneWorker = {};
    const fourWorkers = {};
    const verdicts = {};
    for (const v of exports.VARIANTS) {
        oneWorker[v] = analyzeConfig(one, v);
        fourWorkers[v] = analyzeConfig(four, v);
        verdicts[v] = expectations(oneWorker[v], fourWorkers[v]);
    }
    return { rules: exports.RULES, generatedFrom: ["calibration/data/w1.json", "calibration/data/w4.json"], oneWorker, fourWorkers, expectations: verdicts };
}
function buildWebData(a, one, four) {
    const configs = [a.oneWorker, a.fourWorkers].map((byVariant, i) => {
        const c = byVariant.corrected;
        return {
            workers: c.workers,
            workMs: c.workMs,
            fit: { serviceMs: c.fit.serviceMs, capacityRps: c.fit.capacityRps },
            rows: c.rows.map((r) => ({
                level: r.level,
                rps: r.rps,
                compared: r.compared,
                censored: r.censored,
                meaningful: r.meaningful,
                direction: r.direction,
                measuredP50: r.measured.p50,
                measuredP95: r.measured.p95,
                measuredP95Min: r.measured.p95Min,
                measuredP95Max: r.measured.p95Max,
                measuredErrorRate: r.measured.errorRate,
                modelP50: r.model.p50,
                modelP95: r.model.p95,
                modelErrorRate: r.model.errorRate,
                differencePercent: r.p95DifferencePercent,
            })),
            breakingPoint: c.breakingPoint,
            repeats: [one, four][i].repeats.length,
        };
    });
    const machines = [one.machine, four.machine].filter((m) => !!m);
    const ticks = machines.map((m) => m.timerTickMs).filter(finite);
    const committedFour = a.fourWorkers.committed;
    const experiment = one.config;
    return {
        generatedFrom: a.generatedFrom,
        machine: {
            cpu: machines[0]?.cpuName ?? null,
            logicalProcessors: machines[0]?.logicalProcessors ?? null,
            totalMb: machines[0]?.totalMb ?? null,
            powerScheme: machines[0]?.powerScheme ?? null,
            onAcPower: machines[0]?.onAcPower ?? null,
            node: machines[0]?.node ?? null,
            osVersion: machines[0]?.osVersion ?? null,
            timerTickMs: ticks.length ? [Math.min(...ticks), Math.max(...ticks)] : null,
        },
        experiment: { workMs: experiment.workMs, levels: experiment.levels, repeats: experiment.repeats ?? null, stepSeconds: experiment.stepMs ? experiment.stepMs / 1000 : null, warmupSeconds: experiment.warmupMs ? experiment.warmupMs / 1000 : null, arrival: experiment.arrival ?? null, timeoutSeconds: 3, workerCounts: [one.config.workers, four.config.workers] },
        configs,
        expectations: a.expectations.corrected.map((e, i) => ({
            id: e.id,
            text: e.text,
            held: e.held,
            evidence: e.evidence,
            byVariant: { committed: a.expectations.committed[i].held, noExclusions: a.expectations.noExclusions[i].held, corrected: e.held },
        })),
        correction: {
            stepsTotal: a.oneWorker.committed.stepsTotal + a.fourWorkers.committed.stepsTotal,
            stepsExcludedByCommittedRule: a.oneWorker.committed.exclusions.length + a.fourWorkers.committed.exclusions.length,
            committedFourWorkerCapacityRps: committedFour.fit.capacityRps,
            committedFourWorkerServers: Math.max(1, Math.round((committedFour.fit.capacityRps * committedFour.fit.serviceMs) / 1000)),
        },
    };
}
const root = (0, node_path_1.resolve)(__dirname, "../../../..");
const dataPath = (name) => (0, node_path_1.resolve)(root, "calibration/data", name);
exports.dataPath = dataPath;
const analysisText = (a) => JSON.stringify(a, null, 2) + "\n";
exports.analysisText = analysisText;
const loadMeasurements = (name) => JSON.parse((0, node_fs_1.readFileSync)((0, exports.dataPath)(name), "utf8"));
exports.loadMeasurements = loadMeasurements;
const currentAnalysis = () => buildAnalysis((0, exports.loadMeasurements)("w1.json"), (0, exports.loadMeasurements)("w4.json"));
exports.currentAnalysis = currentAnalysis;
exports.webDataPath = (0, node_path_1.resolve)(root, "web/src/lib/calibration-data.json");
const currentWebData = () => buildWebData((0, exports.currentAnalysis)(), (0, exports.loadMeasurements)("w1.json"), (0, exports.loadMeasurements)("w4.json"));
exports.currentWebData = currentWebData;
if (require.main === module) {
    const fresh = (0, exports.currentAnalysis)();
    const web = buildWebData(fresh, (0, exports.loadMeasurements)("w1.json"), (0, exports.loadMeasurements)("w4.json"));
    const file = (0, exports.dataPath)("analysis.json");
    if (process.argv.includes("--check")) {
        const stored = JSON.parse((0, node_fs_1.readFileSync)(file, "utf8"));
        if (!(0, learn_fixtures_1.fixturesMatch)(stored, JSON.parse((0, exports.analysisText)(fresh))))
            throw new Error("calibration analysis is stale: run `pnpm calibration:analyze`");
        const storedWeb = JSON.parse((0, node_fs_1.readFileSync)(exports.webDataPath, "utf8"));
        if (!(0, learn_fixtures_1.fixturesMatch)(storedWeb, JSON.parse(JSON.stringify(web))))
            throw new Error("web/src/lib/calibration-data.json is stale: run `pnpm calibration:analyze`");
        console.log("calibration analysis and page data are current");
    }
    else {
        (0, node_fs_1.writeFileSync)(file, (0, exports.analysisText)(fresh));
        (0, node_fs_1.writeFileSync)(exports.webDataPath, JSON.stringify(web, null, 2) + "\n");
        console.log(`wrote ${file} and ${exports.webDataPath}`);
    }
}
