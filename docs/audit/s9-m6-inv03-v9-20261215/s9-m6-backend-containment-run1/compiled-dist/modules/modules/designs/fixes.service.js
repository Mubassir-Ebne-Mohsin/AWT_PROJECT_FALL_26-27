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
exports.FixesService = void 0;
const common_1 = require("@nestjs/common");
const node_crypto_1 = require("node:crypto");
const errors_1 = require("../../common/errors");
const current_run_1 = require("./current-run");
const fixes_schema_1 = require("../../common/contracts/phase3/fixes.schema");
const fixes_1 = require("../simulation/engine/fixes");
const designs_service_1 = require("./designs.service");
const runs_service_1 = require("./runs.service");
const simulation_service_1 = require("../simulation/simulation.service");
const executor_error_1 = require("../simulation/worker/executor-error");
const measure = (s) => ({ verdict: s.verdict, p95: s.p95, errorRate: s.errorRate, maxRho: s.maxRho });
let FixesService = class FixesService {
    designs;
    runs;
    simulation;
    constructor(designs, runs, simulation) {
        this.designs = designs;
        this.runs = runs;
        this.simulation = simulation;
    }
    async suggest(owner, id, request, signal) {
        const { design, run, summary } = await (0, current_run_1.currentSimulationRun)(this.designs, this.runs, owner, id, request);
        const baseline = measure(summary);
        const filter = request.filter ?? { exclude: [], preference: "default" };
        const hot = summary.bottleneckId ?? [...summary.nodes].filter((n) => n.type !== "client").sort((a, b) => b.rho - a.rho)[0]?.id ?? null;
        const limiterNode = design.graph.nodes.find((n) => n.id === hot);
        const base = {
            designId: design.id,
            runId: run.id,
            revision: design.revision,
            baseline,
            limiter: limiterNode ? { id: limiterNode.id, label: limiterNode.label, type: limiterNode.type } : null,
            filter,
        };
        if (summary.verdict === "pass")
            return fixes_schema_1.fixesSchema.parse({ ...base, status: "NOTHING_TO_FIX", suggestions: [], tried: 0, skipped: 0 });
        const all = (0, fixes_1.candidateFixes)(design.graph, design.traffic, hot);
        const candidates = (0, fixes_1.allowedCandidates)(all, filter);
        if (all.length && !candidates.length)
            return fixes_schema_1.fixesSchema.parse({ ...base, status: "ALL_EXCLUDED", suggestions: [], tried: 0, skipped: 0 });
        const session = (0, node_crypto_1.randomUUID)();
        const helpful = [];
        let tried = 0, skipped = 0;
        for (const [sequence, candidate] of candidates.entries()) {
            if (signal.aborted)
                throw new errors_1.AppException("UNAVAILABLE", "The request was cancelled", { reason: "CANCELLED" });
            try {
                const result = await this.simulation.run(owner, { kind: "preview", snapshot: { schemaVersion: design.schemaVersion, graph: candidate.graph, traffic: design.traffic } }, { editorSessionId: session, sequence, signal });
                if (!result.preview) {
                    skipped++;
                    continue;
                }
                tried++;
                const after = measure(result.preview);
                if ((0, fixes_1.improves)(baseline, after))
                    helpful.push({ id: candidate.id, kind: candidate.kind, title: candidate.title, detail: candidate.detail, assumption: candidate.assumption, after, graph: candidate.graph, effort: candidate.effort });
            }
            catch (error) {
                if (!(error instanceof executor_error_1.ExecutionError))
                    throw error;
                skipped++;
            }
        }
        const suggestions = (0, fixes_1.rankFor)(helpful, filter.preference).slice(0, fixes_1.MAX_SUGGESTIONS).map(({ effort: _effort, ...fix }) => fix);
        const status = suggestions.length ? "SUGGESTIONS" : tried === 0 && skipped > 0 ? "INCOMPLETE" : "NO_IMPROVEMENT_FOUND";
        return fixes_schema_1.fixesSchema.parse({ ...base, status, suggestions, tried, skipped });
    }
};
exports.FixesService = FixesService;
exports.FixesService = FixesService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [designs_service_1.DesignsService,
        runs_service_1.RunsService,
        simulation_service_1.SimulationService])
], FixesService);
