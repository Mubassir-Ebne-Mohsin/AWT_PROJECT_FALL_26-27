"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseImportText = parseImportText;
const graph_schema_1 = require("./graph.schema");
function parseImportText(text) {
    if (Buffer.byteLength(text, "utf8") > graph_schema_1.BOUNDS.importBytes)
        throw new RangeError("Import exceeds 64 KiB");
    let value;
    try {
        value = JSON.parse(text);
    }
    catch {
        throw new SyntaxError("Invalid design JSON");
    }
    return graph_schema_1.importSchema.parse(value);
}
