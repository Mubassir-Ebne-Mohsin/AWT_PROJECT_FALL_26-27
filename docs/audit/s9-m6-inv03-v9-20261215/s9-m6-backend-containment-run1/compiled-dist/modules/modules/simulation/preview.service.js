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
exports.PreviewService = void 0;
exports.toPreviewError = toPreviewError;
const common_1 = require("@nestjs/common");
const errors_1 = require("../../common/errors");
const api_schema_1 = require("../../common/contracts/phase2/api.schema");
const simulation_service_1 = require("./simulation.service");
const executor_error_1 = require("./worker/executor-error");
let PreviewService = class PreviewService {
    simulation;
    constructor(simulation) {
        this.simulation = simulation;
    }
    async preview(owner, request, signal) {
        const { editorSessionId, sequence, ...snapshot } = request;
        try {
            const result = await this.simulation.run(owner, { kind: "preview", snapshot }, { editorSessionId, sequence, signal });
            return api_schema_1.previewResponseSchema.parse({
                editorSessionId,
                sequence,
                fingerprint: result.fingerprint,
                engineVersion: result.engineVersion,
                validation: result.validation,
                summary: result.preview,
            });
        }
        catch (error) {
            throw toPreviewError(error);
        }
    }
};
exports.PreviewService = PreviewService;
exports.PreviewService = PreviewService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [simulation_service_1.SimulationService])
], PreviewService);
function toPreviewError(error) {
    if (!(error instanceof executor_error_1.ExecutionError))
        return error;
    switch (error.code) {
        case "CANCELLED":
            return new errors_1.AppException("CONFLICT", "A newer preview replaced this one", {
                reason: "PREVIEW_SUPERSEDED",
            });
        case "RATE_LIMITED":
            return error.reason === "DURABLE_PENDING"
                ? new errors_1.AppException("RATE_LIMITED", "Live preview is paused while your calculation is pending", { reason: "DURABLE_PENDING" })
                : new errors_1.AppException("RATE_LIMITED", "Calculation capacity is busy. Retry the preview shortly.");
        case "COMPLEXITY_LIMIT":
            return new errors_1.AppException("VALIDATION_FAILED", "This design exceeds the supported calculation budget. Simplify its branching.", { reason: "COMPLEXITY_LIMIT" });
        case "TIMEOUT":
            return new errors_1.AppException("UNAVAILABLE", "The preview did not finish within its deadline", { reason: "PREVIEW_TIMEOUT" });
        default:
            return new errors_1.AppException("UNAVAILABLE", "The preview could not be calculated", {
                reason: "PREVIEW_FAILED",
            });
    }
}
