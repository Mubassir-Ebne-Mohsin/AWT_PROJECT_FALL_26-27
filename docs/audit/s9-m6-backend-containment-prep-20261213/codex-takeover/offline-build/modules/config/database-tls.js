"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.databaseTls = databaseTls;
const node_fs_1 = require("node:fs");
function databaseTls(enabled, caFile = "") {
    if (!enabled)
        return false;
    try {
        return { rejectUnauthorized: true, ...(caFile ? { ca: (0, node_fs_1.readFileSync)(caFile, "utf8") } : {}) };
    }
    catch {
        throw new Error("Cannot load DB_TLS_CA_FILE");
    }
}
