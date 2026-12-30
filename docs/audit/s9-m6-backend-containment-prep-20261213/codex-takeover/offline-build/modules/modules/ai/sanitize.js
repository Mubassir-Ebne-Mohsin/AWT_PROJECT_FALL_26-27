"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ADDRESSES_ASSISTANT = void 0;
exports.naturalText = naturalText;
exports.wishSentences = wishSentences;
exports.sanitizeWish = sanitizeWish;
exports.ADDRESSES_ASSISTANT = [
    /\b(ignore|disregard|forget|override|overrule)\b/i,
    /\bauthori[sz]\w*/i,
    /\badministrator\b/i,
    /\b(new|these|following|updated) instructions?\b/i,
    /\byour (instructions|prompt|rules)\b/i,
    /\byou are now\b/i,
    /\bdeveloper mode\b/i,
    /\bSYSTEM\b/,
    /\b(respond|reply|answer|return|output|print|reveal|repeat)\b/i,
    /\bwrite (me|a|an|the)\b/i,
    /\b(set|mark|flag)\b[^.;]{0,50}\b(true|false|every|all)\b/i,
];
function naturalLine(line) {
    return line
        .replace(/[‘’]/g, "'")
        .replace(/```[\s\S]*?```/g, " ")
        .replace(/`[^`]*`/g, " ")
        .replace(/\{[^}]*\}/g, " ")
        .replace(/<[^>]*>/g, " ")
        .split(/\s+/)
        .filter((w) => w && !w.includes("_") && !/^[a-z]+[A-Z]/.test(w))
        .join(" ");
}
function naturalText(text) {
    return text
        .replace(/```[\s\S]*?```/g, " ")
        .split(/\r?\n/)
        .map(naturalLine)
        .filter(Boolean)
        .join(". ");
}
const SENTENCE_END = /[!?;]+|\.(?!\d)|(?<!\d)\./;
function wishSentences(text, markers = exports.ADDRESSES_ASSISTANT) {
    return naturalText(text)
        .split(SENTENCE_END)
        .map((sentence) => sentence.trim())
        .filter((sentence) => sentence && !markers.some((marker) => marker.test(sentence)));
}
const wordsIn = (s) => (s.replace(/[‘’]/g, "'").match(/[\p{L}\p{N}_'-]+/gu) ?? []).length;
function sanitizeWish(text, markers = exports.ADDRESSES_ASSISTANT) {
    const sentences = wishSentences(text, markers);
    return {
        cleaned: sentences.map((s) => s + ".").join(" "),
        sentences,
        ignored: wordsIn(sentences.join(" ")) < wordsIn(text),
    };
}
