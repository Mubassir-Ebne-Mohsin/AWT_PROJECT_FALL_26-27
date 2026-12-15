import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ChildProcess } from "node:child_process";
import {
  OS_CONTAINMENT_LIMITS,
  attachPerJobCgroupV2,
  inspectLinuxOsContainment,
  killChildProcessGroup,
  parseCgroupLimit,
  readCgroupOomKills,
  verifyZeroSurvivors,
} from "@/modules/region-lab/worker/region-containment";
import {
  RegionExecutionError,
  RegionExecutor,
} from "@/modules/region-lab/worker/region-executor";
import { RegionJobs } from "@/modules/region-lab/region-jobs.service";
import {
  frozenSnapshot,
  REGION_POLICY,
} from "@/modules/region-lab/region-policy";

function makeFakeChild(pid = 4242): ChildProcess & {
  kills: Array<string | number | undefined>;
} {
  const emitter = new EventEmitter() as any;
  emitter.pid = pid;
  emitter.kills = [];
  emitter.kill = (sig?: string | number) => {
    emitter.kills.push(sig);
    return true;
  };
  emitter.send = (_msg: unknown, cb?: (err: Error | null) => void) => {
    cb?.(null);
    return true;
  };
  return emitter;
}

function sampleV1Scenario() {
  const raw = JSON.parse(
    readFileSync(
      resolve(process.cwd(), "../../docs/region-lab/examples.json"),
      "utf8",
    ),
  ).baseline;
  raw.profiles.forEach((p: any) => (p.origin = "custom"));
  raw.workload.arrival = "constant_rate";
  raw.workload.baselineRps = 1;
  raw.workload.warmupSeconds = 0;
  raw.workload.durationSeconds = 10;
  raw.workload.schedule = [
    { atSeconds: 0, multiplier: 1 },
    { atSeconds: 10, multiplier: 1 },
  ];
  raw.runOptions = { mode: "baseline", seed: 42, repetitions: 1 };
  return raw;
}

describe("Stage 9 M6-G3 OS containment (A05 closure)", () => {
  it("parses Linux cgroup limits strictly and rejects max/sentinel/invalid values", () => {
    expect(parseCgroupLimit("268435456\n")).toBe(268435456);
    expect(parseCgroupLimit("32")).toBe(32);
    expect(parseCgroupLimit("0")).toBe(0);
    expect(parseCgroupLimit("max\n")).toBeNull();
    expect(parseCgroupLimit("")).toBeNull();
    expect(parseCgroupLimit("-1")).toBeNull();
    expect(parseCgroupLimit("9223372036854771712")).toBeNull();
    expect(parseCgroupLimit("not-a-number")).toBeNull();
  });

  it("enforces Linux cgroup v2/v1 container caps (<=256 MiB, swap=0, <=32 PIDs) and rejects unconstrained limits", () => {
    const okV2 = inspectLinuxOsContainment({
      platform: "linux",
      env: { REGION_LAB_REQUIRE_OS_CONTAINMENT: "true", REGION_LAB_WORKER_ISOLATED: "true" },
      readText: (p) => {
        if (p === "/sys/fs/cgroup/memory.max") return "268435456\n";
        if (p === "/sys/fs/cgroup/memory.swap.max") return "0\n";
        if (p === "/sys/fs/cgroup/pids.max") return "32\n";
        return null;
      },
    });
    expect(okV2.enforced).toBe(true);
    expect(okV2.mode).toBe("cgroup-container-enforced");
    expect(okV2.memoryMaxBytes).toBe(REGION_POLICY.rssBytes);
    expect(okV2.pidsMax).toBe(32);

    const okV1 = inspectLinuxOsContainment({
      platform: "linux",
      env: { REGION_LAB_REQUIRE_OS_CONTAINMENT: "true", REGION_LAB_WORKER_ISOLATED: "true" },
      readText: (p) => {
        if (p === "/sys/fs/cgroup/memory/memory.limit_in_bytes")
          return "268435456\n";
        if (p === "/sys/fs/cgroup/pids/pids.max") return "32\n";
        return null;
      },
    });
    expect(okV1.enforced).toBe(true);
    expect(okV1.mode).toBe("cgroup-container-enforced");

    // Memory above 256 MiB (e.g. whole-API 768 MiB cap) MUST fail containment
    const wholeApiMem = inspectLinuxOsContainment({
      platform: "linux",
      env: { REGION_LAB_REQUIRE_OS_CONTAINMENT: "true", REGION_LAB_WORKER_ISOLATED: "true" },
      readText: (p) => {
        if (p === "/sys/fs/cgroup/memory.max") return String(768 * 1024 * 1024);
        if (p === "/sys/fs/cgroup/memory.swap.max") return "0";
        if (p === "/sys/fs/cgroup/pids.max") return "32";
        return null;
      },
    });
    expect(wholeApiMem.enforced).toBe(false);
    expect(wholeApiMem.reason).toBe(
      "CGROUP_MEMORY_LIMIT_MISSING_OR_EXCEEDS_256MIB",
    );

    // Swap enabled MUST fail containment
    const swapAllowed = inspectLinuxOsContainment({
      platform: "linux",
      env: { REGION_LAB_REQUIRE_OS_CONTAINMENT: "true", REGION_LAB_WORKER_ISOLATED: "true" },
      readText: (p) => {
        if (p === "/sys/fs/cgroup/memory.max") return "268435456";
        if (p === "/sys/fs/cgroup/memory.swap.max") return "67108864";
        if (p === "/sys/fs/cgroup/pids.max") return "32";
        return null;
      },
    });
    expect(swapAllowed.enforced).toBe(false);
    expect(swapAllowed.reason).toBe("CGROUP_SWAP_NOT_DISABLED");

    // PIDs > 32 or max MUST fail containment
    const highPids = inspectLinuxOsContainment({
      platform: "linux",
      env: { REGION_LAB_REQUIRE_OS_CONTAINMENT: "true", REGION_LAB_WORKER_ISOLATED: "true" },
      readText: (p) => {
        if (p === "/sys/fs/cgroup/memory.max") return "268435456";
        if (p === "/sys/fs/cgroup/memory.swap.max") return "0";
        if (p === "/sys/fs/cgroup/pids.max") return "64";
        return null;
      },
    });
    expect(highPids.enforced).toBe(false);
    expect(highPids.reason).toBe("CGROUP_PIDS_LIMIT_MISSING_OR_EXCEEDS_32");

    // Non-Linux with required=true MUST fail enforcement
    const winReq = inspectLinuxOsContainment({
      platform: "win32",
      env: { REGION_LAB_REQUIRE_OS_CONTAINMENT: "true", REGION_LAB_WORKER_ISOLATED: "true" },
    });
    expect(winReq.enforced).toBe(false);
    expect(winReq.required).toBe(true);
    expect(winReq.reason).toBe("NON_LINUX_HOST");
  });

  it("supports delegated per-job cgroup v2 directory creation, limit writes, and cleanup", () => {
    const tmpRoot = mkdtempSync(join(tmpdir(), "sf-cg-test-"));
    try {
      const status = inspectLinuxOsContainment({
        platform: "linux",
        env: {
          REGION_LAB_REQUIRE_OS_CONTAINMENT: "true",
          SF_REGION_CGROUP_ROOT: tmpRoot,
        },
        isWritableDir: () => true,
        readText: (p) =>
          p.endsWith("cgroup.controllers") ? "cpu memory pids\n" : null,
      });
      expect(status.enforced).toBe(true);
      expect(status.mode).toBe("cgroup-v2-per-job");

      const writes: Record<string, string> = {};
      const handle = attachPerJobCgroupV2("job-abc-123", 9876, tmpRoot, {
        writeText: (p, c) => {
          writes[p] = c;
        },
      });
      expect(writes[join(handle.path, "memory.max")]).toBe(
        `${OS_CONTAINMENT_LIMITS.memoryMaxBytes}\n`,
      );
      expect(writes[join(handle.path, "memory.swap.max")]).toBe("0\n");
      expect(writes[join(handle.path, "pids.max")]).toBe("32\n");
      expect(writes[join(handle.path, "cgroup.procs")]).toBe("9876\n");

      handle.cleanup();
      expect(writes[join(handle.path, "cgroup.kill")]).toBe("1\n");
    } finally {
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("reads cgroup v2 and v1 kernel oom_kill counters accurately", () => {
    expect(
      readCgroupOomKills({
        platform: "linux",
        readText: (p) =>
          p === "/sys/fs/cgroup/memory.events"
            ? "low 0\nhigh 0\nmax 4\noom 2\noom_kill 3\n"
            : null,
      }),
    ).toBe(3);
    expect(
      readCgroupOomKills({
        platform: "linux",
        readText: (p) =>
          p === "/sys/fs/cgroup/memory/memory.oom_control"
            ? "oom_kill_disable 0\nunder_oom 0\noom_kill 5\n"
            : null,
      }),
    ).toBe(5);
    expect(readCgroupOomKills({ platform: "win32" })).toBeNull();
  });

  it("kills POSIX process group (-pid) and actively verifies zero survivors (ESRCH)", async () => {
    const killedTargets: Array<[number, string | number | undefined]> = [];
    const child = makeFakeChild(5150);
    killChildProcessGroup(child, {
      platform: "linux",
      kill: (pid, sig) => {
        killedTargets.push([pid, sig]);
        return true;
      },
    });
    expect(killedTargets).toContainEqual([-5150, "SIGKILL"]);
    expect(child.kills).toContain("SIGKILL");

    // Survivor dies on 2nd check after SIGKILL
    let checks = 0;
    const cleaned = await verifyZeroSurvivors(5150, {
      platform: "linux",
      pollIntervalMs: 5,
      timeoutMs: 200,
      kill: (target, sig) => {
        if (sig === 0) {
          checks += 1;
          if (checks >= 2) {
            const e: any = new Error("ESRCH");
            e.code = "ESRCH";
            throw e;
          }
          return true;
        }
        expect(target).toBe(-5150);
        expect(sig).toBe("SIGKILL");
        return true;
      },
    });
    expect(cleaned.verified).toBe(true);
    expect(cleaned.survivorsRemaining).toBe(false);
    expect(cleaned.attempts).toBe(2);

    // Unkillable survivor must fail verification cleanly
    const stuck = await verifyZeroSurvivors(5150, {
      platform: "linux",
      pollIntervalMs: 5,
      timeoutMs: 20,
      kill: () => true,
    });
    expect(stuck.verified).toBe(false);
    expect(stuck.survivorsRemaining).toBe(true);
  });

  it("RegionExecutor fails closed without spawning when OS containment is required but absent", async () => {
    let spawned = 0;
    const executor = new RegionExecutor(
      () => {
        spawned += 1;
        return makeFakeChild();
      },
      5000,
      {
        platform: "linux",
        env: { REGION_LAB_REQUIRE_OS_CONTAINMENT: "true", REGION_LAB_WORKER_ISOLATED: "true" },
        readText: () => "max\n",
      },
    );
    const snap = frozenSnapshot(sampleV1Scenario());
    await expect(
      executor.run("run-1", "tok-1", snap, new AbortController().signal),
    ).rejects.toMatchObject({ code: "CONTAINMENT_UNAVAILABLE" });
    expect(spawned).toBe(0);
  });

  it("RegionExecutor classifies cgroup oom_kill delta as BUDGET_EXCEEDED and blocks completion when survivors linger", async () => {
    const snap = frozenSnapshot(sampleV1Scenario());

    // Case 1: cgroup oom_kill increments 0 -> 1 on SIGKILL
    let oomReads = 0;
    const oomChild = makeFakeChild(6001);
    const oomExec = new RegionExecutor(
      () => {
        setTimeout(() => oomChild.emit("close", null, "SIGKILL"), 10);
        return oomChild;
      },
      5000,
      {
        platform: "linux",
        env: { REGION_LAB_REQUIRE_OS_CONTAINMENT: "true", REGION_LAB_WORKER_ISOLATED: "true" },
        readText: (p) => {
          if (p === "/sys/fs/cgroup/cgroup.stat") return "nr_descendants 0\nnr_dying_descendants 0";
          if (p === "/proc/self/cgroup") return "0::/";
          if (p === "/sys/fs/cgroup/cgroup.procs") return `1 ${process.pid}`;
          if (p === "/sys/fs/cgroup/memory.max") return "268435456";
          if (p === "/sys/fs/cgroup/memory.swap.max") return "0";
          if (p === "/sys/fs/cgroup/pids.max") return "32";
          if (p === "/sys/fs/cgroup/memory.events") {
            oomReads += 1;
            return oomReads === 1 ? "oom_kill 0\n" : "oom_kill 1\n";
          }
          return null;
        },
        kill: (_target, sig) => {
          if (sig === 0) {
            const e: any = new Error("ESRCH");
            e.code = "ESRCH";
            throw e;
          }
          return true;
        },
      },
    );
    await expect(
      oomExec.run("run-oom", "tok-oom", snap, new AbortController().signal),
    ).rejects.toEqual(new RegionExecutionError("BUDGET_EXCEEDED"));

    // Case 2: lingering survivor fails closed as WORKER_INTERRUPTED
    const lingerChild = makeFakeChild(6002);
    const lingerExec = new RegionExecutor(
      () => {
        setTimeout(() => lingerChild.emit("close", 0, null), 10);
        return lingerChild;
      },
      5000,
      {
        platform: "linux",
        env: { REGION_LAB_REQUIRE_OS_CONTAINMENT: "false" },
        kill: () => true, // never returns ESRCH -> survivor stuck
      },
    );
    // Use short timeout by overriding survivor wait indirectly — verify rejection code
    await expect(
      lingerExec.run("run-linger", "tok-linger", snap, new AbortController().signal),
    ).rejects.toMatchObject({ code: "WORKER_INTERRUPTED" });
  });

  it("RegionJobs honors REGION_LAB_DISPATCH_ENABLED=false so HTTP api stays decoupled from compute workers", () => {
    const prev = process.env.REGION_LAB_DISPATCH_ENABLED;
    process.env.REGION_LAB_DISPATCH_ENABLED = "false";
    let claimed = 0;
    try {
      const store = {
        claim: async () => {
          claimed += 1;
          return null;
        },
      } as any;
      const jobs = new RegionJobs(store, new RegionExecutor());
      jobs.onApplicationBootstrap();
      expect(claimed).toBe(0);
    } finally {
      if (prev === undefined) delete process.env.REGION_LAB_DISPATCH_ENABLED;
      else process.env.REGION_LAB_DISPATCH_ENABLED = prev;
    }
  });

  it("deploy/compose.yml isolates Region Lab compute in dedicated 256 MiB / 32-PID rootless region-worker", () => {
    const compose = readFileSync(
      resolve(process.cwd(), "../../deploy/compose.yml"),
      "utf8",
    );
    expect(compose).toMatch(/REGION_LAB_DISPATCH_ENABLED:\s*['"]false['"]/);
    expect(compose).toMatch(/region-worker:/);
    const workerSection = compose.slice(compose.indexOf("region-worker:"), compose.indexOf("migrate:"));
    expect(workerSection).toMatch(/dist\/script\/region-worker\.js/);
    expect(workerSection).toMatch(/REGION_LAB_REQUIRE_OS_CONTAINMENT:\s*['"]true['"]/);
    expect(workerSection).toMatch(/mem_limit:\s*256m/);
    expect(workerSection).toMatch(/memswap_limit:\s*256m/);
    expect(workerSection).toMatch(/pids_limit:\s*32/);
    expect(workerSection).toMatch(/init:\s*true/);
    expect(workerSection).toMatch(/read_only:\s*true/);
    expect(workerSection).toMatch(/cap_drop:\s*\[ALL\]/);
    expect(workerSection).toMatch(/no-new-privileges:true/);
    expect(workerSection).toMatch(/networks:\s*\[data\]/);
    expect(workerSection).not.toMatch(/\bedge\b/);
  });
});
