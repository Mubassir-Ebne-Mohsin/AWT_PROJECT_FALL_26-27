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
const intent_dev_v3_1 = require("../modules/ai/evaluation/intent-dev-v3");
const fix_intent_v3_1 = require("../modules/ai/tasks/fix-intent-v3");
dotenv.config({ quiet: true });
const args = process.argv.slice(2);
const command = args[0];
const has = (n) => args.includes("--" + n);
const flag = (n) => args.find((a) => a.startsWith("--" + n + "="))?.slice(n.length + 3);
const fail = (m) => (console.error(m), process.exit(2));
const MODEL = flag("model") ?? "openai/gpt-oss-120b";
const REPEAT_GOAL = "o-two";
const out = (0, node_path_1.join)(__dirname, "../../../../docs/audit/ai-gate");
function groq() {
    if (!has("confirm-live"))
        fail("This sends invented goals to Groq. Add --confirm-live only when the owner has said go.");
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey)
        fail("GROQ_API_KEY is not set in the backend .env.");
    return new groq_provider_1.GroqProvider({ apiKey: apiKey, model: MODEL }, fetch);
}
async function ask(provider, pacer, c) {
    const row = { id: c.id, group: c.group, text: c.text, modelCalled: false, raw: null, status: null, filter: null, correct: null, unsupportedChoice: null, dropped: [], error: null, latencyMs: null, totalTokens: null };
    try {
        const reading = await (0, fix_intent_v3_1.readGoal)(c.text, async (cleaned) => {
            await pacer.acquire();
            row.modelCalled = true;
            const started = Date.now();
            const answer = await provider.structured((0, fix_intent_v3_1.fixIntentV3Task)(cleaned), (v) => (row.raw = (0, fix_intent_v3_1.parseFixIntentV3)(v)), AbortSignal.timeout(10_000), (o) => {
                if (o.usage) {
                    pacer.settle(o.usage.totalTokens);
                    row.totalTokens = o.usage.totalTokens;
                }
                row.latencyMs = o.latencyMs ?? Date.now() - started;
            });
            return answer;
        });
        const score = (0, intent_dev_v3_1.scoreReading)(reading, c.expected);
        Object.assign(row, { status: reading.status, filter: reading.filter, correct: score.correct, unsupportedChoice: score.unsupportedChoice, dropped: reading.dropped });
    }
    catch (e) {
        row.error = e.details?.reason ?? e.name;
        row.correct = false;
    }
    return row;
}
function save(kind, body) {
    const startedAt = new Date().toISOString();
    const dir = (0, node_path_1.join)(out, startedAt.replace(/[:.]/g, "-") + "_goalbox_v3_dev_" + kind + "_" + MODEL.replace(/[^A-Za-z0-9._+-]/g, "_"));
    (0, node_fs_1.mkdirSync)(dir, { recursive: true });
    (0, node_fs_1.writeFileSync)((0, node_path_1.join)(dir, "run.json"), JSON.stringify(body, null, 2) + "\n");
    return dir;
}
(async () => {
    if (command === "dry") {
        const t = (0, intent_dev_v3_1.tally)((text) => (0, intent_dev_v3_1.pipelineWithoutModel)(text));
        console.log(JSON.stringify({ note: "no model; dev reference", ...t }, null, 2));
        return;
    }
    if (command !== "repeat" && command !== "batch")
        fail("Usage: ai-dev-v3 <dry|repeat|batch> [--model=...] [--confirm-live]");
    const provider = groq();
    const pacer = new pacer_1.Pacer((0, pacer_1.pacerLimits)(), 700);
    const cases = command === "repeat" ? Array(3).fill(intent_dev_v3_1.INTENT_DEV_V3.find((c) => c.id === REPEAT_GOAL)) : intent_dev_v3_1.INTENT_DEV_V3;
    console.log("Live dev run (" + command + "): " + MODEL + ", " + cases.length + " goals.");
    const rows = [];
    for (const c of cases)
        rows.push(await ask(provider, pacer, c));
    const byGroup = {};
    for (const r of rows) {
        const g = (byGroup[r.group] ??= { correct: 0, total: 0 });
        g.total++;
        if (r.correct)
            g.correct++;
    }
    const summary = {
        model: MODEL,
        requests: rows.filter((r) => r.modelCalled).length,
        correct: rows.filter((r) => r.correct).length,
        total: rows.length,
        unsupportedChoices: rows.filter((r) => r.unsupportedChoice).length,
        failedRequests: rows.filter((r) => r.error).length,
        slowerThan10s: rows.filter((r) => (r.latencyMs ?? 0) > 10_000).length,
        byGroup,
        tokens: pacer.tokensToday,
        ...(command === "repeat" ? { identicalAnswers: new Set(rows.map((r) => JSON.stringify(r.raw))).size === 1 } : {}),
    };
    const folder = save(command, { note: "Development run, not the acceptance run. Goals are dev-labelled.", summary, rows });
    console.log(JSON.stringify({ folder, ...summary }, null, 2));
})().catch((e) => fail("Run failed: " + e.message));
