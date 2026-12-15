"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.instructorSubmissionDetailSchema = exports.instructorSubmissionListSchema = exports.instructorSubmissionSchema = exports.createFeedbackRequestSchema = exports.feedbackTextSchema = void 0;
const zod_1 = require("zod");
const challenges_schema_1 = require("./challenges.schema");
const attempts_schema_1 = require("./attempts.schema");
exports.feedbackTextSchema = zod_1.z
    .string()
    .trim()
    .min(1)
    .max(attempts_schema_1.FEEDBACK_MAX_CHARS)
    .refine((t) => !t.includes("\u0000"), "Text cannot contain a null character");
exports.createFeedbackRequestSchema = zod_1.z.strictObject({ text: exports.feedbackTextSchema });
exports.instructorSubmissionSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    attemptId: zod_1.z.uuid(),
    learner: zod_1.z.strictObject({ displayName: zod_1.z.string() }),
    designRevision: zod_1.z.number().int().positive(),
    passes: zod_1.z.boolean(),
    p95: zod_1.z.number().nonnegative(),
    errorRate: zod_1.z.number().min(0).max(1),
    engineVersion: zod_1.z.string(),
    createdAt: zod_1.z.iso.datetime(),
    completedAt: zod_1.z.iso.datetime().nullable(),
    feedbackCount: zod_1.z.number().int().nonnegative(),
});
exports.instructorSubmissionListSchema = zod_1.z.array(exports.instructorSubmissionSchema);
exports.instructorSubmissionDetailSchema = zod_1.z.strictObject({
    submission: exports.instructorSubmissionSchema,
    challenge: zod_1.z.strictObject({ id: zod_1.z.uuid(), title: zod_1.z.string(), goal: challenges_schema_1.challengeGoalSchema }),
    snapshot: attempts_schema_1.judgedSnapshotSchema,
    feedback: zod_1.z.array(attempts_schema_1.feedbackSchema),
});
