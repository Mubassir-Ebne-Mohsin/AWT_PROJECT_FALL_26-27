"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const openapi_1 = require("../common/contracts/phase2/openapi");
const phase2_examples_1 = require("./phase2-examples");
const destination = (0, node_path_1.resolve)(__dirname, "../../../../docs/contracts/phase2.openapi.json");
const output = JSON.stringify((0, openapi_1.phase2OpenApi)(), null, 2) + "\n";
if (process.argv.includes("--check")) {
    if ((0, node_fs_1.readFileSync)(destination, "utf8").replace(/\r\n/g, "\n") !== output) {
        throw new Error("Phase 2 OpenAPI is stale; run pnpm contract:phase2");
    }
    console.log("Phase 2 OpenAPI matches canonical Zod schemas");
}
else {
    (0, node_fs_1.writeFileSync)(destination, output);
    console.log("Exported planned Phase 2 OpenAPI (no live endpoints added)");
}
const examplesDestination = (0, node_path_1.resolve)(__dirname, "../../../../docs/contracts/examples.json");
const examples = JSON.stringify((0, phase2_examples_1.phase2Examples)(), null, 2) + "\n";
if (process.argv.includes("--check")) {
    if ((0, node_fs_1.readFileSync)(examplesDestination, "utf8").replace(/\r\n/g, "\n") !== examples)
        throw new Error("Phase 2 examples are stale");
    console.log("Source-derived contract examples match schemas");
}
else {
    (0, node_fs_1.writeFileSync)(examplesDestination, examples);
}
