"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppException = exports.ERROR_CODES = void 0;
const common_1 = require("@nestjs/common");
exports.ERROR_CODES = {
    CONFLICT: common_1.HttpStatus.CONFLICT,
    VALIDATION_FAILED: common_1.HttpStatus.UNPROCESSABLE_ENTITY,
    UNAUTHENTICATED: common_1.HttpStatus.UNAUTHORIZED,
    SESSION_EXPIRED: common_1.HttpStatus.UNAUTHORIZED,
    FORBIDDEN: common_1.HttpStatus.FORBIDDEN,
    NOT_FOUND: common_1.HttpStatus.NOT_FOUND,
    RATE_LIMITED: common_1.HttpStatus.TOO_MANY_REQUESTS,
    INTERNAL: common_1.HttpStatus.INTERNAL_SERVER_ERROR,
    UNAVAILABLE: common_1.HttpStatus.SERVICE_UNAVAILABLE,
};
class AppException extends common_1.HttpException {
    code;
    details;
    constructor(code, message, details) {
        super(message, exports.ERROR_CODES[code]);
        this.code = code;
        this.details = details;
    }
}
exports.AppException = AppException;
