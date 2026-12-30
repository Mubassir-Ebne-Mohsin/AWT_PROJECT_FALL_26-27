/**
 * Deliberate syntax-valid source fault detection suite for OFF-03 (M6-G3 OS containment & A05 closure).
 * Injects 10 realistic faults one at a time, runs offline unit tests, verifies every fault is caught,
 * and restores exact original bytes in `finally` with SHA-256 byte-unchanged verification.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(dir, "../../..");
const apiRoot = path.join(repoRoot, "nest-boilerplate/nest-boilerplate");

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function runContainmentTests() {
  const jestBin = path.join(apiRoot, "node_modules/jest/bin/jest.js");
  const r = spawnSync(
    process.execPath,
    [
      "--max-old-space-size=768",
      jestBin,
      "--runInBand",
      "--runTestsByPath",
      "src/modules/region-lab/worker/region-containment.spec.ts",
    ],
    { cwd: apiRoot, encoding: "utf8" },
  );
  return r.status ?? 1;
}

const faults = [
  {
    id: "FAULT-01_ACCEPT_MAX_CGROUP_MEMORY",
    file: "nest-boilerplate/nest-boilerplate/src/modules/region-lab/worker/region-containment.ts",
    find: 'if (!trimmed || trimmed === "max") return null;',
    replace: 'if (!trimmed) return null; if (trimmed === "max") return 268435456;',
  },
  {
    id: "FAULT-02_RELAX_256MIB_CAP_TO_768MIB",
    file: "nest-boilerplate/nest-boilerplate/src/modules/region-lab/worker/region-containment.ts",
    find: "memoryMaxBytes > OS_CONTAINMENT_LIMITS.memoryMaxBytes",
    replace: "memoryMaxBytes > OS_CONTAINMENT_LIMITS.memoryMaxBytes * 4",
  },
  {
    id: "FAULT-03_ALLOW_SWAP_SPILLOVER",
    file: "nest-boilerplate/nest-boilerplate/src/modules/region-lab/worker/region-containment.ts",
    find: "if (swapMaxBytes !== null && swapMaxBytes > 0) {",
    replace: "if (false && swapMaxBytes !== null && swapMaxBytes > 0) {",
  },
  {
    id: "FAULT-04_RELAX_PIDS_LIMIT_ABOVE_32",
    file: "nest-boilerplate/nest-boilerplate/src/modules/region-lab/worker/region-containment.ts",
    find: "pidsMax > OS_CONTAINMENT_LIMITS.pidsMax",
    replace: "pidsMax > 256",
  },
  {
    id: "FAULT-05_SKIP_FAIL_CLOSED_CONTAINMENT_GATE",
    file: "nest-boilerplate/nest-boilerplate/src/modules/region-lab/worker/region-executor.ts",
    find: "if (containment.required && !containment.enforced) {",
    replace: "if (false && containment.required && !containment.enforced) {",
  },
  {
    id: "FAULT-06_DROP_CGROUP_OOM_CLASSIFICATION",
    file: "nest-boilerplate/nest-boilerplate/src/modules/region-lab/worker/region-executor.ts",
    find: 'cgroupOomKilled || code === 134 || code === 137',
    replace: "code === 134",
  },
  {
    id: "FAULT-07_IGNORE_LINGERING_SURVIVORS",
    file: "nest-boilerplate/nest-boilerplate/src/modules/region-lab/worker/region-executor.ts",
    find: "else if (survivors.survivorsRemaining || !survivors.verified) {",
    replace: "else if (false && (survivors.survivorsRemaining || !survivors.verified)) {",
  },
  {
    id: "FAULT-08_KILL_SINGLE_PID_INSTEAD_OF_PGID",
    file: "nest-boilerplate/nest-boilerplate/src/modules/region-lab/worker/region-containment.ts",
    find: 'kill(-pid, "SIGKILL");',
    replace: 'kill(pid, "SIGKILL");',
  },
  {
    id: "FAULT-09_IGNORE_DISPATCH_DISABLED_FLAG",
    file: "nest-boilerplate/nest-boilerplate/src/modules/region-lab/region-jobs.service.ts",
    find: 'if (process.env.REGION_LAB_DISPATCH_ENABLED === "false") {',
    replace: 'if (false && process.env.REGION_LAB_DISPATCH_ENABLED === "false") {',
  },
  {
    id: "FAULT-10_WEAKEN_COMPOSE_WORKER_MEMORY_CAP",
    file: "deploy/compose.yml",
    find: "    mem_limit: 256m\n    memswap_limit: 256m\n    pids_limit: 32",
    replace: "    mem_limit: 768m\n    memswap_limit: 768m\n    pids_limit: 32",
  },
];

// Record pre-run byte hashes of all target files
const uniqueFiles = [...new Set(faults.map((f) => f.file))];
const beforeHashes = Object.fromEntries(
  uniqueFiles.map((rel) => [rel, sha256(fs.readFileSync(path.join(repoRoot, rel)))]),
);

const baselineExit = runContainmentTests();
if (baselineExit !== 0) {
  console.error("Baseline containment tests failed before fault injection!");
  process.exit(1);
}

const results = [];
for (const fault of faults) {
  const abs = path.join(repoRoot, fault.file);
  const original = fs.readFileSync(abs);
  const text = original.toString("utf8");
  const normalizedFind = fault.find.replace(/\r?\n/g, text.includes("\r\n") ? "\r\n" : "\n");
  const normalizedReplace = fault.replace.replace(/\r?\n/g, text.includes("\r\n") ? "\r\n" : "\n");
  if (!text.includes(normalizedFind)) {
    throw new Error(`Fault target pattern not found for ${fault.id} in ${fault.file}`);
  }
  const mutated = text.replace(normalizedFind, normalizedReplace);
  let exitCode = 0;
  try {
    fs.writeFileSync(abs, mutated, "utf8");
    exitCode = runContainmentTests();
  } finally {
    fs.writeFileSync(abs, original);
  }
  results.push({ id: fault.id, file: fault.file, exitCode, detected: exitCode !== 0 });
}

const afterHashes = Object.fromEntries(
  uniqueFiles.map((rel) => [rel, sha256(fs.readFileSync(path.join(repoRoot, rel)))]),
);
const repoBytesUnchanged = uniqueFiles.every((rel) => beforeHashes[rel] === afterHashes[rel]);
const detectedFaults = results.filter((r) => r.detected).length;
const summary = {
  scope: "OFF03_DELIBERATE_SOURCE_FAULT_DETECTION",
  verifiedUtc: new Date().toISOString(),
  baselinePassed: true,
  repoBytesUnchanged,
  totalFaults: faults.length,
  detectedFaults,
  allDetected: detectedFaults === faults.length && repoBytesUnchanged,
  results,
};
fs.writeFileSync(path.join(dir, "faults.json"), JSON.stringify(summary, null, 2) + "\n", "utf8");
console.log(JSON.stringify(summary, null, 2));
if (!summary.allDetected) process.exit(1);
