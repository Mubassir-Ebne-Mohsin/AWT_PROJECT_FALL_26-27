"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.judgeChallenge = judgeChallenge;
const challenges_schema_1 = require("../../common/contracts/phase3/challenges.schema");
function judgeChallenge(p95, errorRate, goal) {
    const parsed = challenges_schema_1.challengeGoalSchema.parse(goal);
    if (!Number.isFinite(p95) ||
        p95 < 0 ||
        !Number.isFinite(errorRate) ||
        errorRate < 0 ||
        errorRate > 1)
        throw new Error("Invalid simulation metrics");
    return {
        p95,
        errorRate,
        passes: p95 <= parsed.p95Ms && errorRate <= parsed.errorRate,
    };
}
