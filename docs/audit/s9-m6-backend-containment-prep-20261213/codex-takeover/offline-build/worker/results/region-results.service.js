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
exports.RegionResults = void 0;
const report_text_1 = require("./report-text");
const region_result_dto_1 = require("./region-result.dto");
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const zod_1 = require("zod");
const pdf_lib_1 = require("pdf-lib");
const region_store_service_1 = require("../region-store.service");
const region_policy_1 = require("../region-policy");
const regional_engine_1 = require("../engine/regional-engine");
const scenario_v2_1 = require("../engine/v2/scenario-v2");
const errors_1 = require("../../../common/errors");
const result_codec_1 = require("./result-codec");
const selection = zod_1.z.strictObject({
    scenario: zod_1.z.enum(["baseline", "outage"]).default("baseline"),
    repetition: zod_1.z.coerce.number().int().min(0).max(4).default(0),
    view: zod_1.z
        .enum([
        "regions",
        "components",
        "timeline",
        "operations",
        "pools",
        "breakers",
        "retries",
        "autoscaling",
        "dns",
    ])
        .default("regions"),
    cursor: zod_1.z.string().max(1024).optional(),
    limit: zod_1.z.coerce.number().int().min(1).max(120).default(60),
});
const conflict = (reason) => new errors_1.AppException("CONFLICT", reason, { reason });
let RegionResults = class RegionResults {
    db;
    store;
    constructor(db, store) {
        this.db = db;
        this.store = store;
    }
    async retained(owner, id, completed = true) {
        await this.store.getRun(owner, id);
        const [row] = await this.db.query("SELECT id,experiment_id,experiment_revision,status,snapshot,result,input_hash,engine_version,created_at,started_at,finished_at,failure,(SELECT revision FROM region_lab_experiments e WHERE e.id=region_lab_runs.experiment_id AND e.owner_id=$2) AS current_revision FROM region_lab_runs WHERE id=$1 AND owner_id=$2", [id, owner]);
        if (!row)
            throw new errors_1.AppException("NOT_FOUND", "Region Lab run not found");
        if (completed && row.status !== "completed")
            throw conflict("REGION_RESULT_NOT_COMPLETED");
        if (row.result?.wireVersion === result_codec_1.RESULT_FORMAT ||
            row.result?.wireVersion === result_codec_1.RESULT_FORMAT_V3)
            (0, result_codec_1.validateTelemetry)(row.result, row.snapshot.scenario.workload.durationSeconds * 1000);
        return row;
    }
    async runs(owner, id, raw) {
        await this.store.get(owner, id);
        const q = this.store.query(zod_1.z.strictObject({
            before: zod_1.z.string().max(1024).optional(),
            limit: zod_1.z.coerce.number().int().min(1).max(20).default(20),
        }), raw);
        let after = null;
        if (q.before) {
            try {
                after = JSON.parse(Buffer.from(q.before, "base64url").toString());
                if (after.owner !== owner ||
                    after.scope !== id ||
                    !zod_1.z.uuid().safeParse(after.id).success ||
                    !zod_1.z.iso.datetime().safeParse(after.at).success)
                    throw Error();
            }
            catch {
                throw new errors_1.AppException("VALIDATION_FAILED", "Invalid run cursor");
            }
        }
        const rows = await this.db.query(`SELECT id,experiment_revision,status,input_hash,created_at,finished_at,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at FROM region_lab_runs WHERE owner_id=$1 AND experiment_id=$2 ${after ? "AND (created_at,id)<($4::timestamptz,$5::uuid)" : ""} ORDER BY created_at DESC,id DESC LIMIT $3`, after
            ? [owner, id, q.limit + 1, after.at, after.id]
            : [owner, id, q.limit + 1]);
        const items = rows.slice(0, q.limit).map((r) => ({
            id: r.id,
            experimentRevision: r.experiment_revision,
            status: r.status,
            inputHash: r.input_hash,
            createdAt: r.created_at,
            finishedAt: r.finished_at,
        }));
        const last = rows[q.limit - 1];
        return {
            items,
            nextCursor: rows.length > q.limit
                ? Buffer.from(JSON.stringify({ owner, scope: id, id: last.id, at: last.at })).toString("base64url")
                : null,
        };
    }
    select(row, side, repetition) {
        const rep = row.result?.repetitions?.[repetition], value = rep?.[side];
        if (!value)
            throw conflict("REGION_SIDE_OR_REPETITION_UNAVAILABLE");
        const index = row.result.repetitions
            .slice(0, repetition)
            .reduce((n, r) => n + Number(!!r.baseline) + Number(!!r.outage), 0) + (side === "outage" && rep.baseline ? 1 : 0);
        return {
            value,
            seed: rep.seed,
            telemetry: row.result.telemetry?.executions[index] ?? null,
        };
    }
    async inspect(owner, id, raw) {
        const q = this.store.query(selection, raw), row = await this.retained(owner, id), { value, seed, telemetry } = this.select(row, q.scenario, q.repetition);
        const rows = q.view === "regions"
            ? Object.entries(value.origins).map(([region, summary]) => {
                const target = row.snapshot.scenario.targets.perRegion.find((t) => t.region === region) ?? row.snapshot.scenario.targets;
                const s = summary;
                const verdict = (s.errorRateRatio !== null &&
                    s.errorRateRatio > target.errorBudgetRatio) ||
                    (s.latency.p95Ms !== null && s.latency.p95Ms > target.p95Ms)
                    ? "fail"
                    : s.unresolvedRequests || s.latency.p95Ms === null
                        ? "indeterminate"
                        : "pass";
                return { region, summary, target, verdict };
            })
            : q.view === "operations"
                ? Object.entries(value.operations).map(([operation, summary]) => ({
                    operation,
                    summary,
                }))
                : q.view === "components"
                    ? value.nodes
                    : q.view === "pools"
                        ? (value.extensions?.connectionPools ?? [])
                        : q.view === "breakers"
                            ? (value.extensions?.circuitBreakers ?? [])
                            : q.view === "retries"
                                ? (value.extensions?.retryBudgets ?? [])
                                : q.view === "dns" ? (value.extensions?.dnsFailover?.perCohort ?? []) : q.view === "autoscaling" ? (value.extensions?.autoscaleControllers ?? []) : (telemetry?.buckets ?? []);
        const scope = (0, region_policy_1.hash)([owner, id, q.scenario, q.repetition, q.view]);
        let offset = 0;
        if (q.cursor) {
            try {
                const c = JSON.parse(Buffer.from(q.cursor, "base64url").toString());
                if (c.scope !== scope ||
                    !Number.isSafeInteger(c.offset) ||
                    c.offset < 0 ||
                    c.offset > rows.length)
                    throw Error();
                offset = c.offset;
            }
            catch {
                throw new errors_1.AppException("VALIDATION_FAILED", "Invalid result cursor");
            }
        }
        return region_result_dto_1.regionResultViewSchema.parse({
            runId: id,
            experimentRevision: row.experiment_revision,
            currentRevision: row.current_revision,
            isCurrentRevision: row.current_revision === row.experiment_revision,
            inputHash: row.input_hash,
            engineVersion: row.engine_version,
            wireVersion: row.result.wireVersion ?? "native-v1",
            calibration: "uncalibrated",
            scenario: q.scenario,
            repetition: q.repetition,
            seed,
            summary: value.summary,
            provenance: row.result.provenance,
            targets: row.snapshot.scenario.targets,
            phases: value.regional?.phases ?? [],
            reroutedRoots: value.regional?.reroutedRoots ?? null,
            links: value.regional?.links ?? [],
            warnings: value.warnings ?? [],
            limitations: value.limitations ?? [],
            distribution: telemetry?.histograms.global ?? null,
            distributionPlot: (0, result_codec_1.distributionPlot)(telemetry?.histograms.global ?? null),
            distributionStatus: telemetry ? "captured" : "unavailable_for_legacy_run",
            timelineAccounting: "Root outcomes grouped by measured arrival interval; finalized during drain. Component diagnostics cover the whole run, not time-bucket samples.",
            items: rows.slice(offset, offset + q.limit),
            nextCursor: offset + q.limit < rows.length
                ? Buffer.from(JSON.stringify({ scope, offset: offset + q.limit })).toString("base64url")
                : null,
            ...(value.extensions ? { extensions: value.extensions } : {}),
        });
    }
    async versionExport(owner, id, revision) {
        await this.store.get(owner, id);
        const rev = this.store.query(zod_1.z.strictObject({ revision: zod_1.z.coerce.number().int().positive() }), { revision }).revision;
        const [v] = await this.db.query("SELECT revision,input_hash,snapshot,created_at FROM region_lab_versions WHERE experiment_id=$1 AND revision=$2", [id, rev]);
        if (!v)
            throw new errors_1.AppException("NOT_FOUND", "Region Lab version not found");
        const isV2 = v.snapshot?.scenario?.schemaVersion === 2;
        return {
            format: isV2
                ? "stressforge-region-version-v2"
                : "stressforge-region-version-v1",
            experimentId: id,
            ...v,
        };
    }
    async export(owner, id) {
        const row = await this.retained(owner, id);
        const isV2 = row.snapshot?.scenario?.schemaVersion === 2;
        return {
            format: isV2
                ? "stressforge-region-export-v2"
                : "stressforge-region-export-v1",
            run: {
                id: row.id,
                experimentId: row.experiment_id,
                experimentRevision: row.experiment_revision,
                status: row.status,
                inputHash: row.input_hash,
                engineVersion: row.engine_version,
                createdAt: row.created_at,
                startedAt: row.started_at,
                finishedAt: row.finished_at,
            },
            snapshot: row.snapshot,
            result: row.result,
            calibration: "uncalibrated",
            note: "Recorded inputs and outputs. No recomputation. Native-v1 runs have no captured distributions.",
        };
    }
    foundation(row) {
        const adapted = (0, scenario_v2_1.adaptVersionedRegionalScenario)(row.snapshot.scenario);
        if (adapted.schemaVersion === 2)
            (0, scenario_v2_1.canonicalV2)(adapted.input);
        else
            (0, regional_engine_1.canonical)(adapted.input);
        const { outage: _outage, ...base } = adapted.input;
        const poolNodes = adapted.schemaVersion === 2
            ? adapted.input.nodes.filter((n) => n.type === "connection_pool")
            : [];
        const activeBreakers = adapted.schemaVersion === 2
            ? adapted.input.circuitBreakers.filter((b) => b.enabled)
            : [];
        const activeRetryBudgets = adapted.schemaVersion === 2
            ? adapted.input.retryBudgets.filter((b) => b.enabled)
            : [];
        const activeAutoscalers = adapted.schemaVersion === 2 ? adapted.input.autoscaleControllers.filter(a => a.enabled) : [];
        const activeDns = adapted.schemaVersion === 2 && adapted.input.dnsFailover?.enabled ? adapted.input.dnsFailover : null;
        const hasExtensions = poolNodes.length > 0 ||
            activeBreakers.length > 0 ||
            activeRetryBudgets.length > 0 || activeAutoscalers.length > 0 || activeDns !== null;
        return {
            engine: row.snapshot.engineDigest,
            profiles: (0, region_policy_1.hash)(row.snapshot.scenario.profiles
                .map(({ label: _label, ...p }) => p)
                .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : a.version - b.version)),
            architecture: (0, region_policy_1.hash)([base.nodes, base.edges]),
            network: (0, region_policy_1.hash)(base.network.map(({ provenance: _p, ...n }) => n)),
            workload: (0, region_policy_1.hash)(base.workload),
            targets: (0, region_policy_1.hash)([base.targets, base.regionalTargets]),
            routing: (0, region_policy_1.hash)(base.routing),
            seed: base.seed,
            ...(adapted.schemaVersion === 2
                ? {
                    extensions: hasExtensions
                        ? (0, region_policy_1.hash)({
                            connectionPools: poolNodes,
                            circuitBreakers: activeBreakers,
                            retryBudgets: activeRetryBudgets,
                            autoscaleControllers: activeAutoscalers,
                            dnsFailover: activeDns,
                        })
                        : null,
                }
                : {}),
        };
    }
    async compare(owner, id, raw) {
        const q = this.store.query(zod_1.z.strictObject({
            otherId: zod_1.z.uuid(),
            left: zod_1.z.enum(["baseline", "outage"]).default("baseline"),
            right: zod_1.z.enum(["baseline", "outage"]).default("outage"),
            repetition: zod_1.z.coerce.number().int().min(0).max(4).default(0),
        }), raw);
        const a = await this.retained(owner, id), b = await this.retained(owner, q.otherId), left = this.select(a, q.left, q.repetition), right = this.select(b, q.right, q.repetition), af = this.foundation(a), bf = this.foundation(b);
        const keys = Object.keys(af).filter((k) => k !== "extensions" || ("extensions" in af && "extensions" in bf));
        const reasons = keys.filter((k) => (0, region_policy_1.hash)(af[k]) !== (0, region_policy_1.hash)(bf[k]));
        if (left.seed !== right.seed)
            reasons.push("repetition_seed");
        const comparable = reasons.length === 0;
        const isPolicyExperimentDelta = reasons.length === 1 && reasons[0] === "extensions";
        const rows = [
            "offeredRequests",
            "successfulRequests",
            "failedRequests",
            "unresolvedRequests",
            "attempts",
            "errorRateRatio",
        ].map((metric) => ({
            metric,
            left: left.value.summary[metric],
            right: right.value.summary[metric],
        }));
        for (const field of ["p50Ms", "p95Ms", "p99Ms"])
            rows.push({
                metric: field,
                left: left.value.summary.latency[field],
                right: right.value.summary.latency[field],
            });
        return {
            comparable,
            reasons,
            ...(isPolicyExperimentDelta
                ? {
                    policyExperimentDelta: {
                        allowed: true,
                        changedDimensions: ["extensions"],
                    },
                }
                : {}),
            calibration: "uncalibrated",
            left: {
                runId: id,
                scenario: q.left,
                repetition: q.repetition,
                seed: left.seed,
                verdict: left.value.summary.verdict,
            },
            right: {
                runId: q.otherId,
                scenario: q.right,
                repetition: q.repetition,
                seed: right.seed,
                verdict: right.value.summary.verdict,
            },
            items: rows.map((r) => ({
                ...r,
                delta: comparable && r.left !== null && r.right !== null
                    ? r.right - r.left
                    : null,
            })),
            note: "Right minus left, only for matching foundation and seed. No averaging of percentiles or repetitions.",
        };
    }
    async report(owner, id) {
        const record = await this.export(owner, id), pdf = await pdf_lib_1.PDFDocument.create(), font = await pdf.embedFont(pdf_lib_1.StandardFonts.Helvetica), bold = await pdf.embedFont(pdf_lib_1.StandardFonts.HelveticaBold);
        let page = pdf.addPage([595, 842]), y = 790;
        const line = (text, heading = false) => {
            for (const textLine of (0, report_text_1.wrapReportText)(heading ? bold : font, text, heading ? 13 : 10)) {
                if (y < 55) {
                    page = pdf.addPage([595, 842]);
                    y = 790;
                }
                page.drawText(textLine, {
                    x: 42,
                    y,
                    size: heading ? 13 : 10,
                    font: heading ? bold : font,
                    color: (0, pdf_lib_1.rgb)(0.08, 0.13, 0.17),
                });
                y -= 17;
            }
        };
        line("REGION LAB by STRESSFORGE", true);
        line("Recorded experiment report - uncalibrated model estimates");
        line("PDF uses ASCII labels; JSON preserves original Unicode text and encoded distributions.");
        line("Experiment " +
            (record.snapshot.metadata?.name ??
                "Name unavailable in legacy snapshot"));
        line("Run " + id);
        line("Revision " +
            record.run.experimentRevision +
            " | " +
            record.run.engineVersion);
        line("Input " + record.run.inputHash);
        line("Code " + record.snapshot.engineDigest);
        line("Targets " + JSON.stringify(record.snapshot.scenario.targets));
        for (const rep of record.result.repetitions)
            for (const side of ["baseline", "outage"])
                if (rep[side]) {
                    line("Repetition " +
                        rep.repetition +
                        " | seed " +
                        rep.seed +
                        " | " +
                        side, true);
                    const s = rep[side].summary;
                    line("Verdict " +
                        s.verdict +
                        "; offered " +
                        s.offeredRequests +
                        "; successful " +
                        s.successfulRequests +
                        "; failed " +
                        s.failedRequests +
                        "; unresolved " +
                        s.unresolvedRequests);
                    line("Error ratio " +
                        s.errorRateRatio +
                        " | p50/p95/p99 ms " +
                        [s.latency.p50Ms, s.latency.p95Ms, s.latency.p99Ms]
                            .map((v) => (v === null ? "insufficient samples" : v))
                            .join(" / "));
                    for (const [region, r] of Object.entries(rep[side].origins)) {
                        const target = record.snapshot.scenario.targets.perRegion.find((t) => t.region === region) ?? record.snapshot.scenario.targets;
                        const verdict = (r.errorRateRatio !== null &&
                            r.errorRateRatio > target.errorBudgetRatio) ||
                            (r.latency.p95Ms !== null && r.latency.p95Ms > target.p95Ms)
                            ? "fail"
                            : r.unresolvedRequests || r.latency.p95Ms === null
                                ? "indeterminate"
                                : "pass";
                        line("Region " +
                            region +
                            " | verdict " +
                            verdict +
                            " | p95 " +
                            (r.latency.p95Ms ?? "insufficient samples") +
                            " ms | error ratio " +
                            r.errorRateRatio);
                        line("Regional targets " +
                            JSON.stringify(target) +
                            "; offered " +
                            r.offeredRequests +
                            "; failed " +
                            r.failedRequests +
                            "; unresolved " +
                            r.unresolvedRequests);
                    }
                    line("Rerouted original roots " + rep[side].regional.reroutedRoots);
                    for (const link of rep[side].regional.links)
                        line("Network " + JSON.stringify(link));
                    for (const n of rep[side].nodes)
                        line("Component " + n.id + ": " + JSON.stringify(n));
                    if (rep[side].extensions?.connectionPools?.length) {
                        line("Connection pools (Uncalibrated assumption / controlled model)", true);
                        for (const pool of rep[side].extensions.connectionPools)
                            line("Pool " + pool.poolId + ": " + JSON.stringify(pool));
                    }
                    if (rep[side].extensions?.circuitBreakers?.length) {
                        line("Circuit breakers (Uncalibrated assumption / controlled model)", true);
                        for (const cb of rep[side].extensions.circuitBreakers)
                            line("Breaker " + cb.breakerId + ": " + JSON.stringify(cb));
                    }
                    if (rep[side].extensions?.dnsFailover) {
                        const d = rep[side].extensions.dnsFailover;
                        line("DNS resolver cohort model - uncalibrated", true);
                        line("Resolutions " + d.totalResolutions + " | hits " + d.cacheHits + " | misses " + d.cacheMisses + " | stale " + d.requestsSentToStaleAnswer);
                    }
                    if (rep[side].extensions?.autoscaleControllers?.length) {
                        line("Modeled autoscaling - uncalibrated busy-slot model", true);
                        for (const a of rep[side].extensions.autoscaleControllers)
                            line(a.controllerId + ": " + a.targetNodeId + " | ready " + a.endReplicas.ready + " | starting " + a.endReplicas.starting + " | draining " + a.endReplicas.draining + " | forced " + a.replicasForceTerminated);
                    }
                    if (rep[side].extensions?.retryBudgets?.length) {
                        line("Shared retry budgets (Uncalibrated assumption / controlled model)", true);
                        for (const rb of rep[side].extensions.retryBudgets)
                            line("Retry budget " + rb.budgetId + ": " + JSON.stringify(rb));
                    }
                    for (const p of rep[side].regional?.phases ?? [])
                        line("Phase " + JSON.stringify(p));
                    for (const warning of [
                        ...rep[side].warnings,
                        ...rep[side].limitations,
                    ])
                        line(warning);
                }
        line("Profile provenance", true);
        for (const p of record.result.provenance)
            line(JSON.stringify(p));
        line("Scenario inputs", true);
        line(JSON.stringify(record.snapshot.scenario));
        line(record.note);
        return Buffer.from(await pdf.save());
    }
};
exports.RegionResults = RegionResults;
exports.RegionResults = RegionResults = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [typeorm_1.DataSource,
        region_store_service_1.RegionStore])
], RegionResults);
