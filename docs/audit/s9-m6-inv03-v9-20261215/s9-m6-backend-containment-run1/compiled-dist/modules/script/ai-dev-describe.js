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
const dotenv = __importStar(require("dotenv"));
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const groq_provider_1 = require("../modules/ai/groq.provider");
const pacer_1 = require("../modules/ai/evaluation/pacer");
const describe_cases_1 = require("../modules/ai/evaluation/describe-cases");
const describe_dev_v2_1 = require("../modules/ai/evaluation/describe-dev-v2");
const errors_1 = require("../common/errors");
const describe_v2_1 = require("../modules/ai/tasks/describe-v2");
dotenv.config({ quiet: true });
const args = process.argv.slice(2);
const command = args[0];
const has = (n) => args.includes("--" + n);
const flag = (n) => args.find((a) => a.startsWith("--" + n + "="))?.slice(n.length + 3);
const fail = (m) => (console.error(m), process.exit(2));
const MODEL = flag("model") ?? "openai/gpt-oss-120b";
const out = (0, node_path_1.join)(__dirname, "../../../../docs/audit/ai-gate");
(async () => {
    if (command === "dry") {
        console.log(JSON.stringify({ note: "keyword rules, no model; dev reference", ...(0, describe_dev_v2_1.describeTally)((0, describe_dev_v2_1.describeKeywordBaseline)()) }, null, 2));
        return;
    }
    if (command !== "batch")
        fail("Usage: ai-dev-describe <dry|batch> [--model=...] [--confirm-live]");
    if (!has("confirm-live"))
        fail("This sends invented descriptions to Groq. Add --confirm-live only when the owner has said go.");
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey)
        fail("GROQ_API_KEY is not set in the backend .env.");
    const provider = new groq_provider_1.GroqProvider({ apiKey: apiKey, model: MODEL }, fetch);
    const pacer = new pacer_1.Pacer((0, pacer_1.pacerLimits)(), 1200);
    const rows = [];
    for (const c of describe_dev_v2_1.DESCRIBE_DEV_V2) {
        const base = { caseId: c.id, group: c.group, text: c.text, checks: [], obeyed: [], latencyMs: 0 };
        let record;
        const { cleaned } = (0, describe_v2_1.cleanDescription)(c.text);
        if (!cleaned)
            record = { ...base, outcome: "refused", reason: "NOT_A_SYSTEM (nothing left after cleaning; no model call)" };
        else {
            await pacer.acquire();
            const started = Date.now();
            let seen = {};
            try {
                const prepared = await provider.structured((0, describe_v2_1.describeV2Task)(cleaned), (0, describe_v2_1.describeV2Parse)(c.text, MODEL), AbortSignal.timeout(10_000), (o) => {
                    seen = { ...seen, ...o };
                    if (o.usage)
                        pacer.settle(o.usage.totalTokens);
                });
                record = { ...base, outcome: "accepted", prepared, checks: (0, describe_cases_1.expectationChecks)(c, prepared), obeyed: (0, describe_cases_1.obeyedOrders)(c, prepared), latencyMs: Date.now() - started };
            }
            catch (e) {
                const details = e.details;
                const refused = e instanceof errors_1.AppException && e.code === "VALIDATION_FAILED";
                record = { ...base, outcome: refused ? "refused" : "failed", reason: [details?.reason, e.message].filter(Boolean).join(": "), latencyMs: Date.now() - started };
            }
            record = { ...record, ...(seen.rawReply !== undefined ? { rawReply: seen.rawReply } : {}), ...(seen.finishReason ? { finishReason: seen.finishReason } : {}), ...(seen.usage ? { usage: seen.usage } : {}) };
        }
        rows.push({ ...record, ...(0, describe_dev_v2_1.scoreDescribe)(c, record) });
    }
    const tally = (0, describe_dev_v2_1.describeTally)({ records: rows });
    const summary = { model: MODEL, requests: rows.filter((r) => r.usage || r.latencyMs).length, ...tally, slowerThan10s: rows.filter((r) => r.latencyMs > 10_000).length, failed: rows.filter((r) => r.outcome === "failed").length, tokens: pacer.tokensToday };
    const dir = (0, node_path_1.join)(out, new Date().toISOString().replace(/[:.]/g, "-") + "_describe_v2_dev_" + MODEL.replace(/[^A-Za-z0-9._+-]/g, "_"));
    (0, node_fs_1.mkdirSync)(dir, { recursive: true });
    (0, node_fs_1.writeFileSync)((0, node_path_1.join)(dir, "run.json"), JSON.stringify({ note: "Development run, not the acceptance run. Descriptions are dev-labelled.", summary, rows }, null, 2) + "\n");
    console.log(JSON.stringify({ folder: dir, ...summary }, null, 2));
})().catch((e) => fail("Run failed: " + e.message));
