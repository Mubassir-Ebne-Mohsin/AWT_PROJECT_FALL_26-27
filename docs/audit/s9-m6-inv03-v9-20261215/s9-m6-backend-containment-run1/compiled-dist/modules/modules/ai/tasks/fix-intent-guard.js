"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LIMIT_CUE = exports.PREFERENCE_WORDS = void 0;
exports.wishClauses = wishClauses;
exports.supportedExclusions = supportedExclusions;
exports.groundIntent = groundIntent;
const sanitize_1 = require("../sanitize");
const KIND_WORDS = {
    replicas: /\b(servers?|copies|copy|instances?|workers?|nodes?|machines?)\b/i,
    capacity: /\b(bigger|larger|upgrad\w*|resiz\w*|sizes?|tiers?|vertical\w*|capacity)\b/i,
    cache: /\b(cach\w*|redis|memcache\w*)\b/i,
    readReplica: /\b(replicas?|databases?|db|postgres\w*|mysql)\b/i,
};
const KINDS = Object.keys(KIND_WORDS);
const FLAG_OF = { replicas: "excludeReplicas", capacity: "excludeCapacity", cache: "excludeCache", readReplica: "excludeReadReplica" };
exports.PREFERENCE_WORDS = {
    simplest: /\b(cheap\w*|simpl\w*|light\w*|minimal|easy|easiest|invasive)\b|\bleast (change|effort|work)\b/i,
    lowest_latency: /\b(latency|fast\w*|speed\w*|quick\w*|responsive\w*|p95)\b/i,
    fewest_errors: /\b(errors?|reliab\w*|fail\w*|dropped|stable|stability|availability)\b/i,
};
exports.LIMIT_CUE = /\b(no|not|never|without|avoid|off|don'?t|can'?t|cannot|won'?t|nothing|skip|except|locked|stuck|exclude)\b|\brule out\b|\binstead of\b|\bleave\b[^.;,]{0,30}\bout\b|\bleft out\b/i;
const NOTHING_ELSE = /\bnothing (else|but)\b/gi;
const ONLY_CUE = /\b(only|just)\b|\bnothing but\b|\bnothing else\b/i;
function wishClauses(goal) {
    return (0, sanitize_1.wishSentences)(goal)
        .flatMap((sentence) => sentence.split(/,|(?<!nothing\s)\bbut\b/i))
        .map((c) => c.trim())
        .filter(Boolean);
}
function kindsNamed(clause) {
    const text = clause.replace(/\b(database|db)s?\s+cop(y|ies)\b/gi, "database");
    return KINDS.filter((k) => KIND_WORDS[k].test(text));
}
function supportedExclusions(clauses) {
    const supported = new Set();
    const allowed = new Set();
    let only = false;
    for (const clause of clauses) {
        const named = kindsNamed(clause);
        if (exports.LIMIT_CUE.test(clause.replace(NOTHING_ELSE, " ")))
            named.forEach((k) => supported.add(k));
        else if (ONLY_CUE.test(clause) && named.length) {
            only = true;
            named.forEach((k) => allowed.add(k));
        }
    }
    if (only)
        for (const k of KINDS)
            if (!allowed.has(k))
                supported.add(k);
    return supported;
}
const NEUTRAL = { understood: false, excludeReplicas: false, excludeCapacity: false, excludeCache: false, excludeReadReplica: false, preference: "default" };
function groundIntent(goal, answer) {
    if (!answer.understood)
        return { output: { ...NEUTRAL }, dropped: [] };
    const clauses = wishClauses(goal);
    const supported = supportedExclusions(clauses);
    const dropped = [];
    const out = { ...NEUTRAL, understood: true };
    for (const kind of KINDS) {
        const flag = FLAG_OF[kind];
        if (!answer[flag])
            continue;
        if (supported.has(kind))
            out[flag] = true;
        else
            dropped.push(flag);
    }
    if (answer.preference !== "default") {
        if (exports.PREFERENCE_WORDS[answer.preference].test(clauses.join(". ")))
            out.preference = answer.preference;
        else
            dropped.push("preference");
    }
    const anything = out.excludeReplicas || out.excludeCapacity || out.excludeCache || out.excludeReadReplica || out.preference !== "default";
    return anything ? { output: out, dropped } : { output: { ...NEUTRAL }, dropped };
}
