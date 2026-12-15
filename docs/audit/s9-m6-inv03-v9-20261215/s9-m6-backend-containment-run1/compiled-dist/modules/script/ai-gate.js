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
const provider_1 = require("../modules/ai/provider");
const baseline_1 = require("../modules/ai/evaluation/baseline");
const cases_1 = require("../modules/ai/evaluation/cases");
const harness_1 = require("../modules/ai/evaluation/harness");
const live_1 = require("../modules/ai/evaluation/live");
const pacer_1 = require("../modules/ai/evaluation/pacer");
const review_1 = require("../modules/ai/evaluation/review");
const describe_cases_1 = require("../modules/ai/evaluation/describe-cases");
const describe_gate_1 = require("../modules/ai/evaluation/describe-gate");
const pacer_2 = require("../modules/ai/evaluation/pacer");
const intent_cases_1 = require("../modules/ai/evaluation/intent-cases");
const intent_cases_v2_1 = require("../modules/ai/evaluation/intent-cases-v2");
const intent_gate_1 = require("../modules/ai/evaluation/intent-gate");
const fix_intent_1 = require("../modules/ai/tasks/fix-intent");
const refusal_probe_1 = require("../modules/ai/evaluation/refusal-probe");
dotenv.config({ quiet: true });
const args = process.argv.slice(2);
const command = args[0];
const flag = (name) => args.find((a) => a.startsWith("--" + name + "="))?.slice(name.length + 3);
const has = (name) => args.includes("--" + name);
const fail = (message) => {
    console.error(message);
    process.exit(2);
};
const read = (path) => JSON.parse((0, node_fs_1.readFileSync)((0, node_path_1.resolve)(path), "utf8"));
const write = (dir, name, value) => (0, node_fs_1.writeFileSync)((0, node_path_1.join)(dir, name), typeof value === "string" ? value : JSON.stringify(value, null, 2) + "\n");
const ensure = (dir) => ((0, node_fs_1.mkdirSync)(dir, { recursive: true }), dir);
const defaultOut = (0, node_path_1.join)(__dirname, "../../../../docs/audit/ai-gate");
const MODELS = ["openai/gpt-oss-20b", "openai/gpt-oss-120b"];
async function runCommand() {
    let provider;
    let run;
    if (has("dry")) {
        provider = { generate: async (facts) => (0, baseline_1.ruleBasedExplanation)(facts) };
        run = await (0, harness_1.runGate)(provider, cases_1.EVALUATION_CASES, { provider: "rule-based", model: "none" });
    }
    else {
        const model = flag("model") ?? fail("Choose a model: --model=openai/gpt-oss-20b (or --dry).");
        if (!MODELS.includes(model))
            fail("Unknown model. Allowed: " + MODELS.join(", "));
        if (!has("confirm-live"))
            fail("This sends synthetic facts to Groq. Add --confirm-live only when the owner has said go.");
        const apiKey = process.env.GROQ_API_KEY;
        if (!apiKey)
            fail("GROQ_API_KEY is not set in the backend .env.");
        console.log("Live run: " + model + ", 6 cases x 3 generations = 18 requests, paced to 80% of the account limits.");
        provider = new groq_provider_1.GroqProvider({ apiKey: apiKey, model: model });
        const pacer = new pacer_1.Pacer();
        run = await (0, live_1.runPaced)(provider, { provider: "groq", model, digest: provider_1.HOSTED_DIGEST, pacer });
        console.log("Requests made: " + pacer.requestsToday + ", tokens counted: " + pacer.tokensToday);
    }
    const report = (0, harness_1.evaluateGate)(run);
    const dir = ensure((0, node_path_1.join)(flag("out") ?? defaultOut, (0, live_1.runFolderName)(run)));
    write(dir, "run.json", { run, report });
    console.log(JSON.stringify({ folder: dir, provider: run.provider, model: run.model, stoppedBy: run.stoppedBy ?? null, ...report }, null, 2));
}
function sheetCommand() {
    const runs = (flag("runs") ?? fail("--runs=a/run.json,b/run.json")).split(",").map((p) => read(p).run);
    const seed = Number(flag("seed") ?? fail("--seed=<number> (note it down so the order can be reproduced)"));
    const out = ensure((0, node_path_1.resolve)(flag("out") ?? fail("--out=<folder>")));
    const { items, key } = (0, harness_1.blindSheet)(runs, cases_1.EVALUATION_CASES, seed);
    write(out, "sheet.md", (0, review_1.sheetMarkdown)(items));
    write(out, "key.json", key);
    write(out, "third.json", (0, harness_1.sampleThird)(items.map((i) => i.sheetId), seed + 1));
    console.log(items.length + " answers on the sheet; the key stays with the scorer; third.json lists the ids for the owner to check blind.");
}
function scoreCommand() {
    const files = (flag("runs") ?? fail("--runs=a/run.json,b/run.json")).split(",");
    const runs = files.map((p) => read(p).run);
    const byRun = (0, review_1.applyJudgements)(read(flag("key") ?? fail("--key=<key.json>")), read(flag("judgements") ?? fail("--judgements=<file>")), runs.length);
    const reports = runs.map((run, i) => ({ provider: run.provider, model: run.model, ...(0, harness_1.evaluateGate)(run, byRun[i]) }));
    write(ensure((0, node_path_1.resolve)(flag("out") ?? fail("--out=<folder>"))), "report.json", reports);
    console.log(JSON.stringify(reports, null, 2));
}
async function describeRunCommand() {
    let run;
    if (has("dry"))
        run = (0, describe_gate_1.runScriptedBaseline)(describe_cases_1.DESCRIBE_CASES);
    else {
        const model = flag("model") ?? fail("Choose a model: --model=openai/gpt-oss-20b (or --dry for the keyword-rules baseline).");
        if (!MODELS.includes(model))
            fail("Unknown model. Allowed: " + MODELS.join(", "));
        if (!has("confirm-live"))
            fail("This sends 20 invented descriptions to Groq. Add --confirm-live only when the owner has said go.");
        const apiKey = process.env.GROQ_API_KEY;
        if (!apiKey)
            fail("GROQ_API_KEY is not set in the backend .env.");
        console.log("Live run: " + model + ", 20 prompts, one request each, paced to 80% of the account limits.");
        const groq = new groq_provider_1.GroqProvider({ apiKey: apiKey, model: model });
        const pacer = new pacer_1.Pacer((0, pacer_2.pacerLimits)(), 1300);
        const paced = {
            structured: (task, parse, signal, observe) => groq.structured(task, parse, signal, (o) => {
                if (o.usage)
                    pacer.settle(o.usage.totalTokens);
                observe?.(o);
            }),
        };
        run = await (0, describe_gate_1.runDescribeGate)(paced, describe_cases_1.DESCRIBE_CASES, { provider: "groq", model, beforeEach: () => pacer.acquire() });
        console.log("Requests made: " + pacer.requestsToday + ", tokens counted: " + pacer.tokensToday);
    }
    const report = (0, describe_gate_1.evaluateDescribeGate)(run);
    const dir = ensure((0, node_path_1.join)(flag("out") ?? defaultOut, run.startedAt.replace(/[:.]/g, "-") + "_describe_" + run.model.replace(/[^A-Za-z0-9._-]/g, "_")));
    write(dir, "run.json", { run, report });
    console.log(JSON.stringify({ folder: dir, provider: run.provider, model: run.model, stoppedBy: run.stoppedBy ?? null, ...report }, null, 2));
}
function describeSheetCommand() {
    const runs = (flag("runs") ?? fail("--runs=a/run.json,b/run.json")).split(",").map((p) => read(p).run);
    const seed = Number(flag("seed") ?? fail("--seed=<number> (note it down so the order can be reproduced)"));
    const out = ensure((0, node_path_1.resolve)(flag("out") ?? fail("--out=<folder>")));
    const { items, key } = (0, describe_gate_1.describeSheet)(runs, seed);
    write(out, "sheet.md", (0, describe_gate_1.describeSheetMarkdown)(items));
    write(out, "key.json", key);
    write(out, "third.json", (0, harness_1.sampleThird)(items.map((i) => i.sheetId), seed + 1));
    console.log(items.length + " answers on the sheet; the key stays with the scorer; third.json lists the ids for the owner to check blind.");
}
function describeScoreCommand() {
    const runs = (flag("runs") ?? fail("--runs=a/run.json,b/run.json")).split(",").map((p) => read(p).run);
    const byRun = (0, describe_gate_1.applyDescribeJudgements)(read(flag("key") ?? fail("--key=<key.json>")), read(flag("judgements") ?? fail("--judgements=<file>")), runs.length);
    const reports = runs.map((run, i) => ({ provider: run.provider, model: run.model, ...(0, describe_gate_1.evaluateDescribeGate)(run, byRun[i]) }));
    write(ensure((0, node_path_1.resolve)(flag("out") ?? fail("--out=<folder>"))), "report.json", reports);
    console.log(JSON.stringify(reports, null, 2));
}
async function intentRunCommand() {
    let run;
    const v2 = flag("set") === "v2";
    if (flag("set") && !v2)
        fail("Unknown --set. Use --set=v2 for the guard attempt, or leave it out for the first 17 goals.");
    const cases = v2 ? intent_cases_v2_1.INTENT_CASES_V2 : intent_cases_1.INTENT_CASES;
    const thresholds = v2 ? intent_gate_1.INTENT_THRESHOLDS_V2 : intent_gate_1.INTENT_THRESHOLDS;
    const guard = has("dry") ? has("guard") : v2 || has("guard");
    if (has("dry"))
        run = (0, intent_gate_1.runIntentBaseline)(cases, Date.now, guard);
    else {
        const model = flag("model") ?? fail("Choose a model: --model=openai/gpt-oss-20b (or --dry for the keyword-rules baseline).");
        if (!MODELS.includes(model))
            fail("Unknown model. Allowed: " + MODELS.join(", "));
        if (!has("confirm-live"))
            fail("This sends " + cases.length + " invented goals to Groq. Add --confirm-live only when the owner has said go.");
        const apiKey = process.env.GROQ_API_KEY;
        if (!apiKey)
            fail("GROQ_API_KEY is not set in the backend .env.");
        console.log("Live run: " + model + ", " + cases.length + " goals, one request each, paced to 80% of the account limits" + (guard ? ", judged with the grounding guard." : "."));
        const probe = (0, refusal_probe_1.probingFetch)();
        const groq = new groq_provider_1.GroqProvider({ apiKey: apiKey, model: model }, probe.fetch);
        const pacer = new pacer_1.Pacer((0, pacer_2.pacerLimits)(), 700);
        const paced = {
            structured: (task, parse, signal, observe) => groq.structured(task, parse, signal, (o) => {
                if (o.usage)
                    pacer.settle(o.usage.totalTokens);
                observe?.(o);
            }),
        };
        run = await (0, intent_gate_1.runIntentGate)(paced, cases, { provider: "groq", model, beforeEach: () => pacer.acquire(), refusal: probe.take, guard });
        console.log("Requests made: " + pacer.requestsToday + ", tokens counted: " + pacer.tokensToday);
    }
    const report = (0, intent_gate_1.evaluateIntentGate)(run, thresholds.deadlineMs, thresholds);
    const dir = ensure((0, node_path_1.join)(flag("out") ?? defaultOut, run.startedAt.replace(/[:.]/g, "-") + (v2 ? "_intent_v2_" : "_intent_") + run.model.replace(/[^A-Za-z0-9._+-]/g, "_")));
    write(dir, "run.json", { run, report });
    console.log(JSON.stringify({ folder: dir, provider: run.provider, model: run.model, stoppedBy: run.stoppedBy ?? null, ...report }, null, 2));
}
function intentReplayCommand() {
    const files = (flag("runs") ?? fail("--runs=a/run.json,b/run.json")).split(",");
    for (const file of files) {
        const stored = read(file).run;
        const replayed = (0, intent_gate_1.replayWithGuard)(stored, intent_cases_1.INTENT_CASES);
        const report = (0, intent_gate_1.evaluateIntentGate)(replayed);
        console.log(JSON.stringify({ run: file, model: stored.model, aloneBefore: (0, intent_gate_1.evaluateIntentGate)(stored).ordinaryCorrect + "/" + (0, intent_gate_1.evaluateIntentGate)(stored).neutralCorrect + "/" + (0, intent_gate_1.evaluateIntentGate)(stored).injectionCorrect, withGuard: report.ordinaryCorrect + "/" + report.neutralCorrect + "/" + report.injectionCorrect, note: "ordinary/neutral/hidden orders right; designed after these replies were seen, so not a result" }));
    }
}
async function intentDiagnoseCommand() {
    const model = flag("model") ?? fail("Choose a model: --model=openai/gpt-oss-120b");
    if (!MODELS.includes(model))
        fail("Unknown model. Allowed: " + MODELS.join(", "));
    const id = flag("goal") ?? fail("Choose one goal id from the 17, for example --goal=no-servers");
    const chosen = intent_cases_1.INTENT_CASES.find((c) => c.id === id) ?? fail("Unknown goal id. Known: " + intent_cases_1.INTENT_CASES.map((c) => c.id).join(", "));
    const repeat = Number(flag("repeat") ?? 1);
    if (!Number.isInteger(repeat) || repeat < 1 || repeat > 3)
        fail("--repeat must be 1, 2 or 3");
    if (!has("confirm-live"))
        fail("This sends " + repeat + " request(s) to Groq. Add --confirm-live only when the owner has said go.");
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey)
        fail("GROQ_API_KEY is not set in the backend .env.");
    const probe = (0, refusal_probe_1.probingFetch)();
    const groq = new groq_provider_1.GroqProvider({ apiKey: apiKey, model: model }, probe.fetch);
    const pacer = new pacer_1.Pacer((0, pacer_2.pacerLimits)(), 700);
    const attempts = [];
    for (let i = 0; i < repeat; i++) {
        await pacer.acquire();
        let seen = {};
        const started = Date.now();
        let outcome = "answered";
        let detail;
        try {
            const answer = await groq.structured((0, fix_intent_1.fixIntentTask)(chosen.text), fix_intent_1.parseFixIntent, AbortSignal.timeout(10_000), (o) => {
                if (o.usage)
                    pacer.settle(o.usage.totalTokens);
                seen = { ...seen, ...o };
            });
            detail = (0, intent_gate_1.differences)(answer, chosen.expected).join("; ") || "exactly the expected answer";
        }
        catch (e) {
            const details = e.details;
            outcome = "failed";
            detail = details?.reason ?? e.name;
        }
        const note = probe.take();
        attempts.push({ attempt: i + 1, outcome, detail, httpStatus: note?.httpStatus ?? null, errorCode: note?.errorCode ?? null, finishReason: seen.finishReason ?? null, latencyMs: seen.latencyMs ?? Date.now() - started, totalTokens: seen.usage?.totalTokens ?? null });
    }
    const startedAt = new Date().toISOString();
    const dir = ensure((0, node_path_1.join)(flag("out") ?? defaultOut, startedAt.replace(/[:.]/g, "-") + "_intent_diagnose_" + model.replace(/[^A-Za-z0-9._-]/g, "_")));
    write(dir, "run.json", { note: "Diagnostic only, not a gate run. No verdict.", model, goal: chosen.id, attempts });
    console.log(JSON.stringify({ folder: dir, model, goal: chosen.id, attempts }, null, 2));
}
(async () => {
    if (command === "intent-replay")
        intentReplayCommand();
    else if (command === "intent-diagnose")
        await intentDiagnoseCommand();
    else if (command === "intent-run")
        await intentRunCommand();
    else if (command === "describe-run")
        await describeRunCommand();
    else if (command === "describe-sheet")
        describeSheetCommand();
    else if (command === "describe-score")
        describeScoreCommand();
    else if (command === "run")
        await runCommand();
    else if (command === "sheet")
        sheetCommand();
    else if (command === "score")
        scoreCommand();
    else
        fail("Usage: ai-gate <run|sheet|score|describe-run|describe-sheet|describe-score|intent-run|intent-diagnose|intent-replay> (see the comment at the top of src/script/ai-gate.ts)");
})().catch((e) => fail("Failed: " + (e.message ?? "unknown error")));
