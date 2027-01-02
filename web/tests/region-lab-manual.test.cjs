const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PDFDocument } = require("pdf-lib");

const root = path.resolve(__dirname, "..");
const pdfPath = path.join(root, "public/guides/region-lab-user-manual.pdf");
const tsxPath = path.join(root, "src/components/region-lab/region-lab.tsx");
const cssPath = path.join(root, "src/styles/region-lab.css");

test("Region Lab user manual PDF exists, is readable, and has expected metadata and page count", async () => {
  assert.ok(fs.existsSync(pdfPath), "Missing web/public/guides/region-lab-user-manual.pdf");
  const bytes = fs.readFileSync(pdfPath);
  assert.ok(bytes.length > 50 * 1024, `PDF too small (${bytes.length} bytes)`);

  const doc = await PDFDocument.load(bytes);
  assert.ok(doc.getPageCount() >= 8, `Expected >= 8 pages, got ${doc.getPageCount()}`);
  assert.match(doc.getTitle() ?? "", /Region Lab/i);
  assert.match(doc.getAuthor() ?? "", /StressForge/i);
});

test("Region Lab UI attaches the PDF manual in nav, intro guide, and dashboard with safe external links", () => {
  const src = fs.readFileSync(tsxPath, "utf8");
  const href = 'href="/guides/region-lab-user-manual.pdf"';
  const count = src.split(href).length - 1;
  assert.ok(count >= 4, `Expected >= 4 manual PDF links across nav/hero/guide/dashboard, got ${count}`);

  assert.match(src, /className="rl-nav-link rl-nav-manual"[^>]*>\s*Manual \(PDF\)/s);
  assert.match(src, /className="rl-hero-manual"[^>]*>\s*User manual \(PDF\)/s);
  assert.match(src, /download="StressForge-Region-Lab-User-Manual\.pdf"/);
  assert.match(src, /className="rl-primary rl-manual-link"[^>]*>\s*Open User Manual \(PDF\)/s);
  assert.match(src, /className="rl-dash-action-link"[^>]*>\s*User manual \(PDF\)/s);

  const blankLinks = [...src.matchAll(/<a\b[^>]*href="\/guides\/region-lab-user-manual\.pdf"[^>]*>/g)];
  for (const [tag] of blankLinks) {
    if (tag.includes('target="_blank"')) {
      assert.match(tag, /rel="noopener noreferrer"/, `Missing rel="noopener noreferrer" on ${tag}`);
    }
  }

  const css = fs.readFileSync(cssPath, "utf8");
  assert.match(css, /\.rl-manual-actions\s*\{/);
  assert.match(css, /\.rl-manual-btn[\s\S]*?\{/);
  assert.match(css, /\.rl-dash-action-link\s*\{/);
});
