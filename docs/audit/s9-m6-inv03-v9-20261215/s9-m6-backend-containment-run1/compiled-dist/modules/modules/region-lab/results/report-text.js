"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.wrapReportText = wrapReportText;
function wrapReportText(font, text, size, width = 511) {
    const clean = text.replace(/[^\x20-\x7e]/gu, "?");
    if (!clean.length)
        return [""];
    const lines = [];
    for (let start = 0; start < clean.length;) {
        let end = Math.min(clean.length, start + 90);
        while (end > start + 1 &&
            font.widthOfTextAtSize(clean.slice(start, end), size) > width)
            end--;
        const space = clean.lastIndexOf(" ", end - 1);
        if (end < clean.length && space > start + 20)
            end = space + 1;
        lines.push(clean.slice(start, end));
        start = end;
    }
    return lines;
}
