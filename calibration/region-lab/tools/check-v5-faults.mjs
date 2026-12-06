/** Isolated behavioral mutation check for Stage 8 M4 V5 calibration modules.
 *  Runs 8 deliberate source mutations in a temporary directory without ever touching workspace originals. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const tmpRoot = path.join(root, "calibration/region-lab/.runtime");
fs.mkdirSync(tmpRoot, { recursive: true });
const tmpBase = fs.mkdtempSync(path.join(tmpRoot, "sf-v5-mut-"));

const MUTATIONS = [
  {
    id: "M1_skip_frozen_rules",
    file: "calibration/region-lab/lib/v5-method.mjs",
    find: 'check(same(p.rules, FROZEN_RULES), "FROZEN_RULES_TAMPERED");',
    replace: "// MUTATED: frozen rules unchecked",
  },
  {
    id: "M2_allow_exposed_seeds",
    file: "calibration/region-lab/lib/v5-method.mjs",
    find: 'same(p.repetitions, VAL_SEEDS) && same(p.saturation?.repetitions, VAL_SEEDS) &&',
    replace: "true &&",
  },
  {
    id: "M3_allow_legacy_worker_cpu",
    file: "calibration/region-lab/lib/model-adapter-v5.mjs",
    find: 'check(false, "LEGACY_UNOCCUPIED_WORKER_CPU_FORBIDDEN");',
    replace: "// MUTATED: legacy worker-cpu allowed",
  },
  {
    id: "M4_skip_slot_overlap",
    file: "calibration/region-lab/lib/model-adapter-v5.mjs",
    find: 'check(sorted[i].start >= sorted[i - 1].end - 1e-6, "SLOT_OVERLAP_DETECTED");',
    replace: "// MUTATED: overlap ignored",
  },
  {
    id: "M5_skip_pg_checksum",
    file: "calibration/region-lab/lib/model-adapter-v5.mjs",
    find: 'check(span.checksum === cell.fixture.pgCpu1ExpectedChecksum && span.checksumValid === true, "PG_CPU1_CHECKSUM_INVALID");',
    replace: "// MUTATED: checksum ignored",
  },
  {
    id: "M6_skip_pg_lease_bounds",
    file: "calibration/region-lab/lib/model-adapter-v5.mjs",
    find: 'Number.isFinite(span.leaseUpperMs) && span.leaseUpperMs >= span.leaseLowerMs - 1e-6 &&',
    replace: "true &&",
  },
  {
    id: "M7_skip_owner_approval_gate",
    file: "calibration/region-lab/lib/v5-campaign.mjs",
    find: 'if (!approval || approval.protocolApproved !== true || approval.protocolSha256 !== protocolSha256) {',
    replace: "if (false) {",
  },
  {
    id: "M8_wrong_pool_duration",
    file: "calibration/region-lab/lib/v5-method.mjs",
    find: 'const timing = row.family === "pool" ? structuredClone(protocol.poolHeldoutTiming) : structuredClone(protocol.timing);',
    replace: "const timing = structuredClone(protocol.timing);",
  },
];

// Verify all mutations find exact unique targets, run isolated test copy against each
const results = [];
try {
  // Prepare a lightweight mirror of calibration/region-lab/lib, test, protocol.v5.proposed.json
  const workDir = path.join(tmpBase, "workspace");
  fs.mkdirSync(path.join(workDir, "calibration/region-lab/lib"), { recursive: true });
  fs.mkdirSync(path.join(workDir, "calibration/region-lab/test"), { recursive: true });

  // Symlink or copy only what v5-calibration.test.mjs imports; actually edit-and-restore on a full temp copy of lib/ + test/
  // Easier & 100% isolated: rewrite imports in test copy? No, copy lib/*.mjs + cli.mjs + protocol*.json + junction nest-boilerplate!
  for (const f of fs.readdirSync(path.join(root, "calibration/region-lab/lib"))) {
    if (f.endsWith(".mjs")) fs.copyFileSync(path.join(root, "calibration/region-lab/lib", f), path.join(workDir, "calibration/region-lab/lib", f));
  }
  for (const f of ["cli.mjs", "v5-cli.mjs", "protocol.v5.proposed.json", "protocol.v4.proposed.json"]) {
    fs.copyFileSync(path.join(root, "calibration/region-lab", f), path.join(workDir, "calibration/region-lab", f));
  }
  fs.copyFileSync(path.join(root, "calibration/region-lab/test/v5-calibration.test.mjs"), path.join(workDir, "calibration/region-lab/test/v5-calibration.test.mjs"));
  const distSrc = path.join(root, "nest-boilerplate/nest-boilerplate/dist/modules/region-lab");
  const distDst = path.join(workDir, "nest-boilerplate/nest-boilerplate/dist/modules/region-lab");
  fs.mkdirSync(distDst, { recursive: true });
  fs.copyFileSync(path.join(root, "nest-boilerplate/nest-boilerplate/package.json"), path.join(workDir, "nest-boilerplate/nest-boilerplate/package.json"));
  fs.cpSync(distSrc, distDst, { recursive: true });
  // Copy shared simulation engine dependencies if any
  for (const sub of ["simulation", "common"]) {
    const s = path.join(root, "nest-boilerplate/nest-boilerplate/dist/modules", sub);
    if (fs.existsSync(s)) fs.cpSync(s, path.join(workDir, "nest-boilerplate/nest-boilerplate/dist/modules", sub), { recursive: true });
  }
  const runEnv = { ...process.env, NODE_PATH: path.join(root, "nest-boilerplate/nest-boilerplate/node_modules") };
  const baseline = spawnSync("node", ["--test", "calibration/region-lab/test/v5-calibration.test.mjs"], { cwd: workDir, env: runEnv, encoding: "utf8", timeout: 30000 });
  if (baseline.status !== 0) throw new Error("MUTATION_BASELINE_FAILED:\n" + baseline.stdout + "\n" + baseline.stderr);

  for (const m of MUTATIONS) {
    const target = path.join(workDir, m.file);
    const orig = fs.readFileSync(target, "utf8");
    if (!orig.includes(m.find)) throw new Error("MUTATION_ANCHOR_MISSING:" + m.id);
    fs.writeFileSync(target, orig.replace(m.find, m.replace), "utf8");
    const run = spawnSync("node", ["--test", "calibration/region-lab/test/v5-calibration.test.mjs"], {
      cwd: workDir, env: runEnv, encoding: "utf8", timeout: 30000,
    });
    fs.writeFileSync(target, orig, "utf8");
    const combined = (run.stdout ?? "") + (run.stderr ?? "");
    const detected = run.status !== 0 && /AssertionError|not ok|✖/i.test(combined);
    const failLine = combined.split(/\r?\n/).find((l) => /AssertionError|✖|Error:/.test(l))?.trim() ?? null;
    results.push({ id: m.id, exitCode: run.status, detected, failLine });
  }
} finally {
  fs.rmSync(tmpBase, { recursive: true, force: true });
}

const detectedCount = results.filter((r) => r.detected).length;
console.log(JSON.stringify({ format: "v5-mutation-check-v1", total: results.length, detected: detectedCount, results }, null, 2));
if (detectedCount !== results.length) process.exit(1);
