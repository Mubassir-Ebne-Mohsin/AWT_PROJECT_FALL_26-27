"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.groqCredentials = exports.GROQ_CREDENTIALS = exports.AI_FETCH = exports.AI_SETTINGS = void 0;
exports.aiSettings = aiSettings;
const config_1 = require("../../config");
exports.AI_SETTINGS = Symbol("AI_SETTINGS");
exports.AI_FETCH = Symbol("AI_FETCH");
exports.GROQ_CREDENTIALS = Symbol("GROQ_CREDENTIALS");
function aiSettings() {
    const e = config_1.appConfig.env;
    return {
        enabled: e.AI_ENABLED,
        explanations: e.AI_EXPLANATIONS,
        provider: e.AI_PROVIDER,
        features: e.AI_FEATURES,
        baseUrl: e.OLLAMA_BASE_URL,
        model: e.AI_PROVIDER === "groq" ? e.GROQ_MODEL : e.OLLAMA_MODEL,
        quota: {
            requestsPerMinute: e.GROQ_LIMIT_RPM,
            requestsPerDay: e.GROQ_LIMIT_RPD,
            tokensPerMinute: e.GROQ_LIMIT_TPM,
            tokensPerDay: e.GROQ_LIMIT_TPD,
            margin: e.GROQ_QUOTA_MARGIN,
            userPerDay: e.AI_USER_DAILY_LIMIT,
        },
        deadlineMs: e.AI_DEADLINE_MS,
        minFreeMiB: e.AI_MIN_FREE_MIB,
        minCommitMiB: e.AI_MIN_COMMIT_MIB,
    };
}
const groqCredentials = () => ({ apiKey: config_1.appConfig.env.GROQ_API_KEY });
exports.groqCredentials = groqCredentials;
