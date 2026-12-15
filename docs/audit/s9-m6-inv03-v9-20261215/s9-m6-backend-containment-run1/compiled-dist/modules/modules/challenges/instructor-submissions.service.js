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
exports.InstructorSubmissionsService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const errors_1 = require("../../common/errors");
const attempts_schema_1 = require("../../common/contracts/phase3/attempts.schema");
const instructor_submissions_schema_1 = require("../../common/contracts/phase3/instructor-submissions.schema");
const SUMMARY_COLUMNS = `s.id, s.attempt_id, u.display_name, s.design_revision, s.result, s.created_at, s.completed_at,
    (SELECT count(*)::int FROM challenge_feedback f WHERE f.submission_id = s.id) AS feedback_count`;
const SUMMARY_FROM = `FROM challenge_submissions s
  JOIN challenge_attempts a ON a.id = s.attempt_id
  JOIN challenges c ON c.id = a.challenge_id
  JOIN users u ON u.id = a.learner_id`;
let InstructorSubmissionsService = class InstructorSubmissionsService {
    db;
    constructor(db) {
        this.db = db;
    }
    summary(r) {
        return instructor_submissions_schema_1.instructorSubmissionSchema.parse({
            id: r.id,
            attemptId: r.attempt_id,
            learner: { displayName: r.display_name },
            designRevision: r.design_revision,
            passes: r.result.passes,
            p95: r.result.p95,
            errorRate: r.result.errorRate,
            engineVersion: r.result.engineVersion,
            createdAt: r.created_at.toISOString(),
            completedAt: r.completed_at?.toISOString() ?? null,
            feedbackCount: r.feedback_count,
        });
    }
    feedback(r) {
        return attempts_schema_1.feedbackSchema.parse({
            id: r.id,
            submissionId: r.submission_id,
            author: { displayName: r.display_name },
            text: r.body,
            createdAt: r.created_at.toISOString(),
        });
    }
    async list(instructorId, challengeId) {
        const [own] = await this.db.query("SELECT id FROM challenges WHERE id = $1 AND instructor_id = $2", [challengeId, instructorId]);
        if (!own)
            throw new errors_1.AppException("NOT_FOUND", "Challenge not found");
        const rows = await this.db.query(`SELECT ${SUMMARY_COLUMNS} ${SUMMARY_FROM}
       WHERE c.id = $1 AND c.instructor_id = $2 AND s.status = 'completed' ORDER BY s.created_at DESC, s.id DESC LIMIT 200`, [challengeId, instructorId]);
        return instructor_submissions_schema_1.instructorSubmissionListSchema.parse(rows.map((r) => this.summary(r)));
    }
    async detail(instructorId, submissionId) {
        const [row] = await this.db.query(`SELECT ${SUMMARY_COLUMNS}, s.snapshot, c.id AS challenge_id, c.title AS challenge_title, c.goal_p95_ms, c.goal_error_rate
       ${SUMMARY_FROM} WHERE s.id = $1 AND c.instructor_id = $2 AND s.status = 'completed'`, [submissionId, instructorId]);
        if (!row)
            throw new errors_1.AppException("NOT_FOUND", "Submission not found");
        const notes = await this.db.query(`SELECT f.id, f.submission_id, COALESCE(u.display_name, 'Former Instructor') AS display_name, f.body, f.created_at FROM challenge_feedback f
       LEFT JOIN users u ON u.id = f.instructor_id WHERE f.submission_id = $1 ORDER BY f.created_at ASC, f.id ASC`, [submissionId]);
        return instructor_submissions_schema_1.instructorSubmissionDetailSchema.parse({
            submission: this.summary(row),
            challenge: { id: row.challenge_id, title: row.challenge_title, goal: { p95Ms: row.goal_p95_ms, errorRate: row.goal_error_rate } },
            snapshot: attempts_schema_1.judgedSnapshotSchema.parse(row.snapshot),
            feedback: notes.map((n) => this.feedback(n)),
        });
    }
    async addFeedback(instructorId, submissionId, raw) {
        const parsed = instructor_submissions_schema_1.createFeedbackRequestSchema.safeParse(raw);
        if (!parsed.success)
            throw new errors_1.AppException("VALIDATION_FAILED", "Invalid feedback");
        return this.db.transaction(async (m) => {
            const [own] = await m.query(`SELECT s.id FROM challenge_submissions s JOIN challenge_attempts a ON a.id = s.attempt_id
         JOIN challenges c ON c.id = a.challenge_id
         WHERE s.id = $1 AND c.instructor_id = $2 AND s.status = 'completed' FOR UPDATE OF s`, [submissionId, instructorId]);
            if (!own)
                throw new errors_1.AppException("NOT_FOUND", "Submission not found");
            const [{ count }] = await m.query("SELECT count(*)::int AS count FROM challenge_feedback WHERE submission_id = $1", [submissionId]);
            if (count >= attempts_schema_1.FEEDBACK_MAX_PER_SUBMISSION)
                throw new errors_1.AppException("VALIDATION_FAILED", "This submission already has the maximum number of feedback notes", {
                    reason: "FEEDBACK_LIMIT",
                    limit: attempts_schema_1.FEEDBACK_MAX_PER_SUBMISSION,
                });
            const [row] = await m.query(`WITH ins AS (INSERT INTO challenge_feedback(submission_id, instructor_id, body) VALUES ($1, $2, $3) RETURNING *)
         SELECT ins.id, ins.submission_id, u.display_name, ins.body, ins.created_at FROM ins JOIN users u ON u.id = ins.instructor_id`, [submissionId, instructorId, parsed.data.text]);
            return this.feedback(row);
        });
    }
};
exports.InstructorSubmissionsService = InstructorSubmissionsService;
exports.InstructorSubmissionsService = InstructorSubmissionsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [typeorm_1.DataSource])
], InstructorSubmissionsService);
