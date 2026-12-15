/**
 * Preregisters & verifies the OFF-03 / INV-03 M4-G2 + M6 security/durability/OS-containment protocol.
 * Source-only; zero Docker/PG/Redis/container launches, zero live execution claims.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(dir, "../../..");

function sha256File(absPath) {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(absPath, "r");
  try {
    const buf = Buffer.allocUnsafe(65536);
    while (true) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) break;
      hash.update(buf.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

const pinnedRelativePaths = [
  "nest-boilerplate/nest-boilerplate/src/modules/region-lab/worker/region-containment.ts",
  "nest-boilerplate/nest-boilerplate/src/modules/region-lab/worker/region-containment.spec.ts",
  "nest-boilerplate/nest-boilerplate/src/modules/region-lab/worker/region-executor.ts",
  "nest-boilerplate/nest-boilerplate/src/modules/region-lab/region-jobs.service.ts",
  "nest-boilerplate/nest-boilerplate/src/script/region-worker.ts",
  "deploy/compose.yml",
  "nest-boilerplate/nest-boilerplate/test/jest-region-lab-m6.json",
  "nest-boilerplate/nest-boilerplate/test/region-lab-s9-m6.e2e-spec.ts",
  "nest-boilerplate/nest-boilerplate/test/verify-m6-os-containment.mjs",
  "nest-boilerplate/nest-boilerplate/test/fixtures/region-worker-m6-fault.cjs",
  "docs/audit/s9-m6-backend-containment-prep-20261213/compile-isolated-dist.mjs",
  "docs/audit/s9-m6-backend-containment-prep-20261213/faults-off03.mjs",
  "docs/audit/s9-m6-backend-containment-prep-20261213/verify-m6-protocol.mjs",
  "docs/audit/s9-m6-backend-containment-prep-20261213/Run-M6BackendAndContainment.ps1",
];

const baselinePins = [
  {
    path: "calibration/region-lab/protocol.v6.proposed.json",
    sha256: "1baef7141c80251dcfbb3cca6d9f6b4f877a0ccb99e4ec682d4fc5048fcfc0c0",
  },
  {
    path: "docs/audit/s9-m4-workload-v20-20261213/runtime-qualification.proposed.json",
    sha256: "50643b7d7995e9fcf9b2d38360a94537dd61c7deb996bd3502b05d9350f651fb",
  },
  {
    path: "docs/audit/s9-m4-controlled-acceptance-v23-20261213/acceptance-campaign.proposed.json",
    sha256: "e024c10304ae257406913a2d326264072b6fc57b296702a1d41373b9425e3837",
  },
  {
    path: "docs/audit/s9-m5-perf-a11y-prep-20261213/m5-perf-protocol.proposed.json",
    sha256: "21e8b1c65efe579a8e2e70ccbb62c96cd39a33b732fe8d3036761f5359f86267",
  },
];

function verifyProtocolObject(proto) {
  assert.equal(proto.format, "S9_M6_BACKEND_CONTAINMENT_PROTOCOL_V1");
  assert.equal(proto.status, "PREREGISTERED_REVIEW_ONLY_NOT_EXECUTED");
  assert.equal(proto.invocationId, "INV-03");
  assert.deepEqual(proto.gatesCovered, ["M4-G2", "M6-G1", "M6-G2", "M6-G3"]);
  assert.equal(proto.executionAuthorized, false);
  assert.equal(proto.executedOnTargetHardware, false);
  assert.equal(proto.productionCalibrated, false);
  assert.equal(proto.ownerDecisionOD02, "LINUX_RELEASE_TARGET_OS_CONTAINMENT");
  assert.equal(proto.hardware.ramGiB, 8);
  assert.equal(proto.hardware.minimumFreeRamMiB, 2048);
  assert.equal(proto.hardware.minimumLogicalCpus, 4);
  assert.equal(proto.hardware.acPowerRequired, true);
  assert.equal(proto.containment.memoryMaxBytes, 268435456);
  assert.equal(proto.containment.swapMaxBytes, 0);
  assert.equal(proto.containment.pidsMax, 32);
  assert.equal(proto.containment.wallMs, 45000);
  assert.equal(proto.containment.failClosedWhenRequired, true);
  assert.equal(proto.isolation.pgPort, 5562);
  assert.equal(proto.isolation.redisPort, 6396);
  assert.equal(proto.isolation.databaseName, "sf_s9_m6_e2e");
  assert.ok(!proto.isolation.forbiddenOwnerPorts.includes(proto.isolation.pgPort));
  assert.ok(!proto.isolation.forbiddenOwnerPorts.includes(proto.isolation.redisPort));
  assert.equal(proto.isolation.preservesFrozenHostDist, true);
  assert.equal(proto.isolation.jestRunInBand, true);

  for (const b of baselinePins) {
    assert.equal(
      sha256File(path.join(repoRoot, b.path)),
      b.sha256,
      `Baseline hash drift: ${b.path}`,
    );
  }
  for (const pin of proto.pins) {
    assert.equal(
      sha256File(path.join(repoRoot, pin.path)),
      pin.sha256,
      `Source pin drift: ${pin.path}`,
    );
  }
  return {
    verified: true,
    format: proto.format,
    pinsVerified: proto.pins.length,
    baselinesVerified: baselinePins.length,
    executedOnTargetHardware: false,
    executionAuthorized: false,
  };
}

const args = process.argv.slice(2);
if (args[0] === "--verify-only" && args[1]) {
  const bytes = fs.readFileSync(args[1], "utf8");
  const proto = JSON.parse(bytes);
  const res = verifyProtocolObject(proto);
  const sha = crypto.createHash("sha256").update(bytes).digest("hex");
  console.log(JSON.stringify({ protocolSha256: sha, ...res }));
} else {
  const pins = pinnedRelativePaths.map((rel) => {
    const abs = path.join(repoRoot, rel);
    return { path: rel, bytes: fs.statSync(abs).size, sha256: sha256File(abs) };
  });

  const protocol = {
    format: "S9_M6_BACKEND_CONTAINMENT_PROTOCOL_V1",
    protocolVersion: "stage9-m6-backend-containment-v1",
    status: "PREREGISTERED_REVIEW_ONLY_NOT_EXECUTED",
    invocationId: "INV-03",
    gatesCovered: ["M4-G2", "M6-G1", "M6-G2", "M6-G3"],
    closesFinding: "A05",
    ownerDecisionOD02: "LINUX_RELEASE_TARGET_OS_CONTAINMENT",
    executionAuthorized: false,
    executedOnTargetHardware: false,
    productionCalibrated: false,
    hardware: {
      ramGiB: 8,
      minimumFreeRamMiB: 2048,
      minimumLogicalCpus: 4,
      acPowerRequired: true,
    },
    containment: {
      memoryMaxBytes: 268435456,
      swapMaxBytes: 0,
      pidsMax: 32,
      wallMs: 45000,
      failClosedWhenRequired: true,
      processGroupKillAndEsrchVerified: true,
      composeServiceName: "region-worker",
      apiInProcessDispatchDisabledInCompose: true,
    },
    isolation: {
      containerPrefix: "stressforge-s9-m6-",
      forbiddenOwnerContainers: ["stressforge-dev-*", "sf-qa-p1-*"],
      forbiddenOwnerPorts: [3000, 5001],
      pgPort: 5562,
      redisPort: 6396,
      databaseName: "sf_s9_m6_e2e",
      preservesFrozenHostDist: true,
      jestRunInBand: true,
      noAutomaticRetry: true,
    },
    phases: [
      "Phase A (M4-G2): Real-PG V2 all-five extensions CRUD/revision/duplicate/idempotent-run/9-views/compare/JSON+PDF/V1-compat",
      "Phase B (M6-G1 & M6-G2): Guest/5-role 404 isolation, logout/suspension, CSRF/CORS, real Throttler 429, adversarial V2 admission, PG slot lease fencing, crash/shutdown/DB-outage recovery",
      "Phase C (M6-G3 / A05): Real Linux container (--memory=256m --memory-swap=256m --pids-limit=32) kernel cgroup verification, fail-closed refusal, legitimate V2 run, native Buffer OOM kill, fork-bomb block, spin hang + parent responsiveness, grandchild ESRCH zero-survivor proof",
    ],
    baselines: baselinePins,
    pins,
  };

  const outPath = path.join(dir, "m6-containment-protocol.proposed.json");
  const json = JSON.stringify(protocol, null, 2) + "\n";
  fs.writeFileSync(outPath, json, "utf8");
  const protoSha = crypto.createHash("sha256").update(json).digest("hex");
  const verified = verifyProtocolObject(protocol);

  // 8 negative protocol mutation checks
  const mutations = [
    ["RELAX_RAM_FLOOR", (p) => { p.hardware.minimumFreeRamMiB = 1024; }],
    ["RELAX_WORKER_MEMORY_CAP", (p) => { p.containment.memoryMaxBytes = 536870912; }],
    ["ALLOW_WORKER_SWAP", (p) => { p.containment.swapMaxBytes = 67108864; }],
    ["RELAX_WORKER_PIDS", (p) => { p.containment.pidsMax = 64; }],
    ["DISABLE_FAIL_CLOSED", (p) => { p.containment.failClosedWhenRequired = false; }],
    ["COLLIDE_OWNER_PORT_5001", (p) => { p.isolation.pgPort = 5001; }],
    ["MUTATE_HOST_DIST", (p) => { p.isolation.preservesFrozenHostDist = false; }],
    ["CORRUPT_SOURCE_PIN", (p) => { p.pins[0].sha256 = "0".repeat(64); }],
  ];
  let rejected = 0;
  for (const [name, mutate] of mutations) {
    const copy = structuredClone(protocol);
    mutate(copy);
    let threw = false;
    try {
      verifyProtocolObject(copy);
    } catch {
      threw = true;
    }
    assert.equal(threw, true, `Negative mutation ${name} was not rejected!`);
    rejected += 1;
  }

  const report = {
    scope: "OFF03_M6_PROTOCOL_VERIFICATION",
    verifiedUtc: new Date().toISOString(),
    protocolSha256: protoSha,
    ...verified,
    negativeMutationsRejected: rejected,
  };
  fs.writeFileSync(
    path.join(dir, "protocol-verification.json"),
    JSON.stringify(report, null, 2) + "\n",
    "utf8",
  );
  console.log(JSON.stringify(report, null, 2));
}
