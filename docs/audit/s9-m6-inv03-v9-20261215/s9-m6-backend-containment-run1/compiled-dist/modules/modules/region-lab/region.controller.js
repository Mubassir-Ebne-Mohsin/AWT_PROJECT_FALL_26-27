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
exports.RegionController = exports.RegionUuidPipe = exports.RegionSchemaGuard = void 0;
const region_result_dto_1 = require("./results/region-result.dto");
const region_results_service_1 = require("./results/region-results.service");
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const throttler_1 = require("@nestjs/throttler");
const typeorm_1 = require("typeorm");
const zod_1 = require("zod");
const current_user_decorator_1 = require("../../common/decorators/current-user.decorator");
const errors_1 = require("../../common/errors");
const region_store_service_1 = require("./region-store.service");
const region_dto_1 = require("./region.dto");
let RegionSchemaGuard = class RegionSchemaGuard {
    db;
    constructor(db) {
        this.db = db;
    }
    async canActivate(context) {
        context
            .switchToHttp()
            .getResponse()
            .setHeader("Cache-Control", "private, no-store");
        const [r] = await this.db.query("SELECT to_regclass('public.region_lab_experiments') IS NOT NULL AND to_regclass('public.region_lab_versions') IS NOT NULL AND to_regclass('public.region_lab_runs') IS NOT NULL AND to_regclass('public.region_lab_requests') IS NOT NULL AND to_regclass('public.region_lab_execution_slot') IS NOT NULL AS ready");
        if (!r.ready)
            throw new errors_1.AppException("UNAVAILABLE", "Region Lab requires the storage migration");
        return true;
    }
};
exports.RegionSchemaGuard = RegionSchemaGuard;
exports.RegionSchemaGuard = RegionSchemaGuard = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [typeorm_1.DataSource])
], RegionSchemaGuard);
let RegionUuidPipe = class RegionUuidPipe extends common_1.ParseUUIDPipe {
    async transform(value, metadata) {
        return (await super.transform(value, metadata)).toLowerCase();
    }
};
exports.RegionUuidPipe = RegionUuidPipe;
exports.RegionUuidPipe = RegionUuidPipe = __decorate([
    (0, common_1.Injectable)()
], RegionUuidPipe);
let RegionController = class RegionController {
    store;
    results;
    constructor(store, results) {
        this.store = store;
        this.results = results;
    }
    async versionExport(u, id, revision, q, res) {
        this.store.query(zod_1.z.strictObject({}), q);
        const record = await this.results.versionExport(u.id, id, revision);
        res.setHeader("Cache-Control", "private, no-store");
        res.setHeader("Content-Disposition", `attachment; filename="region-version-${id}-${record.revision}.json"`);
        res.json(record);
    }
    runs(u, id, q) {
        return this.results.runs(u.id, id, q);
    }
    resultsView(u, id, q) {
        return this.results.inspect(u.id, id, q);
    }
    compare(u, id, q) {
        return this.results.compare(u.id, id, q);
    }
    async exportRun(u, id, q, res) {
        this.store.query(zod_1.z.strictObject({}), q);
        const data = await this.results.export(u.id, id);
        res.setHeader("Cache-Control", "private, no-store");
        res.setHeader("Content-Disposition", `attachment; filename="region-lab-${id}.json"`);
        res.json(data);
    }
    async report(u, id, q, res) {
        this.store.query(zod_1.z.strictObject({}), q);
        const pdf = await this.results.report(u.id, id);
        res.setHeader("Cache-Control", "private, no-store");
        res.setHeader("Content-Disposition", `attachment; filename="region-lab-${id}.pdf"`);
        res.type("application/pdf").send(pdf);
    }
    catalog(u, q) {
        return this.store.catalog(u.id, q);
    }
    validate(u, body) {
        return this.store.validate(u.id, body);
    }
    list(u, q) {
        return this.store.list(u.id, q);
    }
    create(u, body) {
        return this.store.create(u.id, body);
    }
    get(u, id) {
        return this.store.get(u.id, id);
    }
    patch(u, id, body) {
        return this.store.patch(u.id, id, body);
    }
    async remove(u, id, q) {
        const p = this.store.query(zod_1.z.strictObject({ expectedRevision: zod_1.z.coerce.number().int().positive() }), q);
        await this.store.remove(u.id, id, p.expectedRevision);
    }
    duplicate(u, id, body) {
        return this.store.duplicate(u.id, id, body);
    }
    versions(u, id, q) {
        return this.store.versions(u.id, id, q);
    }
    async submit(u, id, body, res) {
        const accepted = await this.store.submit(u.id, id, body);
        res.status(accepted.replayed ? 200 : 202);
        return { run: accepted.run, statusUrl: accepted.statusUrl };
    }
    run(u, id) {
        return this.store.getRun(u.id, id);
    }
    cancel(u, id) {
        return this.store.cancel(u.id, id);
    }
};
exports.RegionController = RegionController;
__decorate([
    (0, common_1.Get)("experiments/:id/versions/:revision/export"),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", RegionUuidPipe)),
    __param(2, (0, common_1.Param)("revision")),
    __param(3, (0, common_1.Query)()),
    __param(4, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String, Object, Object]),
    __metadata("design:returntype", Promise)
], RegionController.prototype, "versionExport", null);
__decorate([
    (0, common_1.Get)("experiments/:id/runs"),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", RegionUuidPipe)),
    __param(2, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], RegionController.prototype, "runs", null);
__decorate([
    (0, swagger_1.ApiOkResponse)({ type: region_result_dto_1.RegionResultViewDto }),
    (0, common_1.Get)("runs/:id/results"),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", RegionUuidPipe)),
    __param(2, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], RegionController.prototype, "resultsView", null);
__decorate([
    (0, common_1.Get)("runs/:id/compare"),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", RegionUuidPipe)),
    __param(2, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], RegionController.prototype, "compare", null);
__decorate([
    (0, common_1.Get)("runs/:id/export"),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", RegionUuidPipe)),
    __param(2, (0, common_1.Query)()),
    __param(3, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object, Object]),
    __metadata("design:returntype", Promise)
], RegionController.prototype, "exportRun", null);
__decorate([
    (0, swagger_1.ApiProduces)("application/pdf"),
    (0, swagger_1.ApiOkResponse)({ schema: { type: "string", format: "binary" } }),
    (0, common_1.Get)("runs/:id/report"),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", RegionUuidPipe)),
    __param(2, (0, common_1.Query)()),
    __param(3, (0, common_1.Res)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object, Object]),
    __metadata("design:returntype", Promise)
], RegionController.prototype, "report", null);
__decorate([
    (0, common_1.Get)("profiles"),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], RegionController.prototype, "catalog", null);
__decorate([
    (0, common_1.Post)("validate"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, region_dto_1.ValidateRegionDto]),
    __metadata("design:returntype", void 0)
], RegionController.prototype, "validate", null);
__decorate([
    (0, common_1.Get)("experiments"),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], RegionController.prototype, "list", null);
__decorate([
    (0, common_1.Post)("experiments"),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, region_dto_1.CreateRegionDto]),
    __metadata("design:returntype", void 0)
], RegionController.prototype, "create", null);
__decorate([
    (0, common_1.Get)("experiments/:id"),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", RegionUuidPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], RegionController.prototype, "get", null);
__decorate([
    (0, common_1.Patch)("experiments/:id"),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", RegionUuidPipe)),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, region_dto_1.PatchRegionDto]),
    __metadata("design:returntype", void 0)
], RegionController.prototype, "patch", null);
__decorate([
    (0, common_1.Delete)("experiments/:id"),
    (0, common_1.HttpCode)(204),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", RegionUuidPipe)),
    __param(2, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", Promise)
], RegionController.prototype, "remove", null);
__decorate([
    (0, common_1.Post)("experiments/:id/duplicate"),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", RegionUuidPipe)),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, region_dto_1.DuplicateRegionDto]),
    __metadata("design:returntype", void 0)
], RegionController.prototype, "duplicate", null);
__decorate([
    (0, common_1.Get)("experiments/:id/versions"),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", RegionUuidPipe)),
    __param(2, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, Object]),
    __metadata("design:returntype", void 0)
], RegionController.prototype, "versions", null);
__decorate([
    (0, common_1.Post)("experiments/:id/runs"),
    (0, throttler_1.Throttle)({ default: { limit: 6, ttl: 60000 } }),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", RegionUuidPipe)),
    __param(2, (0, common_1.Body)()),
    __param(3, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, region_dto_1.RunRegionDto, Object]),
    __metadata("design:returntype", Promise)
], RegionController.prototype, "submit", null);
__decorate([
    (0, common_1.Get)("runs/:id"),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", RegionUuidPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], RegionController.prototype, "run", null);
__decorate([
    (0, common_1.Post)("runs/:id/cancel"),
    (0, common_1.HttpCode)(200),
    __param(0, (0, current_user_decorator_1.CurrentUser)()),
    __param(1, (0, common_1.Param)("id", RegionUuidPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", void 0)
], RegionController.prototype, "cancel", null);
exports.RegionController = RegionController = __decorate([
    (0, swagger_1.ApiTags)("region-lab"),
    (0, swagger_1.ApiBearerAuth)(),
    (0, common_1.Controller)("region-lab"),
    (0, common_1.UseGuards)(RegionSchemaGuard),
    __metadata("design:paramtypes", [region_store_service_1.RegionStore,
        region_results_service_1.RegionResults])
], RegionController);
