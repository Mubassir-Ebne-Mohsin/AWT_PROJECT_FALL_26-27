"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const openapi_1 = require("../common/contracts/phase3/openapi");
const destination = (0, node_path_1.resolve)(__dirname, "../../../../docs/contracts/phase3.openapi.json");
const output = JSON.stringify((0, openapi_1.phase3OpenApi)(), null, 2) + "\n";
if (process.argv.includes("--check")) {
    if ((0, node_fs_1.readFileSync)(destination, "utf8").replace(/\r\n/g, "\n") !== output)
        throw new Error("Phase3 contract is stale");
}
else
    (0, node_fs_1.writeFileSync)(destination, output);
console.log("M11 contract matches canonical Zod schemas");
