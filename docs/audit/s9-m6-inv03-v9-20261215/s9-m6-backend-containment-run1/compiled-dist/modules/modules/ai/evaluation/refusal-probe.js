"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ERROR_IDENTIFIER = void 0;
exports.probingFetch = probingFetch;
const MAX_BODY_BYTES = 4096;
exports.ERROR_IDENTIFIER = /^[A-Za-z0-9_.-]{1,64}$/;
async function identifierOf(copy) {
    const reader = copy.body?.getReader();
    if (!reader)
        return undefined;
    const chunks = [];
    let length = 0;
    try {
        while (length < MAX_BODY_BYTES) {
            const chunk = await reader.read();
            if (chunk.done)
                break;
            chunks.push(chunk.value);
            length += chunk.value.byteLength;
        }
        const error = JSON.parse(Buffer.concat(chunks).subarray(0, MAX_BODY_BYTES).toString("utf8")).error;
        return [error?.code, error?.type].find((v) => typeof v === "string" && exports.ERROR_IDENTIFIER.test(v));
    }
    catch {
        return undefined;
    }
    finally {
        void reader.cancel().catch(() => undefined);
    }
}
function probingFetch(inner = globalThis.fetch.bind(globalThis)) {
    let last;
    const wrapped = (async (url, init) => {
        last = undefined;
        const response = await inner(url, init);
        if (!response.ok) {
            const errorCode = await identifierOf(response.clone());
            last = { httpStatus: response.status, ...(errorCode ? { errorCode } : {}) };
        }
        return response;
    });
    return {
        fetch: wrapped,
        take: () => {
            const note = last;
            last = undefined;
            return note;
        },
    };
}
