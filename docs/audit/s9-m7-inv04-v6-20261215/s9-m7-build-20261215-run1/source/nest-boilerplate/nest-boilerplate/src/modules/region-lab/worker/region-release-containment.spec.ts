import { EventEmitter } from "node:events";
import {
  inspectReleaseContainment,
  captureReleaseBaseline,
  releaseMembers,
  killReleaseMembers,
  verifyReleaseEmpty,
} from "./region-release-containment";
import { RegionExecutor } from "./region-executor";
const env = {
  REGION_LAB_REQUIRE_OS_CONTAINMENT: "true",
  REGION_LAB_WORKER_ISOLATED: "true",
};
function fixture(overrides: Record<string, string | null> = {}) {
  let members = "1 77";
  const reads: Record<string, string | null> = {
    "/sys/fs/cgroup/memory.max": "268435456",
    "/sys/fs/cgroup/memory.swap.max": "0",
    "/sys/fs/cgroup/pids.max": "32",
    "/proc/self/cgroup": "0::/",
    "/sys/fs/cgroup/cgroup.stat": "nr_descendants 0\nnr_dying_descendants 0",
    ...overrides,
  };
  const killed: number[] = [];
  return {
    deps: {
      platform: "linux",
      env,
      selfPid: 77,
      readText: (p: string) =>
        p === "/sys/fs/cgroup/cgroup.procs" ? members : (reads[p] ?? null),
      kill: (pid: number) => {
        killed.push(pid);
        members = members
          .split(" ")
          .filter((p) => Number(p) !== pid)
          .join(" ");
        return true;
      },
    },
    killed,
    setMembers: (value: string) => {
      members = value;
    },
  };
}
describe("OFF-03 strict release containment", () => {
  it("accepts a dedicated private v2 container with explicit memory/swap/tasks limits", () =>
    expect(inspectReleaseContainment(fixture().deps).enforced).toBe(true));
  for (const [p, v] of [
    ["/sys/fs/cgroup/memory.swap.max", null],
    ["/sys/fs/cgroup/memory.swap.max", "max"],
    ["/sys/fs/cgroup/memory.max", "805306368"],
    ["/sys/fs/cgroup/pids.max", "33"],
    ["/proc/self/cgroup", "0::/host/other"],
  ] as const)
    it("fails closed for " + p + "=" + v, () =>
      expect(inspectReleaseContainment(fixture({ [p]: v }).deps).enforced).toBe(
        false,
      ),
    );
  it("refuses an API/shared container without the isolated-worker marker", () =>
    expect(
      inspectReleaseContainment({
        ...fixture().deps,
        env: { REGION_LAB_REQUIRE_OS_CONTAINMENT: "true" },
      }).enforced,
    ).toBe(false));
  it("rejects unknown, zero and malformed PID observations", () => {
    const f = fixture();
    for (const text of ["0", "1 77 bad", "-3"]) {
      f.setMembers(text);
      expect(releaseMembers(f.deps)).toBeNull();
    }
  });
  it("refuses to adopt old survivor processes as a clean baseline", () => {
    const f = fixture();
    f.setMembers("1 77 99");
    expect(() => captureReleaseBaseline(f.deps)).toThrow("DIRTY_OR_UNKNOWN");
  });
  it("kills and verifies descendants even after they escape the root process group", async () => {
    const f = fixture(),
      baseline = captureReleaseBaseline(f.deps);
    f.setMembers("1 77 99 101");
    expect(killReleaseMembers(baseline, f.deps)).toBe(true);
    expect(f.killed).toEqual([99, 101]);
    expect(await verifyReleaseEmpty(baseline, f.deps)).toBe(true);
    expect(f.killed).not.toContain(77);
    expect(f.killed).not.toContain(1);
  });
  it("quarantines unreadable membership and refuses a second job", async () => {
    const f = fixture(),
      child: any = new EventEmitter();
    child.pid = 99;
    child.kill = () => true;
    child.send = () => true;
    let reads = 0,
      spawned = 0;
    const executor = new RegionExecutor(
      () => {
        spawned++;
        setTimeout(() => child.emit("close", 1, null), 1);
        return child;
      },
      500,
      {
        ...f.deps,
        readText: (p) =>
          p === "/sys/fs/cgroup/cgroup.procs"
            ? reads++ === 0
              ? "1 77"
              : null
            : f.deps.readText(p),
      },
    );
    await expect(
      executor.run("x", "t", {} as any, new AbortController().signal),
    ).rejects.toMatchObject({ code: "WORKER_INTERRUPTED" });
    expect(executor.isQuarantined()).toBe(true);
    await expect(
      executor.run("y", "t", {} as any, new AbortController().signal),
    ).rejects.toMatchObject({ code: "CONTAINMENT_UNAVAILABLE" });
    expect(spawned).toBe(1);
  });
  it("refuses to spawn under unknown swap evidence", async () => {
    const f = fixture({ "/sys/fs/cgroup/memory.swap.max": null }),
      spawn = jest.fn();
    await expect(
      new RegionExecutor(spawn, 100, f.deps).run(
        "x",
        "t",
        {} as any,
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: "CONTAINMENT_UNAVAILABLE" });
    expect(spawn).not.toHaveBeenCalled();
  });
});
