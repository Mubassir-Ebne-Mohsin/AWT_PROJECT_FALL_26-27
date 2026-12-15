"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AllExceptionsFilter = void 0;
exports.isUniqueViolation = isUniqueViolation;
const common_1 = require("@nestjs/common");
const throttler_1 = require("@nestjs/throttler");
const nestjs_zod_1 = require("nestjs-zod");
const zod_1 = require("zod");
const redis_1 = require("redis");
const database_unavailable_1 = require("./database-unavailable");
const errors_1 = require("../errors");
const CODE_BY_STATUS = {
    [common_1.HttpStatus.CONFLICT]: "CONFLICT",
    [common_1.HttpStatus.UNAUTHORIZED]: "UNAUTHENTICATED",
    [common_1.HttpStatus.FORBIDDEN]: "FORBIDDEN",
    [common_1.HttpStatus.NOT_FOUND]: "NOT_FOUND",
    [common_1.HttpStatus.TOO_MANY_REQUESTS]: "RATE_LIMITED",
    [common_1.HttpStatus.SERVICE_UNAVAILABLE]: "UNAVAILABLE",
    [common_1.HttpStatus.BAD_REQUEST]: "VALIDATION_FAILED",
    [common_1.HttpStatus.UNPROCESSABLE_ENTITY]: "VALIDATION_FAILED",
};
const REDIS_DOWN_ERRORS = [
    "ClientOfflineError",
    "ClientClosedError",
    "ConnectionTimeoutError",
    "MaxRetriesPerRequestError",
];
function isUniqueViolation(exception) {
    if (!(exception instanceof Error))
        return false;
    const direct = exception.code;
    const wrapped = exception
        .driverError?.code;
    return direct === "23505" || wrapped === "23505";
}
let AllExceptionsFilter = class AllExceptionsFilter {
    logger = new common_1.Logger("Exception");
    catch(exception, host) {
        const res = host.switchToHttp().getResponse();
        const { status, body } = this.toResponse(exception);
        if (exception instanceof errors_1.AppException) {
            if (status >= 500)
                this.logger.warn(exception.message);
        }
        else if (status >= 500) {
            this.logger.error("Unhandled request failure");
        }
        res.status(status).json(body);
    }
    toResponse(exception) {
        if (exception instanceof errors_1.AppException) {
            return this.build(exception.getStatus(), exception.code, exception.message, exception.details);
        }
        if (exception instanceof nestjs_zod_1.ZodValidationException) {
            return this.build(422, "VALIDATION_FAILED", "Validation failed", this.zodDetails(exception.getZodError()));
        }
        if (exception instanceof throttler_1.ThrottlerException) {
            return this.build(429, "RATE_LIMITED", "Too many requests. Please slow down.");
        }
        if (exception instanceof Error &&
            "type" in exception &&
            [
                "entity.too.large",
                "entity.parse.failed",
                "request.aborted",
                "request.size.invalid",
            ].includes(String(exception.type))) {
            return this.build(422, "VALIDATION_FAILED", exception.type === "entity.too.large"
                ? "Request body is too large"
                : "Invalid request body");
        }
        if (exception instanceof common_1.HttpException) {
            const status = exception.getStatus();
            const code = CODE_BY_STATUS[status] ??
                (status >= 500 ? "INTERNAL" : "VALIDATION_FAILED");
            const message = status >= 500
                ? "Something went wrong"
                : status === 400
                    ? "Invalid request body"
                    : this.messageOf(exception);
            return this.build(code === "VALIDATION_FAILED" ? 422 : status, code, message);
        }
        if (exception instanceof Error &&
            (exception instanceof redis_1.TimeoutError ||
                exception instanceof redis_1.SocketTimeoutError ||
                exception instanceof redis_1.SocketClosedUnexpectedlyError ||
                exception instanceof redis_1.ClientOfflineError ||
                exception instanceof redis_1.ClientClosedError ||
                exception instanceof redis_1.ConnectionTimeoutError ||
                REDIS_DOWN_ERRORS.includes(exception.name) ||
                (0, database_unavailable_1.databaseUnavailable)(exception))) {
            return this.build(503, "UNAVAILABLE", "A required service is temporarily unavailable");
        }
        if (isUniqueViolation(exception)) {
            return this.build(409, "CONFLICT", "That value already exists");
        }
        return this.build(500, "INTERNAL", "Something went wrong");
    }
    build(status, code, message, details) {
        const error = { code, message };
        if (details !== undefined)
            error.details = details;
        return { status, body: { error } };
    }
    messageOf(e) {
        const r = e.getResponse();
        if (typeof r === "string")
            return r;
        const m = r.message;
        return Array.isArray(m) ? m.join(", ") : (m ?? e.message);
    }
    zodDetails(err) {
        if (!(err instanceof zod_1.ZodError))
            return undefined;
        return {
            fields: err.issues.map((i) => ({
                path: i.path.join("."),
                message: i.message,
            })),
        };
    }
};
exports.AllExceptionsFilter = AllExceptionsFilter;
exports.AllExceptionsFilter = AllExceptionsFilter = __decorate([
    (0, common_1.Catch)()
], AllExceptionsFilter);
