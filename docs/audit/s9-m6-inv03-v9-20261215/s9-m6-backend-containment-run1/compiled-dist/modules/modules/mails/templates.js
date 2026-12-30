"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAIL_KINDS = void 0;
exports.reportUrl = reportUrl;
exports.renderMail = renderMail;
exports.MAIL_KINDS = ["support_reply", "report_status"];
const STATUS_WORDS = {
    open: "open",
    in_progress: "in progress",
    waiting: "waiting for your reply",
    resolved: "resolved",
};
const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
function reportUrl(frontendUrl, ticketId) {
    return `${frontendUrl.replace(/\/+$/, "")}/reports/${encodeURIComponent(ticketId)}`;
}
function renderMail(kind, input) {
    const ref = `SF-${Math.trunc(Number(input.ref))}`;
    const status = STATUS_WORDS[input.status] ?? "updated";
    const subject = kind === "support_reply" ? `Support replied to your report ${ref}` : `Your report ${ref} is now ${status}`;
    const line = kind === "support_reply"
        ? `Support has replied to your report ${ref}.`
        : `The status of your report ${ref} changed. It is now ${status}.`;
    const text = `${line}\n\nOpen it here: ${input.url}\n\nYou can mute these notifications in Settings. This message does not contain the text of your report.`;
    const html = `<p>${escapeHtml(line)}</p>` +
        `<p><a href="${escapeHtml(input.url)}">Open the report</a></p>` +
        `<p style="color:#666;font-size:12px">You can mute these notifications in Settings. This message does not contain the text of your report.</p>`;
    return { subject, text, html };
}
