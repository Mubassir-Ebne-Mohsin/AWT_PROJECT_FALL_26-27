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
exports.SimulationService = void 0;
const common_1 = require("@nestjs/common");
const graph_schema_1 = require("../../common/contracts/phase2/graph.schema");
const graph_1 = require("./engine/graph");
const wire_1 = require("./engine/wire");
const simulation_executor_1 = require("./worker/simulation-executor");
let SimulationService = class SimulationService {
    executor;
    constructor(executor) {
        this.executor = executor;
    }
    validate(snapshot) {
        return (0, wire_1.toValidation)((0, graph_1.validate)(graph_schema_1.snapshotSchema.parse(snapshot).graph));
    }
    run(ownerId, calculation, admission) {
        return this.executor.submit(ownerId, calculation, admission);
    }
    onModuleDestroy() {
        return this.executor.close();
    }
};
exports.SimulationService = SimulationService;
exports.SimulationService = SimulationService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [simulation_executor_1.SimulationExecutor])
], SimulationService);
