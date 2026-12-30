"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.publicChallengeListSchema = exports.challengeProgressSchema = exports.challengeProgressItemSchema = exports.attemptViewSchema = exports.feedbackSchema = exports.FEEDBACK_MAX_PER_SUBMISSION = exports.FEEDBACK_MAX_CHARS = exports.judgedSnapshotSchema = exports.submissionSchema = exports.attemptSchema = exports.submitAttemptSchema = exports.publicChallengeSchema = exports.SUBMISSION_LIMIT = void 0;
const zod_1 = require("zod");
const challenge_learning_schema_1 = require("./challenge-learning.schema");
const graph_schema_1 = require("../phase2/graph.schema");
const challenges_schema_1 = require("./challenges.schema");
const challenges_schema_2 = require("./challenges.schema");
const graph_schema_2 = require("../phase2/graph.schema");
exports.SUBMISSION_LIMIT = 20;
exports.publicChallengeSchema = zod_1.z.strictObject({
    traffic: graph_schema_2.trafficSchema.optional(),
    preview: graph_schema_1.topologyPreviewSchema.nullable().optional(),
    learning: challenge_learning_schema_1.challengeLearningSchema.nullable().optional(),
    rules: challenge_learning_schema_1.challengeRulesSchema.nullable().optional(),
    baseline: challenges_schema_1.challengeBaselineSchema.nullable().optional(),
    id: zod_1.z.uuid(),
    title: zod_1.z.string(),
    summary: zod_1.z.string(),
    goal: challenges_schema_2.challengeGoalSchema,
});
exports.submitAttemptSchema = zod_1.z.strictObject({
    requestId: zod_1.z.uuid(),
    expectedRevision: zod_1.z.number().int().positive(),
});
exports.attemptSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    challengeId: zod_1.z.uuid(),
    designId: zod_1.z.uuid(),
    createdAt: zod_1.z.iso.datetime(),
});
exports.submissionSchema = zod_1.z.strictObject({
    rulesVersion: zod_1.z.literal(1).optional(),
    modelVerdict: zod_1.z.enum(["pass", "strained", "fail"]).optional(),
    id: zod_1.z.uuid(),
    attemptId: zod_1.z.uuid(),
    requestId: zod_1.z.uuid(),
    designRevision: zod_1.z.number().int().positive(),
    status: zod_1.z.enum(["pending", "completed", "failed", "interrupted"]),
    passes: zod_1.z.boolean().nullable(),
    p95: zod_1.z.number().nonnegative().nullable(),
    errorRate: zod_1.z.number().min(0).max(1).nullable(),
    engineVersion: zod_1.z.string().nullable(),
    createdAt: zod_1.z.iso.datetime(),
    completedAt: zod_1.z.iso.datetime().nullable(),
});
exports.judgedSnapshotSchema = zod_1.z.strictObject({
    schemaVersion: zod_1.z.literal(1),
    graph: graph_schema_2.graphSchema,
    traffic: graph_schema_2.trafficSchema,
});
exports.FEEDBACK_MAX_CHARS = 2000;
exports.FEEDBACK_MAX_PER_SUBMISSION = 20;
exports.feedbackSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    submissionId: zod_1.z.uuid(),
    author: zod_1.z.strictObject({ displayName: zod_1.z.string() }),
    text: zod_1.z.string(),
    createdAt: zod_1.z.iso.datetime(),
});
exports.attemptViewSchema = zod_1.z.strictObject({
    attempt: exports.attemptSchema,
    challenge: zod_1.z.strictObject({
        title: zod_1.z.string(),
        archived: zod_1.z.boolean(),
        goal: challenges_schema_2.challengeGoalSchema,
    }),
    submissions: zod_1.z.array(exports.submissionSchema),
    feedback: zod_1.z.array(exports.feedbackSchema),
});
exports.challengeProgressItemSchema = zod_1.z.strictObject({
    attemptId: zod_1.z.uuid(),
    challengeId: zod_1.z.uuid(),
    designId: zod_1.z.uuid().nullable(),
    title: zod_1.z.string(),
    archived: zod_1.z.boolean(),
    goal: challenges_schema_2.challengeGoalSchema,
    passed: zod_1.z.boolean(),
    best: exports.submissionSchema.nullable(),
    submissions: zod_1.z.array(exports.submissionSchema),
});
exports.challengeProgressSchema = zod_1.z.strictObject({
    attempted: zod_1.z.number().int().nonnegative(),
    passed: zod_1.z.number().int().nonnegative(),
    items: zod_1.z.array(exports.challengeProgressItemSchema),
});
exports.publicChallengeListSchema = zod_1.z.array(exports.publicChallengeSchema);
