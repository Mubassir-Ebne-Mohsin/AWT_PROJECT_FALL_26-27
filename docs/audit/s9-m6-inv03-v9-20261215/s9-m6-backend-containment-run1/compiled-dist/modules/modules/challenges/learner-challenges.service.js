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
exports.LearnerChallengesService = void 0;
const challenge_projection_1 = require("./challenge-projection");
const exercise_rules_1 = require("./exercise-rules");
const graph_schema_1 = require("../../common/contracts/phase2/graph.schema");
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const errors_1 = require("../../common/errors");
const attempts_schema_1 = require("../../common/contracts/phase3/attempts.schema");
const design_entity_1 = require("../designs/entities/design.entity");
const record_version_1 = require("../designs/record-version");
const designs_service_1 = require("../designs/designs.service");
const simulation_service_1 = require("../simulation/simulation.service");
const judge_challenge_1 = require("./judge-challenge");
let LearnerChallengesService = class LearnerChallengesService {
    db;
    designs;
    simulation;
    constructor(db, designs, simulation) {
        this.db = db;
        this.designs = designs;
        this.simulation = simulation;
    }
    async onApplicationBootstrap() {
        await this.db.query("UPDATE challenge_submissions SET status='interrupted',completed_at=now() WHERE status='pending'");
    }
    async list() {
        const rows = await this.db.query("SELECT id,title,summary,traffic,starting_graph,baseline,to_jsonb(challenges)->'learning' AS learning,to_jsonb(challenges)->'exercise_rules' AS exercise_rules,jsonb_build_object('p95Ms',goal_p95_ms,'errorRate',goal_error_rate) AS goal FROM challenges WHERE status='published' ORDER BY published_at DESC,id DESC LIMIT 200");
        return rows.map((r) => (0, challenge_projection_1.publicChallenge)(r));
    }
    async detail(id) {
        const [row] = await this.db.query("SELECT id,title,summary,traffic,starting_graph,baseline,to_jsonb(challenges)->'learning' AS learning,to_jsonb(challenges)->'exercise_rules' AS exercise_rules,jsonb_build_object('p95Ms',goal_p95_ms,'errorRate',goal_error_rate) AS goal FROM challenges WHERE id=$1 AND status='published'", [id]);
        if (!row)
            throw new errors_1.AppException("NOT_FOUND", "Challenge not found");
        return (0, challenge_projection_1.publicChallenge)(row);
    }
    attempt(row) {
        if (!row.design_id)
            throw new errors_1.AppException("NOT_FOUND", "The attempt design was deleted; its submissions are retained");
        return attempts_schema_1.attemptSchema.parse({
            id: row.id,
            challengeId: row.challenge_id,
            designId: row.design_id,
            createdAt: row.created_at.toISOString(),
        });
    }
    submission(row) {
        return attempts_schema_1.submissionSchema.parse({
            ...(row.rule_snapshot ? { rulesVersion: 1 } : {}),
            ...(row.result?.output?.summary?.verdict ? { modelVerdict: row.result.output.summary.verdict } : {}),
            id: row.id,
            attemptId: row.attempt_id,
            requestId: row.request_id,
            designRevision: row.design_revision,
            status: row.status,
            passes: row.result?.passes ?? null,
            p95: row.result?.p95 ?? null,
            errorRate: row.result?.errorRate ?? null,
            engineVersion: row.result?.engineVersion ?? null,
            createdAt: row.created_at.toISOString(),
            completedAt: row.completed_at?.toISOString() ?? null,
        });
    }
    async start(owner, challengeId) {
        return this.db.transaction(async (m) => {
            await m.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
                "attempt:" + owner + ":" + challengeId,
            ]);
            const [old] = await m.query("SELECT * FROM challenge_attempts WHERE learner_id=$1 AND challenge_id=$2", [owner, challengeId]);
            if (old)
                return this.attempt(old);
            const [c] = await m.query("SELECT * FROM challenges WHERE id=$1 AND status='published' FOR SHARE", [challengeId]);
            if (!c)
                throw new errors_1.AppException("NOT_FOUND", "Challenge not found");
            const now = new Date();
            const design = await m.save(design_entity_1.SavedDesign, m.create(design_entity_1.SavedDesign, {
                ownerId: owner,
                name: c.title,
                description: "Private challenge attempt",
                source: "blank",
                templateId: null,
                schemaVersion: 1,
                graph: c.starting_graph,
                traffic: c.traffic,
                revision: 1,
                createdAt: now,
                updatedAt: now,
                archivedAt: null,
            }));
            await (0, record_version_1.recordVersion)(m, this.designs.dto(design), "create");
            const [row] = await m.query("INSERT INTO challenge_attempts(challenge_id,learner_id,design_id) VALUES($1,$2,$3) RETURNING *", [challengeId, owner, design.id]);
            return this.attempt(row);
        });
    }
    async own(owner, attemptId) {
        const [row] = await this.db.query("SELECT * FROM challenge_attempts WHERE id=$1 AND learner_id=$2", [attemptId, owner]);
        if (!row)
            throw new errors_1.AppException("NOT_FOUND", "Attempt not found");
        await this.db.query("UPDATE challenge_submissions SET status='interrupted',completed_at=now() WHERE attempt_id=$1 AND status='pending' AND created_at < now()-interval '2 minutes'", [attemptId]);
        const submissions = await this.db.query("SELECT * FROM challenge_submissions WHERE attempt_id=$1 ORDER BY created_at DESC,id DESC", [attemptId]);
        const notes = await this.db.query(`SELECT f.id, f.submission_id, COALESCE(u.display_name, 'Former Instructor') AS display_name, f.body, f.created_at FROM challenge_feedback f
         JOIN challenge_submissions s ON s.id = f.submission_id LEFT JOIN users u ON u.id = f.instructor_id
         WHERE s.attempt_id = $1 ORDER BY f.created_at DESC, f.id DESC`, [attemptId]);
        return {
            attempt: this.attempt(row),
            challenge: await this.challengeContext(row.challenge_id),
            submissions: submissions.map((r) => this.submission(r)),
            feedback: notes.map((n) => attempts_schema_1.feedbackSchema.parse({
                id: n.id,
                submissionId: n.submission_id,
                author: { displayName: n.display_name },
                text: n.body,
                createdAt: n.created_at.toISOString(),
            })),
        };
    }
    async submit(owner, attemptId, raw) {
        const request = attempts_schema_1.submitAttemptSchema.parse(raw);
        const accepted = await this.db.transaction(async (m) => {
            const [a] = await m.query("SELECT * FROM challenge_attempts WHERE id=$1 AND learner_id=$2 FOR UPDATE", [attemptId, owner]);
            if (!a)
                throw new errors_1.AppException("NOT_FOUND", "Attempt not found");
            const [old] = await m.query("SELECT * FROM challenge_submissions WHERE attempt_id=$1 AND request_id=$2", [attemptId, request.requestId]);
            if (old) {
                if (old.design_revision !== request.expectedRevision)
                    throw new errors_1.AppException("CONFLICT", "Request identity already used for another revision");
                return { row: old, fresh: false };
            }
            const [c] = await m.query("SELECT * FROM challenges WHERE id=$1 AND status='published' FOR SHARE", [a.challenge_id]);
            if (!c)
                throw new errors_1.AppException("CONFLICT", "This challenge is archived; earlier results are retained", { reason: "CHALLENGE_ARCHIVED" });
            const [{ count }] = await m.query("SELECT count(*)::int AS count FROM challenge_submissions WHERE attempt_id=$1 AND status IN ('pending','completed')", [attemptId]);
            if (count >= attempts_schema_1.SUBMISSION_LIMIT)
                throw new errors_1.AppException("VALIDATION_FAILED", "Twenty graded submissions is the limit", { reason: "SUBMISSION_LIMIT" });
            if ((await m.query("SELECT id FROM challenge_submissions WHERE attempt_id=$1 AND status='pending'", [attemptId])).length)
                throw new errors_1.AppException("RATE_LIMITED", "A submission is still being judged");
            if (!a.design_id)
                throw new errors_1.AppException("NOT_FOUND", "Attempt design was deleted");
            const d = await this.designs.owned(owner, a.design_id, m, true);
            this.designs.revision(d, request.expectedRevision);
            const goal = { p95Ms: c.goal_p95_ms, errorRate: c.goal_error_rate };
            const snapshot = attempts_schema_1.judgedSnapshotSchema.parse({
                schemaVersion: 1,
                graph: d.graph,
                traffic: {
                    ...c.traffic,
                    sloP95: goal.p95Ms,
                    errorBudget: goal.errorRate,
                },
            });
            const checked = this.simulation.validate(snapshot);
            if (!checked.ok)
                throw new errors_1.AppException("VALIDATION_FAILED", "Fix the graph before submitting", { reason: "INVALID_GRAPH" });
            if (c.exercise_rules) {
                const issues = (0, exercise_rules_1.exerciseIssues)(graph_schema_1.graphSchema.parse(c.starting_graph), snapshot.graph, c.exercise_rules);
                if (issues.length)
                    throw new errors_1.AppException("VALIDATION_FAILED", "This design is outside the challenge rules", { reason: "EXERCISE_RULES", issues });
            }
            const [row] = await m.query(c.exercise_rules ? "INSERT INTO challenge_submissions(attempt_id,request_id,design_revision,snapshot,goal,status,rule_snapshot) VALUES($1,$2,$3,$4,$5,'pending',$6) RETURNING *" : "INSERT INTO challenge_submissions(attempt_id,request_id,design_revision,snapshot,goal,status) VALUES($1,$2,$3,$4,$5,'pending') RETURNING *", [
                attemptId,
                request.requestId,
                d.revision,
                JSON.stringify(snapshot),
                JSON.stringify(goal),
                ...(c.exercise_rules ? [JSON.stringify(c.exercise_rules)] : []),
            ]);
            return { row: row, fresh: true };
        });
        if (accepted.fresh)
            void this.evaluate(owner, accepted.row);
        return this.submission(accepted.row);
    }
    async evaluate(owner, row) {
        try {
            const run = await this.simulation.run(owner, {
                kind: "simulation",
                snapshot: attempts_schema_1.judgedSnapshotSchema.parse(row.snapshot),
            });
            if (!run.output || run.output.kind !== "simulation")
                throw new Error("Invalid graph");
            const s = run.output.summary;
            const result = {
                ...(0, judge_challenge_1.judgeChallenge)(s.p95, s.errorRate, row.goal),
                engineVersion: run.engineVersion,
                output: run.output,
                fingerprint: run.fingerprint,
            };
            await this.db.query("UPDATE challenge_submissions SET status='completed',result=$2,completed_at=now() WHERE id=$1 AND status='pending'", [row.id, JSON.stringify(result)]);
        }
        catch {
            await this.db
                .query("UPDATE challenge_submissions SET status='failed',completed_at=now() WHERE id=$1 AND status='pending'", [row.id])
                .catch(() => undefined);
        }
    }
    async progress(owner) {
        const attempts = await this.db.query(`SELECT a.id,a.challenge_id,a.design_id,a.created_at,c.title,c.status AS challenge_status,
      jsonb_build_object('p95Ms',c.goal_p95_ms,'errorRate',c.goal_error_rate) AS goal
      FROM challenge_attempts a JOIN challenges c ON c.id=a.challenge_id WHERE a.learner_id=$1 ORDER BY a.created_at DESC,a.id DESC LIMIT 200`, [owner]);
        const items = [];
        for (const a of attempts) {
            const rows = await this.db.query("SELECT * FROM challenge_submissions WHERE attempt_id=$1 ORDER BY created_at DESC,id DESC", [a.id]);
            const submissions = rows.map((r) => this.submission(r));
            const graded = submissions.filter((s) => s.status === "completed");
            const best = [...graded].sort((a, b) => Number(b.passes) - Number(a.passes) ||
                a.p95 - b.p95 ||
                a.errorRate - b.errorRate ||
                a.createdAt.localeCompare(b.createdAt) ||
                a.id.localeCompare(b.id))[0] ?? null;
            items.push({
                attemptId: a.id,
                challengeId: a.challenge_id,
                designId: a.design_id,
                title: a.title,
                archived: a.challenge_status === "archived",
                goal: a.goal,
                passed: graded.some((s) => s.passes),
                best,
                submissions,
            });
        }
        return {
            attempted: items.length,
            passed: items.filter((i) => i.passed).length,
            items,
        };
    }
    async challengeContext(id) {
        const [c] = await this.db.query("SELECT title,status,goal_p95_ms,goal_error_rate FROM challenges WHERE id=$1", [id]);
        return {
            title: c.title,
            archived: c.status === "archived",
            goal: { p95Ms: c.goal_p95_ms, errorRate: c.goal_error_rate },
        };
    }
};
exports.LearnerChallengesService = LearnerChallengesService;
exports.LearnerChallengesService = LearnerChallengesService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [typeorm_1.DataSource,
        designs_service_1.DesignsService,
        simulation_service_1.SimulationService])
], LearnerChallengesService);
