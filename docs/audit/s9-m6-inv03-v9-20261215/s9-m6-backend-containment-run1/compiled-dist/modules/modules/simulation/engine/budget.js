"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.WorkBudget = exports.EngineFault = exports.ENGINE_BOUNDS = void 0;
exports.ENGINE_BOUNDS = Object.freeze({
    pairAttempts: 2_000_000,
    walkCalls: 200_000,
    liveComponents: 4096,
    responseBytes: 512 * 1024,
    maximumRps: 1e7,
    searchIterations: 24,
});
class EngineFault extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.code = code;
        this.name = "EngineFault";
    }
}
exports.EngineFault = EngineFault;
class WorkBudget {
    pairAttempts = 0;
    walkCalls = 0;
    pair() {
        if (++this.pairAttempts > exports.ENGINE_BOUNDS.pairAttempts)
            this.exceeded();
    }
    walk() {
        if (++this.walkCalls > exports.ENGINE_BOUNDS.walkCalls)
            this.exceeded();
    }
    list(size) {
        if (size > exports.ENGINE_BOUNDS.liveComponents)
            this.exceeded();
    }
    exceeded() {
        throw new EngineFault("COMPLEXITY_LIMIT", "This design exceeds the supported path-expansion budget. Simplify its branching.");
    }
}
exports.WorkBudget = WorkBudget;
