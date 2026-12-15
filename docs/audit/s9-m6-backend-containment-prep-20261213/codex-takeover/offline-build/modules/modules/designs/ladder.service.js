"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.LadderService = exports.LADDER_MULTIPLIERS = void 0;
const common_1 = require("@nestjs/common");
const node_crypto_1 = require("node:crypto");
const errors_1 = require("../../common/errors");
const ladder_schema_1 = require("../../common/contracts/phase3/ladder.schema");
const current_run_1 = require("./current-run");
const designs_service_1 = require("./designs.service");
const runs_service_1 = require("./runs.service");
const budget_1 = require("../simulation/engine/budget");
const simulation_service_1 = require("../simulation/simulation.service");
const executor_error_1 = require("../simulation/worker/executor-error");
exports.LADDER_MULTIPLIERS = [2, 5, 10];
const measure = (s) => ({ verdict: s.verdict, p95: s.p95, errorRate: s.errorRate, maxRho: s.maxRho });
const limiter = (s) => {
    const node = s.bottleneckId ? s.nodes.find((n) => n.id === s.bottleneckId) : undefined;
    return node ? { id: node.id, label: node.label, type: node.type } : null;
};
let LadderService = class LadderService {
    designs;
    runs;
    simulation;
    constructor(designs, runs, simulation) {
        this.designs = designs;
        this.runs = runs;
        this.simulation = simulation;
    }
    async climb(owner, id, request, signal) {
        const { design, run, summary } = await (0, current_run_1.currentSimulationRun)(this.designs, this.runs, owner, id, request);
        const rungs = [{ multiplier: 1, rps: design.traffic.rps, status: "OK", measure: measure(summary), limiter: limiter(summary) }];
        const session = (0, node_crypto_1.randomUUID)();
        for (const [sequence, multiplier] of exports.LADDER_MULTIPLIERS.entries()) {
            if (signal.aborted)
                throw new errors_1.AppException("UNAVAILABLE", "The request was cancelled", { reason: "CANCELLED" });
            const rps = design.traffic.rps * multiplier;
            if (rps > budget_1.ENGINE_BOUNDS.maximumRps) {
                rungs.push({ multiplier, rps, status: "TOO_LARGE", measure: null, limiter: null });
                continue;
            }
            try {
                const result = await this.simulation.run(owner, { kind: "preview", snapshot: { schemaVersion: design.schemaVersion, graph: design.graph, traffic: { ...design.traffic, rps } } }, { editorSessionId: session, sequence, signal });
                rungs.push(result.preview ? { multiplier, rps, status: "OK", measure: measure(result.preview), limiter: limiter(result.preview) } : { multiplier, rps, status: "UNAVAILABLE", measure: null, limiter: null });
            }
            catch (error) {
                if (!(error instanceof executor_error_1.ExecutionError))
                    throw error;
                rungs.push({ multiplier, rps, status: "UNAVAILABLE", measure: null, limiter: null });
            }
        }
        return ladder_schema_1.ladderSchema.parse({ designId: design.id, runId: run.id, revision: design.revision, rungs });
    }
};
exports.LadderService = LadderService;
exports.LadderService = LadderService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [designs_service_1.DesignsService,
        runs_service_1.RunsService,
        simulation_service_1.SimulationService])
], LadderService);
