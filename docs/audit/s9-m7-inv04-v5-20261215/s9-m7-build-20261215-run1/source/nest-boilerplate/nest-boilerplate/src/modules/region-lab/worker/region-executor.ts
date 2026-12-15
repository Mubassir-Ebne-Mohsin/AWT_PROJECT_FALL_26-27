import { performance } from "node:perf_hooks";
import { fork, type ChildProcess } from "node:child_process";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import {
  REGION_POLICY,
  hash,
  type FrozenRegionSnapshot,
} from "@/modules/region-lab/region-policy";
import { validateRegionResult } from "@/modules/region-lab/worker/region-result";
import {
  killChildProcessGroup,
  readCgroupOomKills,
  verifyZeroSurvivors,
} from "./region-containment";
import {
  inspectReleaseContainment,
  captureReleaseBaseline,
  killReleaseMembers,
  verifyReleaseEmpty,
  type ReleaseDeps,
} from "./region-release-containment";
export type RegionExecutionCode =
  | "BUDGET_EXCEEDED"
  | "DEADLINE_EXCEEDED"
  | "WORKER_INTERRUPTED"
  | "COMPUTE_FAILED"
  | "CANCELLED"
  | "CONTAINMENT_UNAVAILABLE";
export class RegionExecutionError extends Error {
  constructor(readonly code: RegionExecutionCode) {
    super("Isolated Region Lab execution did not complete");
  }
}
export function regionChildLaunch() {
  const source = __filename.endsWith(".ts"),
    entry = resolve(
      __dirname,
      "region-compute.worker." + (source ? "ts" : "js"),
    );
  return {
    entry,
    options: {
      cwd: resolve(__dirname, "../../../.."),
      execArgv: [
        "--max-old-space-size=160",
        "--max-semi-space-size=16",
        ...(source
          ? [
              "-r",
              resolve(__dirname, "../../simulation/worker/register-source.cjs"),
            ]
          : []),
      ],
      env: {
        NODE_ENV: process.env.NODE_ENV === "test" ? "test" : "production",
        TEMP: tmpdir(),
        TMP: tmpdir(),
        ...(source
          ? { TS_NODE_PROJECT: resolve(__dirname, "../../../../tsconfig.json") }
          : {}),
      },
      stdio: ["ignore", "ignore", "ignore", "ipc"] as [
        "ignore",
        "ignore",
        "ignore",
        "ipc",
      ],
      detached: process.platform !== "win32",
      windowsHide: true,
    },
  };
}
export function spawnRegionChild() {
  const { entry, options } = regionChildLaunch();
  return fork(entry, [], options);
}
export class RegionExecutor {
  private quarantined = false;
  isQuarantined() {
    return this.quarantined;
  }
  constructor(
    private readonly spawn: () => ChildProcess = spawnRegionChild,
    private readonly wallMs: number = REGION_POLICY.wallMs,
    private readonly containmentDeps: ReleaseDeps = {},
  ) {}
  run(
    id: string,
    token: string,
    snapshot: FrozenRegionSnapshot,
    signal: AbortSignal,
  ) {
    return new Promise<unknown>((yes, no) => {
      if (signal.aborted) {
        no(new RegionExecutionError("CANCELLED"));
        return;
      }
      const containment = inspectReleaseContainment(this.containmentDeps),
        strict = containment.required;
      if (this.quarantined || (strict && !containment.enforced)) {
        no(new RegionExecutionError("CONTAINMENT_UNAVAILABLE"));
        return;
      }
      let baseline: number[] = [];
      try {
        if (strict) baseline = captureReleaseBaseline(this.containmentDeps);
      } catch {
        no(new RegionExecutionError("CONTAINMENT_UNAVAILABLE"));
        return;
      }
      const oomBefore = readCgroupOomKills(this.containmentDeps),
        began = performance.now(),
        wall = Math.min(this.wallMs, REGION_POLICY.wallMs),
        deadline = Date.now() + wall;
      const snapshotHash = hash(snapshot);
      let child: ChildProcess;
      try {
        child = this.spawn();
      } catch {
        if (strict) {
          this.quarantined = true;
          killReleaseMembers(baseline, this.containmentDeps);
          this.containmentDeps.onQuarantine?.();
        }
        no(new RegionExecutionError("WORKER_INTERRUPTED"));
        return;
      }
      let result: unknown,
        failure: RegionExecutionError | undefined,
        finished = false;
      const quarantine = () => {
        this.quarantined = true;
        try {
          this.containmentDeps.onQuarantine?.();
        } catch {
          /* quarantine remains latched */
        }
      };
      const stop = (code: RegionExecutionCode) => {
        failure ??= new RegionExecutionError(code);
        killChildProcessGroup(child, this.containmentDeps);
        if (strict) killReleaseMembers(baseline, this.containmentDeps);
      };
      const aborted = () => stop("CANCELLED");
      signal.addEventListener("abort", aborted, { once: true });
      const reserve = strict ? Math.min(2000, Math.floor(wall / 4)) : 0;
      const timer = setTimeout(
        () => stop("DEADLINE_EXCEEDED"),
        Math.max(1, wall - reserve - (performance.now() - began)),
      );
      const hardTimer = strict
        ? setTimeout(
            () => {
              if (!finished) {
                stop("DEADLINE_EXCEEDED");
                quarantine();
              }
            },
            Math.max(1, wall - (performance.now() - began)),
          )
        : undefined;
      child.on("message", (message: any) => {
        if (finished) return;
        if (!message || message.id !== id || message.token !== token) {
          stop("COMPUTE_FAILED");
          return;
        }
        if (message.type === "heartbeat") {
          if (
            !Number.isFinite(message.rssBytes) ||
            message.rssBytes > REGION_POLICY.rssBytes
          )
            stop("BUDGET_EXCEEDED");
          return;
        }
        if (message.type === "failure") {
          const allowed: RegionExecutionCode[] = [
            "BUDGET_EXCEEDED",
            "DEADLINE_EXCEEDED",
            "WORKER_INTERRUPTED",
          ];
          stop(
            allowed.includes(message.code) ? message.code : "COMPUTE_FAILED",
          );
          return;
        }
        if (
          message.type !== "result" ||
          result !== undefined ||
          message.snapshotHash !== snapshotHash
        ) {
          stop("COMPUTE_FAILED");
          return;
        }
        try {
          result = validateRegionResult(snapshot, message.result);
        } catch {
          stop("COMPUTE_FAILED");
        }
      });
      child.once("error", () => {
        failure ??= new RegionExecutionError("WORKER_INTERRUPTED");
      });
      child.once("close", (code, exitSignal) => {
        finished = true;
        clearTimeout(timer);
        if (hardTimer) clearTimeout(hardTimer);
        signal.removeEventListener("abort", aborted);
        void (async () => {
          try {
            killChildProcessGroup(child, this.containmentDeps);
            if (strict) killReleaseMembers(baseline, this.containmentDeps);
            const survivors = strict
              ? {
                  verified: await verifyReleaseEmpty(
                    baseline,
                    this.containmentDeps,
                    deadline,
                  ),
                  survivorsRemaining: false,
                }
              : await verifyZeroSurvivors(child.pid, this.containmentDeps);
            if (!survivors.verified || survivors.survivorsRemaining) {
              quarantine();
              no(new RegionExecutionError("WORKER_INTERRUPTED"));
              return;
            }
            const oomAfter = readCgroupOomKills(this.containmentDeps),
              oom =
                oomBefore !== null && oomAfter !== null && oomAfter > oomBefore;
            if (failure) no(failure);
            else if (performance.now() - began > wall)
              no(new RegionExecutionError("DEADLINE_EXCEEDED"));
            else if (code !== 0 || exitSignal || result === undefined)
              no(
                new RegionExecutionError(
                  oom || code === 134 || code === 137
                    ? "BUDGET_EXCEEDED"
                    : "WORKER_INTERRUPTED",
                ),
              );
            else yes(result);
          } catch {
            quarantine();
            no(new RegionExecutionError("WORKER_INTERRUPTED"));
          }
        })();
      });
      if (signal.aborted) stop("CANCELLED");
      try {
        child.send({ id, token, snapshotHash, snapshot, deadline }, (error) => {
          if (error) stop("WORKER_INTERRUPTED");
        });
      } catch {
        stop("WORKER_INTERRUPTED");
      }
    });
  }
}
