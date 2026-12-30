import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";

const REPO = path.resolve(import.meta.dirname, "../../..");
const REGISTER_PATH = path.join(
  REPO,
  "docs/audit/s9-remaining-execution-plan-20261213/execution-register.proposed.json",
);
const PLAN_PATH = path.join(
  REPO,
  "docs/REGION-LAB-STAGE9-REMAINING-EXECUTION-PLAN-2026-12-13.md",
);
const OUT_PATH = path.join(
  REPO,
  "docs/audit/s9-remaining-execution-plan-20261213/plan-verification.json",
);

const sha256File = (relPath) => {
  const full = path.join(REPO, relPath);
  const buf = fs.readFileSync(full);
  return {
    bytes: buf.length,
    sha256: crypto.createHash("sha256").update(buf).digest("hex"),
  };
};

const REQUIRED_MILESTONES = [
  "S9-M1",
  "S9-M2",
  "S9-M3",
  "S9-M4",
  "S9-M5",
  "S9-M6",
  "S9-M7",
];

const REQUIRED_REMAINING_GATES = [
  "M4-G1",
  "M4-G2",
  "M5-G1",
  "M5-G2",
  "M6-G1",
  "M6-G2",
  "M6-G3",
  "M7-G1",
  "M7-G2",
  "M7-G3",
  "M7-G4",
];

function fail(code, message) {
  const err = new Error(`${code}: ${message}`);
  err.code = code;
  return err;
}

export function validateExecutionRegister(reg, { planText, v20ResultJson, liveFileChecks = false } = {}) {
  if (!reg || typeof reg !== "object") throw fail("INVALID_REGISTER", "Register must be an object");
  if (reg.format !== "stressforge-stage9-remaining-execution-register-v1") {
    throw fail("INVALID_FORMAT", `Unexpected format ${reg.format}`);
  }

  // 1. Authority state & fixed 7-milestone boundary
  const auth = reg.authorityState;
  if (!auth) throw fail("MISSING_AUTHORITY", "authorityState missing");
  if (auth.planStatus !== "FROZEN_PLANNING_BASELINE_NOT_EXECUTABLE") {
    throw fail("AUTHORITY_STATUS_INVALID", `Unexpected planStatus ${auth.planStatus}`);
  }
  if (auth.executionAuthorized !== false || auth.physicalExecutionAuthorized !== false || auth.receiptActivated !== false) {
    throw fail("PREMATURE_EXECUTION_AUTHORIZATION", "Planning baseline must not authorize execution or activate receipts");
  }
  if (auth.stage8Complete !== true || auth.stage9Complete !== false || auth.productionCalibrated !== false) {
    throw fail("MILESTONE_AUTHORITY_MISMATCH", "Must keep Stage 8 COMPLETE, Stage 9 INCOMPLETE, productionCalibrated:false");
  }
  if (auth.activeMilestone !== "S9-M4") {
    throw fail("ACTIVE_MILESTONE_MISMATCH", `Expected activeMilestone S9-M4, got ${auth.activeMilestone}`);
  }
  if (JSON.stringify(auth.fixedMilestoneIds) !== JSON.stringify(REQUIRED_MILESTONES)) {
    throw fail("INVENTED_OR_MISSING_MILESTONE", "Fixed seven-milestone ledger S9-M1..S9-M7 must not be altered");
  }

  // 2. Verified V20 & Stage 8 baseline checks
  const s8 = reg.verifiedBaseline?.stage8;
  if (!s8 || s8.status !== "COMPLETE" || s8.productionCalibrated !== false || s8.doNotRepeat !== true) {
    throw fail("STAGE8_BASELINE_INVALID", "Stage 8 baseline must remain COMPLETE, uncalibrated, doNotRepeat");
  }
  if (s8.sourceManifestSha256 !== "3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183") {
    throw fail("STAGE8_MANIFEST_MISMATCH", "Stage 8 manifest pin mismatch");
  }
  const v20 = reg.verifiedBaseline?.v20RuntimeLoadQualification;
  if (!v20) throw fail("V20_BASELINE_MISSING", "V20 baseline missing");
  if (
    v20.runId !== "s9-m4-workload-v20-20261213-screen1" ||
    v20.packetSha256 !== "50643b7d7995e9fcf9b2d38360a94537dd61c7deb996bd3502b05d9350f651fb" ||
    v20.cellsPassed !== 14 ||
    v20.cellsRequired !== 14 ||
    v20.overheadPairsPassed !== 3 ||
    v20.attemptConsumed !== true ||
    v20.doNotRepeat !== true ||
    v20.runtimeQualified !== true ||
    v20.acceptance !== false ||
    v20.productionCalibrated !== false
  ) {
    throw fail("V20_BASELINE_CORRUPTED", "V20 consumed runtime/load qualification invariants violated");
  }
  if (v20ResultJson) {
    if (
      v20.packetSha256 !== v20ResultJson.packetSha256 ||
      v20.runId !== v20ResultJson.runId ||
      Math.abs(v20.minimumAvailableMiB - v20ResultJson.minimumAvailableMiB) > 1e-9 ||
      v20.cellsPassed !== v20ResultJson.cellsPassed ||
      v20.overheadPairsPassed !== v20ResultJson.overheadPairsPassed
    ) {
      throw fail("V20_DISK_DRIFT", "Register V20 metrics drift from result-verification.json");
    }
  }

  // 3. Host safety limits — zero weakening permitted
  const lim = reg.hostConstraintsAndSafetyLimits;
  if (!lim) throw fail("MISSING_SAFETY_LIMITS", "hostConstraintsAndSafetyLimits missing");
  if (lim.laptopRamGiB !== 8) throw fail("UNSUPPORTED_HARDWARE_ASSUMPTION", "Must assume 8 GiB RAM laptop");
  if (lim.minimumAvailableRamMiB < 2048) throw fail("WEAKENED_RAM_LIMIT", "minimumAvailableRamMiB must stay >= 2048");
  if (lim.minimumLogicalCpus < 4) throw fail("WEAKENED_CPU_LIMIT", "minimumLogicalCpus must stay >= 4");
  if (lim.acPowerRequired !== true) throw fail("WEAKENED_POWER_LIMIT", "AC power must remain required");
  if (lim.workerJobCommitBytes > 268435456) throw fail("WEAKENED_JOB_COMMIT_LIMIT", "workerJobCommitBytes must stay <= 256 MiB");
  if (lim.workerJobProcessLimit > 32) throw fail("WEAKENED_JOB_PROCESS_LIMIT", "workerJobProcessLimit must stay <= 32");
  if (lim.workerWallBudgetMs > 45000) throw fail("WEAKENED_WALL_LIMIT", "workerWallBudgetMs must stay <= 45000 ms");
  if (lim.generatorLagP99MaxMs > 5 || lim.generatorLagMaxMs > 50) {
    throw fail("WEAKENED_TIMING_LIMIT", "Generator lag bounds must stay p99<=5ms, max<=50ms");
  }
  if (lim.resourceGapMaxMs > 1000 || lim.powerGapMaxMs > 2000 || lim.powerHelperMaxMs > 1000) {
    throw fail("WEAKENED_MONITORING_LIMIT", "Host resource/power gap bounds must not be weakened");
  }
  if (
    lim.noAutomaticRetry !== true ||
    lim.noPartialResume !== true ||
    lim.noBestRunSelection !== true ||
    lim.noCampaignSplicing !== true ||
    lim.preserveFailedEvidence !== true ||
    lim.noCloudOrHardwareUpgradeAssumed !== true ||
    lim.noSecuritySoftwareDisabled !== true
  ) {
    throw fail("WEAKENED_DISCIPLINE_POLICY", "Retry/resume/splicing/preservation/security policies must stay strict");
  }
  if (!Array.isArray(lim.forbiddenOwnerPorts) || !lim.forbiddenOwnerPorts.includes(3000) || !lim.forbiddenOwnerPorts.includes(5001)) {
    throw fail("OWNER_PORTS_UNPROTECTED", "Owner ports 3000 and 5001 must be explicitly forbidden");
  }

  // 4. Live pinned file verification (when requested)
  if (liveFileChecks) {
    if (!Array.isArray(reg.pinnedBaselineDocuments) || reg.pinnedBaselineDocuments.length < 18) {
      throw fail("INSUFFICIENT_PINS", "Expected at least 18 pinned baseline documents");
    }
    for (const pin of reg.pinnedBaselineDocuments) {
      const actual = sha256File(pin.path);
      if (actual.bytes !== pin.bytes || actual.sha256 !== pin.sha256) {
        throw fail("BASELINE_PIN_MISMATCH", `Pin mismatch for ${pin.path}: expected ${pin.sha256}, got ${actual.sha256}`);
      }
    }
  }

  // 5. Mandatory gate coverage (M4-G1..M7-G4)
  if (!Array.isArray(reg.remainingGates)) throw fail("MISSING_GATES", "remainingGates missing");
  const gateIds = reg.remainingGates.map((g) => g.gateId);
  if (new Set(gateIds).size !== gateIds.length) {
    throw fail("DUPLICATE_GATE_ID", "Duplicate gateId found");
  }
  for (const reqGate of REQUIRED_REMAINING_GATES) {
    if (!gateIds.includes(reqGate)) {
      throw fail("MISSING_MANDATORY_GATE", `Mandatory gate ${reqGate} is missing`);
    }
  }
  const openMilestones = new Set(["S9-M4", "S9-M5", "S9-M6", "S9-M7"]);
  const gateMap = new Map();
  for (const g of reg.remainingGates) {
    if (!openMilestones.has(g.milestone)) {
      throw fail("INVALID_GATE_MILESTONE", `Gate ${g.gateId} references invalid milestone ${g.milestone}`);
    }
    if (!g.completionArtifact || !g.governingContractCriteria || !g.requiredEnvironment) {
      throw fail("INCOMPLETE_GATE_SPEC", `Gate ${g.gateId} missing required fields`);
    }
    const totalAssignments =
      (g.assignedInvocationIds?.length ?? 0) +
      (g.assignedOfflineIds?.length ?? 0) +
      (g.assignedManualIds?.length ?? 0);
    if (totalAssignments === 0) {
      throw fail("ORPHAN_GATE", `Gate ${g.gateId} has no assigned invocation, offline task, or manual check`);
    }
    gateMap.set(g.gateId, g);
  }

  // 6. Standalone invocation register, DAG order, isolation & unsafe consolidation guards
  if (!Array.isArray(reg.standaloneInvocations) || reg.standaloneInvocations.length === 0) {
    throw fail("MISSING_INVOCATIONS", "standaloneInvocations missing");
  }
  const invMap = new Map();
  const offlineIds = new Set((reg.offlineWorkstreams ?? []).map((o) => o.id));
  const decisionIds = new Set((reg.unresolvedOwnerDecisions ?? []).map((d) => d.id));
  const coveredByInvocations = new Set();

  for (let idx = 0; idx < reg.standaloneInvocations.length; idx++) {
    const inv = reg.standaloneInvocations[idx];
    if (invMap.has(inv.id)) throw fail("DUPLICATE_INVOCATION_ID", `Duplicate invocation ${inv.id}`);
    if (inv.order !== idx + 1) throw fail("NON_SEQUENTIAL_ORDER", `Invocation ${inv.id} order must be ${idx + 1}`);
    if (inv.readyToExecute !== false) {
      throw fail("PREMATURE_READY_TO_EXECUTE", `Invocation ${inv.id} cannot be readyToExecute:true in frozen planning baseline`);
    }
    if (!["needs_implementation", "partial_needs_extension"].includes(inv.launcherStatus)) {
      throw fail("INVALID_LAUNCHER_STATUS", `Invocation ${inv.id} has invalid launcherStatus ${inv.launcherStatus}`);
    }
    if (!inv.evidenceBasedResourceNeeds || inv.evidenceBasedResourceNeeds.minimumAvailableRamMiB < 2048) {
      throw fail("INVOCATION_WEAKENED_RAM", `Invocation ${inv.id} weakened RAM gate below 2048 MiB`);
    }
    if (inv.evidenceBasedResourceNeeds.acPowerRequired !== true) {
      throw fail("INVOCATION_WEAKENED_AC", `Invocation ${inv.id} must require AC power`);
    }
    if (
      inv.evidenceBasedResourceNeeds.workerJobCommitBytes > 268435456 ||
      inv.evidenceBasedResourceNeeds.workerJobProcessLimit > 32
    ) {
      throw fail("INVOCATION_WEAKENED_CONTAINMENT", `Invocation ${inv.id} weakened containment limits`);
    }

    // Forbidden owner port / resource scan in invocation target ports/services
    const portText = `${inv.servicesProcessesPorts?.ports ?? ""} ${inv.servicesProcessesPorts?.services ?? ""}`;
    if (/(?<!never\s)(?<!\/)\b(3000|5001)\b/.test(portText.replace(/never\s+3000\/5001/gi, ""))) {
      throw fail("FORBIDDEN_OWNER_PORT_TARGETED", `Invocation ${inv.id} targets forbidden owner port 3000 or 5001`);
    }

    // Dependency checks (strictly earlier order -> acyclic DAG)
    for (const dep of inv.dependsOnInvocations ?? []) {
      const prior = invMap.get(dep);
      if (!prior) {
        throw fail("DEPENDENCY_ORDER_VIOLATION", `Invocation ${inv.id} depends on non-prior or unknown invocation ${dep}`);
      }
    }
    for (const off of inv.dependsOnOfflineTasks ?? []) {
      if (!offlineIds.has(off)) throw fail("UNKNOWN_OFFLINE_DEP", `Invocation ${inv.id} references unknown offline task ${off}`);
    }
    for (const od of inv.dependsOnOwnerDecisions ?? []) {
      if (!decisionIds.has(od)) throw fail("UNKNOWN_DECISION_DEP", `Invocation ${inv.id} references unknown decision ${od}`);
    }

    // Unsafe consolidation guards
    const gates = inv.gatesCovered ?? [];
    if (gates.length === 0) throw fail("EMPTY_INVOCATION_GATES", `Invocation ${inv.id} covers zero gates`);
    for (const gId of gates) {
      if (!gateMap.has(gId)) throw fail("UNKNOWN_GATE_COVERED", `Invocation ${inv.id} covers unknown gate ${gId}`);
      coveredByInvocations.add(gId);
    }

    // Rule A: Physical numerical measurement (M4-G1) must NEVER be bundled with browser, security/crash, or build/rehearsal gates
    if (inv.evidenceClass === "physical_numerical_measurement" || gates.includes("M4-G1")) {
      const forbiddenWithNumerical = ["M4-G2", "M5-G1", "M5-G2", "M6-G1", "M6-G2", "M6-G3", "M7-G1", "M7-G2", "M7-G3"];
      if (gates.some((g) => forbiddenWithNumerical.includes(g))) {
        throw fail("UNSAFE_CONSOLIDATION_NUMERICAL", `Invocation ${inv.id} unsafely mixes M4-G1 physical measurement with non-measurement gates`);
      }
    }

    // Rule B: Measured canvas performance (M5-G1) must NEVER share an invocation with Docker/DB/security/build work
    if (gates.includes("M5-G1")) {
      const forbiddenWithCanvasPerf = ["M4-G1", "M6-G1", "M6-G2", "M6-G3", "M7-G1", "M7-G2", "M7-G3"];
      if (gates.some((g) => forbiddenWithCanvasPerf.includes(g))) {
        throw fail("UNSAFE_CONSOLIDATION_CANVAS_PERF", `Invocation ${inv.id} unsafely mixes M5-G1 canvas timing with Docker/disruptive/build work`);
      }
    }

    // Rule C: M7 serial production image builds (M7-G1) must NEVER share an invocation with M7 whole-stack rehearsal (M7-G3) on 8 GiB RAM
    if (gates.includes("M7-G1") && gates.includes("M7-G3")) {
      throw fail("UNSAFE_CONSOLIDATION_BUILD_AND_REHEARSAL", `Invocation ${inv.id} violates deploy/README.md 8 GiB rule by bundling M7-G1 builds with M7-G3 rehearsal`);
    }

    invMap.set(inv.id, inv);
  }

  // Every gate except offline-only M7-G4 must be covered by at least one invocation
  for (const g of reg.remainingGates) {
    if (g.gateId !== "M7-G4" && !coveredByInvocations.has(g.gateId)) {
      throw fail("UNASSIGNED_EXECUTION_GATE", `Execution gate ${g.gateId} is not covered by any standalone invocation`);
    }
    for (const invId of g.assignedInvocationIds ?? []) {
      const inv = invMap.get(invId);
      if (!inv || !inv.gatesCovered.includes(g.gateId)) {
        throw fail("GATE_INVOCATION_CROSSREF_MISMATCH", `Gate ${g.gateId} -> ${invId} cross-reference mismatch`);
      }
    }
  }

  // 7. Honest run-count reconciliation
  const rc = reg.honestRunCount;
  if (!rc) throw fail("MISSING_RUN_COUNT", "honestRunCount missing");
  if (rc.guaranteedTotalPromised !== false) {
    throw fail("FALSE_GUARANTEED_TOTAL", "Plan must never promise a guaranteed run total");
  }
  if (rc.plannedRemainingStandaloneBaseline !== reg.standaloneInvocations.length) {
    throw fail("RUN_COUNT_MISMATCH", `plannedRemainingStandaloneBaseline (${rc.plannedRemainingStandaloneBaseline}) !== standaloneInvocations.length (${reg.standaloneInvocations.length})`);
  }
  if (
    JSON.stringify(rc.plannedRemainingStandaloneIds) !==
    JSON.stringify(reg.standaloneInvocations.map((i) => i.id))
  ) {
    throw fail("RUN_IDS_MISMATCH", "plannedRemainingStandaloneIds must match standaloneInvocations order");
  }
  const maxConditionalDelta = (reg.unresolvedOwnerDecisions ?? []).reduce(
    (sum, d) => sum + (d.maxConditionalDelta ?? 0),
    0,
  );
  if (
    rc.conditionalStandaloneRange.min !== rc.plannedRemainingStandaloneBaseline ||
    rc.conditionalStandaloneRange.max !== rc.plannedRemainingStandaloneBaseline + maxConditionalDelta
  ) {
    throw fail("CONDITIONAL_RANGE_MISMATCH", "conditionalStandaloneRange does not reconcile with baseline + unresolvedOwnerDecisions deltas");
  }
  if (rc.offlineWorkstreamCount !== (reg.offlineWorkstreams ?? []).length) {
    throw fail("OFFLINE_COUNT_MISMATCH", "offlineWorkstreamCount mismatch");
  }
  if (rc.manualExploratorySessionCount !== (reg.manualAndBrowserSessions ?? []).length) {
    throw fail("MANUAL_COUNT_MISMATCH", "manualExploratorySessionCount mismatch");
  }

  // 8. Recommended next task boundary check
  const nextTask = reg.recommendedNextTask;
  if (!nextTask || nextTask.type !== "source_only" || nextTask.physicalExecutionAuthorizedByProceed !== false) {
    throw fail("INVALID_NEXT_TASK_BOUNDARY", "Recommended next task must not authorize physical execution via generic Proceed");
  }

  // 9. Cross-check readable Markdown plan anchors
  if (typeof planText === "string") {
    const requiredSnippets = [
      "50643b7d7995e9fcf9b2d38360a94537dd61c7deb996bd3502b05d9350f651fb",
      "s9-m4-workload-v20-20261213-screen1",
      "2,489.17 MiB",
      "INV-01",
      "INV-02",
      "INV-03",
      "INV-04",
      "INV-05",
      "OD-01",
      "OD-02",
      "OD-03",
      "OFF-01",
      "MAN-01",
      ...REQUIRED_REMAINING_GATES,
    ];
    for (const s of requiredSnippets) {
      if (!planText.includes(s)) {
        throw fail("MARKDOWN_DRIFT", `Readable plan missing required anchor "${s}"`);
      }
    }
  }

  return {
    ok: true,
    gatesVerified: reg.remainingGates.length,
    standaloneInvocationsVerified: reg.standaloneInvocations.length,
    conditionalRange: rc.conditionalStandaloneRange,
    offlineWorkstreamsVerified: reg.offlineWorkstreams.length,
    manualSessionsVerified: reg.manualAndBrowserSessions.length,
    unresolvedDecisionsVerified: reg.unresolvedOwnerDecisions.length,
    pinnedDocumentsVerified: reg.pinnedBaselineDocuments.length,
  };
}

function runNegativeChecks(baseReg, planText, v20ResultJson) {
  const cases = [
    {
      id: "NEG-01_MISSING_MANDATORY_GATE",
      expectedCode: "MISSING_MANDATORY_GATE",
      mutate: (r) => {
        r.remainingGates = r.remainingGates.filter((g) => g.gateId !== "M6-G3");
      },
    },
    {
      id: "NEG-02_INVENTED_EIGHTH_MILESTONE",
      expectedCode: "INVENTED_OR_MISSING_MILESTONE",
      mutate: (r) => {
        r.authorityState.fixedMilestoneIds.push("S9-M8");
      },
    },
    {
      id: "NEG-03_INCORRECT_RUN_COUNT",
      expectedCode: "RUN_COUNT_MISMATCH",
      mutate: (r) => {
        r.honestRunCount.plannedRemainingStandaloneBaseline = 4;
      },
    },
    {
      id: "NEG-04_FALSE_GUARANTEED_TOTAL",
      expectedCode: "FALSE_GUARANTEED_TOTAL",
      mutate: (r) => {
        r.honestRunCount.guaranteedTotalPromised = true;
      },
    },
    {
      id: "NEG-05_UNSAFE_CONSOLIDATION_NUMERICAL_WITH_SECURITY",
      expectedCode: "UNSAFE_CONSOLIDATION_NUMERICAL",
      mutate: (r) => {
        r.standaloneInvocations[0].gatesCovered.push("M6-G1");
      },
    },
    {
      id: "NEG-06_UNSAFE_CONSOLIDATION_BUILD_AND_REHEARSAL",
      expectedCode: "UNSAFE_CONSOLIDATION_BUILD_AND_REHEARSAL",
      mutate: (r) => {
        r.standaloneInvocations[3].gatesCovered.push("M7-G3");
      },
    },
    {
      id: "NEG-07_WEAKENED_RAM_GATE",
      expectedCode: "WEAKENED_RAM_LIMIT",
      mutate: (r) => {
        r.hostConstraintsAndSafetyLimits.minimumAvailableRamMiB = 1536;
      },
    },
    {
      id: "NEG-08_WEAKENED_GENERATOR_TIMING",
      expectedCode: "WEAKENED_TIMING_LIMIT",
      mutate: (r) => {
        r.hostConstraintsAndSafetyLimits.generatorLagP99MaxMs = 10;
      },
    },
    {
      id: "NEG-09_WEAKENED_JOB_COMMIT_CAP",
      expectedCode: "WEAKENED_JOB_COMMIT_LIMIT",
      mutate: (r) => {
        r.hostConstraintsAndSafetyLimits.workerJobCommitBytes = 536870912;
      },
    },
    {
      id: "NEG-10_PREMATURE_EXECUTION_AUTHORIZATION",
      expectedCode: "PREMATURE_EXECUTION_AUTHORIZATION",
      mutate: (r) => {
        r.authorityState.physicalExecutionAuthorized = true;
      },
    },
    {
      id: "NEG-11_AUTOMATIC_RETRY_OR_SPLICING_ENABLED",
      expectedCode: "WEAKENED_DISCIPLINE_POLICY",
      mutate: (r) => {
        r.hostConstraintsAndSafetyLimits.noCampaignSplicing = false;
      },
    },
    {
      id: "NEG-12_REUSE_CONSUMED_V20_RUN",
      expectedCode: "V20_BASELINE_CORRUPTED",
      mutate: (r) => {
        r.verifiedBaseline.v20RuntimeLoadQualification.doNotRepeat = false;
      },
    },
    {
      id: "NEG-13_TARGET_FORBIDDEN_OWNER_PORT",
      expectedCode: "FORBIDDEN_OWNER_PORT_TARGETED",
      mutate: (r) => {
        r.standaloneInvocations[1].servicesProcessesPorts.ports = "127.0.0.1:3000";
      },
    },
    {
      id: "NEG-14_PREMATURE_READY_TO_EXECUTE",
      expectedCode: "PREMATURE_READY_TO_EXECUTE",
      mutate: (r) => {
        r.standaloneInvocations[0].readyToExecute = true;
      },
    },
  ];

  const results = [];
  for (const c of cases) {
    const mutated = structuredClone(baseReg);
    c.mutate(mutated);
    let rejected = false;
    let actualCode = null;
    try {
      validateExecutionRegister(mutated, { planText, v20ResultJson, liveFileChecks: false });
    } catch (err) {
      rejected = true;
      actualCode = err.code ?? "UNKNOWN";
    }
    const passed = rejected && actualCode === c.expectedCode;
    results.push({
      id: c.id,
      expectedCode: c.expectedCode,
      actualCode,
      rejected,
      passed,
    });
  }
  return results;
}

function main() {
  const regRaw = fs.readFileSync(REGISTER_PATH, "utf8");
  const reg = JSON.parse(regRaw);
  const planText = fs.readFileSync(PLAN_PATH, "utf8");
  const v20ResultJson = JSON.parse(
    fs.readFileSync(
      path.join(REPO, "docs/audit/s9-m4-v20-screen1-result-20261213/result-verification.json"),
      "utf8",
    ),
  );

  const positive = validateExecutionRegister(reg, {
    planText,
    v20ResultJson,
    liveFileChecks: true,
  });
  const negativeChecks = runNegativeChecks(reg, planText, v20ResultJson);
  const allNegativePassed = negativeChecks.every((n) => n.passed);

  const registerHash = sha256File("docs/audit/s9-remaining-execution-plan-20261213/execution-register.proposed.json");
  const planHash = sha256File("docs/REGION-LAB-STAGE9-REMAINING-EXECUTION-PLAN-2026-12-13.md");
  const checkerHash = sha256File("docs/audit/s9-remaining-execution-plan-20261213/verify-execution-plan.mjs");

  const summary = {
    format: "stressforge-stage9-remaining-execution-plan-verification-v1",
    verifiedAt: new Date().toISOString(),
    scope: "SOURCE_ONLY_PLANNING_CONSISTENCY_CHECK_NOT_RUNTIME_OR_PHYSICAL_ACCEPTANCE",
    verified: positive.ok && allNegativePassed,
    executionAuthorized: false,
    stage9Complete: false,
    positive,
    negativeChecksSummary: {
      total: negativeChecks.length,
      passed: negativeChecks.filter((n) => n.passed).length,
      allPassed: allNegativePassed,
    },
    negativeChecks,
    artifactHashes: {
      executionRegister: {
        path: "docs/audit/s9-remaining-execution-plan-20261213/execution-register.proposed.json",
        ...registerHash,
      },
      readablePlan: {
        path: "docs/REGION-LAB-STAGE9-REMAINING-EXECUTION-PLAN-2026-12-13.md",
        ...planHash,
      },
      verifierScript: {
        path: "docs/audit/s9-remaining-execution-plan-20261213/verify-execution-plan.mjs",
        ...checkerHash,
      },
    },
  };

  fs.writeFileSync(OUT_PATH, JSON.stringify(summary, null, 2) + "\n", "utf8");
  console.log(JSON.stringify({ verified: summary.verified, positive: summary.positive, negativeChecksSummary: summary.negativeChecksSummary, artifactHashes: summary.artifactHashes }, null, 2));
  if (!summary.verified) {
    process.exit(1);
  }
}

main();
