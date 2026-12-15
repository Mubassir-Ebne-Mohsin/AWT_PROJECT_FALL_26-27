"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.documentAi = documentAi;
const openapi_1 = require("../../common/contracts/phase3/openapi");
function documentAi(document) {
    const contract = (0, openapi_1.phase3OpenApi)();
    Object.assign(document.paths, contract.paths);
    Object.assign(document.components.schemas, contract.components.schemas);
}
