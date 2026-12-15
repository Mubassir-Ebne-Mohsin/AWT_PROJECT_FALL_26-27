"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GroqProvider = exports.GROQ_TASK_MAX_COMPLETION_TOKENS = exports.GROQ_MAX_COMPLETION_TOKENS = exports.GROQ_TRANSPORT_SCHEMA = exports.GROQ_URL = void 0;
const zod_1 = require("zod");
const errors_1 = require("../../common/errors");
const ai_schema_1 = require("../../common/contracts/phase3/ai.schema");
const provider_1 = require("./provider");
exports.GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
exports.GROQ_TRANSPORT_SCHEMA = {
    type: "object",
    additionalProperties: false,
    required: ["summary", "evidenceIds", "claims"],
    properties: {
        summary: { type: "string" },
        evidenceIds: { type: "array", items: { type: "string" } },
        claims: { type: "array", items: { type: "string", enum: [...ai_schema_1.AI_CLAIMS] } },
    },
};
exports.GROQ_MAX_COMPLETION_TOKENS = 2048;
exports.GROQ_TASK_MAX_COMPLETION_TOKENS = 1024;
const MAX_REQUEST_BYTES = 12000;
const MAX_RESPONSE_BYTES = 65536;
const unavailable = (message, reason, extra = {}) => new errors_1.AppException("UNAVAILABLE", message, { reason, ...extra });
const invalid = (message) => new errors_1.AppException("VALIDATION_FAILED", message, { reason: "INVALID_OUTPUT" });
const count = zod_1.z.number().int().nonnegative();
const replySchema = zod_1.z.object({
    model: zod_1.z.string(),
    usage: zod_1.z.object({ prompt_tokens: count, completion_tokens: count, total_tokens: count }).optional(),
    choices: zod_1.z
        .array(zod_1.z.object({
        finish_reason: zod_1.z.string(),
        message: zod_1.z.object({ content: zod_1.z.string().nullable(), refusal: zod_1.z.string().nullish() }),
    }))
        .length(1),
});
class GroqProvider {
    settings;
    transport;
    kind = "groq";
    needsHostMemory = false;
    get model() {
        return this.settings.model;
    }
    constructor(settings, transport = fetch) {
        this.settings = settings;
        this.transport = transport;
    }
    async identity() {
        if (!this.settings.apiKey)
            throw unavailable("Hosted AI is not configured", "PROVIDER_NOT_CONFIGURED");
        return { name: this.settings.model, digest: provider_1.HOSTED_DIGEST };
    }
    async idle() {
        return true;
    }
    async unload() {
        return undefined;
    }
    async generate(facts, allowed, _digest, signal, observe) {
        return this.complete({ messages: (0, provider_1.explanationMessages)(facts), noun: "explanation", schemaName: "explanation", schema: exports.GROQ_TRANSPORT_SCHEMA, maxCompletionTokens: exports.GROQ_MAX_COMPLETION_TOKENS, tooLargeReason: "AI_CONTEXT_TOO_LARGE" }, signal, observe, (content) => {
            const result = ai_schema_1.aiResultSchema.parse(JSON.parse(content));
            if (result.evidenceIds.some((id) => !allowed.includes(id)))
                throw invalid("Hosted AI cited evidence that was not supplied");
            return result;
        });
    }
    async structured(task, parse, signal, observe) {
        return this.complete({ messages: task.messages, noun: "answer", schemaName: task.name, schema: task.schema, maxCompletionTokens: task.maxCompletionTokens ?? exports.GROQ_TASK_MAX_COMPLETION_TOKENS, tooLargeReason: "AI_CONTEXT_TOO_LARGE" }, signal, observe, (content) => parse(JSON.parse(content)));
    }
    async complete(request, signal, observe, judge) {
        if (!this.settings.apiKey)
            throw unavailable("Hosted AI is not configured", "PROVIDER_NOT_CONFIGURED");
        if (Buffer.byteLength(JSON.stringify(request.messages), "utf8") > MAX_REQUEST_BYTES)
            throw new errors_1.AppException("VALIDATION_FAILED", "The request is too large", { reason: request.tooLargeReason });
        const started = performance.now();
        const res = await this.transport(exports.GROQ_URL, {
            method: "POST",
            redirect: "error",
            signal,
            headers: { Authorization: `Bearer ${this.settings.apiKey}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                model: this.settings.model,
                messages: request.messages,
                stream: false,
                temperature: 0,
                seed: 42,
                reasoning_effort: "low",
                include_reasoning: false,
                max_completion_tokens: request.maxCompletionTokens,
                response_format: { type: "json_schema", json_schema: { name: request.schemaName, strict: true, schema: request.schema } },
            }),
        });
        if (!res.ok) {
            await res.body?.cancel();
            if (res.status === 429) {
                const retry = Number(res.headers.get("retry-after"));
                observe?.({ latencyMs: Math.round(performance.now() - started), ...(Number.isFinite(retry) && retry > 0 ? { retryAfterSeconds: Math.min(retry, 86400) } : {}) });
                throw new errors_1.AppException("RATE_LIMITED", "Hosted AI quota is temporarily exhausted", {
                    reason: "PROVIDER_RATE_LIMITED",
                    ...(Number.isFinite(retry) && retry > 0 ? { retryAfterSeconds: Math.min(retry, 86400) } : {}),
                });
            }
            throw unavailable("Hosted AI could not complete the request", res.status === 401 || res.status === 403 ? "PROVIDER_AUTH" : "PROVIDER_UNAVAILABLE");
        }
        if (!res.body)
            throw unavailable("Hosted AI returned no response", "PROVIDER_UNAVAILABLE");
        const reader = res.body.getReader();
        const chunks = [];
        let length = 0;
        try {
            for (;;) {
                const chunk = await reader.read();
                if (chunk.done)
                    break;
                length += chunk.value.byteLength;
                if (length > MAX_RESPONSE_BYTES)
                    throw invalid("Hosted AI response is too large");
                chunks.push(chunk.value);
            }
            const reply = replySchema.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
            const choice = reply.choices[0];
            observe?.({
                returnedModel: reply.model,
                finishReason: choice.finish_reason,
                ...(typeof choice.message.content === "string" ? { rawReply: choice.message.content.slice(0, 4096) } : {}),
                latencyMs: Math.round(performance.now() - started),
                ...(reply.usage ? { usage: { promptTokens: reply.usage.prompt_tokens, completionTokens: reply.usage.completion_tokens, totalTokens: reply.usage.total_tokens } } : {}),
            });
            if (reply.model !== this.settings.model)
                throw unavailable("The configured model changed during generation", "MODEL_CHANGED");
            if (choice.finish_reason !== "stop" || choice.message.refusal || choice.message.content === null)
                throw invalid("Hosted AI did not complete the answer");
            return judge(choice.message.content);
        }
        catch (error) {
            if (error instanceof errors_1.AppException || signal.aborted)
                throw error;
            throw invalid("Hosted AI returned an unusable " + request.noun);
        }
        finally {
            await reader.cancel().catch(() => undefined);
        }
    }
}
exports.GroqProvider = GroqProvider;
