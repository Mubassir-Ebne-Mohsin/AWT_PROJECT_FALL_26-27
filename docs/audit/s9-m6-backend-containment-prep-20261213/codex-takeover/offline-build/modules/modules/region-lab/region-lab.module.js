"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.RegionLabModule = void 0;
const region_results_service_1 = require("./results/region-results.service");
const common_1 = require("@nestjs/common");
const region_controller_1 = require("./region.controller");
const region_store_service_1 = require("./region-store.service");
const region_jobs_service_1 = require("./region-jobs.service");
const region_executor_1 = require("./worker/region-executor");
let RegionLabModule = class RegionLabModule {
};
exports.RegionLabModule = RegionLabModule;
exports.RegionLabModule = RegionLabModule = __decorate([
    (0, common_1.Module)({
        controllers: [region_controller_1.RegionController],
        providers: [
            region_store_service_1.RegionStore,
            region_results_service_1.RegionResults,
            region_controller_1.RegionSchemaGuard,
            region_jobs_service_1.RegionJobs,
            { provide: region_executor_1.RegionExecutor, useFactory: () => new region_executor_1.RegionExecutor() },
        ],
        exports: [region_store_service_1.RegionStore],
    })
], RegionLabModule);
