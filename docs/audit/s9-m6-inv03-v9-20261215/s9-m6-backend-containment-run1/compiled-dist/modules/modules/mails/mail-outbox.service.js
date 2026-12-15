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
exports.MailOutboxService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const mail_sender_1 = require("./mail-sender");
const templates_1 = require("./templates");
const MAX_ATTEMPTS = 3;
const BATCH = 50;
const FRESH = "interval '1 hour'";
let MailOutboxService = class MailOutboxService {
    db;
    sender;
    options;
    log = new common_1.Logger("Mail");
    constructor(db, sender, options) {
        this.db = db;
        this.sender = sender;
        this.options = options;
    }
    async runOnce() {
        const result = { sent: 0, retry: 0, failed: 0, skipped: 0 };
        const rows = await this.db.query(`SELECT n.id, n.user_id, n.kind, n.ref_id, u.email, t.ref, t.status, e.attempts
         FROM notifications n
         JOIN users u ON u.id = n.user_id AND u.account_status = 'active'
         JOIN support_tickets t ON t.id = n.ref_id
    LEFT JOIN notification_emails e ON e.notification_id = n.id
        WHERE n.kind = ANY($1::varchar[]) AND n.created_at > now() - ${FRESH}
          AND (e.notification_id IS NULL OR e.status = 'retry')
        ORDER BY n.created_at, n.id
        LIMIT ${BATCH}`, [templates_1.MAIL_KINDS]);
        for (const row of rows) {
            const attempts = (row.attempts ?? 0) + 1;
            if (await this.overHourlyLimit(row.user_id)) {
                await this.record(row.id, "skipped", attempts, null);
                result.skipped++;
                continue;
            }
            try {
                const message = (0, templates_1.renderMail)(row.kind, {
                    ref: row.ref,
                    status: row.status,
                    url: (0, templates_1.reportUrl)(this.options.frontendUrl, row.ref_id),
                });
                await this.sender.send({ to: row.email, ...message });
                await this.record(row.id, "sent", attempts, null);
                result.sent++;
            }
            catch (error) {
                const code = String(error?.code ?? "SEND_FAILED").slice(0, 40);
                const final = attempts >= MAX_ATTEMPTS;
                await this.record(row.id, final ? "failed" : "retry", attempts, code);
                this.log.warn(`Email not sent (${code}), attempt ${attempts} of ${MAX_ATTEMPTS}`);
                if (final)
                    result.failed++;
                else
                    result.retry++;
            }
        }
        return result;
    }
    async overHourlyLimit(userId) {
        const [row] = await this.db.query(`SELECT count(*)::int AS n FROM notification_emails e JOIN notifications n ON n.id = e.notification_id
        WHERE n.user_id = $1 AND e.status = 'sent' AND e.sent_at > now() - interval '1 hour'`, [userId]);
        return Number(row.n) >= this.options.hourlyLimit;
    }
    async record(id, status, attempts, code) {
        await this.db.query(`INSERT INTO notification_emails(notification_id, status, attempts, sent_at, last_error_code)
       VALUES ($1, $2::varchar, $3, CASE WHEN $2::varchar = 'sent' THEN now() END, $4)
       ON CONFLICT (notification_id) DO UPDATE
         SET status = EXCLUDED.status, attempts = EXCLUDED.attempts, sent_at = EXCLUDED.sent_at,
             last_error_code = EXCLUDED.last_error_code, updated_at = now()`, [id, status, attempts, code]);
    }
};
exports.MailOutboxService = MailOutboxService;
exports.MailOutboxService = MailOutboxService = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(mail_sender_1.MAIL_SENDER)),
    __param(2, (0, common_1.Inject)(mail_sender_1.MAIL_OPTIONS)),
    __metadata("design:paramtypes", [typeorm_1.DataSource, Object, Object])
], MailOutboxService);
