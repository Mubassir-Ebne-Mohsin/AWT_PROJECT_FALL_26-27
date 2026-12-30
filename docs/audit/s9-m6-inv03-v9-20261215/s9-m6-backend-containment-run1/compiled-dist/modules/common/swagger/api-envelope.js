"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ApiCreatedEnvelope = exports.ApiOkEnvelope = void 0;
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const envelope = (model) => ({
    type: "object",
    required: ["data"],
    properties: { data: { $ref: (0, swagger_1.getSchemaPath)(model) } },
});
const ApiOkEnvelope = (model) => (0, common_1.applyDecorators)((0, swagger_1.ApiExtraModels)(model), (0, swagger_1.ApiOkResponse)({ schema: envelope(model) }));
exports.ApiOkEnvelope = ApiOkEnvelope;
const ApiCreatedEnvelope = (model) => (0, common_1.applyDecorators)((0, swagger_1.ApiExtraModels)(model), (0, swagger_1.ApiCreatedResponse)({ schema: envelope(model) }));
exports.ApiCreatedEnvelope = ApiCreatedEnvelope;
