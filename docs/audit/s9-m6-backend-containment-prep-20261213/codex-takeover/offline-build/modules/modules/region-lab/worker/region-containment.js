"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OS_CONTAINMENT_LIMITS = void 0;
exports.parseCgroupLimit = parseCgroupLimit;
exports.inspectLinuxOsContainment = inspectLinuxOsContainment;
exports.readCgroupOomKills = readCgroupOomKills;
exports.attachPerJobCgroupV2 = attachPerJobCgroupV2;
exports.killChildProcessGroup = killChildProcessGroup;
exports.verifyZeroSurvivors = verifyZeroSurvivors;
const node_fs_1 = require("node:fs");
const node_crypto_1 = require("node:crypto");
const node_path_1 = require("node:path");
const region_policy_1 = require("../region-policy");
exports.OS_CONTAINMENT_LIMITS = Object.freeze({
    memoryMaxBytes: region_policy_1.REGION_POLICY.rssBytes,
    pidsMax: 32,
    wallMs: region_policy_1.REGION_POLICY.wallMs,
    survivorPollIntervalMs: 25,
    survivorPollTimeoutMs: 2000,
});
const defaultReadText = (filePath) => {
    try {
        return (0, node_fs_1.readFileSync)(filePath, "utf8");
    }
    catch {
        return null;
    }
};
const defaultIsWritableDir = (dirPath) => {
    try {
        (0, node_fs_1.accessSync)(dirPath, node_fs_1.constants.W_OK | node_fs_1.constants.X_OK);
        return true;
    }
    catch {
        return false;
    }
};
function parseCgroupLimit(raw) {
    if (!raw)
        return null;
    const trimmed = raw.trim();
    if (!trimmed || trimmed === "max")
        return null;
    if (!/^\d+$/.test(trimmed))
        return null;
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed >= 1e15) {
        return null;
    }
    return parsed;
}
function inspectLinuxOsContainment(deps = {}) {
    const platform = deps.platform ?? process.platform;
    const env = deps.env ?? process.env;
    const readText = deps.readText ?? defaultReadText;
    const isWritableDir = deps.isWritableDir ?? defaultIsWritableDir;
    const required = env.REGION_LAB_REQUIRE_OS_CONTAINMENT === "true";
    if (platform !== "linux") {
        return {
            enforced: false,
            required,
            mode: "cooperative-local-only",
            platform,
            memoryMaxBytes: null,
            swapMaxBytes: null,
            pidsMax: null,
            cgroupRoot: null,
            reason: "NON_LINUX_HOST",
        };
    }
    const delegatedRoot = env.SF_REGION_CGROUP_ROOT?.trim() || null;
    if (delegatedRoot && isWritableDir(delegatedRoot)) {
        const controllers = readText((0, node_path_1.join)(delegatedRoot, "cgroup.controllers")) ?? "";
        if (controllers.includes("memory") && controllers.includes("pids")) {
            return {
                enforced: true,
                required,
                mode: "cgroup-v2-per-job",
                platform,
                memoryMaxBytes: exports.OS_CONTAINMENT_LIMITS.memoryMaxBytes,
                swapMaxBytes: 0,
                pidsMax: exports.OS_CONTAINMENT_LIMITS.pidsMax,
                cgroupRoot: delegatedRoot,
                reason: null,
            };
        }
    }
    const memRaw = readText("/sys/fs/cgroup/memory.max") ??
        readText("/sys/fs/cgroup/memory/memory.limit_in_bytes");
    const swapRaw = readText("/sys/fs/cgroup/memory.swap.max");
    const pidsRaw = readText("/sys/fs/cgroup/pids.max") ??
        readText("/sys/fs/cgroup/pids/pids.max");
    const memoryMaxBytes = parseCgroupLimit(memRaw);
    const swapMaxBytes = parseCgroupLimit(swapRaw);
    const pidsMax = parseCgroupLimit(pidsRaw);
    if (memoryMaxBytes === null ||
        memoryMaxBytes <= 0 ||
        memoryMaxBytes > exports.OS_CONTAINMENT_LIMITS.memoryMaxBytes) {
        return {
            enforced: false,
            required,
            mode: "unconstrained-linux",
            platform,
            memoryMaxBytes,
            swapMaxBytes,
            pidsMax,
            cgroupRoot: null,
            reason: "CGROUP_MEMORY_LIMIT_MISSING_OR_EXCEEDS_256MIB",
        };
    }
    if (swapMaxBytes !== null && swapMaxBytes > 0) {
        return {
            enforced: false,
            required,
            mode: "unconstrained-linux",
            platform,
            memoryMaxBytes,
            swapMaxBytes,
            pidsMax,
            cgroupRoot: null,
            reason: "CGROUP_SWAP_NOT_DISABLED",
        };
    }
    if (pidsMax === null ||
        pidsMax <= 0 ||
        pidsMax > exports.OS_CONTAINMENT_LIMITS.pidsMax) {
        return {
            enforced: false,
            required,
            mode: "unconstrained-linux",
            platform,
            memoryMaxBytes,
            swapMaxBytes,
            pidsMax,
            cgroupRoot: null,
            reason: "CGROUP_PIDS_LIMIT_MISSING_OR_EXCEEDS_32",
        };
    }
    return {
        enforced: true,
        required,
        mode: "cgroup-container-enforced",
        platform,
        memoryMaxBytes,
        swapMaxBytes,
        pidsMax,
        cgroupRoot: "/sys/fs/cgroup",
        reason: null,
    };
}
function readCgroupOomKills(deps = {}) {
    const platform = deps.platform ?? process.platform;
    if (platform !== "linux")
        return null;
    const readText = deps.readText ?? defaultReadText;
    const eventsV2 = readText("/sys/fs/cgroup/memory.events");
    if (eventsV2) {
        const match = eventsV2.match(/^oom_kill\s+(\d+)$/m);
        if (match)
            return Number(match[1]);
    }
    const oomV1 = readText("/sys/fs/cgroup/memory/memory.oom_control");
    if (oomV1) {
        const match = oomV1.match(/^oom_kill\s+(\d+)$/m);
        if (match)
            return Number(match[1]);
    }
    return null;
}
function attachPerJobCgroupV2(jobId, pid, cgroupRoot, deps = {}) {
    const mkdir = deps.mkdir ?? ((p) => (0, node_fs_1.mkdirSync)(p, { recursive: false }));
    const writeText = deps.writeText ?? ((p, c) => (0, node_fs_1.writeFileSync)(p, c, "utf8"));
    const readText = deps.readText ?? defaultReadText;
    const rmdir = deps.rmdir ?? ((p) => (0, node_fs_1.rmdirSync)(p));
    const kill = deps.kill ?? ((target, sig) => process.kill(target, sig));
    const safeId = jobId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "job";
    const nonce = (0, node_crypto_1.randomBytes)(4).toString("hex");
    const dir = (0, node_path_1.join)(cgroupRoot, `sf-region-${safeId}-${nonce}`);
    mkdir(dir);
    try {
        writeText((0, node_path_1.join)(dir, "memory.max"), `${exports.OS_CONTAINMENT_LIMITS.memoryMaxBytes}\n`);
        try {
            writeText((0, node_path_1.join)(dir, "memory.swap.max"), "0\n");
        }
        catch {
        }
        writeText((0, node_path_1.join)(dir, "pids.max"), `${exports.OS_CONTAINMENT_LIMITS.pidsMax}\n`);
        writeText((0, node_path_1.join)(dir, "cgroup.procs"), `${pid}\n`);
    }
    catch (error) {
        try {
            rmdir(dir);
        }
        catch {
        }
        throw error;
    }
    let cleaned = false;
    return {
        path: dir,
        cleanup: () => {
            if (cleaned)
                return;
            cleaned = true;
            try {
                writeText((0, node_path_1.join)(dir, "cgroup.kill"), "1\n");
            }
            catch {
                const procs = readText((0, node_path_1.join)(dir, "cgroup.procs")) ?? "";
                for (const line of procs.split(/\r?\n/)) {
                    const p = Number(line.trim());
                    if (Number.isInteger(p) && p > 0) {
                        try {
                            kill(p, "SIGKILL");
                        }
                        catch {
                        }
                    }
                }
            }
            try {
                rmdir(dir);
            }
            catch {
            }
        },
    };
}
function killChildProcessGroup(child, deps = {}) {
    const platform = deps.platform ?? process.platform;
    const kill = deps.kill ?? ((target, sig) => process.kill(target, sig));
    const pid = child.pid;
    if (platform !== "win32" && typeof pid === "number" && pid > 0) {
        try {
            kill(-pid, "SIGKILL");
        }
        catch {
        }
    }
    try {
        child.kill("SIGKILL");
    }
    catch {
    }
}
async function verifyZeroSurvivors(pid, deps = {}) {
    if (typeof pid !== "number" || pid <= 0) {
        return { verified: true, survivorsRemaining: false, attempts: 0 };
    }
    const platform = deps.platform ?? process.platform;
    const kill = deps.kill ?? ((target, sig) => process.kill(target, sig));
    const pollIntervalMs = deps.pollIntervalMs ?? exports.OS_CONTAINMENT_LIMITS.survivorPollIntervalMs;
    const timeoutMs = deps.timeoutMs ?? exports.OS_CONTAINMENT_LIMITS.survivorPollTimeoutMs;
    const target = platform !== "win32" ? -pid : pid;
    const deadline = Date.now() + timeoutMs;
    let attempts = 0;
    while (true) {
        attempts += 1;
        let alive = false;
        try {
            kill(target, 0);
            alive = true;
        }
        catch (error) {
            if (error?.code === "ESRCH") {
                return { verified: true, survivorsRemaining: false, attempts };
            }
            return { verified: false, survivorsRemaining: true, attempts };
        }
        if (!alive) {
            return { verified: true, survivorsRemaining: false, attempts };
        }
        try {
            kill(target, "SIGKILL");
        }
        catch {
        }
        if (Date.now() >= deadline) {
            return { verified: false, survivorsRemaining: true, attempts };
        }
        await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }
}
