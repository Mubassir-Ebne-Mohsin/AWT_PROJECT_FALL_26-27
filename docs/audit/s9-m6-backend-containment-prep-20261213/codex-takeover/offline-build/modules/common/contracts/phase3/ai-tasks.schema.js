"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.aiWhatIfSchema = exports.aiWhatIfRequestSchema = exports.WHATIF_MAX_CHARS = exports.aiFixIntentSchema = exports.aiClarificationSchema = exports.aiClarificationChoiceSchema = exports.aiFixIntentRequestSchema = exports.FIX_INTENT_MAX_CHARS = exports.aiDescribePreparedSchema = exports.aiDescribeRequestSchema = exports.aiTasksReadinessSchema = exports.aiTaskReadinessSchema = exports.DESCRIBE_MAX_CHARS = exports.aiTaskNameSchema = exports.AI_TASK_NAMES = void 0;
const zod_1 = require("zod");
const api_schema_1 = require("../phase2/api.schema");
const ai_schema_1 = require("./ai.schema");
const fixes_schema_1 = require("./fixes.schema");
const what_if_schema_1 = require("./what-if.schema");
exports.AI_TASK_NAMES = ["describe", "whatif", "fixes"];
exports.aiTaskNameSchema = zod_1.z.enum(exports.AI_TASK_NAMES);
exports.DESCRIBE_MAX_CHARS = 500;
exports.aiTaskReadinessSchema = zod_1.z.strictObject({
    task: exports.aiTaskNameSchema,
    enabled: zod_1.z.boolean(),
    available: zod_1.z.boolean(),
    provider: ai_schema_1.aiProviderSchema,
    model: zod_1.z.string(),
    reason: zod_1.z.enum(["AVAILABLE", "DISABLED", "PROVIDER_NOT_CONFIGURED", "QUOTA_EXHAUSTED"]),
    retryAfterSeconds: zod_1.z.number().int().positive().optional(),
});
exports.aiTasksReadinessSchema = zod_1.z.strictObject({ tasks: zod_1.z.array(exports.aiTaskReadinessSchema).max(3) });
exports.aiDescribeRequestSchema = zod_1.z.strictObject({
    text: zod_1.z.string().trim().min(1).max(exports.DESCRIBE_MAX_CHARS),
});
exports.aiDescribePreparedSchema = zod_1.z.strictObject({
    design: api_schema_1.createDesignSchema,
    assumptions: zod_1.z.array(zod_1.z.string().max(300)).max(12),
    provider: ai_schema_1.aiProviderSchema,
    model: zod_1.z.string(),
});
exports.FIX_INTENT_MAX_CHARS = 200;
exports.aiFixIntentRequestSchema = zod_1.z.strictObject({ goal: zod_1.z.string().trim().min(1).max(exports.FIX_INTENT_MAX_CHARS) });
exports.aiClarificationChoiceSchema = zod_1.z.strictObject({ id: zod_1.z.string().max(40), label: zod_1.z.string().max(80), filter: fixes_schema_1.fixFilterSchema });
exports.aiClarificationSchema = zod_1.z.strictObject({
    reason: zod_1.z.enum(["copies_or_replica", "conflicting_preferences"]),
    question: zod_1.z.string().max(200),
    choices: zod_1.z.array(exports.aiClarificationChoiceSchema).min(2).max(4),
});
exports.aiFixIntentSchema = zod_1.z.strictObject({
    understood: zod_1.z.boolean(),
    status: zod_1.z.enum(["SUPPORTED", "CLARIFY", "UNSUPPORTED"]),
    clarification: exports.aiClarificationSchema.nullable(),
    filter: fixes_schema_1.fixFilterSchema,
    interpretation: zod_1.z.array(zod_1.z.string().max(200)).max(4),
    provider: ai_schema_1.aiProviderSchema,
    model: zod_1.z.string(),
});
exports.WHATIF_MAX_CHARS = 300;
exports.aiWhatIfRequestSchema = zod_1.z.strictObject({ text: zod_1.z.string().trim().min(1).max(exports.WHATIF_MAX_CHARS) });
exports.aiWhatIfSchema = zod_1.z.strictObject({
    status: zod_1.z.enum(["SUPPORTED", "UNSUPPORTED", "OUT_OF_RANGE"]),
    change: what_if_schema_1.whatIfChangeSchema,
    interpretation: zod_1.z.array(zod_1.z.string().max(300)).max(4),
    provider: ai_schema_1.aiProviderSchema,
    model: zod_1.z.string(),
});
