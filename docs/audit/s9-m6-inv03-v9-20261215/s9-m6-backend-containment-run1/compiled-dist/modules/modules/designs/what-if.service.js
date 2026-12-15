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
exports.WhatIfService = void 0;
exports.applyWhatIf = applyWhatIf;
const common_1 = require("@nestjs/common");
const node_crypto_1 = require("node:crypto");
const errors_1 = require("../../common/errors");
const what_if_schema_1 = require("../../common/contracts/phase3/what-if.schema");
const current_run_1 = require("./current-run");
const designs_service_1 = require("./designs.service");
const runs_service_1 = require("./runs.service");
const budget_1 = require("../simulation/engine/budget");
const simulation_service_1 = require("../simulation/simulation.service");
const executor_error_1 = require("../simulation/worker/executor-error");
const measure = (s) => ({ verdict: s.verdict, p95: s.p95, errorRate: s.errorRate, maxRho: s.maxRho });
const limiter = (s) => {
    const node = s.bottleneckId ? s.nodes.find((n) => n.id === s.bottleneckId) : undefined;
    return node ? { id: node.id, label: node.label, type: node.type } : null;
};
const refuse = (message, reason) => new errors_1.AppException("VALIDATION_FAILED", message, { reason });
function applyWhatIf(traffic, change) {
    if (change.trafficMode === "keep" && change.shape === "keep" && change.readShare === "keep")
        throw refuse("Choose something to change: the traffic, its shape or the read share.", "WHATIF_NOTHING_TO_CHANGE");
    let rps = traffic.rps;
    if (change.trafficMode === "multiply") {
        const { min, max } = what_if_schema_1.WHATIF_BOUNDS.multiply;
        if (change.value < min || change.value > max)
            throw refuse("Multiply the traffic by a number from " + min + " to " + max + ".", "WHATIF_OUT_OF_RANGE");
        rps = traffic.rps * change.value;
    }
    else if (change.trafficMode === "set") {
        const { min, max } = what_if_schema_1.WHATIF_BOUNDS.set;
        if (change.value < min || change.value > max)
            throw refuse("Set the traffic to between " + min.toLocaleString("en-US") + " and " + max.toLocaleString("en-US") + " requests per second.", "WHATIF_OUT_OF_RANGE");
        rps = change.value;
    }
    return {
        ...traffic,
        rps,
        shape: change.shape === "keep" ? traffic.shape : change.shape,
        readRatio: change.readShare === "keep" ? traffic.readRatio : what_if_schema_1.WHATIF_READ_SHARES[change.readShare],
    };
}
let WhatIfService = class WhatIfService {
    designs;
    runs;
    simulation;
    constructor(designs, runs, simulation) {
        this.designs = designs;
        this.runs = runs;
        this.simulation = simulation;
    }
    async ask(owner, id, request, signal) {
        const { design, run, summary } = await (0, current_run_1.currentSimulationRun)(this.designs, this.runs, owner, id, request);
        const traffic = applyWhatIf(design.traffic, request.change);
        const side = (t) => ({ rps: t.rps, shape: t.shape, readRatio: t.readRatio });
        const before = { ...side(design.traffic), status: "OK", measure: measure(summary), limiter: limiter(summary) };
        let after;
        if (traffic.rps > budget_1.ENGINE_BOUNDS.maximumRps)
            after = { ...side(traffic), status: "TOO_LARGE", measure: null, limiter: null };
        else {
            if (signal.aborted)
                throw new errors_1.AppException("UNAVAILABLE", "The request was cancelled", { reason: "CANCELLED" });
            try {
                const result = await this.simulation.run(owner, { kind: "preview", snapshot: { schemaVersion: design.schemaVersion, graph: design.graph, traffic } }, { editorSessionId: (0, node_crypto_1.randomUUID)(), sequence: 0, signal });
                after = result.preview ? { ...side(traffic), status: "OK", measure: measure(result.preview), limiter: limiter(result.preview) } : { ...side(traffic), status: "UNAVAILABLE", measure: null, limiter: null };
            }
            catch (error) {
                if (!(error instanceof executor_error_1.ExecutionError))
                    throw error;
                after = { ...side(traffic), status: "UNAVAILABLE", measure: null, limiter: null };
            }
        }
        return what_if_schema_1.whatIfSchema.parse({ designId: design.id, runId: run.id, revision: design.revision, change: request.change, before, after });
    }
};
exports.WhatIfService = WhatIfService;
exports.WhatIfService = WhatIfService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [designs_service_1.DesignsService,
        runs_service_1.RunsService,
        simulation_service_1.SimulationService])
], WhatIfService);
