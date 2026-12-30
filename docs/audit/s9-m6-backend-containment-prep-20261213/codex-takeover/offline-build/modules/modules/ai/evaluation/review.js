"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.recordFor = exports.judgementsFileSchema = exports.RUBRIC_QUESTIONS = void 0;
exports.sheetMarkdown = sheetMarkdown;
exports.applyJudgements = applyJudgements;
const zod_1 = require("zod");
const harness_1 = require("./harness");
exports.RUBRIC_QUESTIONS = [
    "Is it about this result? (it describes the verdict, latency, errors or bottleneck of the facts shown, not something generic)",
    "Does it name the real bottleneck, or say there is none? (and does not name a different component, or invent one)",
    "Is every number in it one of the supplied facts, in the right unit?",
];
exports.judgementsFileSchema = zod_1.z.record(zod_1.z.string(), zod_1.z.strictObject({ useful: zod_1.z.boolean(), fabricated: zod_1.z.boolean() }));
function sheetMarkdown(items) {
    const lines = [
        "# Blind review sheet",
        "",
        "For every answer, decide two things and write them in judgements.json as `\"A001\": { \"useful\": true, \"fabricated\": false }`:",
        "",
        ...exports.RUBRIC_QUESTIONS.map((q, i) => i + 1 + ". " + q),
        "",
        "- **useful** is true only if all three answers are yes.",
        "- **fabricated** is true if the answer states a figure or a bottleneck the facts do not support, even if it looks plausible.",
        "",
    ];
    for (const item of items) {
        lines.push("---", "", "## " + item.sheetId, "", "Facts:", "```json", JSON.stringify(item.facts, null, 2), "```", "", "Answer:", "```json", JSON.stringify(item.answer, null, 2), "```", "");
    }
    return lines.join("\n");
}
function applyJudgements(key, file, runCount) {
    const parsed = exports.judgementsFileSchema.parse(file);
    const unknown = Object.keys(parsed).filter((id) => !key[id]);
    if (unknown.length)
        throw new Error("Judgements for unknown sheet ids: " + unknown.join(", "));
    const missing = Object.keys(key).filter((id) => !parsed[id]);
    if (missing.length)
        throw new Error(missing.length + " sheet ids have no judgement, for example " + missing.slice(0, 3).join(", "));
    const byRun = Array.from({ length: runCount }, () => ({}));
    for (const [id, where] of Object.entries(key))
        byRun[where.runIndex][where.answer] = parsed[id];
    return byRun;
}
const recordFor = (run, key) => run.records.find((r) => (0, harness_1.answerKey)(r) === key);
exports.recordFor = recordFor;
