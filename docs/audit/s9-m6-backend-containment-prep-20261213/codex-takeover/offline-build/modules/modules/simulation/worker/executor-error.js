"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ExecutionError = void 0;
const messages = {
    RATE_LIMITED: "Calculation capacity is busy. Please retry.",
    TIMEOUT: "Calculation exceeded its execution deadline.",
    WORKER_CRASH: "Calculation was interrupted by a worker failure.",
    COMPUTE_FAILED: "Calculation could not produce a valid result.",
    COMPLEXITY_LIMIT: "Design exceeds the supported calculation budget. Simplify its branching.",
    CANCELLED: "Preview or provisional calculation was cancelled.",
    UNAVAILABLE: "Calculation service is shutting down.",
};
class ExecutionError extends Error {
    code;
    reason;
    constructor(code, reason) {
        super(messages[code]);
        this.code = code;
        this.reason = reason;
        this.name = "ExecutionError";
    }
}
exports.ExecutionError = ExecutionError;
