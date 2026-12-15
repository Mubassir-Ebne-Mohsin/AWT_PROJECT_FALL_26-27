"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Pacer = exports.pacerLimits = void 0;
const ai_quota_1 = require("../ai-quota");
const pacerLimits = (margin = ai_quota_1.DEFAULT_QUOTA.margin) => ({
    requestsPerMinute: Math.max(1, Math.floor(ai_quota_1.DEFAULT_QUOTA.requestsPerMinute * margin)),
    tokensPerMinute: Math.max(1, Math.floor(ai_quota_1.DEFAULT_QUOTA.tokensPerMinute * margin)),
    requestsPerDay: Math.max(1, Math.floor(ai_quota_1.DEFAULT_QUOTA.requestsPerDay * margin)),
    tokensPerDay: Math.max(1, Math.floor(ai_quota_1.DEFAULT_QUOTA.tokensPerDay * margin)),
});
exports.pacerLimits = pacerLimits;
const MINUTE = 60_000;
class Pacer {
    limits;
    now;
    sleep;
    events = [];
    dayRequests = 0;
    dayTokens = 0;
    estimate;
    constructor(limits = (0, exports.pacerLimits)(), initialEstimate = 2500, now = Date.now, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))) {
        this.limits = limits;
        this.now = now;
        this.sleep = sleep;
        if (initialEstimate > limits.tokensPerMinute)
            throw new Error("A single request could exceed the per-minute token limit");
        this.estimate = initialEstimate;
    }
    async acquire() {
        if (this.dayRequests + 1 > this.limits.requestsPerDay || this.dayTokens + this.estimate > this.limits.tokensPerDay)
            throw new Error("The run's share of the daily budget is used up");
        for (;;) {
            const t = this.now();
            this.events = this.events.filter((e) => e.at > t - MINUTE);
            let wait = 0;
            if (this.events.length + 1 > this.limits.requestsPerMinute)
                wait = Math.max(wait, this.events[0].at + MINUTE - t);
            let spent = this.events.reduce((sum, e) => sum + e.tokens, 0);
            if (spent + this.estimate > this.limits.tokensPerMinute) {
                for (const e of this.events) {
                    spent -= e.tokens;
                    wait = Math.max(wait, e.at + MINUTE - t);
                    if (spent + this.estimate <= this.limits.tokensPerMinute)
                        break;
                }
            }
            if (wait <= 0)
                break;
            await this.sleep(wait + 50);
        }
        this.events.push({ at: this.now(), tokens: this.estimate });
        this.dayRequests++;
        this.dayTokens += this.estimate;
    }
    settle(actualTokens) {
        if (actualTokens === undefined)
            return;
        const last = this.events[this.events.length - 1];
        if (last) {
            this.dayTokens += actualTokens - last.tokens;
            last.tokens = actualTokens;
        }
        this.estimate = Math.min(this.limits.tokensPerMinute, Math.max(this.estimate, actualTokens));
    }
    get requestsToday() {
        return this.dayRequests;
    }
    get tokensToday() {
        return this.dayTokens;
    }
}
exports.Pacer = Pacer;
