"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.uniform = uniform;
exports.sample = sample;
exports.choose = choose;
const node_crypto_1 = require("node:crypto");
function uniform(seed, ...keys) {
    const bytes = (0, node_crypto_1.createHash)("sha256")
        .update(JSON.stringify([seed, ...keys]), "utf8")
        .digest();
    return (bytes.readUInt32BE(0) + 0.5) / 4294967296;
}
function sample(distribution, seed, ...keys) {
    if (distribution.kind === "empirical") {
        const u = uniform(seed, ...keys, "empirical-v2");
        return distribution.samplesMs[Math.floor(u * distribution.samplesMs.length)];
    }
    if (distribution.kind === "constant")
        return distribution.valueMs;
    const u = uniform(seed, ...keys, "u");
    if (distribution.kind === "exponential")
        return -Math.log(u) * distribution.meanMs;
    const sigma2 = Math.log(1 + distribution.coefficientOfVariation ** 2);
    const normal = Math.sqrt(-2 * Math.log(u)) *
        Math.cos(2 * Math.PI * uniform(seed, ...keys, "v"));
    return Math.exp(Math.log(distribution.meanMs) - sigma2 / 2 + Math.sqrt(sigma2) * normal);
}
function choose(items, weight, u) {
    const total = items.reduce((sum, item) => sum + weight(item), 0);
    let needle = u * total;
    for (const item of items) {
        needle -= weight(item);
        if (needle < 0)
            return item;
    }
    return items[items.length - 1];
}
