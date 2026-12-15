"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEMO_AI_ENV = exports.DEMO_AI_TASKS = exports.DEMO_AI_MODEL = void 0;
exports.applyDemoEnv = applyDemoEnv;
exports.DEMO_AI_MODEL = "openai/gpt-oss-120b";
exports.DEMO_AI_TASKS = ["fixes", "describe", "whatif"];
exports.DEMO_AI_ENV = {
    AI_ENABLED: "true",
    AI_PROVIDER: "groq",
    AI_FEATURES: exports.DEMO_AI_TASKS.join(","),
    AI_EXPLANATIONS: "false",
    GROQ_MODEL: exports.DEMO_AI_MODEL,
};
function applyDemoEnv(env = process.env) {
    for (const [name, value] of Object.entries(exports.DEMO_AI_ENV))
        env[name] = value;
}
