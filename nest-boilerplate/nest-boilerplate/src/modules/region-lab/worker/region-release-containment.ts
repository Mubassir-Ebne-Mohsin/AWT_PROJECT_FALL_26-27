/** Release-target guard: one serial job in a dedicated private Linux container cgroup.
 * The 256 MiB/32-task ceiling includes the dispatcher and is stricter than a child-only cap.
 * No writable host cgroup mount, Docker socket, CAP_SYS_ADMIN or RLIMIT_AS is used.
 */
import { readFileSync } from "node:fs";
import {
  inspectLinuxOsContainment,
  OS_CONTAINMENT_LIMITS,
  type ContainmentDeps,
} from "./region-containment";
export type ReleaseDeps = ContainmentDeps & {
  selfPid?: number;
  onQuarantine?: () => void;
};
const read = (deps: ReleaseDeps, p: string): string | null => {
  try {
    return deps.readText ? deps.readText(p) : readFileSync(p, "utf8");
  } catch {
    return null;
  }
};
export function inspectReleaseContainment(deps: ReleaseDeps = {}) {
  const status = inspectLinuxOsContainment(deps),
    env = deps.env ?? process.env;
  if (!status.required) return status;
  const tree = read(deps, "/sys/fs/cgroup/cgroup.stat") ?? "";
  const noChildren =
    /^nr_descendants 0$/m.test(tree) && /^nr_dying_descendants 0$/m.test(tree);
  const valid =
    noChildren &&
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
export function releaseMembers(deps: ReleaseDeps = {}): number[] | null {
  const text = read(deps, "/sys/fs/cgroup/cgroup.procs");
  if (text === null || text.length > 16384) return null;
  const lines = text.trim() ? text.trim().split(/\s+/) : [];
  if (
    lines.some((s) => !/^[1-9]\d*$/.test(s) || !Number.isSafeInteger(Number(s)))
  )
    return null;
  return [...new Set(lines.map(Number))];
}
export function captureReleaseBaseline(deps: ReleaseDeps = {}): number[] {
  const self = deps.selfPid ?? process.pid,
    members = releaseMembers(deps);
  if (
    !members ||
    !members.includes(self) ||
    members.some((pid) => pid !== 1 && pid !== self)
  )
    throw Error("DIRTY_OR_UNKNOWN_WORKER_CGROUP");
  return members;
}
export function killReleaseMembers(
  baseline: number[],
  deps: ReleaseDeps = {},
): boolean {
  const members = releaseMembers(deps);
  if (!members) return false;
  let signalled = true;
  const kill =
    deps.kill ??
    ((pid: number, signal?: NodeJS.Signals | number) =>
      process.kill(pid, signal));
  for (const pid of members)
    if (!baseline.includes(pid))
      try {
        kill(pid, "SIGKILL");
      } catch (e: any) {
        if (e?.code !== "ESRCH") signalled = false;
      }
  return signalled;
}
export async function verifyReleaseEmpty(
  baseline: number[],
  deps: ReleaseDeps = {},
  deadline = Date.now() + OS_CONTAINMENT_LIMITS.survivorPollTimeoutMs,
) {
  do {
    const members = releaseMembers(deps);
    if (!members) return false;
    if (members.every((pid) => baseline.includes(pid))) return true;
    killReleaseMembers(baseline, deps);
    if (Date.now() >= deadline) return false;
    await new Promise((r) =>
      setTimeout(r, Math.min(25, Math.max(1, deadline - Date.now()))),
    );
  } while (true);
}
