#!/usr/bin/env node
/** Read-only verifier & owner-gated launcher for Stage 8 M4 V5 calibration protocol. */
import { loadProtocolV5, sourceManifestV5, createV5Orchestrator } from "./lib/v5-campaign.mjs";
import { pilotCellsV5, initialFitCellsV5 } from "./lib/v5-method.mjs";

const args = process.argv.slice(2);
const cmd = args[0] ?? "--verify-protocol";

try {
  if (cmd === "--verify-protocol") {
    const loaded = loadProtocolV5({ requireApproval: false });
    const sources = sourceManifestV5();
    const pilots = pilotCellsV5(loaded.protocol);
    const fits = initialFitCellsV5(loaded.protocol);
    console.log(JSON.stringify({
      format: "stressforge-region-v5-protocol-verification",
      protocolId: loaded.protocol.id,
      protocolSha256: loaded.protocolSha256,
      sourceManifestSha256: sources.sha256,
      sourceCount: Object.keys(sources.files).length,
      approvalPresent: loaded.approval !== null,
      approvalAuthorized: loaded.approval?.measurementExecution === "explicitly_authorized" && loaded.approval?.protocolSha256 === loaded.protocolSha256,
      initialPilotCount: pilots.length,
      initialFitCount: fits.length,
      derivedValidationCount: 132,
      maximumTotalCells: 148,
      verified: true,
    }, null, 2));
  } else if (cmd === "--verify-run") {
    const runId = args[1];
    if (!runId) throw new Error("V5_CLI_RUN_ID_REQUIRED");
    const orch = createV5Orchestrator();
    const report = orch.analyzeRun(runId);
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.status === "pass" ? 0 : report.status === "fail" ? 1 : 2;
  } else if (cmd === "--run") {
    const runId = args[1];
    if (!runId) throw new Error("V5_CLI_RUN_ID_REQUIRED");
    // Strict owner-approval gate: refuses unless exact owner-signed approval.v5.json matches protocolSha256!
    loadProtocolV5({ requireApproval: true });
    const orch = createV5Orchestrator();
    const { exitCode, report } = await orch.campaign(runId);
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = exitCode;
  } else {
    throw new Error("V5_CLI_UNKNOWN_COMMAND:" + cmd);
  }
} catch (err) {
  console.error(JSON.stringify({ ok: false, error: err?.message ?? String(err) }, null, 2));
  process.exitCode = 1;
}
