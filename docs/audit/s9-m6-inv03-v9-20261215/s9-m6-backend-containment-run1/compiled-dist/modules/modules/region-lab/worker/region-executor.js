"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RegionExecutor = exports.RegionExecutionError = void 0;
exports.regionChildLaunch = regionChildLaunch;
exports.spawnRegionChild = spawnRegionChild;
const node_perf_hooks_1 = require("node:perf_hooks");
const node_child_process_1 = require("node:child_process");
const node_path_1 = require("node:path");
const node_os_1 = require("node:os");
const region_policy_1 = require("../region-policy");
const region_result_1 = require("./region-result");
const region_containment_1 = require("./region-containment");
const region_release_containment_1 = require("./region-release-containment");
class RegionExecutionError extends Error {
    code;
    constructor(code) {
        super("Isolated Region Lab execution did not complete");
        this.code = code;
    }
}
exports.RegionExecutionError = RegionExecutionError;
function regionChildLaunch() {
    const source = __filename.endsWith(".ts"), entry = (0, node_path_1.resolve)(__dirname, "region-compute.worker." + (source ? "ts" : "js"));
    return {
        entry,
        options: {
            cwd: (0, node_path_1.resolve)(__dirname, "../../../.."),
            execArgv: [
                "--max-old-space-size=160",
                "--max-semi-space-size=16",
                ...(source
                    ? [
                        "-r",
                        (0, node_path_1.resolve)(__dirname, "../../simulation/worker/register-source.cjs"),
                    ]
                    : []),
            ],
            env: {
                NODE_ENV: process.env.NODE_ENV === "test" ? "test" : "production",
                TEMP: (0, node_os_1.tmpdir)(),
                TMP: (0, node_os_1.tmpdir)(),
                ...(source
                    ? { TS_NODE_PROJECT: (0, node_path_1.resolve)(__dirname, "../../../../tsconfig.json") }
                    : {}),
            },
            stdio: ["ignore", "ignore", "ignore", "ipc"],
            detached: process.platform !== "win32",
            windowsHide: true,
        },
    };
}
function spawnRegionChild() {
    const { entry, options } = regionChildLaunch();
    return (0, node_child_process_1.fork)(entry, [], options);
}
class RegionExecutor {
    spawn;
    wallMs;
    containmentDeps;
    quarantined = false;
    isQuarantined() {
        return this.quarantined;
    }
    constructor(spawn = spawnRegionChild, wallMs = region_policy_1.REGION_POLICY.wallMs, containmentDeps = {}) {
        this.spawn = spawn;
        this.wallMs = wallMs;
        this.containmentDeps = containmentDeps;
    }
    run(id, token, snapshot, signal) {
        return new Promise((yes, no) => {
            if (signal.aborted) {
                no(new RegionExecutionError("CANCELLED"));
                return;
            }
            const containment = (0, region_release_containment_1.inspectReleaseContainment)(this.containmentDeps), strict = containment.required;
            if (this.quarantined || (strict && !containment.enforced)) {
                no(new RegionExecutionError("CONTAINMENT_UNAVAILABLE"));
                return;
            }
            let baseline = [];
            try {
                if (strict)
                    baseline = (0, region_release_containment_1.captureReleaseBaseline)(this.containmentDeps);
            }
            catch {
                no(new RegionExecutionError("CONTAINMENT_UNAVAILABLE"));
                return;
            }
            const oomBefore = (0, region_containment_1.readCgroupOomKills)(this.containmentDeps), began = node_perf_hooks_1.performance.now(), wall = Math.min(this.wallMs, region_policy_1.REGION_POLICY.wallMs), deadline = Date.now() + wall;
            const snapshotHash = (0, region_policy_1.hash)(snapshot);
            let child;
            try {
                child = this.spawn();
            }
            catch {
                if (strict) {
                    this.quarantined = true;
                    (0, region_release_containment_1.killReleaseMembers)(baseline, this.containmentDeps);
                    this.containmentDeps.onQuarantine?.();
                }
                no(new RegionExecutionError("WORKER_INTERRUPTED"));
                return;
            }
            let result, failure, finished = false;
            const quarantine = () => {
                this.quarantined = true;
                try {
                    this.containmentDeps.onQuarantine?.();
                }
                catch {
                }
            };
            const stop = (code) => {
                failure ??= new RegionExecutionError(code);
                (0, region_containment_1.killChildProcessGroup)(child, this.containmentDeps);
                if (strict)
                    (0, region_release_containment_1.killReleaseMembers)(baseline, this.containmentDeps);
            };
            const aborted = () => stop("CANCELLED");
            signal.addEventListener("abort", aborted, { once: true });
            const reserve = strict ? Math.min(2000, Math.floor(wall / 4)) : 0;
            const timer = setTimeout(() => stop("DEADLINE_EXCEEDED"), Math.max(1, wall - reserve - (node_perf_hooks_1.performance.now() - began)));
            const hardTimer = strict
                ? setTimeout(() => {
                    if (!finished) {
                        stop("DEADLINE_EXCEEDED");
                        quarantine();
                    }
                }, Math.max(1, wall - (node_perf_hooks_1.performance.now() - began)))
                : undefined;
            child.on("message", (message) => {
                if (finished)
                    return;
                if (!message || message.id !== id || message.token !== token) {
                    stop("COMPUTE_FAILED");
                    return;
                }
                if (message.type === "heartbeat") {
                    if (!Number.isFinite(message.rssBytes) ||
                        message.rssBytes > region_policy_1.REGION_POLICY.rssBytes)
                        stop("BUDGET_EXCEEDED");
                    return;
                }
                if (message.type === "failure") {
                    const allowed = [
                        "BUDGET_EXCEEDED",
                        "DEADLINE_EXCEEDED",
                        "WORKER_INTERRUPTED",
                    ];
                    stop(allowed.includes(message.code) ? message.code : "COMPUTE_FAILED");
                    return;
                }
                if (message.type !== "result" ||
                    result !== undefined ||
                    message.snapshotHash !== snapshotHash) {
                    stop("COMPUTE_FAILED");
                    return;
                }
                try {
                    result = (0, region_result_1.validateRegionResult)(snapshot, message.result);
                }
                catch {
                    stop("COMPUTE_FAILED");
                }
            });
            child.once("error", () => {
                failure ??= new RegionExecutionError("WORKER_INTERRUPTED");
            });
            child.once("close", (code, exitSignal) => {
                finished = true;
                clearTimeout(timer);
                if (hardTimer)
                    clearTimeout(hardTimer);
                signal.removeEventListener("abort", aborted);
                void (async () => {
                    try {
                        (0, region_containment_1.killChildProcessGroup)(child, this.containmentDeps);
                        if (strict)
                            (0, region_release_containment_1.killReleaseMembers)(baseline, this.containmentDeps);
                        const survivors = strict
                            ? {
                                verified: await (0, region_release_containment_1.verifyReleaseEmpty)(baseline, this.containmentDeps, deadline),
                                survivorsRemaining: false,
                            }
                            : await (0, region_containment_1.verifyZeroSurvivors)(child.pid, this.containmentDeps);
                        if (!survivors.verified || survivors.survivorsRemaining) {
                            quarantine();
                            no(new RegionExecutionError("WORKER_INTERRUPTED"));
                            return;
                        }
                        const oomAfter = (0, region_containment_1.readCgroupOomKills)(this.containmentDeps), oom = oomBefore !== null && oomAfter !== null && oomAfter > oomBefore;
                        if (failure)
                            no(failure);
                        else if (node_perf_hooks_1.performance.now() - began > wall)
                            no(new RegionExecutionError("DEADLINE_EXCEEDED"));
                        else if (code !== 0 || exitSignal || result === undefined)
                            no(new RegionExecutionError(oom || code === 134 || code === 137
                                ? "BUDGET_EXCEEDED"
                                : "WORKER_INTERRUPTED"));
                        else
                            yes(result);
                    }
                    catch {
                        quarantine();
                        no(new RegionExecutionError("WORKER_INTERRUPTED"));
                    }
                })();
            });
            if (signal.aborted)
                stop("CANCELLED");
            try {
                child.send({ id, token, snapshotHash, snapshot, deadline }, (error) => {
                    if (error)
                        stop("WORKER_INTERRUPTED");
                });
            }
            catch {
                stop("WORKER_INTERRUPTED");
            }
        });
    }
}
exports.RegionExecutor = RegionExecutor;
