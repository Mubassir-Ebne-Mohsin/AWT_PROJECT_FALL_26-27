import { Injectable } from "@nestjs/common";
import { DesignsService } from "@/modules/designs/designs.service";
import { RunsService } from "@/modules/designs/runs.service";
import { currentSimulationRun } from "@/modules/designs/current-run";
import { MODEL_VERSION, Snapshot } from "@/common/contracts/phase2/graph.schema";
import { InvestigationBinding } from "@/common/contracts/phase3/ai-investigation.schema";
import { InvestigationStored } from "@/common/contracts/phase3/investigation-lifecycle.schema";
import { AppException } from "@/common/errors";
export const INVESTIGATION_SOURCE = Symbol("INVESTIGATION_SOURCE");
export interface InvestigationSource {
  load(owner: string, designId: string, request: { expectedRevision: number; runId: string }): Promise<{
    binding: InvestigationBinding; snapshot: Snapshot; summary: InvestigationStored["summary"];
  }>;
}
@Injectable()
export class CurrentInvestigationSource implements InvestigationSource {
  constructor(private readonly designs: DesignsService, private readonly runs: RunsService) {}
  async load(owner: string, designId: string, request: { expectedRevision: number; runId: string }) {
    const { design, run, summary } = await currentSimulationRun(this.designs, this.runs, owner, designId, request);
    if (run.engineVersion !== MODEL_VERSION) throw new AppException("CONFLICT", "Run the current model before investigating", { reason: "ENGINE_VERSION" });
    return {
      binding: { domain: "stressforge-v1" as const, designId, runId: run.id, revision: design.revision, engineVersion: run.engineVersion, inputHash: run.fingerprint },
      snapshot: { schemaVersion: design.schemaVersion, graph: design.graph, traffic: design.traffic },
      summary: { p95: summary.p95, errorRate: summary.errorRate, maxRho: summary.maxRho, nodes: summary.nodes },
    };
  }
}
