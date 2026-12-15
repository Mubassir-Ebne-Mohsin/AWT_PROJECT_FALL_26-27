"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DesignsModule = void 0;
const design_versions_service_1 = require("./design-versions.service");
const design_notes_service_1 = require("./design-notes.service");
const design_library_service_1 = require("./design-library.service");
const report_service_1 = require("./report.service");
const design_shares_service_1 = require("./design-shares.service");
const common_1 = require("@nestjs/common");
const fixes_service_1 = require("./fixes.service");
const ladder_service_1 = require("./ladder.service");
const what_if_service_1 = require("./what-if.service");
const designs_service_1 = require("./designs.service");
const runs_service_1 = require("./runs.service");
const designs_controller_1 = require("./designs.controller");
const simulation_module_1 = require("../simulation/simulation.module");
let DesignsModule = class DesignsModule {
};
exports.DesignsModule = DesignsModule;
exports.DesignsModule = DesignsModule = __decorate([
    (0, common_1.Module)({
        imports: [simulation_module_1.SimulationModule],
        providers: [designs_service_1.DesignsService, runs_service_1.RunsService, fixes_service_1.FixesService, ladder_service_1.LadderService, what_if_service_1.WhatIfService, design_versions_service_1.DesignVersionsService, design_notes_service_1.DesignNotesService, design_library_service_1.DesignLibraryService, report_service_1.ReportService, design_shares_service_1.DesignSharesService],
        exports: [designs_service_1.DesignsService, report_service_1.ReportService],
        controllers: [designs_controller_1.DesignsController, designs_controller_1.DesignCatalogController, designs_controller_1.DesignLibraryController, designs_controller_1.SharesController],
    })
], DesignsModule);
