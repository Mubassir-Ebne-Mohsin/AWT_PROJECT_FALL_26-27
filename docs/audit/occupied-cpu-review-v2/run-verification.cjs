"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const cp = require("node:child_process");

const repoRoot = path.resolve(__dirname, "../../..");
const backendDir = path.join(repoRoot, "nest-boilerplate", "nest-boilerplate");
const baselinePath = path.join(
  repoRoot,
  "docs/audit/region-lab-calibration-2026-11-28/antigravity-occupied-cpu-assignment-baseline.json",
);
const reviewPath = path.join(
  repoRoot,
  "docs/audit/region-lab-calibration-2026-11-28/antigravity-occupied-cpu-review.txt",
);
const outPath = path.join(__dirname, "verification-results.json");

function sha256File(absPath) {
  return crypto.createHash("sha256").update(fs.readFileSync(absPath)).digest("hex");
}

function checkBaselines() {
  const baseline = JSON.parse(fs.readFileSync(baselinePath, "utf8"));
  const files = {};
  for (const [relPath, expected] of Object.entries(baseline.hashes)) {
    const actual = sha256File(path.join(repoRoot, relPath));
    files[relPath] = { expected, actual, match: actual === expected };
  }
  const actualReview = sha256File(reviewPath);
  return {
    head: baseline.head,
    review: {
      expected: baseline.reviewSha256,
      actual: actualReview,
      match: actualReview === baseline.reviewSha256,
    },
    files,
    allMatch:
      actualReview === baseline.reviewSha256 &&
      Object.values(files).every((entry) => entry.match),
  };
}

function runProcess(args, cwd, extraEnv = {}) {
  const res = cp.spawnSync(process.execPath, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...extraEnv },
    timeout: 120000,
    maxBuffer: 4 * 1024 * 1024,
    windowsHide: true,
  });
  return {
    status: res.status,
    stdout: res.stdout || "",
    stderr: res.stderr || "",
    error: res.error ? String(res.error) : null,
  };
}

function parseJestJson(stdout) {
  const start = stdout.indexOf("{");
  const end = stdout.lastIndexOf("}");
  if (start < 0 || end < start) return null;
  try {
    return JSON.parse(stdout.slice(start, end + 1));
  } catch {
    return null;
  }
}

const preBaselines = checkBaselines();
if (!preBaselines.allMatch) {
  throw new Error("Baseline hash mismatch before running verification");
}

// 1. Existing unchanged occupied-cpu.spec.ts (read-only regression)
const existingEngineRun = runProcess(
  [
    "--max-old-space-size=256",
    "node_modules/jest/bin/jest.js",
    "--config",
    "test/jest-occupied-fault.json",
    "--runInBand",
    "--no-cache",
    "--json",
  ],
  backendDir,
);
const existingEngineJson = parseJestJson(existingEngineRun.stdout);

// 2. Existing unchanged calibration occupied-cpu-r1.test.mjs
const existingTraceRun = runProcess(
  [
    "--max-old-space-size=192",
    "--test",
    "--test-reporter=tap",
    "calibration/region-lab/test/occupied-cpu-r1.test.mjs",
  ],
  repoRoot,
);

// 3. New occupied-cpu-review-v2.spec.ts
const newSuiteRun = runProcess(
  [
    "--max-old-space-size=256",
    "node_modules/jest/bin/jest.js",
    "--config",
    "test/occupied-cpu-review-v2/jest.config.json",
    "--runInBand",
    "--no-cache",
    "--json",
  ],
  backendDir,
);
const newSuiteJson = parseJestJson(newSuiteRun.stdout);

// 4. Deliberate in-memory fault checks (zero edits on disk)
const faultSpecs = [
  {
    fault: "drain_bug",
    testNamePattern: "drain cutoff accounts only currently owned slots",
    expectedAssertionSubstring: "Invalid utilization",
  },
  {
    fault: "skip_owned_drain",
    testNamePattern: "drain cutoff accounts only currently owned slots",
    expectedAssertionSubstring: "Expected: 0.035",
  },
  {
    fault: "hold_children",
    testNamePattern: "replicas release both occupied bindings",
    expectedAssertionSubstring: "Expected:",
  },
  {
    fault: "double_release",
    testNamePattern: "outage after CPU release while calls await children",
    expectedAssertionSubstring: "Occupied slot released twice",
  },
];

const faults = [];
for (const spec of faultSpecs) {
  const r = runProcess(
    [
      "--max-old-space-size=256",
      "node_modules/jest/bin/jest.js",
      "--config",
      "test/occupied-cpu-review-v2/jest.config.json",
      "--runInBand",
      "--no-cache",
      "--json",
      "--testNamePattern",
      spec.testNamePattern,
    ],
    backendDir,
    { SF_OCCUPIED_V2_FAULT: spec.fault },
  );
  const parsed = parseJestJson(r.stdout);
  const injected = r.stderr.includes("OCCUPIED_V2_FAULT_INJECTED:" + spec.fault);
  const assertions = parsed?.testResults?.[0]?.assertionResults ?? [];
  const failedTests = assertions.filter((a) => a.status === "failed");
  const failureMessages = failedTests.flatMap((a) =>
    (a.failureMessages || []).map((m) => m.slice(0, 600)),
  );
  const matchedExpected = failureMessages.some((m) =>
    m.includes(spec.expectedAssertionSubstring),
  );
  faults.push({
    fault: spec.fault,
    testNamePattern: spec.testNamePattern,
    exitCode: r.status,
    injected,
    failedTestNames: failedTests.map((a) => a.fullName),
    numFailedTests: parsed?.numFailedTests ?? null,
    numTotalTests: parsed?.numTotalTests ?? null,
    matchedExpectedAssertion: matchedExpected,
    failureMessages,
    detectedAsIntended:
      r.status !== 0 &&
      injected &&
      (parsed?.numFailedTests ?? 0) >= 1 &&
      matchedExpected,
  });
}

// 5. Scoped TypeScript check
const typecheckRun = runProcess(
  [
    "--max-old-space-size=320",
    "node_modules/typescript/bin/tsc",
    "--project",
    "test/occupied-cpu-review-v2/tsconfig.json",
  ],
  backendDir,
);

// 6. Scoped ESLint check
const lintRun = runProcess(
  [
    "--max-old-space-size=320",
    "node_modules/eslint/bin/eslint.js",
    "--config",
    "test/occupied-cpu-review-v2/eslint.config.cjs",
    "--max-warnings=0",
    "src/modules/region-lab/engine/occupied-cpu-review-v2/occupied-cpu-review-v2-component-engine.ts",
    "src/modules/region-lab/engine/occupied-cpu-review-v2/occupied-cpu-review-v2-engine.ts",
    "test/occupied-cpu-review-v2/occupied-cpu-review-v2.spec.ts",
  ],
  backendDir,
);

const postBaselines = checkBaselines();

const createdFiles = [
  "nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/occupied-cpu-review-v2/occupied-cpu-review-v2-component-engine.ts",
  "nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/occupied-cpu-review-v2/occupied-cpu-review-v2-engine.ts",
  "nest-boilerplate/nest-boilerplate/test/occupied-cpu-review-v2/occupied-cpu-review-v2.spec.ts",
  "nest-boilerplate/nest-boilerplate/test/occupied-cpu-review-v2/occupied-cpu-review-v2-transform.cjs",
  "nest-boilerplate/nest-boilerplate/test/occupied-cpu-review-v2/jest.config.json",
  "nest-boilerplate/nest-boilerplate/test/occupied-cpu-review-v2/tsconfig.json",
  "nest-boilerplate/nest-boilerplate/test/occupied-cpu-review-v2/eslint.config.cjs",
  "docs/audit/occupied-cpu-review-v2/run-verification.cjs",
];

const createdHashes = Object.fromEntries(
  createdFiles.map((rel) => [rel, sha256File(path.join(repoRoot, rel))]),
);

const audit = {
  kind: "occupied-cpu-review-v2-synthetic-engineering",
  generatedAt: new Date().toISOString(),
  physicalMeasurementAuthorized: false,
  physicalMeasurementsExecuted: false,
  stage8Complete: false,
  baselines: {
    preRunAllMatch: preBaselines.allMatch,
    postRunAllMatch: postBaselines.allMatch,
    review: postBaselines.review,
    files: postBaselines.files,
  },
  suites: {
    existingOccupiedCpuEngine: {
      exitCode: existingEngineRun.status,
      numTotalTests: existingEngineJson?.numTotalTests ?? null,
      numPassedTests: existingEngineJson?.numPassedTests ?? null,
      numFailedTests: existingEngineJson?.numFailedTests ?? null,
    },
    existingOccupiedCpuTrace: {
      exitCode: existingTraceRun.status,
      summary: existingTraceRun.stdout
        .split(/\r?\n/)
        .filter((line) => /^# (tests|pass|fail) /.test(line)),
    },
    newOccupiedCpuReviewV2: {
      exitCode: newSuiteRun.status,
      numTotalTests: newSuiteJson?.numTotalTests ?? null,
      numPassedTests: newSuiteJson?.numPassedTests ?? null,
      numFailedTests: newSuiteJson?.numFailedTests ?? null,
      testNames: (
        newSuiteJson?.testResults?.[0]?.assertionResults ?? []
      ).map((a) => ({ fullName: a.fullName, status: a.status })),
    },
  },
  faults,
  typecheck: {
    exitCode: typecheckRun.status,
    output: (typecheckRun.stdout + typecheckRun.stderr).trim(),
  },
  lint: {
    exitCode: lintRun.status,
    output: (lintRun.stdout + lintRun.stderr).trim(),
  },
  createdHashes,
};

fs.writeFileSync(outPath, JSON.stringify(audit, null, 2) + "\n", "utf8");

const allPassed =
  audit.baselines.preRunAllMatch &&
  audit.baselines.postRunAllMatch &&
  audit.suites.existingOccupiedCpuEngine.exitCode === 0 &&
  audit.suites.existingOccupiedCpuTrace.exitCode === 0 &&
  audit.suites.newOccupiedCpuReviewV2.exitCode === 0 &&
  audit.faults.every((f) => f.detectedAsIntended) &&
  audit.typecheck.exitCode === 0 &&
  audit.lint.exitCode === 0;

console.log(
  JSON.stringify(
    {
      allPassed,
      existingEngine: audit.suites.existingOccupiedCpuEngine,
      existingTrace: audit.suites.existingOccupiedCpuTrace,
      newV2: {
        exitCode: audit.suites.newOccupiedCpuReviewV2.exitCode,
        passed: audit.suites.newOccupiedCpuReviewV2.numPassedTests,
        total: audit.suites.newOccupiedCpuReviewV2.numTotalTests,
      },
      faults: audit.faults.map((f) => ({
        fault: f.fault,
        exitCode: f.exitCode,
        injected: f.injected,
        matchedExpectedAssertion: f.matchedExpectedAssertion,
        detectedAsIntended: f.detectedAsIntended,
      })),
      typecheckExitCode: audit.typecheck.exitCode,
      lintExitCode: audit.lint.exitCode,
      baselinesMatch: audit.baselines.postRunAllMatch,
    },
    null,
    2,
  ),
);

if (!allPassed) process.exitCode = 1;
