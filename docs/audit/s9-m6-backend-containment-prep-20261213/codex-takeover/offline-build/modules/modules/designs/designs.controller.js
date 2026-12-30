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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SharesController = exports.DesignLibraryController = exports.DesignCatalogController = exports.DesignsController = void 0;
const design_versions_service_1 = require("./design-versions.service");
const design_notes_service_1 = require("./design-notes.service");
const design_library_service_1 = require("./design-library.service");
const report_service_1 = require("./report.service");
const design_shares_service_1 = require("./design-shares.service");
const fixes_service_1 = require("./fixes.service");
const ladder_service_1 = require("./ladder.service");
const what_if_service_1 = require("./what-if.service");
const throttler_1 = require("@nestjs/throttler");
const decorators_1 = require("../../common/decorators");
const config_1 = require("../../config");
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const decorators_2 = require("../../common/decorators");
const designs_service_1 = require("./designs.service");
const runs_service_1 = require("./runs.service");
const designs_dto_1 = require("./designs.dto");
const simulation_service_1 = require("../simulation/simulation.service");
const templates_1 = require("../simulation/engine/templates");
const creation_1 = require("./creation");
let DesignsController = class DesignsController {
    designs;
    versions;
    notes;
    library;
    reports;
    shares;
    runs;
    simulation;
    fixes;
    ladder;
    whatIf;
    constructor(designs, versions, notes, library, reports, shares, runs, simulation, fixes, ladder, whatIf) {
        this.designs = designs;
        this.versions = versions;
        this.notes = notes;
        this.library = library;
        this.reports = reports;
        this.shares = shares;
        this.runs = runs;
        this.simulation = simulation;
        this.fixes = fixes;
        this.ladder = ladder;
        this.whatIf = whatIf;
    }
    prepare(dto) {
        return (0, creation_1.prepareDesign)(dto.input);
    }
    create(u, dto) {
        return this.designs.create(u.id, dto);
    }
    list(u, q) {
        return this.designs.list(u.id, q);
    }
    get(u, id) {
        return this.designs.get(u.id, id);
    }
    versionsList(u, id, q) {
        return this.versions.list(u.id, id, q);
    }
    createShare(u, id, body) {
        return this.shares.create(u.id, id, body);
    }
    listShares(u, id) {
        return this.shares.list(u.id, id);
    }
    revokeShare(u, id, shareId) {
        return this.shares.revoke(u.id, id, shareId);
    }
    report(u, id, q) {
        return this.reports.forOwner(u.id, id, q);
    }
    compareVersions(u, id, q) {
        return this.versions.compare(u.id, id, q);
    }
    runsList(u, id, q) {
        return this.designs.runList(u.id, id, q);
    }
    restoreVersion(u, id, revision, dto) {
        return this.versions.restore(u.id, id, revision, dto.expectedRevision);
    }
    duplicate(u, id) {
        return this.library.duplicate(u.id, id);
    }
    archive(u, id) {
        return this.library.setArchived(u.id, id, true);
    }
    unarchive(u, id) {
        return this.library.setArchived(u.id, id, false);
    }
    notesList(u, id) {
        return this.notes.list(u.id, id);
    }
    createNote(u, id, dto) {
        return this.notes.create(u.id, id, dto);
    }
    patchNote(u, id, noteId, dto) {
        return this.notes.patch(u.id, id, noteId, dto);
    }
    async deleteNote(u, id, noteId) {
        await this.notes.remove(u.id, id, noteId);
    }
    patch(u, id, dto) {
        return this.designs.patch(u.id, id, dto);
    }
    async remove(u, id) {
        await this.designs.remove(u.id, id);
        this.runs.cancelDesign(id);
    }
    async validate(u, id, dto) {
        const d = await this.designs.owned(u.id, id);
        this.designs.revision(d, dto.expectedRevision);
        return this.simulation.validate({
            schemaVersion: d.schemaVersion,
            graph: d.graph,
            traffic: d.traffic,
        });
    }
    async simulate(u, id, dto, res) {
        const accepted = await this.runs.submit(u.id, id, "simulation", dto);
        res.status(accepted.run.status === "pending" ? 202 : 200);
        return accepted;
    }
    async suggestFixes(u, id, dto, req, res) {
        return this.cancellable(req, res, (signal) => this.fixes.suggest(u.id, id, dto, signal));
    }
    async climbLadder(u, id, dto, req, res) {
        return this.cancellable(req, res, (signal) => this.ladder.climb(u.id, id, dto, signal));
    }
    async askWhatIf(u, id, dto, req, res) {
        return this.cancellable(req, res, (signal) => this.whatIf.ask(u.id, id, dto, signal));
    }
    async cancellable(req, res, work) {
        const controller = new AbortController();
        const onClose = () => {
            if (!res.writableFinished)
                controller.abort();
        };
        res.on("close", onClose);
        if (req.socket.destroyed || res.destroyed)
            controller.abort();
        try {
            return await work(controller.signal);
        }
        finally {
            res.off("close", onClose);
        }
    }
    async limits(u, id, dto, res) {
        const accepted = await this.runs.submit(u.id, id, "limits", dto);
        res.status(accepted.run.status === "pending" ? 202 : 200);
        return accepted;
    }
    run(u, id, runId) {
        return this.runs.get(u.id, id, runId);
    }
};
exports.DesignsController = DesignsController;
__decorate([
    (0, common_1.Post)("prepare"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [designs_dto_1.PrepareDesignDto]),
    __metadata("design:returntype", void 0)
], DesignsController.prototype, "prepare", null);
__decorate([
    (0, common_1.Post)(),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, designs_dto_1.CreateDesignDto]),
    __metadata("design:returntype", void 0)
], DesignsController.prototype, "create", null);
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], DesignsController.prototype, "list", null);
__decorate([
    (0, common_1.Get)(":id"),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], DesignsController.prototype, "get", null);
__decorate([
    (0, common_1.Get)(":id/versions"),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], DesignsController.prototype, "versionsList", null);
__decorate([
    (0, common_1.Post)(":id/shares"),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], DesignsController.prototype, "createShare", null);
__decorate([
    (0, common_1.Get)(":id/shares"),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], DesignsController.prototype, "listShares", null);
__decorate([
    (0, common_1.Post)(":id/shares/:shareId/revoke"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Param)("shareId", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String]),
    __metadata("design:returntype", void 0)
], DesignsController.prototype, "revokeShare", null);
__decorate([
    (0, common_1.Get)(":id/report"),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], DesignsController.prototype, "report", null);
__decorate([
    (0, common_1.Get)(":id/compare"),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], DesignsController.prototype, "compareVersions", null);
__decorate([
    (0, common_1.Get)(":id/runs"),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], DesignsController.prototype, "runsList", null);
__decorate([
    (0, common_1.Post)(":id/versions/:revision/restore"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Param)("revision", common_1.ParseIntPipe)),
    __param(3, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Number, designs_dto_1.RestoreVersionDto]),
    __metadata("design:returntype", void 0)
], DesignsController.prototype, "restoreVersion", null);
__decorate([
    (0, common_1.Post)(":id/duplicate"),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], DesignsController.prototype, "duplicate", null);
__decorate([
    (0, common_1.Post)(":id/archive"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], DesignsController.prototype, "archive", null);
__decorate([
    (0, common_1.Post)(":id/unarchive"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], DesignsController.prototype, "unarchive", null);
__decorate([
    (0, common_1.Get)(":id/notes"),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], DesignsController.prototype, "notesList", null);
__decorate([
    (0, common_1.Post)(":id/notes"),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, designs_dto_1.CreateNoteDto]),
    __metadata("design:returntype", void 0)
], DesignsController.prototype, "createNote", null);
__decorate([
    (0, common_1.Patch)(":id/notes/:noteId"),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Param)("noteId", common_1.ParseUUIDPipe)),
    __param(3, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String, designs_dto_1.PatchNoteDto]),
    __metadata("design:returntype", void 0)
], DesignsController.prototype, "patchNote", null);
__decorate([
    (0, common_1.Delete)(":id/notes/:noteId"),
    (0, common_1.HttpCode)(204),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Param)("noteId", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String]),
    __metadata("design:returntype", Promise)
], DesignsController.prototype, "deleteNote", null);
__decorate([
    (0, common_1.Patch)(":id"),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, designs_dto_1.PatchDesignDto]),
    __metadata("design:returntype", void 0)
], DesignsController.prototype, "patch", null);
__decorate([
    (0, common_1.Delete)(":id"),
    (0, common_1.HttpCode)(204),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], DesignsController.prototype, "remove", null);
__decorate([
    (0, common_1.Post)(":id/validate"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, designs_dto_1.ValidateDesignDto]),
    __metadata("design:returntype", Promise)
], DesignsController.prototype, "validate", null);
__decorate([
    (0, common_1.Post)(":id/simulate"),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __param(3, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, designs_dto_1.RunRequestDto, Object]),
    __metadata("design:returntype", Promise)
], DesignsController.prototype, "simulate", null);
__decorate([
    (0, common_1.Post)(":id/fixes"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __param(3, (0, common_1.Req)()),
    __param(4, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, designs_dto_1.FixesRequestDto, Object, Object]),
    __metadata("design:returntype", Promise)
], DesignsController.prototype, "suggestFixes", null);
__decorate([
    (0, common_1.Post)(":id/ladder"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __param(3, (0, common_1.Req)()),
    __param(4, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, designs_dto_1.LadderRequestDto, Object, Object]),
    __metadata("design:returntype", Promise)
], DesignsController.prototype, "climbLadder", null);
__decorate([
    (0, common_1.Post)(":id/what-if"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __param(3, (0, common_1.Req)()),
    __param(4, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, designs_dto_1.WhatIfRequestDto, Object, Object]),
    __metadata("design:returntype", Promise)
], DesignsController.prototype, "askWhatIf", null);
__decorate([
    (0, common_1.Post)(":id/limits"),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Body)()),
    __param(3, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, designs_dto_1.RunRequestDto, Object]),
    __metadata("design:returntype", Promise)
], DesignsController.prototype, "limits", null);
__decorate([
    (0, common_1.Get)(":id/runs/:runId"),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", common_1.ParseUUIDPipe)),
    __param(2, (0, common_1.Param)("runId", common_1.ParseUUIDPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String]),
    __metadata("design:returntype", void 0)
], DesignsController.prototype, "run", null);
exports.DesignsController = DesignsController = __decorate([
    (0, swagger_1.ApiTags)("designs"),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)("designs"),
    __metadata("design:paramtypes", [designs_service_1.DesignsService,
        design_versions_service_1.DesignVersionsService,
        design_notes_service_1.DesignNotesService,
        design_library_service_1.DesignLibraryService,
        report_service_1.ReportService,
        design_shares_service_1.DesignSharesService,
        runs_service_1.RunsService,
        simulation_service_1.SimulationService,
        fixes_service_1.FixesService,
        ladder_service_1.LadderService,
        what_if_service_1.WhatIfService])
], DesignsController);
let DesignCatalogController = class DesignCatalogController {
    designs;
    constructor(designs) {
        this.designs = designs;
    }
    templates() {
        return (0, templates_1.getTemplates)();
    }
    catalog() {
        return (0, templates_1.getCatalog)();
    }
    dashboard(u) {
        return this.designs.dashboard(u.id);
    }
};
exports.DesignCatalogController = DesignCatalogController;
__decorate([
    (0, common_1.Get)("templates"),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], DesignCatalogController.prototype, "templates", null);
__decorate([
    (0, common_1.Get)("simulation/catalog"),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], DesignCatalogController.prototype, "catalog", null);
__decorate([
    (0, common_1.Get)("dashboard"),
    __param(0, (0, decorators_2.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], DesignCatalogController.prototype, "dashboard", null);
exports.DesignCatalogController = DesignCatalogController = __decorate([
    (0, swagger_1.ApiTags)("simulation"),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)(),
    __metadata("design:paramtypes", [designs_service_1.DesignsService])
], DesignCatalogController);
let DesignLibraryController = class DesignLibraryController {
    library;
    constructor(library) {
        this.library = library;
    }
    list(u, q) {
        return this.library.list(u.id, q);
    }
};
exports.DesignLibraryController = DesignLibraryController;
__decorate([
    (0, common_1.Get)("designs"),
    __param(0, (0, decorators_2.CurrentUser)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], DesignLibraryController.prototype, "list", null);
exports.DesignLibraryController = DesignLibraryController = __decorate([
    (0, swagger_1.ApiTags)("designs"),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)("library"),
    __metadata("design:paramtypes", [design_library_service_1.DesignLibraryService])
], DesignLibraryController);
let SharesController = class SharesController {
    shares;
    constructor(shares) {
        this.shares = shares;
    }
    open(body) {
        return this.shares.open(body);
    }
};
exports.SharesController = SharesController;
__decorate([
    (0, decorators_1.Public)(),
    (0, throttler_1.Throttle)({ default: { limit: config_1.appConfig.env.AUTH_THROTTLE_LIMIT, ttl: 60_000 } }),
    (0, common_1.Post)("open"),
    (0, common_1.HttpCode)(200),
    (0, common_1.Header)("Cache-Control", "no-store"),
    (0, common_1.Header)("Referrer-Policy", "no-referrer"),
    (0, common_1.Header)("X-Robots-Tag", "noindex, nofollow"),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], SharesController.prototype, "open", null);
exports.SharesController = SharesController = __decorate([
    (0, swagger_1.ApiTags)("shares"),
    (0, common_1.Controller)("shares"),
    __metadata("design:paramtypes", [design_shares_service_1.DesignSharesService])
], SharesController);
