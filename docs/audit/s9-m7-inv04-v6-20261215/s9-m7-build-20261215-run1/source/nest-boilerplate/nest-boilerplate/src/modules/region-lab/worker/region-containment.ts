import {
  accessSync,
  constants as fsConstants,
  mkdirSync,
  readFileSync,
  rmdirSync,
  writeFileSync,
} from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import type { ChildProcess } from "node:child_process";
import { REGION_POLICY } from "@/modules/region-lab/region-policy";

export const OS_CONTAINMENT_LIMITS = Object.freeze({
  memoryMaxBytes: REGION_POLICY.rssBytes, // 256 MiB physical memory ceiling
  pidsMax: 32,
  wallMs: REGION_POLICY.wallMs, // 45 s hard wall deadline
  survivorPollIntervalMs: 25,
  survivorPollTimeoutMs: 2000,
});

export type OsContainmentMode =
  | "cgroup-v2-per-job"
  | "cgroup-container-enforced"
  | "unconstrained-linux"
  | "cooperative-local-only";

export interface OsContainmentStatus {
  enforced: boolean;
  required: boolean;
  mode: OsContainmentMode;
  platform: string;
  memoryMaxBytes: number | null;
  swapMaxBytes: number | null;
  pidsMax: number | null;
  cgroupRoot: string | null;
  reason: string | null;
}

export interface ContainmentDeps {
  platform?: string;
  env?: NodeJS.ProcessEnv;
  readText?: (filePath: string) => string | null;
  isWritableDir?: (dirPath: string) => boolean;
  mkdir?: (dirPath: string) => void;
  writeText?: (filePath: string, content: string) => void;
  rmdir?: (dirPath: string) => void;
  kill?: (pid: number, signal?: NodeJS.Signals | number) => boolean;
}

const defaultReadText = (filePath: string): string | null => {
  try {
    return readFileSync(filePath, "utf8");
  } catch {
    return null;
  }
};

const defaultIsWritableDir = (dirPath: string): boolean => {
  try {
    accessSync(dirPath, fsConstants.W_OK | fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
};

/**
 * Parses a Linux cgroup v2/v1 numeric limit.
 * Returns null for "max", empty, invalid, or cgroup v1 sentinel values (>= 1e15).
 */
export function parseCgroupLimit(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "max") return null;
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed >= 1e15) {
    return null;
  }
  return parsed;
}

/**
 * Inspects true OS-enforced Linux kernel cgroup limits for Region Lab compute workers.
 * Closes Readiness Finding A05: never treats V8 flags or whole-API 768 MiB container caps as sufficient.
 */
export function inspectLinuxOsContainment(
  deps: ContainmentDeps = {},
): OsContainmentStatus {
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

  // Mode A: Optional delegated writable cgroup v2 subtree for per-job sub-cgroups
  const delegatedRoot = env.SF_REGION_CGROUP_ROOT?.trim() || null;
  if (delegatedRoot && isWritableDir(delegatedRoot)) {
    const controllers = readText(join(delegatedRoot, "cgroup.controllers")) ?? "";
    if (controllers.includes("memory") && controllers.includes("pids")) {
      return {
        enforced: true,
        required,
        mode: "cgroup-v2-per-job",
        platform,
        memoryMaxBytes: OS_CONTAINMENT_LIMITS.memoryMaxBytes,
        swapMaxBytes: 0,
        pidsMax: OS_CONTAINMENT_LIMITS.pidsMax,
        cgroupRoot: delegatedRoot,
        reason: null,
      };
    }
  }

  // Mode B: Dedicated rootless Linux worker container cgroup limits (deploy/compose.yml region-worker)
  const memRaw =
    readText("/sys/fs/cgroup/memory.max") ??
    readText("/sys/fs/cgroup/memory/memory.limit_in_bytes");
  const swapRaw = readText("/sys/fs/cgroup/memory.swap.max");
  const pidsRaw =
    readText("/sys/fs/cgroup/pids.max") ??
    readText("/sys/fs/cgroup/pids/pids.max");

  const memoryMaxBytes = parseCgroupLimit(memRaw);
  const swapMaxBytes = parseCgroupLimit(swapRaw);
  const pidsMax = parseCgroupLimit(pidsRaw);

  if (
    memoryMaxBytes === null ||
    memoryMaxBytes <= 0 ||
    memoryMaxBytes > OS_CONTAINMENT_LIMITS.memoryMaxBytes
  ) {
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

  if (
    pidsMax === null ||
    pidsMax <= 0 ||
    pidsMax > OS_CONTAINMENT_LIMITS.pidsMax
  ) {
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

/**
 * Reads kernel OOM-kill counter from cgroup v2 memory.events (or v1 memory.oom_control).
 * Used to classify kernel OOM kills (SIGKILL / exit 137) deterministically as BUDGET_EXCEEDED.
 */
export function readCgroupOomKills(deps: ContainmentDeps = {}): number | null {
  const platform = deps.platform ?? process.platform;
  if (platform !== "linux") return null;
  const readText = deps.readText ?? defaultReadText;
  const eventsV2 = readText("/sys/fs/cgroup/memory.events");
  if (eventsV2) {
    const match = eventsV2.match(/^oom_kill\s+(\d+)$/m);
    if (match) return Number(match[1]);
  }
  const oomV1 = readText("/sys/fs/cgroup/memory/memory.oom_control");
  if (oomV1) {
    const match = oomV1.match(/^oom_kill\s+(\d+)$/m);
    if (match) return Number(match[1]);
  }
  return null;
}

export interface PerJobCgroupHandle {
  path: string;
  cleanup: () => void;
}

/**
 * Attaches a child PID to a dedicated per-job cgroup v2 directory when Mode A is active.
 */
export function attachPerJobCgroupV2(
  jobId: string,
  pid: number,
  cgroupRoot: string,
  deps: ContainmentDeps = {},
): PerJobCgroupHandle {
  const mkdir = deps.mkdir ?? ((p: string) => mkdirSync(p, { recursive: false }));
  const writeText = deps.writeText ?? ((p: string, c: string) => writeFileSync(p, c, "utf8"));
  const readText = deps.readText ?? defaultReadText;
  const rmdir = deps.rmdir ?? ((p: string) => rmdirSync(p));
  const kill = deps.kill ?? ((target: number, sig?: NodeJS.Signals | number) => process.kill(target, sig));

  const safeId = jobId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "job";
  const nonce = randomBytes(4).toString("hex");
  const dir = join(cgroupRoot, `sf-region-${safeId}-${nonce}`);
  mkdir(dir);
  try {
    writeText(join(dir, "memory.max"), `${OS_CONTAINMENT_LIMITS.memoryMaxBytes}\n`);
    try {
      writeText(join(dir, "memory.swap.max"), "0\n");
    } catch {
      // memory.swap.max may be absent when kernel swap accounting is disabled
    }
    writeText(join(dir, "pids.max"), `${OS_CONTAINMENT_LIMITS.pidsMax}\n`);
    writeText(join(dir, "cgroup.procs"), `${pid}\n`);
  } catch (error) {
    try {
      rmdir(dir);
    } catch {
      // ignore cleanup error on failed attach
    }
    throw error;
  }

  let cleaned = false;
  return {
    path: dir,
    cleanup: () => {
      if (cleaned) return;
      cleaned = true;
      try {
        writeText(join(dir, "cgroup.kill"), "1\n");
      } catch {
        const procs = readText(join(dir, "cgroup.procs")) ?? "";
        for (const line of procs.split(/\r?\n/)) {
          const p = Number(line.trim());
          if (Number.isInteger(p) && p > 0) {
            try {
              kill(p, "SIGKILL");
            } catch {
              // already dead
            }
          }
        }
      }
      try {
        rmdir(dir);
      } catch {
        // kernel may reap asynchronously; caller verifies process-group ESRCH separately
      }
    },
  };
}

/**
 * Terminates the child AND its entire POSIX process group (-pid) when spawned detached.
 */
export function killChildProcessGroup(
  child: Pick<ChildProcess, "pid" | "kill">,
  deps: Pick<ContainmentDeps, "platform" | "kill"> = {},
): void {
  const platform = deps.platform ?? process.platform;
  const kill = deps.kill ?? ((target: number, sig?: NodeJS.Signals | number) => process.kill(target, sig));
  const pid = child.pid;
  if (platform !== "win32" && typeof pid === "number" && pid > 0) {
    try {
      kill(-pid, "SIGKILL");
    } catch {
      // Fall through to direct child kill if group already exited or not detached
    }
  }
  try {
    child.kill("SIGKILL");
  } catch {
    // Child already exited
  }
}

export interface SurvivorCheckResult {
  verified: boolean;
  survivorsRemaining: boolean;
  attempts: number;
}

/**
 * Actively verifies zero surviving processes in the child's process group (POSIX -pid) or PID (Windows)
 * before RegionExecutor settles and releases single-slot capacity.
 */
export async function verifyZeroSurvivors(
  pid: number | undefined,
  deps: Pick<ContainmentDeps, "platform" | "kill"> & {
    pollIntervalMs?: number;
    timeoutMs?: number;
  } = {},
): Promise<SurvivorCheckResult> {
  if (typeof pid !== "number" || pid <= 0) {
    return { verified: true, survivorsRemaining: false, attempts: 0 };
  }
  const platform = deps.platform ?? process.platform;
  const kill = deps.kill ?? ((target: number, sig?: NodeJS.Signals | number) => process.kill(target, sig));
  const pollIntervalMs = deps.pollIntervalMs ?? OS_CONTAINMENT_LIMITS.survivorPollIntervalMs;
  const timeoutMs = deps.timeoutMs ?? OS_CONTAINMENT_LIMITS.survivorPollTimeoutMs;
  const target = platform !== "win32" ? -pid : pid;
  const deadline = Date.now() + timeoutMs;
  let attempts = 0;

  while (true) {
    attempts += 1;
    let alive = false;
    try {
      kill(target, 0);
      alive = true;
    } catch (error: any) {
      if (error?.code === "ESRCH") {
        return { verified: true, survivorsRemaining: false, attempts };
      }
      // EPERM or unexpected error: treat conservatively as unable to verify absence
      return { verified: false, survivorsRemaining: true, attempts };
    }

    if (!alive) {
      return { verified: true, survivorsRemaining: false, attempts };
    }

    // Re-signal surviving process group/PID and wait bounded interval
    try {
      kill(target, "SIGKILL");
    } catch {
      // May have exited concurrently; next probe confirms ESRCH
    }

    if (Date.now() >= deadline) {
      return { verified: false, survivorsRemaining: true, attempts };
    }
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }
}
