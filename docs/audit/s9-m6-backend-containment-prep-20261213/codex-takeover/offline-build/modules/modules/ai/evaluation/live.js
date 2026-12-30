"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runFolderName = void 0;
exports.settlingProvider = settlingProvider;
exports.runPaced = runPaced;
const cases_1 = require("./cases");
const harness_1 = require("./harness");
function settlingProvider(provider, pacer) {
    return {
        generate: (facts, allowed, digest, signal, observe) => provider.generate(facts, allowed, digest, signal, (o) => {
            if (o.usage)
                pacer.settle(o.usage.totalTokens);
            observe?.(o);
        }),
    };
}
function runPaced(provider, options) {
    return (0, harness_1.runGate)(settlingProvider(provider, options.pacer), options.cases ?? cases_1.EVALUATION_CASES, {
        provider: options.provider,
        model: options.model,
        digest: options.digest,
        generations: options.generations,
        deadlineMs: options.deadlineMs,
        beforeEach: () => options.pacer.acquire(),
    });
}
const runFolderName = (run) => run.startedAt.replace(/[:.]/g, "-") + "_" + run.model.replace(/[^A-Za-z0-9._-]/g, "_");
exports.runFolderName = runFolderName;
