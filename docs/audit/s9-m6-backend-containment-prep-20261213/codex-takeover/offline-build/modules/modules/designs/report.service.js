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
exports.ReportService = exports.REPORT_LIMITATIONS = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const errors_1 = require("../../common/errors");
const designs_service_1 = require("./designs.service");
const design_entity_1 = require("./entities/design.entity");
const design_version_entity_1 = require("./entities/design-version.entity");
const design_run_entity_1 = require("./entities/design-run.entity");
const design_note_entity_1 = require("./entities/design-note.entity");
const report_schema_1 = require("../../common/contracts/phase3/report.schema");
exports.REPORT_LIMITATIONS = [
    "These numbers come from a simplified queueing model of your design, not from measuring a real system.",
    "Latency, error and throughput figures are predictions at the traffic settings shown; real systems vary.",
    "Results apply only to the revision and traffic settings shown here. Other revisions can behave differently.",
    "The load-over-time chart, where shown, is an illustrative sample, not a recording.",
];
const iso = (d) => d.toISOString();
let ReportService = class ReportService {
    db;
    designs;
    constructor(db, designs) {
        this.db = db;
        this.designs = designs;
    }
    async forOwner(owner, id, raw) {
        const design = await this.designs.owned(owner, id);
        const q = report_schema_1.reportQuerySchema.safeParse(raw);
        if (!q.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid report request");
        return this.assemble(id, q.data.revision ?? design.revision, q.data.run ?? null, "all");
    }
    async assemble(designId, revision, runId, noteScope) {
        const design = await this.db.getRepository(design_entity_1.SavedDesign).findOneBy({ id: designId });
        if (!design)
            throw new errors_1.AppException("NOT_FOUND", "Design not found");
        const version = await this.db.getRepository(design_version_entity_1.DesignVersion).findOneBy({ designId, revision });
        if (!version)
            throw new errors_1.AppException("NOT_FOUND", "That version is no longer retained", { reason: "VERSION_NOT_RETAINED", revision });
        const runs = this.db.getRepository(design_run_entity_1.SavedRun);
        const recent = (await runs.find({ where: { designId }, order: { createdAt: "DESC", id: "DESC" }, take: 200 })).map((r) => r.payload);
        let chosen = null;
        if (runId) {
            const row = await runs.findOneBy({ id: runId, designId });
            if (!row)
                throw new errors_1.AppException("NOT_FOUND", "Run not found");
            chosen = row.payload;
        }
        else {
            chosen = recent.find((p) => p.kind === "simulation" && p.status === "completed" && p.designRevision === revision) ?? null;
        }
        const limitsRun = recent.find((p) => p.kind === "limits" && p.status === "completed" && p.designRevision === revision) ?? null;
        const notes = noteScope === "none"
            ? []
            : (await this.db.getRepository(design_note_entity_1.DesignNote).find({ where: { designId }, order: { createdAt: "ASC", id: "ASC" }, take: 100 }))
                .filter((n) => noteScope === "all" || n.kind === "decision")
                .map((n) => ({ revision: n.revision, component: this.componentLabel(n.componentId ?? null, design.graph), kind: n.kind, text: n.text, createdAt: iso(n.createdAt) }));
        return report_schema_1.reportSchema.parse({
            designId,
            name: version.snapshot.name,
            description: version.snapshot.description,
            source: design.source,
            revision,
            isCurrentRevision: design.revision === revision,
            versionCreatedAt: iso(version.createdAt),
            generatedAt: new Date().toISOString(),
            graph: version.snapshot.graph,
            traffic: version.snapshot.traffic,
            run: chosen ? this.runBlock(chosen, revision) : null,
            limits: limitsRun ? this.limitsBlock(limitsRun) : null,
            noteScope,
            notes,
            limitations: exports.REPORT_LIMITATIONS,
        });
    }
    componentLabel(componentId, graph) {
        if (componentId === null)
            return null;
        return graph.nodes.find((n) => n.id === componentId)?.label ?? "a removed component";
    }
    runBlock(run, revision) {
        const result = run.status === "completed" ? run.result : null;
        let simulation = null;
        if (result && result.kind === "simulation") {
            const s = result.summary;
            const hot = s.bottleneckId ? s.nodes.find((n) => n.id === s.bottleneckId) : undefined;
            simulation = {
                verdict: s.verdict,
                p50: s.p50,
                p95: s.p95,
                p99: s.p99,
                errorRate: s.errorRate,
                throughput: s.throughput,
                sloMet: s.sloMet,
                p95Target: s.traffic.sloP95,
                errorBudget: s.traffic.errorBudget,
                bottleneck: hot ? { label: hot.label, type: hot.type, rho: hot.rho } : null,
                components: s.nodes.map((n) => ({ id: n.id, label: n.label, type: n.type, region: n.region, peak: n.peak, rho: n.rho, status: n.status, errors: n.errors })),
            };
        }
        return {
            id: run.id,
            kind: run.kind,
            status: run.status,
            designRevision: run.designRevision,
            matchesRevision: run.designRevision === revision,
            engineVersion: run.engineVersion,
            createdAt: run.createdAt,
            traffic: run.snapshot.traffic,
            simulation,
            failure: run.status === "failed" ? { code: run.failure.code, message: run.failure.message } : null,
        };
    }
    limitsBlock(run) {
        if (run.status !== "completed" || run.result.kind !== "limits")
            return null;
        const l = run.result;
        const bounded = (v) => v === null ? null : typeof v === "number" ? v : v.kind === "finite" ? v.value : null;
        return {
            runId: run.id,
            createdAt: run.createdAt,
            state: l.state,
            passingRps: l.state === "found" ? l.passingRps : null,
            failingRps: l.state === "found" ? l.failingRps : null,
            headroom: bounded(l.headroom),
            firstComponent: l.firstId ? (l.order.find((o) => o.id === l.firstId)?.label ?? null) : null,
            cause: l.cause,
        };
    }
};
exports.ReportService = ReportService;
exports.ReportService = ReportService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [typeorm_1.DataSource,
        designs_service_1.DesignsService])
], ReportService);
