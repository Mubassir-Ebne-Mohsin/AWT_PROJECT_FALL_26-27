"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.configureApp = configureApp;
exports.setupSwagger = setupSwagger;
const openapi_1 = require("./modules/ai/openapi");
const openapi_2 = require("./modules/designs/openapi");
const swagger_1 = require("@nestjs/swagger");
const nestjs_zod_1 = require("nestjs-zod");
const cookie_parser_1 = __importDefault(require("cookie-parser"));
const http_boundary_1 = require("./common/middlewares/http-boundary");
const helmet_1 = __importDefault(require("helmet"));
const config_1 = require("./config");
const { env } = config_1.appConfig;
function configureApp(app) {
    app.set("trust proxy", env.TRUST_PROXY_HOPS);
    app.setGlobalPrefix("v1");
    app.use((0, helmet_1.default)({
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                scriptSrc: ["'self'", "'unsafe-inline'"],
                styleSrc: ["'self'", "'unsafe-inline'"],
                imgSrc: ["'self'", "data:", "validator.swagger.io"],
                connectSrc: ["'self'"],
            },
        },
        crossOriginEmbedderPolicy: false,
    }));
    app.use((0, cookie_parser_1.default)());
    app.enableCors({
        origin: env.CORS_ORIGIN_LIST,
        credentials: true,
        methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allowedHeaders: ["Authorization", "Content-Type"],
        maxAge: 86400,
    });
    app.use("/v1", (0, http_boundary_1.httpBoundary)(env.CORS_ORIGIN_LIST));
    app.useBodyParser("json", {
        limit: "160kb",
        type: (request) => /^\/v1\/designs\/prepare\/?(?:\?|$)/.test(request.url ?? "") &&
            request.headers["content-type"]?.split(";")[0].trim().toLowerCase() ===
                "application/json",
    });
    app.useBodyParser("json", { limit: "100kb" });
    app.enableShutdownHooks();
}
function setupSwagger(app) {
    if (env.IS_PRODUCTION)
        return false;
    const config = new swagger_1.DocumentBuilder()
        .setTitle("StressForge API")
        .setDescription("Architecture stress-testing platform.")
        .setVersion("1.0")
        .addBearerAuth()
        .build();
    const document = (0, nestjs_zod_1.cleanupOpenApiDoc)(swagger_1.SwaggerModule.createDocument(app, config));
    (0, openapi_2.documentDesigns)(document);
    (0, openapi_1.documentAi)(document);
    swagger_1.SwaggerModule.setup("docs", app, document, { jsonDocumentUrl: "docs-json" });
    return true;
}
