"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.selectProvider = selectProvider;
const groq_provider_1 = require("./groq.provider");
function selectProvider(settings, ollama, credentials, fetcher) {
    if (settings.provider === "groq")
        return new groq_provider_1.GroqProvider({ apiKey: credentials.apiKey, model: settings.model }, fetcher);
    return ollama;
}
