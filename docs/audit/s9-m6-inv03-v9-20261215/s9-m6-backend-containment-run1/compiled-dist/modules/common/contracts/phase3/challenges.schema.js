"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.challengeSchema = exports.challengeBaselineSchema = exports.patchChallengeRequestSchema = exports.createChallengeRequestSchema = exports.startingDesignRefSchema = exports.challengeTrafficSchema = exports.challengeGoalSchema = exports.challengeStatusSchema = exports.CHALLENGE_MAX_PER_INSTRUCTOR = exports.CHALLENGE_SUMMARY_MAX = exports.CHALLENGE_TITLE_MAX = void 0;
const zod_1 = require("zod");
const challenge_learning_schema_1 = require("./challenge-learning.schema");
const graph_schema_1 = require("../phase2/graph.schema");
exports.CHALLENGE_TITLE_MAX = 80;
exports.CHALLENGE_SUMMARY_MAX = 2000;
exports.CHALLENGE_MAX_PER_INSTRUCTOR = 50;
const plain = (max) => zod_1.z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((t) => !t.includes("\u0000"), "Text cannot contain a null character");
exports.challengeStatusSchema = zod_1.z.enum(["draft", "published", "archived"]);
exports.challengeGoalSchema = zod_1.z.strictObject({
    p95Ms: zod_1.z.number().min(1).max(60000),
    errorRate: zod_1.z.number().min(0).max(1),
});
exports.challengeTrafficSchema = graph_schema_1.trafficSchema.omit({ sloP95: true, errorBudget: true });
exports.startingDesignRefSchema = zod_1.z.strictObject({ designId: zod_1.z.uuid(), revision: zod_1.z.number().int().positive().optional() });
exports.createChallengeRequestSchema = zod_1.z.strictObject({
    learning: challenge_learning_schema_1.challengeLearningSchema.nullable().optional(),
    policy: challenge_learning_schema_1.exerciseProfileSchema.nullable().optional(),
    title: plain(exports.CHALLENGE_TITLE_MAX),
    summary: plain(exports.CHALLENGE_SUMMARY_MAX),
    goal: exports.challengeGoalSchema,
    traffic: exports.challengeTrafficSchema,
    from: exports.startingDesignRefSchema,
});
exports.patchChallengeRequestSchema = zod_1.z
    .strictObject({
    learning: challenge_learning_schema_1.challengeLearningSchema.nullable().optional(),
    policy: challenge_learning_schema_1.exerciseProfileSchema.nullable().optional(),
    title: plain(exports.CHALLENGE_TITLE_MAX).optional(),
    summary: plain(exports.CHALLENGE_SUMMARY_MAX).optional(),
    goal: exports.challengeGoalSchema.optional(),
    traffic: exports.challengeTrafficSchema.optional(),
    from: exports.startingDesignRefSchema.optional(),
})
    .refine((v) => Object.keys(v).length > 0, "Nothing to change");
exports.challengeBaselineSchema = zod_1.z.strictObject({
    p95: zod_1.z.number().nonnegative(),
    errorRate: zod_1.z.number().min(0).max(1),
    passes: zod_1.z.boolean(),
    engineVersion: zod_1.z.string(),
});
exports.challengeSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    learning: challenge_learning_schema_1.challengeLearningSchema.nullable().optional(),
    rules: challenge_learning_schema_1.challengeRulesSchema.nullable().optional(),
    title: zod_1.z.string(),
    summary: zod_1.z.string(),
    goal: exports.challengeGoalSchema,
    traffic: graph_schema_1.trafficSchema,
    status: exports.challengeStatusSchema,
    baseline: exports.challengeBaselineSchema.nullable(),
    componentCount: zod_1.z.number().int().nonnegative(),
    createdAt: zod_1.z.iso.datetime(),
    updatedAt: zod_1.z.iso.datetime(),
    publishedAt: zod_1.z.iso.datetime().nullable(),
    archivedAt: zod_1.z.iso.datetime().nullable(),
});
