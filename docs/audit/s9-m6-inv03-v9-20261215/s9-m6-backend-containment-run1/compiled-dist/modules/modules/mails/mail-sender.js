"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SmtpMailSender = exports.MAIL_OPTIONS = exports.MAIL_SENDER = void 0;
const nodemailer_1 = require("nodemailer");
exports.MAIL_SENDER = Symbol("MAIL_SENDER");
exports.MAIL_OPTIONS = Symbol("MAIL_OPTIONS");
class SmtpMailSender {
    settings;
    transport;
    constructor(settings) {
        this.settings = settings;
        this.transport = (0, nodemailer_1.createTransport)({
            host: settings.host,
            port: settings.port,
            auth: settings.user ? { user: settings.user, pass: settings.pass } : undefined,
            connectionTimeout: 10_000,
            greetingTimeout: 10_000,
            socketTimeout: 15_000,
        });
    }
    async send(message) {
        await this.transport.sendMail({ from: this.settings.from, ...message });
    }
}
exports.SmtpMailSender = SmtpMailSender;
