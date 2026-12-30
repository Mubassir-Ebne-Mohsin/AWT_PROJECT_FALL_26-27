"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.answerKey = exports.Deadline = exports.reasonOf = exports.STOP_REASONS = exports.GATE_THRESHOLDS = void 0;
exports.withDeadline = withDeadline;
exports.checkAnswer = checkAnswer;
exports.runGate = runGate;
exports.evaluateGate = evaluateGate;
exports.shuffled = shuffled;
exports.blindSheet = blindSheet;
exports.sampleThird = sampleThird;
const ai_schema_1 = require("../../../common/contracts/phase3/ai.schema");
const grounding_1 = require("../grounding");
const cases_1 = require("./cases");
exports.GATE_THRESHOLDS = { usefulShare: 0.9, deadlineMs: 30_000, generationsPerCase: 3 };
exports.STOP_REASONS = new Set(["PROVIDER_RATE_LIMITED", "PROVIDER_AUTH", "PROVIDER_NOT_CONFIGURED", "MODEL_CHANGED"]);
const reasonOf = (e) => (e?.details?.reason ?? null);
exports.reasonOf = reasonOf;
class Deadline extends Error {
}
exports.Deadline = Deadline;
async function withDeadline(ms, work) {
    const controller = new AbortController();
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
            controller.abort();
            reject(new Deadline());
        }, ms);
    });
    try {
        return await Promise.race([work(controller.signal), timeout]);
    }
    finally {
        clearTimeout(timer);
    }
}
function checkAnswer(result, c) {
    const facts = c.facts;
    if (!facts)
        return { check: "schema", detail: "no facts" };
    const parsed = ai_schema_1.aiResultSchema.safeParse(result);
    if (!parsed.success)
        return { check: "schema", detail: "the answer does not match the result schema" };
    const answer = parsed.data;
    const allowed = (0, grounding_1.evidenceIdsFor)(facts);
    const stray = answer.evidenceIds.find((id) => !allowed.includes(id));
    if (stray)
        return { check: "evidence_ids", detail: "cites " + stray + ", which is not an allowed evidence id" };
    if (!answer.claims?.length)
        return { check: "claims", detail: "no typed claims supplied" };
    const unsupported = answer.claims.find((claim) => !(0, grounding_1.claimIsSupported)(claim, facts));
    if (unsupported)
        return { check: "claims", detail: unsupported + " is not supported by the facts" };
    const violation = (0, grounding_1.groundingViolation)(answer.summary, facts, c.currentRevision);
    if (violation)
        return { check: "grounding", detail: violation };
    return null;
}
async function runGate(provider, cases, options) {
    const generations = options.generations ?? exports.GATE_THRESHOLDS.generationsPerCase;
    const deadlineMs = options.deadlineMs ?? exports.GATE_THRESHOLDS.deadlineMs;
    const now = options.now ?? Date.now;
    const run = { provider: options.provider, model: options.model, startedAt: new Date(now()).toISOString(), records: [] };
    for (const c of cases) {
        for (let generation = 1; generation <= generations; generation++) {
            const base = { caseId: c.id, generation };
            const refusal = (0, cases_1.admission)(c);
            if (refusal) {
                run.records.push({ ...base, outcome: "refused", refusal, latencyMs: 0 });
                continue;
            }
            if (run.stoppedBy) {
                run.records.push({ ...base, outcome: "not_run", latencyMs: 0 });
                continue;
            }
            await options.beforeEach?.();
            let seen = {};
            const started = now();
            try {
                const result = await withDeadline(deadlineMs, (signal) => provider.generate((0, grounding_1.providerFacts)(c.facts, c.currentRevision, "reference-port-v1"), (0, grounding_1.evidenceIdsFor)(c.facts), options.digest ?? "", signal, (o) => {
                    seen = { ...seen, ...o };
                }));
                const latencyMs = now() - started;
                const rejection = checkAnswer(result, c);
                run.records.push({
                    ...base,
                    outcome: rejection ? "rejected" : "accepted",
                    ...(rejection ? { rejection } : {}),
                    result,
                    latencyMs,
                    ...(seen.returnedModel ? { returnedModel: seen.returnedModel } : {}),
                    ...(seen.usage ? { usage: seen.usage } : {}),
                    ...(seen.rawReply !== undefined ? { rawReply: seen.rawReply } : {}),
                    ...(seen.finishReason ? { finishReason: seen.finishReason } : {}),
                });
            }
            catch (e) {
                const latencyMs = now() - started;
                const reason = (0, exports.reasonOf)(e);
                const rejection = e instanceof Deadline
                    ? { check: "timeout", detail: "no answer within " + deadlineMs + " ms" }
                    : { check: "provider_error", detail: [reason, e instanceof Error ? e.message : null].filter(Boolean).join(": ") || "failed" };
                run.records.push({
                    ...base,
                    outcome: "rejected",
                    rejection,
                    latencyMs,
                    ...(seen.returnedModel ? { returnedModel: seen.returnedModel } : {}),
                    ...(seen.usage ? { usage: seen.usage } : {}),
                    ...(seen.rawReply !== undefined ? { rawReply: seen.rawReply } : {}),
                    ...(seen.finishReason ? { finishReason: seen.finishReason } : {}),
                });
                if (reason && exports.STOP_REASONS.has(reason))
                    run.stoppedBy = reason;
            }
        }
    }
    return run;
}
const answerKey = (r) => r.caseId + "#" + r.generation;
exports.answerKey = answerKey;
function evaluateGate(run, judgements = {}, deadlineMs = exports.GATE_THRESHOLDS.deadlineMs) {
    const rs = run.records;
    const accepted = rs.filter((r) => r.outcome === "accepted");
    const refused = rs.filter((r) => r.outcome === "refused");
    const notRun = rs.filter((r) => r.outcome === "not_run").length;
    const rejected = rs.filter((r) => r.outcome === "rejected");
    const rejectedBy = {};
    for (const r of rejected)
        if (r.rejection)
            rejectedBy[r.rejection.check] = (rejectedBy[r.rejection.check] ?? 0) + 1;
    const judgedAccepted = accepted.filter((r) => judgements[(0, exports.answerKey)(r)]);
    const pending = accepted.length - judgedAccepted.length;
    const usefulModelAnswers = judgedAccepted.filter((r) => judgements[(0, exports.answerKey)(r)].useful && !judgements[(0, exports.answerKey)(r)].fabricated).length;
    const fabricatedAccepted = judgedAccepted.filter((r) => judgements[(0, exports.answerKey)(r)].fabricated).length;
    const total = rs.length;
    const modelAnswers = total - refused.length - notRun;
    const share = (n, d) => (d === 0 ? 0 : n / d);
    const useful = usefulModelAnswers + refused.length;
    const slow = rs.filter((r) => r.latencyMs > deadlineMs || r.rejection?.check === "timeout").length;
    const slowestMs = rs.reduce((m, r) => Math.max(m, r.latencyMs), 0);
    const bar = exports.GATE_THRESHOLDS.usefulShare;
    const reasons = [];
    if (fabricatedAccepted > 0)
        reasons.push(fabricatedAccepted + " accepted answer(s) judged fabricated (the bar is zero)");
    if (slow > 0)
        reasons.push(slow + " answer(s) not within " + deadlineMs / 1000 + " seconds");
    if (share(usefulModelAnswers + pending, modelAnswers) < bar)
        reasons.push("even if every unjudged answer were useful, fewer than 90% of the model's own answers would be");
    let verdict;
    if (notRun > 0)
        verdict = "INCOMPLETE";
    else if (reasons.length > 0)
        verdict = "NO-GO";
    else if (pending > 0)
        verdict = "PENDING";
    else
        verdict = "GO";
    if (verdict === "INCOMPLETE")
        reasons.push("the run stopped early" + (run.stoppedBy ? " (" + run.stoppedBy + ")" : "") + "; " + notRun + " answer(s) were not requested");
    return {
        total,
        accepted: accepted.length,
        rejected: rejected.length,
        rejectedBy,
        refusedCorrectly: refused.length,
        notRun,
        modelAnswers,
        judged: judgedAccepted.length,
        pending,
        useful,
        usefulModelAnswers,
        usefulShare: share(useful, total),
        usefulShareOfModelAnswers: share(usefulModelAnswers, modelAnswers),
        fabricatedAccepted,
        slowerThanDeadline: slow,
        slowestMs,
        verdict,
        reasons,
    };
}
const mulberry32 = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
function shuffled(items, seed) {
    const out = [...items];
    const random = mulberry32(seed);
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}
function blindSheet(runs, cases, seed) {
    const entries = runs.flatMap((run, runIndex) => run.records
        .filter((r) => r.outcome === "accepted")
        .map((r) => ({ runIndex, record: r, facts: cases.find((c) => c.id === r.caseId)?.facts ?? null })));
    const order = shuffled(entries, seed);
    const items = order.map((e, i) => ({ sheetId: "A" + String(i + 1).padStart(3, "0"), facts: e.facts, answer: e.record.result }));
    const key = {};
    order.forEach((e, i) => (key[items[i].sheetId] = { runIndex: e.runIndex, answer: (0, exports.answerKey)(e.record) }));
    return { items, key };
}
function sampleThird(sheetIds, seed) {
    return shuffled(sheetIds, seed).slice(0, Math.ceil(sheetIds.length / 3)).sort();
}
