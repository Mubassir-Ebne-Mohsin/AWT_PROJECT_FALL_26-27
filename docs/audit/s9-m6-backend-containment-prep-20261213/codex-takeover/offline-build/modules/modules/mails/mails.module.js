"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MailsModule = exports.MailOutboxProcessor = exports.MAIL_QUEUE = void 0;
const bull_1 = require("@nestjs/bull");
const common_1 = require("@nestjs/common");
const config_1 = require("../../config");
const mail_outbox_service_1 = require("./mail-outbox.service");
const mail_sender_1 = require("./mail-sender");
exports.MAIL_QUEUE = "mail-outbox";
const TICK_MS = 30_000;
let MailOutboxProcessor = class MailOutboxProcessor {
    outbox;
    log = new common_1.Logger("Mail");
    constructor(outbox) {
        this.outbox = outbox;
    }
    async tick() {
        try {
            const r = await this.outbox.runOnce();
            if (r.sent || r.retry || r.failed || r.skipped)
                this.log.log(`outbox: ${JSON.stringify(r)}`);
        }
        catch {
            this.log.warn("Outbox run failed; will retry on the next tick");
        }
    }
};
exports.MailOutboxProcessor = MailOutboxProcessor;
__decorate([
    (0, bull_1.Process)("tick"),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], MailOutboxProcessor.prototype, "tick", null);
exports.MailOutboxProcessor = MailOutboxProcessor = __decorate([
    (0, bull_1.Processor)(exports.MAIL_QUEUE),
    __metadata("design:paramtypes", [mail_outbox_service_1.MailOutboxService])
], MailOutboxProcessor);
let MailsModule = class MailsModule {
    queue;
    constructor(queue) {
        this.queue = queue;
    }
    async onModuleInit() {
        await this.queue.add("tick", {}, { repeat: { every: TICK_MS }, jobId: "mail-outbox-tick", removeOnComplete: true, removeOnFail: 20 });
    }
};
exports.MailsModule = MailsModule;
exports.MailsModule = MailsModule = __decorate([
    (0, common_1.Module)({
        imports: [bull_1.BullModule.registerQueue({ name: exports.MAIL_QUEUE })],
        providers: [
            {
                provide: mail_sender_1.MAIL_SENDER,
                useFactory: () => {
                    const e = config_1.appConfig.env;
                    return new mail_sender_1.SmtpMailSender({ host: e.SMTP_HOST, port: e.SMTP_PORT, user: e.SMTP_USER, pass: e.SMTP_PASS, from: e.MAIL_FROM });
                },
            },
            {
                provide: mail_sender_1.MAIL_OPTIONS,
                useFactory: () => ({
                    from: config_1.appConfig.env.MAIL_FROM,
                    hourlyLimit: config_1.appConfig.env.MAIL_HOURLY_LIMIT,
                    frontendUrl: config_1.appConfig.env.FRONTEND_URL,
                }),
            },
            mail_outbox_service_1.MailOutboxService,
            MailOutboxProcessor,
        ],
    }),
    __param(0, (0, bull_1.InjectQueue)(exports.MAIL_QUEUE)),
    __metadata("design:paramtypes", [Object])
], MailsModule);
