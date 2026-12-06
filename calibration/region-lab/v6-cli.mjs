#!/usr/bin/env node
/** Read-only verifier & owner-gated launcher for Stage 8 M4 V6 calibration protocol. */
import { loadProtocolV6, sourceManifestV6, createV6Orchestrator } from "./lib/v6-campaign.mjs";
import { pilotCellsV6, initialFitCellsV6 } from "./lib/v6-method.mjs";

const args = process.argv.slice(2);
const cmd = args[0] ?? "--verify-protocol";

try {
  if (cmd === "--verify-protocol") {
    const loaded = loadProtocolV6({ requireApproval: false });
    const sources = sourceManifestV6();
    const pilots = pilotCellsV6(loaded.protocol);
    const fits = initialFitCellsV6(loaded.protocol);
    console.log(JSON.stringify({
      format: "stressforge-region-v6-protocol-verification",
      protocolId: loaded.protocol.id,
      protocolSha256: loaded.protocolSha256,
      sourceManifestSha256: sources.sha256,
      sourceCount: Object.keys(sources.files).length,
      approvalPresent: loaded.approval !== null,
      approvalAuthorized: loaded.approval?.measurementExecution === "explicitly_authorized" && loaded.approval?.protocolSha256 === loaded.protocolSha256,
      initialPilotCount: pilots.length,
      initialFitCount: fits.length,
      derivedValidationCount: 150,
      maximumTotalCells: 166,
      verified: true,
    }, null, 2));
  } else if (cmd === "--verify-run") {
    const runId = args[1];
    if (!runId) throw new Error("V6_CLI_RUN_ID_REQUIRED");
    const orch = createV6Orchestrator();
    const report = orch.analyzeRun(runId);
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.status === "pass" ? 0 : report.status === "fail" ? 1 : 2;
  } else if (cmd === "--run") {
    const runId = args[1];
    if (!runId) throw new Error("V6_CLI_RUN_ID_REQUIRED");
    loadProtocolV6({ requireApproval: true });
    const orch = createV6Orchestrator();
    const { exitCode, report } = await orch.campaign(runId);
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = exitCode;
  } else {
    throw new Error("V6_CLI_UNKNOWN_COMMAND:" + cmd);
  }
} catch (err) {
  console.error(JSON.stringify({ ok: false, error: err?.message ?? String(err) }, null, 2));
  process.exitCode = 1;
}
