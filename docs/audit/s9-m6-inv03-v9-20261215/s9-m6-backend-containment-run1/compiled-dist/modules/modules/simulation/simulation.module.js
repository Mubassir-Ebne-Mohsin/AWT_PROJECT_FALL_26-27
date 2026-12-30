"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SimulationModule = void 0;
const common_1 = require("@nestjs/common");
const simulation_service_1 = require("./simulation.service");
const simulation_executor_1 = require("./worker/simulation-executor");
const preview_service_1 = require("./preview.service");
const preview_controller_1 = require("./preview.controller");
let SimulationModule = class SimulationModule {
};
exports.SimulationModule = SimulationModule;
exports.SimulationModule = SimulationModule = __decorate([
    (0, common_1.Module)({
        providers: [
            { provide: simulation_executor_1.SimulationExecutor, useFactory: () => new simulation_executor_1.SimulationExecutor() },
            simulation_service_1.SimulationService,
            preview_service_1.PreviewService,
        ],
        controllers: [preview_controller_1.PreviewController],
        exports: [simulation_service_1.SimulationService],
    })
], SimulationModule);
