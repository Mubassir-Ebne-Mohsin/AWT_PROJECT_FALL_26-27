const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const cssPath = process.env.SF_REGION_LAB_CSS_PATH
  ? path.resolve(process.env.SF_REGION_LAB_CSS_PATH)
  : path.join(__dirname, "../src/styles/region-lab.css");

function extractBlock(source, header) {
  const start = source.indexOf(header);
  assert.ok(start >= 0, `Missing CSS block: ${header}`);
  const open = source.indexOf("{", start);
  assert.ok(open >= 0, `Missing opening brace for: ${header}`);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}") {
      depth--;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  throw new Error(`Unclosed CSS block: ${header}`);
}

test("MAN-01-DEFECT-1: right inspector dock scrolls directly without <details> flex clipping", () => {
  const css = fs.readFileSync(cssPath, "utf8");

  const dock = extractBlock(css, ".rl-inspector-dock {");
  assert.match(dock, /min-height:\s*0\s*;/);
  assert.match(dock, /overflow-y:\s*auto\s*;/);
  assert.doesNotMatch(dock, /overflow:\s*hidden\s*;/);

  const fold = extractBlock(css, ".rl-inspector-dock .rl-inspector-fold {");
  assert.match(fold, /display:\s*block\s*;/);
  assert.doesNotMatch(fold, /display:\s*flex\s*;/);

  const summary = extractBlock(css, ".rl-inspector-dock .rl-inspector-fold > summary {");
  assert.match(summary, /position:\s*sticky\s*;/);
  assert.match(summary, /top:\s*0\s*;/);

  const desktop = extractBlock(css, "@media (min-width: 1100px) {");
  const canvasMain = extractBlock(desktop, '.rl-canvas-main[data-has-inspector="true"] {');
  assert.match(canvasMain, /grid-template-rows:\s*minmax\(0,\s*1fr\)\s*;/);
  assert.match(canvasMain, /overflow:\s*hidden\s*;/);

  const desktopDock = extractBlock(desktop, '.rl-canvas-main[data-has-inspector="true"] .rl-inspector-dock {');
  assert.match(desktopDock, /height:\s*100%\s*;/);
  assert.match(desktopDock, /overflow-y:\s*auto\s*;/);

  const mobile = extractBlock(css, "@media (max-width: 1099px) {");
  const mobileProps = extractBlock(mobile, ".rl-inspector-dock .rl-properties-scroll {");
  assert.match(mobileProps, /max-height:\s*60vh\s*;/);
  assert.match(mobileProps, /overflow-y:\s*auto\s*;/);
});
