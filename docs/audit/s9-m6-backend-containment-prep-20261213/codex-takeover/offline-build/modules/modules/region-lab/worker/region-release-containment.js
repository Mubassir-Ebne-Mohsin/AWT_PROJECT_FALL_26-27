"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.inspectReleaseContainment = inspectReleaseContainment;
exports.releaseMembers = releaseMembers;
exports.captureReleaseBaseline = captureReleaseBaseline;
exports.killReleaseMembers = killReleaseMembers;
exports.verifyReleaseEmpty = verifyReleaseEmpty;
const node_fs_1 = require("node:fs");
const region_containment_1 = require("./region-containment");
const read = (deps, p) => {
    try {
        return deps.readText ? deps.readText(p) : (0, node_fs_1.readFileSync)(p, "utf8");
    }
    catch {
        return null;
    }
};
function inspectReleaseContainment(deps = {}) {
    const status = (0, region_containment_1.inspectLinuxOsContainment)(deps), env = deps.env ?? process.env;
    if (!status.required)
        return status;
    const tree = read(deps, "/sys/fs/cgroup/cgroup.stat") ?? "";
    const noChildren = /^nr_descendants 0$/m.test(tree) && /^nr_dying_descendants 0$/m.test(tree);
    const valid = noChildren &&
        status.enforced &&
        status.mode === "cgroup-container-enforced" &&
        status.swapMaxBytes === 0 &&
        env.REGION_LAB_WORKER_ISOLATED === "true" &&
        read(deps, "/proc/self/cgroup")?.trim() === "0::/";
    return valid
        ? status
        : {
            ...status,
            enforced: false,
            reason: "PRIVATE_WORKER_CGROUP_V2_REQUIRED",
        };
}
function releaseMembers(deps = {}) {
    const text = read(deps, "/sys/fs/cgroup/cgroup.procs");
    if (text === null || text.length > 16384)
        return null;
    const lines = text.trim() ? text.trim().split(/\s+/) : [];
    if (lines.some((s) => !/^[1-9]\d*$/.test(s) || !Number.isSafeInteger(Number(s))))
        return null;
    return [...new Set(lines.map(Number))];
}
function captureReleaseBaseline(deps = {}) {
    const self = deps.selfPid ?? process.pid, members = releaseMembers(deps);
    if (!members ||
        !members.includes(self) ||
        members.some((pid) => pid !== 1 && pid !== self))
        throw Error("DIRTY_OR_UNKNOWN_WORKER_CGROUP");
    return members;
}
function killReleaseMembers(baseline, deps = {}) {
    const members = releaseMembers(deps);
    if (!members)
        return false;
    let signalled = true;
    const kill = deps.kill ??
        ((pid, signal) => process.kill(pid, signal));
    for (const pid of members)
        if (!baseline.includes(pid))
            try {
                kill(pid, "SIGKILL");
            }
            catch (e) {
                if (e?.code !== "ESRCH")
                    signalled = false;
            }
    return signalled;
}
async function verifyReleaseEmpty(baseline, deps = {}, deadline = Date.now() + region_containment_1.OS_CONTAINMENT_LIMITS.survivorPollTimeoutMs) {
    do {
        const members = releaseMembers(deps);
        if (!members)
            return false;
        if (members.every((pid) => baseline.includes(pid)))
            return true;
        killReleaseMembers(baseline, deps);
        if (Date.now() >= deadline)
            return false;
        await new Promise((r) => setTimeout(r, Math.min(25, Math.max(1, deadline - Date.now()))));
    } while (true);
}
