const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const tsxPath = path.join(root, "src/components/region-lab/region-lab.tsx");
const cssPath = path.join(root, "src/styles/region-lab.css");

function extractExperimentsBranch(src) {
  const start = src.indexOf('view === "experiments" ?');
  const end = src.indexOf(': view === "experiment" ?', start);
  assert.ok(start >= 0 && end > start, "Could not locate view === 'experiments' branch");
  return src.slice(start, end);
}

test("Region Lab experiments dashboard preserves required Stage 9 and M2 selectors and controls", () => {
  const src = fs.readFileSync(tsxPath, "utf8");
  const branch = extractExperimentsBranch(src);

  assert.match(branch, /<h1>Your experiments<\/h1>/);
  assert.match(branch, /aria-label="Breadcrumb"/);
  assert.match(branch, /Profile catalog/);
  assert.match(branch, /\+ New experiment/);
  assert.match(branch, /aria-label="Region Lab workspace summary"/);
  assert.match(branch, /Signed in as \{user\.displayName\}/);
  assert.match(branch, /<label>\s*Name\s*<input/);
  assert.match(branch, /<label>\s*Description\s*<textarea/);
  assert.match(branch, /Create private experiment/);
  assert.match(branch, /aria-label="Search experiments"/);
  assert.match(branch, /aria-label="Sort experiments"/);
  assert.match(branch, /aria-label="Filter by schema version"/);
  assert.match(branch, /<RegionTopologyPreview/);
  assert.match(branch, /className="rl-dash-composer"/);
  assert.match(branch, /className="rl-dash-segmented"/);
  assert.match(branch, /className="rl-exp-specs"/);
  assert.doesNotMatch(branch, /rl-dash-layout/);
  assert.doesNotMatch(branch, /starter blueprint on the left/i);
});

test("Region Lab dashboard CSS matches StressForge layout rhythm with responsive breakpoints", () => {
  const css = fs.readFileSync(cssPath, "utf8");

  assert.match(css, /\.rl-body-dash\s*\{[^}]*max-width:\s*1240px;/s);
  assert.match(
    css,
    /\.rl-dash-readouts\s*\{[^}]*grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\);[^}]*gap:\s*1px;[^}]*background:\s*var\(--rl-line\);/s
  );
  assert.match(css, /\.rl-dash-composer\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*248px\s+minmax\(0,\s*1fr\);/s);
  assert.match(css, /\.rl-exp-grid\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/s);
  assert.match(css, /\.rl-exp-specs\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/s);
  assert.match(css, /\[data-theme="light"\]\s+\.rl\s+\.rl-exp-badge-v2\s*\{/);
  assert.match(css, /\[data-theme="light"\]\s+\.rl\s+\.rl-dash-seg-btn-active\s*\{/);
  assert.match(css, /@media\s*\(max-width:\s*1040px\)/);
  assert.match(css, /@media\s*\(max-width:\s*900px\)/);
  assert.match(css, /@media\s*\(max-width:\s*680px\)/);
  assert.doesNotMatch(css, /\.rl-dash-layout\s*\{/);
});
