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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.OllamaProvider = exports.FOUNDATION_PROMPT = void 0;
const common_1 = require("@nestjs/common");
const zod_1 = require("zod");
const errors_1 = require("../../common/errors");
const ai_schema_1 = require("../../common/contracts/phase3/ai.schema");
const ai_settings_1 = require("./ai.settings");
const provider_1 = require("./provider");
var provider_2 = require("./provider");
Object.defineProperty(exports, "FOUNDATION_PROMPT", { enumerable: true, get: function () { return provider_2.FOUNDATION_PROMPT; } });
const responseSchema = zod_1.z.object({
    model: zod_1.z.string(),
    done: zod_1.z.literal(true),
    done_reason: zod_1.z.literal("stop"),
    message: zod_1.z.object({ content: zod_1.z.string().max(4096) }),
});
let OllamaProvider = class OllamaProvider {
    settings;
    fetcher;
    kind = "ollama";
    needsHostMemory = true;
    get model() {
        return this.settings.model;
    }
    constructor(settings, fetcher) {
        this.settings = settings;
        this.fetcher = fetcher;
    }
    async json(path, body, signal, maxBytes = 131072) {
        const response = await this.fetcher(this.settings.baseUrl + path, {
            method: body === undefined ? "GET" : "POST",
            headers: body === undefined ? undefined : { "Content-Type": "application/json" },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal,
            redirect: "error",
        });
        if (!response.ok) {
            await response.body?.cancel();
            throw new Error("Local provider rejected request");
        }
        if (!response.body)
            throw new Error("Empty provider body");
        const reader = response.body.getReader();
        const parts = [];
        let length = 0;
        try {
            while (true) {
                const chunk = await reader.read();
                if (chunk.done)
                    break;
                length += chunk.value.byteLength;
                if (length > maxBytes)
                    throw new Error("Provider response too large");
                parts.push(chunk.value);
            }
            return JSON.parse(Buffer.concat(parts).toString("utf8"));
        }
        finally {
            await reader.cancel().catch(() => undefined);
        }
    }
    async metadata(signal = AbortSignal.timeout(3000)) {
        const data = zod_1.z
            .object({
            models: zod_1.z
                .array(zod_1.z.object({
                name: zod_1.z.string(),
                digest: zod_1.z.string().regex(/^[a-f0-9]{64}$/),
            }))
                .max(100),
        })
            .parse(await this.json("/api/tags", undefined, signal));
        return data.models.find((m) => m.name === this.settings.model) ?? null;
    }
    async identity(signal) {
        const found = await this.metadata(signal);
        return found ? { name: found.name, digest: found.digest } : null;
    }
    async idle(signal = AbortSignal.timeout(3000)) {
        const data = zod_1.z
            .object({ models: zod_1.z.array(zod_1.z.object({ name: zod_1.z.string() })).max(100) })
            .parse(await this.json("/api/ps", undefined, signal));
        return data.models.length === 0;
    }
    async generate(facts, allowed, digest, signal) {
        const messages = (0, provider_1.explanationMessages)(facts);
        if (Buffer.byteLength(JSON.stringify(messages), "utf8") > 1400)
            throw new errors_1.AppException("VALIDATION_FAILED", "AI evidence exceeds the tested context budget", { reason: "AI_CONTEXT_TOO_LARGE" });
        const grammar = zod_1.z.toJSONSchema(ai_schema_1.aiResultSchema);
        const data = responseSchema.safeParse(await this.json("/api/chat", {
            model: this.settings.model,
            messages,
            format: grammar,
            stream: false,
            keep_alive: 0,
            options: {
                num_ctx: 2048,
                num_predict: 256,
                temperature: 0,
                seed: 42,
            },
        }, signal, 16384));
        if (!data.success || data.data.model !== this.settings.model)
            throw new errors_1.AppException("VALIDATION_FAILED", "Local AI returned invalid or truncated output", { reason: "INVALID_OUTPUT" });
        let output;
        try {
            output = JSON.parse(data.data.message.content);
        }
        catch {
            throw new errors_1.AppException("VALIDATION_FAILED", "Local AI returned invalid JSON", { reason: "INVALID_OUTPUT" });
        }
        const result = ai_schema_1.aiResultSchema.safeParse(output);
        if (!result.success ||
            result.data.evidenceIds.some((id) => !allowed.includes(id)))
            throw new errors_1.AppException("VALIDATION_FAILED", "Local AI returned unsupported evidence", { reason: "INVALID_OUTPUT" });
        if ((await this.metadata(signal))?.digest !== digest)
            throw new errors_1.AppException("UNAVAILABLE", "The configured model changed during generation", { reason: "MODEL_CHANGED" });
        return result.data;
    }
    async unload() {
        await this.json("/api/generate", { model: this.settings.model, keep_alive: 0 }, AbortSignal.timeout(3000), 16384);
    }
};
exports.OllamaProvider = OllamaProvider;
exports.OllamaProvider = OllamaProvider = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(ai_settings_1.AI_SETTINGS)),
    __param(1, (0, common_1.Inject)(ai_settings_1.AI_FETCH)),
    __metadata("design:paramtypes", [Object, Object])
], OllamaProvider);
