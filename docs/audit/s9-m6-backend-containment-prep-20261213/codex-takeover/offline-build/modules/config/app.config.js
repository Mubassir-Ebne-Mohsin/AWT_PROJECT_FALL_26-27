"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.appConfig = exports.envSchema = void 0;
const zod_1 = require("zod");
const dotenv = __importStar(require("dotenv"));
const zod_validation_error_1 = require("zod-validation-error");
dotenv.config({ quiet: true });
const emptyToUndefined = (v) => (v === "" ? undefined : v);
exports.envSchema = zod_1.z
    .object({
    NODE_ENV: zod_1.z
        .enum(["development", "test", "production"])
        .default("development"),
    HOSTED_PUBLIC_HOST: zod_1.z.string().max(253).default(""),
    HOSTED_MODE: zod_1.z.enum(["true", "false"]).default("false").transform(v => v === "true"),
    HOSTED_PRIVATE_NETWORK: zod_1.z.enum(["true", "false"]).default("false").transform(v => v === "true"),
    PORT: zod_1.z.coerce.number().int().positive().default(5001),
    TRUST_PROXY_HOPS: zod_1.z.coerce.number().int().min(0).default(0),
    CORS_ORIGINS: zod_1.z.string().default("http://localhost:3000"),
    FRONTEND_URL: zod_1.z.string().default("http://localhost:3000"),
    GOOGLE_AUTH_ENABLED: zod_1.z.enum(["true", "false"]).default("false").transform(v => v === "true"),
    GOOGLE_CLIENT_ID: zod_1.z.string().default(""), GOOGLE_CLIENT_SECRET: zod_1.z.string().default(""), GOOGLE_REDIRECT_URI: zod_1.z.string().default(""),
    GITHUB_AUTH_ENABLED: zod_1.z.enum(["true", "false"]).default("false").transform(v => v === "true"),
    GITHUB_CLIENT_ID: zod_1.z.string().default(""), GITHUB_CLIENT_SECRET: zod_1.z.string().default(""), GITHUB_REDIRECT_URI: zod_1.z.string().default(""),
    DB_TLS: zod_1.z.enum(["true", "false"]).default("false").transform(v => v === "true"),
    DB_TLS_CA_FILE: zod_1.z.string().max(4096).default(""),
    DB_HOST: zod_1.z.string().default("localhost"),
    DB_PORT: zod_1.z.coerce.number().int().default(5433),
    DB_USER: zod_1.z.string().min(1),
    DB_PASSWORD: zod_1.z.string().min(1),
    DB_DATABASE: zod_1.z.string().min(1),
    REDIS_TLS: zod_1.z.enum(["true", "false"]).default("false").transform(v => v === "true"),
    REDIS_HOST: zod_1.z.string().default("localhost"),
    REDIS_PORT: zod_1.z.coerce.number().int().default(6379),
    REDIS_PASSWORD: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().optional()),
    JWT_ACCESS_SECRET: zod_1.z.string().min(32, "must be at least 32 characters"),
    JWT_REFRESH_SECRET: zod_1.z.string().min(32, "must be at least 32 characters"),
    JWT_ACCESS_TTL_SECONDS: zod_1.z.coerce.number().int().positive().default(900),
    JWT_REFRESH_TTL_SECONDS: zod_1.z.coerce
        .number()
        .int()
        .positive()
        .default(7 * 86400),
    THROTTLE_LIMIT: zod_1.z.coerce.number().int().positive().default(120),
    AUTH_THROTTLE_LIMIT: zod_1.z.coerce.number().int().positive().default(10),
    AI_ENABLED: zod_1.z.enum(["true", "false"]).default("false").transform(v => v === "true"),
    OLLAMA_BASE_URL: zod_1.z.enum(["http://127.0.0.1:11434", "http://localhost:11434"]).default("http://127.0.0.1:11434"),
    OLLAMA_MODEL: zod_1.z.enum(["qwen2.5:1.5b", "llama3.2:3b"]).default("qwen2.5:1.5b"),
    AI_EXPLANATIONS: zod_1.z.enum(["true", "false"]).default("false").transform(v => v === "true"),
    AI_PROVIDER: zod_1.z.enum(["ollama", "groq"]).default("ollama"),
    AI_FEATURES: zod_1.z
        .string()
        .max(60)
        .default("")
        .transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean))
        .pipe(zod_1.z.array(zod_1.z.enum(["describe", "whatif", "fixes"])).max(3)),
    GROQ_API_KEY: zod_1.z.string().max(200).default(""),
    GROQ_MODEL: zod_1.z.enum(["openai/gpt-oss-20b", "openai/gpt-oss-120b"]).default("openai/gpt-oss-20b"),
    GROQ_LIMIT_RPM: zod_1.z.coerce.number().int().min(1).max(100000).default(30),
    GROQ_LIMIT_RPD: zod_1.z.coerce.number().int().min(1).max(10000000).default(1000),
    GROQ_LIMIT_TPM: zod_1.z.coerce.number().int().min(1).max(100000000).default(8000),
    GROQ_LIMIT_TPD: zod_1.z.coerce.number().int().min(1).max(1000000000).default(200000),
    GROQ_QUOTA_MARGIN: zod_1.z.coerce.number().min(0.1).max(1).default(0.8),
    AI_USER_DAILY_LIMIT: zod_1.z.coerce.number().int().min(1).max(100000).default(50),
    AI_DEADLINE_MS: zod_1.z.coerce.number().int().min(1000).max(65000).default(60000),
    AI_MIN_FREE_MIB: zod_1.z.coerce.number().int().min(1536).default(1536),
    AI_MIN_COMMIT_MIB: zod_1.z.coerce.number().int().min(4096).default(4096),
    DEMO_USER_PASSWORD: zod_1.z.string().min(8).default("Demo-Pass-123!"),
    MAIL_ENABLED: zod_1.z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
    SMTP_HOST: zod_1.z.string().max(200).default(""),
    SMTP_PORT: zod_1.z.coerce.number().int().min(1).max(65535).default(2525),
    SMTP_USER: zod_1.z.string().max(200).default(""),
    SMTP_PASS: zod_1.z.string().max(200).default(""),
    MAIL_FROM: zod_1.z.string().max(200).default("StressForge <no-reply@stressforge.local>"),
    MAIL_HOURLY_LIMIT: zod_1.z.coerce.number().int().min(1).max(1000).default(10),
})
    .superRefine((envs, ctx) => {
    if (envs.DB_TLS_CA_FILE && !envs.DB_TLS)
        ctx.addIssue({ code: "custom", path: ["DB_TLS_CA_FILE"], message: "requires DB_TLS=true" });
    if (envs.GOOGLE_AUTH_ENABLED || envs.GITHUB_AUTH_ENABLED) {
        try {
            const u = new URL(envs.FRONTEND_URL);
            if (u.username || u.password || u.pathname !== "/" || u.search || u.hash ||
                !(u.protocol === "https:" || (envs.NODE_ENV !== "production" && u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname))))
                throw Error();
        }
        catch {
            ctx.addIssue({ code: "custom", path: ["FRONTEND_URL"], message: "must be a trusted HTTPS origin (localhost HTTP allowed outside production)" });
        }
    }
    for (const p of ["GOOGLE", "GITHUB"]) {
        if (!envs[`${p}_AUTH_ENABLED`])
            continue;
        for (const suffix of ["CLIENT_ID", "CLIENT_SECRET", "REDIRECT_URI"]) {
            const key = `${p}_${suffix}`;
            if (!envs[key])
                ctx.addIssue({ code: "custom", path: [key], message: "is required for the enabled provider" });
        }
        try {
            const u = new URL(envs[`${p}_REDIRECT_URI`]);
            if (u.username || u.password || u.search || u.hash || u.pathname !== `/v1/auth/${p.toLowerCase()}/callback` || !(u.protocol === "https:" || (envs.NODE_ENV !== "production" && u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname))))
                throw Error();
        }
        catch {
            ctx.addIssue({ code: "custom", path: [`${p}_REDIRECT_URI`], message: "must be the configured HTTPS callback (localhost HTTP allowed outside production)" });
        }
    }
    if (envs.MAIL_ENABLED && !envs.SMTP_HOST) {
        ctx.addIssue({ code: "custom", path: ["SMTP_HOST"], message: "is required when MAIL_ENABLED=true" });
    }
    if (envs.NODE_ENV !== "production")
        return;
    const placeholders = new Set([
        "change-me-access-secret-at-least-32-chars",
        "change-me-refresh-secret-at-least-32-chars",
    ]);
    for (const key of ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"]) {
        if (placeholders.has(envs[key])) {
            ctx.addIssue({
                code: "custom",
                path: [key],
                message: "must replace the example secret in production",
            });
        }
    }
    if (envs.JWT_ACCESS_SECRET === envs.JWT_REFRESH_SECRET) {
        ctx.addIssue({
            code: "custom",
            path: ["JWT_REFRESH_SECRET"],
            message: "must differ from JWT_ACCESS_SECRET in production",
        });
    }
})
    .transform((envs) => ({
    ...envs,
    IS_PRODUCTION: envs.NODE_ENV === "production",
    CORS_ORIGIN_LIST: envs.CORS_ORIGINS.split(",")
        .map((o) => o.trim())
        .filter(Boolean),
    REDIS_URL: envs.REDIS_PASSWORD
        ? `redis${envs.REDIS_TLS ? "s" : ""}://:${encodeURIComponent(envs.REDIS_PASSWORD)}@${envs.REDIS_HOST}:${envs.REDIS_PORT}`
        : `redis${envs.REDIS_TLS ? "s" : ""}://${envs.REDIS_HOST}:${envs.REDIS_PORT}`,
}));
const parseEnv = () => {
    try {
        return exports.envSchema.parse(process.env);
    }
    catch (error) {
        if (error instanceof zod_1.ZodError) {
            throw new Error(`Invalid environment (check .env against .env.example): ${(0, zod_validation_error_1.fromZodError)(error).message}`);
        }
        throw error;
    }
};
exports.appConfig = {
    env: parseEnv(),
};
