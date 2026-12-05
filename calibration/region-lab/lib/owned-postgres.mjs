import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { workspace, writeExclusive } from "./protocol.mjs";
const exec = promisify(execFile);
export const POSTGRES = {
  host: "127.0.0.1",
  port: 55469,
  database: "sf_region_s8",
  user: "sf_stage8",
};
const binaries = "C:/Program Files/PostgreSQL/17/bin";
function scrubbed() {
  const env = {};
  for (const k of ["TEMP", "TMP", "SystemRoot"])
    if (process.env[k]) env[k] = process.env[k];
  return env;
}
function ownedDirectory(runId) {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(runId))
    throw new Error("INVALID_REGISTERED_RUN_ID");
  const root = path.resolve(workspace, ".runtime"),
    dir = path.resolve(root, runId);
  if (!dir.startsWith(root + path.sep)) throw new Error("RUNTIME_PATH_ESCAPE");
  fs.mkdirSync(root, { recursive: true });
  if (
    !fs
      .realpathSync(root)
      .toLowerCase()
      .startsWith(fs.realpathSync(workspace).toLowerCase() + path.sep)
  )
    throw new Error("RUNTIME_LINK_ESCAPE");
  return dir;
}
async function portFree() {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen(POSTGRES.port, POSTGRES.host, () =>
      server.close(() => resolve(true)),
    );
  });
}
/** Creates/stops only a fresh named loopback test cluster; never borrows an existing server. */
export async function startOwnedPostgres(runId) {
  const dir = ownedDirectory(runId);
  if (fs.existsSync(dir))
    throw new Error("DISPOSABLE_CLUSTER_DIRECTORY_ALREADY_EXISTS");
  for (const name of ["initdb.exe", "pg_ctl.exe", "createdb.exe"])
    if (!fs.existsSync(path.join(binaries, name)))
      throw new Error("POSTGRES17_BINARIES_UNAVAILABLE");
  if (!(await portFree())) throw new Error("TASK_POSTGRES_PORT_IN_USE");
  fs.mkdirSync(dir);
  const data = path.join(dir, "data"),
    log = path.join(dir, "server.log");
  let started = false;
  const run = (name, args, timeout = 30000) =>
    exec(path.join(binaries, name), args, {
      env: scrubbed(),
      windowsHide: true,
      timeout,
      maxBuffer: 4 * 1024 * 1024,
    });
  try {
    await run("initdb.exe", [
      "-D",
      data,
      "-U",
      POSTGRES.user,
      "--auth-host=trust",
      "--auth-local=trust",
      "-E",
      "UTF8",
      "--no-locale",
    ]);
    writeExclusive(path.join(dir, "ownership.json"), {
      kind: "stressforge-region-stage8-test-cluster",
      runId,
      data,
      config: POSTGRES,
      credentialPolicy: "fresh local-only trust; no user credentials",
    });
    await run("pg_ctl.exe", [
      "-D",
      data,
      "-o",
      "-h 127.0.0.1 -p 55469 -c shared_buffers=16MB -c max_connections=16",
      "-l",
      log,
      "-w",
      "start",
    ]);
    started = true;
    await run("createdb.exe", [
      "-h",
      POSTGRES.host,
      "-p",
      String(POSTGRES.port),
      "-U",
      POSTGRES.user,
      "--maintenance-db=postgres",
      POSTGRES.database,
    ]);
    return {
      config: { ...POSTGRES },
      async stop() {
        if (!started) return;
        const owner = JSON.parse(
          fs.readFileSync(path.join(dir, "ownership.json"), "utf8"),
        );
        if (
          owner.runId !== runId ||
          path.resolve(owner.data) !== data ||
          !data.startsWith(dir + path.sep)
        )
          throw new Error("DISPOSABLE_CLUSTER_OWNERSHIP_MISMATCH");
        await run("pg_ctl.exe", ["-D", data, "-m", "fast", "-w", "stop"]);
        started = false;
      },
    };
  } catch (error) {
    let cleanup = { attempted: false, status: "no-server-started" };
    if (started || fs.existsSync(path.join(dir, "ownership.json"))) {
      cleanup.attempted = true;
      try {
        await run("pg_ctl.exe", ["-D", data, "-w", "status"]);
        await run("pg_ctl.exe", ["-D", data, "-m", "fast", "-w", "stop"]);
        cleanup.status = "stopped";
      } catch (statusError) {
        cleanup.status =
          statusError.code === 3 ? "confirmed-not-running" : "failed-unknown";
        cleanup.code = statusError.code ?? "UNKNOWN";
      }
    }
    throw Object.assign(
      new Error(
        cleanup.status === "failed-unknown"
          ? "DISPOSABLE_POSTGRES_START_AND_CLEANUP_FAILED"
          : "DISPOSABLE_POSTGRES_START_FAILED",
      ),
      { causeCode: error.code ?? "START_FAILED", cleanup },
    );
  }
}
