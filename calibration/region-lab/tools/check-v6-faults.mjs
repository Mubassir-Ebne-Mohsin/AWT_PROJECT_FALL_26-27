#!/usr/bin/env node
/** Baseline-verified behavioral mutation check for Stage 8 M4 V6 calibration stack. */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const repoRoot = process.cwd();
const srcRoot = path.join(repoRoot, "calibration", "region-lab");

const MUTATIONS = [
  {
    id: "M1_skip_frozen_rules",
    file: "lib/v6-method.mjs",
    find: 'check(same(p.rules, FROZEN_RULES), "FROZEN_RULES_TAMPERED");',
    replace: '/* MUTATED */',
  },
  {
    id: "M2_allow_v5_exposed_seeds",
    file: "lib/v6-method.mjs",
    find: 'same(p.repetitions, VAL_SEEDS) && same(p.saturation?.repetitions, VAL_SEEDS) &&',
    replace: 'true && same(p.saturation?.repetitions, VAL_SEEDS) &&',
  },
  {
    id: "M3_skip_warm_pool_fit_check",
    file: "lib/v6-method.mjs",
    find: 'poolRow?.fixture?.slots === 2 && poolRow?.fit?.rps === 45, "PG_CPU1_POLICY");',
    replace: 'poolRow?.fixture?.slots === 2, "PG_CPU1_POLICY");',
  },
  {
    id: "M4_skip_cache_variance_check",
    file: "lib/v6-method.mjs",
    find: 'check(cacheRow?.heldout?.find((h) => h.id === "cache-heldout-2")?.relativeLoad === 0.65, "CACHE_VARIANCE_POLICY");',
    replace: '/* MUTATED */',
  },
  {
    id: "M5_allow_legacy_worker_cpu",
    file: "lib/model-adapter-v6.mjs",
    find: 'check(false, "LEGACY_UNOCCUPIED_WORKER_CPU_FORBIDDEN");',
    replace: 'occupiedCount++;',
  },
  {
    id: "M6_skip_pg_checksum",
    file: "lib/model-adapter-v6.mjs",
    find: 'check(span.checksum === cell.fixture.pgCpu1ExpectedChecksum && span.checksumValid === true, "PG_CPU1_CHECKSUM_INVALID");',
    replace: '/* MUTATED */',
  },
  {
    id: "M7_skip_owner_approval_gate",
    file: "lib/v6-campaign.mjs",
    find: 'if (!approval || approval.protocolApproved !== true || approval.protocolSha256 !== protocolSha256) {',
    replace: 'if (false) {',
  },
  {
    id: "M8_wrong_cache_heldout2_timing",
    file: "lib/v6-method.mjs",
    find: 'entry.id === "cache-heldout-2"\n          ? protocol.cacheHeldout2Timing',
    replace: 'entry.id === "cache-heldout-2"\n          ? protocol.timing',
  },
];

const tmpBase = path.join(srcRoot, ".runtime", `sf-v6-mut-${process.pid}`);
fs.mkdirSync(tmpBase, { recursive: true });
const nodeModulesPath = path.join(repoRoot, "nest-boilerplate", "nest-boilerplate", "node_modules");

function setupWorkspace(sub) {
  const dest = path.join(tmpBase, sub);
  const lab = path.join(dest, "calibration", "region-lab");
  fs.mkdirSync(lab, { recursive: true });
  for (const item of ["protocol.v6.proposed.json", "v6-cli.mjs", "cli.mjs", "lib", "test"]) {
    fs.cpSync(path.join(srcRoot, item), path.join(lab, item), { recursive: true });
  }
  const engineSrc = path.join(repoRoot, "nest-boilerplate", "nest-boilerplate", "dist", "modules", "region-lab", "engine");
  const engineDst = path.join(dest, "nest-boilerplate", "nest-boilerplate", "dist", "modules", "region-lab", "engine");
  fs.mkdirSync(engineDst, { recursive: true });
  fs.cpSync(engineSrc, engineDst, { recursive: true });
  fs.copyFileSync(
    path.join(repoRoot, "nest-boilerplate", "nest-boilerplate", "package.json"),
    path.join(dest, "nest-boilerplate", "nest-boilerplate", "package.json")
  );
  return dest;
}

const results = [];
try {
  // Mandatory unmutated baseline check
  const baseWork = setupWorkspace("baseline");
  const baseRun = spawnSync("node", ["--test", "calibration/region-lab/test/v6-calibration.test.mjs"], {
    cwd: baseWork, encoding: "utf8", timeout: 45000,
    env: { ...process.env, NODE_PATH: nodeModulesPath },
  });
  if (baseRun.status !== 0) {
    console.error("UNMUTATED_BASELINE_FAILED:\n" + baseRun.stdout + "\n" + baseRun.stderr);
    process.exit(2);
  }

  for (const m of MUTATIONS) {
    const work = setupWorkspace(m.id);
    const target = path.join(work, "calibration", "region-lab", m.file);
    const before = fs.readFileSync(target, "utf8");
    if (!before.includes(m.find)) throw new Error("MUTATION_TARGET_NOT_FOUND:" + m.id);
    fs.writeFileSync(target, before.replace(m.find, m.replace), "utf8");
    const run = spawnSync("node", ["--test", "calibration/region-lab/test/v6-calibration.test.mjs"], {
      cwd: work, encoding: "utf8", timeout: 45000,
      env: { ...process.env, NODE_PATH: nodeModulesPath },
    });
    const combined = (run.stdout || "") + "\n" + (run.stderr || "");
    const detected = run.status !== 0 && !combined.includes("SyntaxError") && !combined.includes("ERR_MODULE_NOT_FOUND");
    const failLine = combined.split(/\r?\n/).find((l) => l.includes("✖") || l.includes("not ok")) ?? null;
    results.push({ id: m.id, exitCode: run.status, detected, failLine });
  }
} finally {
  fs.rmSync(tmpBase, { recursive: true, force: true });
}

const detectedCount = results.filter((r) => r.detected).length;
console.log(JSON.stringify({ format: "v6-mutation-check-v1", baselinePassed: true, total: results.length, detected: detectedCount, results }, null, 2));
if (detectedCount !== results.length) process.exit(1);
