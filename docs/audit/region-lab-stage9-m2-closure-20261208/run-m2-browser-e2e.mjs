import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const repoRoot = process.cwd();
const backendDir = path.join(repoRoot, "nest-boilerplate", "nest-boilerplate");
const webDir = path.join(repoRoot, "web");
const auditDir = path.join(repoRoot, "docs", "audit", "region-lab-stage9-m2-browser-20261208");
const pgBin = "C:\\Program Files\\PostgreSQL\\17\\bin";
const pgRoot = path.join(os.tmpdir(), "sf-s9-m2-browser-pg");
const pgData = path.join(pgRoot, "data");
const pgLog = path.join(pgRoot, "server.log");
const stopFile = path.join(os.tmpdir(), "sf-stage7-browser-stop");

function runSync(cmd, args, opts = {}) {
  execFileSync(cmd, args, { stdio: "inherit", ...opts });
}

function waitHttp(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const tick = () => {
      const req = http.get(url, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 400) {
          resolve(res.statusCode);
        } else if (Date.now() < deadline) {
          setTimeout(tick, 400);
        } else {
          reject(new Error(`Timed out waiting for ${url} (last status ${res.statusCode})`));
        }
      });
      req.on("error", () => {
        if (Date.now() < deadline) setTimeout(tick, 400);
        else reject(new Error(`Timed out waiting for ${url}`));
      });
      req.setTimeout(2500, () => {
        req.destroy();
      });
    };
    tick();
  });
}

function killTree(child) {
  if (!child || !child.pid || child.killed) return;
  try {
    execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {}
  }
}

fs.mkdirSync(auditDir, { recursive: true });
let pgStarted = false;
let backendChild = null;
let webChild = null;
let exitCode = 1;
const pwChunks = [];
const teardownLines = [];

try {
  if (fs.existsSync(stopFile)) fs.unlinkSync(stopFile);
  if (fs.existsSync(pgRoot)) {
    try {
      execFileSync(path.join(pgBin, "pg_ctl.exe"), ["-D", pgData, "-m", "immediate", "stop"], {
        stdio: "ignore",
      });
    } catch {}
    fs.rmSync(pgRoot, { recursive: true, force: true });
  }
  fs.mkdirSync(pgRoot, { recursive: true });

  console.log("[1/5] Initializing disposable PostgreSQL 17 cluster on 127.0.0.1:55468...");
  runSync(path.join(pgBin, "initdb.exe"), [
    "-D",
    pgData,
    "-U",
    "sf_stage6",
    "-A",
    "trust",
    "--encoding=UTF8",
    "--no-locale",
  ]);
  runSync(path.join(pgBin, "pg_ctl.exe"), [
    "-D",
    pgData,
    "-o",
    "-h 127.0.0.1 -p 55468",
    "-l",
    pgLog,
    "-w",
    "start",
  ]);
  pgStarted = true;

  console.log("[2/5] Starting isolated Region Lab API on 127.0.0.1:5057...");
  backendChild = spawn(
    "cmd.exe",
    [
      "/c",
      "pnpm",
      "exec",
      "jest",
      "--config",
      "test/jest-region-lab.json",
      "--runInBand",
      "--testNamePattern",
      "Stage7 browser fixture serves",
    ],
    {
      cwd: backendDir,
      env: { ...process.env, SF_REGION_STAGE7_SERVE: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  backendChild.stdout.on("data", (d) => process.stdout.write(`[api] ${d}`));
  backendChild.stderr.on("data", (d) => process.stderr.write(`[api] ${d}`));

  await waitHttp("http://127.0.0.1:5057/__stage7/session", 90_000);
  console.log("[2/5] Isolated Region Lab API is ready.");

  console.log("[3/5] Starting isolated Next.js audit-dev server on localhost:3016...");
  webChild = spawn(
    "cmd.exe",
    ["/c", "pnpm", "exec", "next", "dev", "-H", "127.0.0.1", "-p", "3016"],
    {
      cwd: webDir,
      env: {
        ...process.env,
        STRESSFORGE_AUDIT_BUILD: "dev",
        NEXT_PUBLIC_API_URL: "http://127.0.0.1:5057/v1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  webChild.stdout.on("data", (d) => process.stdout.write(`[web] ${d}`));
  webChild.stderr.on("data", (d) => process.stderr.write(`[web] ${d}`));

  await waitHttp("http://127.0.0.1:3016/region-lab", 90_000);
  console.log("[3/5] Isolated Next.js audit-dev server is ready.");

  console.log("[4/5] Running Playwright S9-M2 live browser verification...");
  const pw = spawn(
    "cmd.exe",
    [
      "/c",
      "pnpm",
      "exec",
      "playwright",
      "test",
      "region-lab-m2-editor.spec.ts",
      "--project=1440-dark",
    ],
    {
      cwd: webDir,
      env: {
        ...process.env,
        SF_WEB_URL: "http://localhost:3016",
        SF_API_ORIGIN: "http://127.0.0.1:5057",
        SF_BROWSER_CHANNEL: "chrome",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  pw.stdout.on("data", (d) => {
    process.stdout.write(d);
    pwChunks.push(d.toString("utf8"));
  });
  pw.stderr.on("data", (d) => {
    process.stderr.write(d);
    pwChunks.push(d.toString("utf8"));
  });
  exitCode = await new Promise((resolve) => pw.on("close", (code) => resolve(code ?? 1)));
  console.log(`[4/5] Playwright finished with exit code ${exitCode}`);
  fs.writeFileSync(
    path.join(auditDir, "playwright-output.txt"),
    `exitCode=${exitCode}\n` + pwChunks.join(""),
    "utf8",
  );
} finally {
  console.log("[5/5] Cleaning up isolated Next.js, Region Lab API, and disposable PG17...");
  killTree(webChild);
  teardownLines.push(`webStopped=${Boolean(webChild)}`);
  try {
    fs.writeFileSync(stopFile, "stop\n");
  } catch {}
  if (backendChild) {
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        killTree(backendChild);
        teardownLines.push("apiStop=force-killed");
        resolve();
      }, 10000);
      backendChild.once("exit", (code) => {
        clearTimeout(t);
        teardownLines.push(`apiStop=graceful(exit=${code})`);
        resolve();
      });
    });
  }
  try {
    if (fs.existsSync(stopFile)) fs.unlinkSync(stopFile);
  } catch {}
  if (pgStarted) {
    try {
      execFileSync(path.join(pgBin, "pg_ctl.exe"), ["-D", pgData, "-m", "fast", "-w", "stop"], {
        stdio: "inherit",
      });
      teardownLines.push("pgStop=graceful");
    } catch {
      teardownLines.push("pgStop=error");
    }
  }
  try {
    if (fs.existsSync(pgRoot)) fs.rmSync(pgRoot, { recursive: true, force: true });
  } catch {}
  teardownLines.push(`tempPgDirExists=${fs.existsSync(pgRoot)}`);
  teardownLines.push(`stopFileExists=${fs.existsSync(stopFile)}`);
  teardownLines.push(`finishedAt=${new Date().toISOString()}`);
  fs.writeFileSync(
    path.join(auditDir, "teardown-check.txt"),
    teardownLines.join("\n") + "\n",
    "utf8",
  );
  console.log("[5/5] Cleanup complete.");
}

process.exit(exitCode);
