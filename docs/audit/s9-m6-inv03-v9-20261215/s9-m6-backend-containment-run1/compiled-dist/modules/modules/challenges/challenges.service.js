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
exports.ChallengesService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const zod_1 = require("zod");
const errors_1 = require("../../common/errors");
const graph_schema_1 = require("../../common/contracts/phase2/graph.schema");
const design_version_entity_1 = require("../designs/entities/design-version.entity");
const designs_service_1 = require("../designs/designs.service");
const simulation_service_1 = require("../simulation/simulation.service");
const executor_error_1 = require("../simulation/worker/executor-error");
const challenges_schema_1 = require("../../common/contracts/phase3/challenges.schema");
const graph_schema_2 = require("../../common/contracts/phase2/graph.schema");
const exercise_rules_1 = require("./exercise-rules");
const exercise_rules_2 = require("./exercise-rules");
const challenge_learning_schema_1 = require("../../common/contracts/phase3/challenge-learning.schema");
const COLUMNS = `id, instructor_id AS "instructorId", title, summary, goal_p95_ms AS "p95Ms", goal_error_rate AS "errorRate", traffic,
  to_jsonb(challenges)->'learning' AS learning, to_jsonb(challenges)->'exercise_rules' AS rules, starting_graph AS graph, status, baseline, created_at AS "createdAt", updated_at AS "updatedAt", published_at AS "publishedAt", archived_at AS "archivedAt"`;
const iso = (d) => (d ? d.toISOString() : null);
const fullTraffic = (traffic, goal) => graph_schema_1.trafficSchema.parse({ ...traffic, sloP95: goal.p95Ms, errorBudget: goal.errorRate });
let ChallengesService = class ChallengesService {
    db;
    designs;
    simulation;
    constructor(db, designs, simulation) {
        this.db = db;
        this.designs = designs;
        this.simulation = simulation;
    }
    dto(row) {
        return challenges_schema_1.challengeSchema.parse({
            id: row.id,
            learning: row.learning ?? null, rules: row.rules ?? null,
            title: row.title,
            summary: row.summary,
            goal: { p95Ms: row.p95Ms, errorRate: row.errorRate },
            traffic: row.traffic,
            status: row.status,
            baseline: row.baseline ?? null,
            componentCount: Array.isArray(row.graph?.nodes) ? row.graph.nodes.length : 0,
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
            publishedAt: iso(row.publishedAt),
            archivedAt: iso(row.archivedAt),
        });
    }
    async configure(m, row, learning, policy) {
        const profile = policy === undefined ? (row.rules ? challenge_learning_schema_1.challengeRulesSchema.parse(row.rules).profile : null) : policy;
        const rules = profile ? (0, exercise_rules_2.createExerciseRules)(graph_schema_2.graphSchema.parse(row.graph), profile) : null;
        const result = await m.query(`UPDATE challenges SET learning=$2,exercise_rules=$3 WHERE id=$1 RETURNING ${COLUMNS}`, [row.id, JSON.stringify(learning === undefined ? (row.learning ?? null) : learning), JSON.stringify(rules)]);
        return this.one(result);
    }
    one(result) {
        const list = result;
        return (Array.isArray(list[0]) ? list[0][0] : list[0]);
    }
    async mine(m, instructor, id, lock = false) {
        const rows = (await m.query(`SELECT ${COLUMNS} FROM challenges WHERE id = $1 AND instructor_id = $2 ${lock ? "FOR UPDATE" : ""}`, [id, instructor]));
        if (!rows.length)
            throw new errors_1.AppException("NOT_FOUND", "Challenge not found");
        return rows[0];
    }
    async assertRoom(m, instructor) {
        await m.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["sf-challenges:" + instructor]);
        const [{ n }] = (await m.query("SELECT count(*)::int AS n FROM challenges WHERE instructor_id = $1", [instructor]));
        if (n >= challenges_schema_1.CHALLENGE_MAX_PER_INSTRUCTOR)
            throw new errors_1.AppException("VALIDATION_FAILED", "You already have the maximum number of challenges", { reason: "CHALLENGE_LIMIT_REACHED", limit: challenges_schema_1.CHALLENGE_MAX_PER_INSTRUCTOR });
    }
    async startingGraph(m, instructor, ref) {
        const design = await this.designs.owned(instructor, ref.designId, m);
        const revision = ref.revision ?? design.revision;
        const version = await m.findOneBy(design_version_entity_1.DesignVersion, { designId: ref.designId, revision });
        if (!version)
            throw new errors_1.AppException("NOT_FOUND", "That version is no longer retained", { reason: "VERSION_NOT_RETAINED", revision });
        return version.snapshot.graph;
    }
    async create(instructor, raw) {
        const parsed = challenges_schema_1.createChallengeRequestSchema.safeParse(raw);
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid challenge");
        const body = parsed.data;
        return this.db.transaction(async (m) => {
            await this.assertRoom(m, instructor);
            const graph = await this.startingGraph(m, instructor, body.from);
            const traffic = fullTraffic(body.traffic, body.goal);
            const rows = (await m.query(`INSERT INTO challenges(instructor_id, title, summary, goal_p95_ms, goal_error_rate, traffic, starting_graph, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft', now(), now()) RETURNING ${COLUMNS}`, [instructor, body.title, body.summary, body.goal.p95Ms, body.goal.errorRate, JSON.stringify(traffic), JSON.stringify(graph)]));
            const made = this.one(rows);
            return this.dto(body.learning !== undefined || body.policy !== undefined ? await this.configure(m, made, body.learning, body.policy) : made);
        });
    }
    async list(instructor) {
        const rows = (await this.db.query(`SELECT ${COLUMNS} FROM challenges WHERE instructor_id = $1 ORDER BY updated_at DESC, id DESC LIMIT 100`, [instructor]));
        return rows.map((r) => this.dto(r));
    }
    async get(instructor, id) {
        return this.dto(await this.mine(this.db.manager, instructor, id));
    }
    async patch(instructor, id, raw) {
        const parsed = challenges_schema_1.patchChallengeRequestSchema.safeParse(raw);
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid change");
        const body = parsed.data;
        return this.db.transaction(async (m) => {
            const row = await this.mine(m, instructor, id, true);
            if (row.status === "archived")
                throw new errors_1.AppException("CONFLICT", "An archived challenge cannot be changed", { reason: "ARCHIVED" });
            const structural = body.goal !== undefined || body.traffic !== undefined || body.from !== undefined || body.learning !== undefined || body.policy !== undefined;
            if (structural && row.status === "published")
                throw new errors_1.AppException("CONFLICT", "A published challenge's goal, traffic and starting design are frozen", { reason: "PUBLISHED_FROZEN" });
            const goal = body.goal ?? { p95Ms: row.p95Ms, errorRate: row.errorRate };
            const traffic = fullTraffic(body.traffic ?? row.traffic, goal);
            const graph = body.from ? await this.startingGraph(m, instructor, body.from) : row.graph;
            const updated = (await m.query(`UPDATE challenges SET title = $3, summary = $4, goal_p95_ms = $5, goal_error_rate = $6, traffic = $7, starting_graph = $8,
                baseline = CASE WHEN $9 THEN NULL ELSE baseline END, updated_at = now()
          WHERE id = $1 AND instructor_id = $2 RETURNING ${COLUMNS}`, [id, instructor, body.title ?? row.title, body.summary ?? row.summary, goal.p95Ms, goal.errorRate, JSON.stringify(traffic), JSON.stringify(graph), structural]));
            const updatedRow = this.one(updated);
            return this.dto(body.learning !== undefined || body.policy !== undefined || (body.from && row.rules) ? await this.configure(m, updatedRow, body.learning, body.policy) : updatedRow);
        });
    }
    fail(e) {
        if (e instanceof errors_1.AppException)
            throw e;
        if (e instanceof zod_1.ZodError)
            throw new errors_1.AppException("VALIDATION_FAILED", "The starting design has problems and cannot be tested", { reason: "STARTING_DESIGN_INVALID" });
        if (e instanceof executor_error_1.ExecutionError && e.code === "COMPLEXITY_LIMIT")
            throw new errors_1.AppException("VALIDATION_FAILED", "The starting design is too complex to test", { reason: "STARTING_DESIGN_TOO_COMPLEX" });
        throw new errors_1.AppException("UNAVAILABLE", "The starting design could not be tested right now. Please try again.");
    }
    async measure(instructor, row) {
        const goal = { p95Ms: row.p95Ms, errorRate: row.errorRate };
        if (row.rules) {
            const issues = (0, exercise_rules_1.exerciseIssues)(graph_schema_2.graphSchema.parse(row.graph), graph_schema_2.graphSchema.parse(row.graph), row.rules);
            if (issues.length)
                throw new errors_1.AppException("VALIDATION_FAILED", "The exercise rules do not admit the starting design", { reason: "EXERCISE_RULES", issues });
        }
        let result;
        try {
            result = await this.simulation.executor.submit(instructor, {
                kind: "simulation",
                snapshot: { schemaVersion: graph_schema_1.SCHEMA_VERSION, graph: row.graph, traffic: fullTraffic(row.traffic, goal) },
            });
        }
        catch (e) {
            this.fail(e);
        }
        if (!result.output || result.output.kind !== "simulation")
            throw new errors_1.AppException("VALIDATION_FAILED", "The starting design has problems and cannot be tested", { reason: "STARTING_DESIGN_INVALID" });
        const s = result.output.summary;
        return challenges_schema_1.challengeBaselineSchema.parse({ p95: s.p95, errorRate: s.errorRate, passes: s.p95 <= goal.p95Ms && s.errorRate <= goal.errorRate, engineVersion: result.engineVersion });
    }
    async publish(instructor, id) {
        const row = await this.mine(this.db.manager, instructor, id);
        if (row.status === "published")
            return this.dto(row);
        if (row.status === "archived")
            throw new errors_1.AppException("CONFLICT", "An archived challenge cannot be published", { reason: "ARCHIVED" });
        const baseline = await this.measure(instructor, row);
        return this.db.transaction(async (m) => {
            const fresh = await this.mine(m, instructor, id, true);
            if (fresh.status === "published")
                return this.dto(fresh);
            if (fresh.status === "archived")
                throw new errors_1.AppException("CONFLICT", "An archived challenge cannot be published", { reason: "ARCHIVED" });
            if (fresh.updatedAt.getTime() !== row.updatedAt.getTime())
                throw new errors_1.AppException("CONFLICT", "The challenge changed while it was being checked. Try again.", { reason: "CHANGED_DURING_PUBLISH" });
            const rows = (await m.query(`UPDATE challenges SET status = 'published', baseline = $3, published_at = now(), updated_at = now() WHERE id = $1 AND instructor_id = $2 RETURNING ${COLUMNS}`, [id, instructor, JSON.stringify(baseline)]));
            return this.dto(this.one(rows));
        });
    }
    async archive(instructor, id) {
        return this.db.transaction(async (m) => {
            const row = await this.mine(m, instructor, id, true);
            if (row.status === "archived")
                return this.dto(row);
            const rows = (await m.query(`UPDATE challenges SET status = 'archived', archived_at = now(), updated_at = now() WHERE id = $1 AND instructor_id = $2 RETURNING ${COLUMNS}`, [id, instructor]));
            return this.dto(this.one(rows));
        });
    }
    async duplicate(instructor, id) {
        return this.db.transaction(async (m) => {
            await this.assertRoom(m, instructor);
            const row = await this.mine(m, instructor, id, true);
            const rows = (await m.query(`INSERT INTO challenges(instructor_id, title, summary, goal_p95_ms, goal_error_rate, traffic, starting_graph, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft', now(), now()) RETURNING ${COLUMNS}`, [instructor, `${row.title} (copy)`.slice(0, challenges_schema_1.CHALLENGE_TITLE_MAX), row.summary, row.p95Ms, row.errorRate, JSON.stringify(row.traffic), JSON.stringify(row.graph)]));
            const made = this.one(rows);
            return this.dto(row.learning || row.rules ? await this.configure(m, made, row.learning, undefined === row.rules ? null : row.rules ? challenge_learning_schema_1.challengeRulesSchema.parse(row.rules).profile : null) : made);
        });
    }
};
exports.ChallengesService = ChallengesService;
exports.ChallengesService = ChallengesService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [typeorm_1.DataSource,
        designs_service_1.DesignsService,
        simulation_service_1.SimulationService])
], ChallengesService);
