"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ruleBasedExplanation = ruleBasedExplanation;
const grounding_1 = require("../grounding");
function ruleBasedExplanation(facts) {
    const claims = [
        facts.p95Ms <= facts.p95TargetMs ? "latency_within_target" : "latency_above_target",
        facts.errorRateFraction <= facts.errorBudgetFraction ? "errors_within_budget" : "errors_above_budget",
        facts.bottleneck ? "bottleneck_identified" : "no_bottleneck_identified",
    ];
    const ids = (0, grounding_1.evidenceIdsFor)(facts);
    return {
        summary: claims.map((claim) => (0, grounding_1.renderClaim)(claim, facts)).join(" "),
        evidenceIds: [ids[1], ids[2], ids[3]],
        claims,
    };
}
