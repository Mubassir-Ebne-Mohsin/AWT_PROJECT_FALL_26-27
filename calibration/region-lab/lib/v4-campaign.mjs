import { createV3Orchestrator } from "./v3-campaign.mjs";
import * as method from "./v4-method.mjs";
import * as adapter from "./model-adapter-v4.mjs";

// Keep the shared orchestration and measured-v3 numerical algorithm; only the
// physical methodology, profile/prediction version and persisted bindings change.
export function createV4Orchestrator(overrides = {}) {
  return createV3Orchestrator({
    isV3: method.isV4,
    validateV3Profiles: method.validateV4Profiles,
    pilotCells: method.pilotCellsV4,
    initialFitCells: method.initialFitCellsV4,
    deriveValidationCells: method.deriveValidationCellsV4,
    pilotValidity: method.pilotValidityV4,
    fitCellV3: adapter.fitCellV4,
    buildMeasuredInput: adapter.buildMeasuredInputV4,
    predictV3: adapter.predictV4,
    ...overrides,
  }, 4);
}

export async function campaignV4(runId) { return createV4Orchestrator().campaign(runId); }
export async function analyzeRunV4(runId) { return createV4Orchestrator().analyzeRun(runId); }
export async function mainV4(args = []) { return createV4Orchestrator().main(args); }
