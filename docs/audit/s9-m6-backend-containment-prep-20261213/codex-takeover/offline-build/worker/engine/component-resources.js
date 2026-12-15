"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SharedBandwidth = exports.TokenBucket = void 0;
class TokenBucket {
    rate;
    burst;
    tokens;
    at = 0;
    constructor(rate, burst) {
        this.rate = rate;
        this.burst = burst;
        this.tokens = burst;
    }
    take(now) {
        this.tokens = Math.min(this.burst, this.tokens + ((now - this.at) * this.rate) / 1000);
        this.at = now;
        if (this.tokens + 1e-12 < 1)
            return false;
        this.tokens = Math.max(0, this.tokens - 1);
        return true;
    }
}
exports.TokenBucket = TokenBucket;
class SharedBandwidth {
    bytesPerMs;
    now;
    schedule;
    at = 0;
    generation = 0;
    transfers = [];
    constructor(bytesPerMs, now, schedule) {
        this.bytesPerMs = bytesPerMs;
        this.now = now;
        this.schedule = schedule;
    }
    get active() {
        return this.transfers.length;
    }
    advance() {
        const each = this.transfers.length
            ? ((this.now() - this.at) * this.bytesPerMs) / this.transfers.length
            : 0;
        this.transfers.forEach((t) => (t.remaining = Math.max(0, t.remaining - each)));
        this.at = this.now();
    }
    add(bytes, done) {
        this.advance();
        if (!bytes) {
            done();
            return;
        }
        this.transfers.push({ remaining: bytes, done });
        this.arm();
    }
    arm() {
        const generation = ++this.generation;
        if (!this.transfers.length)
            return;
        const minimum = Math.min(...this.transfers.map((t) => t.remaining));
        const due = new Set(this.transfers.filter((t) => t.remaining === minimum));
        const delay = (minimum * this.transfers.length) / this.bytesPerMs;
        this.schedule(this.now() + delay, () => {
            if (generation !== this.generation)
                return;
            this.advance();
            const complete = this.transfers.filter((t) => due.has(t) || t.remaining < 1e-7);
            this.transfers = this.transfers.filter((t) => !due.has(t) && t.remaining >= 1e-7);
            complete.forEach((t) => t.done());
            this.arm();
        });
    }
}
exports.SharedBandwidth = SharedBandwidth;
