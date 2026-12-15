"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.httpBoundary = httpBoundary;
function httpBoundary(allowedOrigins) {
    const trusted = new Set(allowedOrigins);
    return (req, res, next) => {
        res.setHeader("Cache-Control", "private, no-store");
        if (["GET", "HEAD", "OPTIONS"].includes(req.method))
            return next();
        const origin = req.headers.origin;
        const site = req.headers["sec-fetch-site"];
        let canonical = false;
        if (typeof origin === "string") {
            try {
                const url = new URL(origin);
                canonical = ["http:", "https:"].includes(url.protocol) && url.origin === origin;
            }
            catch { }
        }
        const accepted = origin !== undefined
            ? canonical && (trusted.has(origin) || site === "same-origin")
            : site === undefined || site === "none" || site === "same-origin";
        if (!accepted) {
            res.status(403).json({ error: {
                    code: "FORBIDDEN", message: "This request must start on a trusted StressForge origin",
                } });
            return;
        }
        next();
    };
}
