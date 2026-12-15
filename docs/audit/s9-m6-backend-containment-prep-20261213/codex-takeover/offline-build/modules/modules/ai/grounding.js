"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LEGACY_LIMITATIONS = exports.EXPLANATION_LIMITATIONS = void 0;
exports.evidenceIdsFor = evidenceIdsFor;
exports.providerFacts = providerFacts;
exports.groundingViolation = groundingViolation;
exports.renderClaim = renderClaim;
exports.claimIsSupported = claimIsSupported;
exports.EXPLANATION_LIMITATIONS = [
    "Mathematical model estimates, not measured infrastructure performance.",
    "Explains the saved revision and recorded run only; unsaved edits are not included.",
    "Generated prose is experimental and can be wrong. Compare it with the verified facts.",
];
exports.LEGACY_LIMITATIONS = [
    "Earlier experimental summary: it predates verified facts, so its wording is not checked against numbers.",
];
function evidenceIdsFor(facts) {
    return ["verdict", "p95", "errorRate", facts.bottleneck ? "bottleneck" : "noBottleneck"];
}
const NUMBER = /(?<![\w.])\d[\d,]*(?:\.\d+)?/g;
function providerFacts(verified, revision, engine) {
    return {
        ...verified,
        revision,
        engine,
        evidenceIds: evidenceIdsFor(verified),
        limitation: "Mathematical estimates, not measured performance",
    };
}
function allowedFigures(facts, revision) {
    return [
        facts.p95Ms,
        facts.p95TargetMs,
        facts.errorRateFraction * 100,
        facts.errorBudgetFraction * 100,
        ...(facts.bottleneck ? [facts.bottleneck.utilizationFraction * 100] : []),
        revision,
    ];
}
function groundingViolation(summary, facts, revision) {
    const allowed = allowedFigures(facts, revision);
    for (const raw of summary.match(NUMBER) ?? []) {
        const value = Number(raw.replace(/,/g, ""));
        if (!Number.isFinite(value))
            return "unreadable figure " + raw;
        const decimals = (raw.split(".")[1] ?? "").length;
        const rounding = 0.5 * 10 ** -decimals;
        const matches = allowed.some((figure) => Math.abs(value - figure) <= Math.max(rounding, Math.abs(figure) * 0.005));
        if (!matches)
            return "figure " + raw + " is not in the verified facts";
    }
    return null;
}
const figure = (n, digits = 2) => n.toLocaleString("en-US", { maximumFractionDigits: digits });
function renderClaim(claim, facts) {
    switch (claim) {
        case "latency_within_target":
            return "p95 latency " + figure(facts.p95Ms) + " ms is within the " + figure(facts.p95TargetMs) + " ms target.";
        case "latency_above_target":
            return "p95 latency " + figure(facts.p95Ms) + " ms is above the " + figure(facts.p95TargetMs) + " ms target.";
        case "errors_within_budget":
            return "Error rate " + figure(facts.errorRateFraction * 100, 3) + "% is within the " + figure(facts.errorBudgetFraction * 100, 3) + "% budget.";
        case "errors_above_budget":
            return "Error rate " + figure(facts.errorRateFraction * 100, 3) + "% is above the " + figure(facts.errorBudgetFraction * 100, 3) + "% budget.";
        case "bottleneck_identified":
            return facts.bottleneck
                ? facts.bottleneck.label + " is the bottleneck at " + figure(facts.bottleneck.utilizationFraction * 100, 0) + "% utilization."
                : "";
        case "no_bottleneck_identified":
            return "No bottleneck was identified.";
        default:
            return "";
    }
}
function claimIsSupported(claim, facts) {
    switch (claim) {
        case "latency_within_target": return facts.p95Ms <= facts.p95TargetMs;
        case "latency_above_target": return facts.p95Ms > facts.p95TargetMs;
        case "errors_within_budget": return facts.errorRateFraction <= facts.errorBudgetFraction;
        case "errors_above_budget": return facts.errorRateFraction > facts.errorBudgetFraction;
        case "bottleneck_identified": return facts.bottleneck !== null;
        case "no_bottleneck_identified": return facts.bottleneck === null;
        default: return false;
    }
}
