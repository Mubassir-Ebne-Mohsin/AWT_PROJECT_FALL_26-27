"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.currentSimulationRun = currentSimulationRun;
const errors_1 = require("../../common/errors");
const fingerprint_1 = require("../../common/contracts/phase2/fingerprint");
async function currentSimulationRun(designs, runs, owner, id, request) {
    const design = await designs.owned(owner, id);
    designs.revision(design, request.expectedRevision);
    const run = await runs.get(owner, id, request.runId);
    if (run.kind !== "simulation" || run.status !== "completed" || run.result.kind !== "simulation")
        throw new errors_1.AppException("VALIDATION_FAILED", "This needs a completed test run", { reason: "RUN_NOT_USABLE" });
    const snapshot = { schemaVersion: design.schemaVersion, graph: design.graph, traffic: design.traffic };
    if (run.designRevision !== design.revision || run.fingerprint !== (0, fingerprint_1.inputFingerprint)(snapshot, run.engineVersion))
        throw new errors_1.AppException("VALIDATION_FAILED", "That run is not for the current saved design. Run the test again first.", { reason: "RUN_NOT_CURRENT" });
    return { design, run, summary: run.result.summary };
}
