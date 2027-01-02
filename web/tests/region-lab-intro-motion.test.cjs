const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const introPath = path.join(root, "src/components/region-lab/region-lab-intro.tsx");
const tsxPath = path.join(root, "src/components/region-lab/region-lab.tsx");
const cssPath = path.join(root, "src/styles/region-lab.css");

test("Region Lab intro preserves Uiverse.io MIT attribution and terracotta hero 3D glass card", () => {
  const intro = fs.readFileSync(introPath, "utf8");
  const tsx = fs.readFileSync(tsxPath, "utf8");
  const css = fs.readFileSync(cssPath, "utf8");

  for (const [label, src] of [["region-lab-intro.tsx", intro], ["region-lab.css", css]]) {
    assert.match(src, /From Uiverse\.io by Smit-Prajapati|adapted from Uiverse\.io by Smit-Prajapati/i, label);
    assert.match(src, /smart-liger-5/, label);
    assert.match(src, /MIT License/i, label);
  }

  assert.match(intro, /rl-uv-parent rl-uv-hero/);
  assert.match(intro, /rl-uv-card/);
  assert.match(intro, /rl-uv-circle1/);
  assert.match(intro, /rl-uv-circle5/);
  assert.match(intro, /\{children\}/);

  // Hero text sits inside the 3D card, and workflow cards are clean full-width grid
  assert.match(tsx, /<RegionLabUiverseCard>[\s\S]*CAPACITY \/ GEOGRAPHY \/ RESILIENCE[\s\S]*Distance changes[\s\S]*<\/RegionLabUiverseCard>/);
  assert.match(tsx, /<Link className="rl-primary" href=\{base \+ "\/experiments"\}>\s*Open the lab\s*<\/Link>/);
  assert.doesNotMatch(tsx, /Open the lab\s*↗/);
  assert.doesNotMatch(tsx, /rl-spotlight-band/);

  // Region Lab terracotta palette + authentic smart-liger-5 3D physics (NO overflow:hidden flattening!)
  assert.match(css, /\.rl-uv-parent\.rl-uv-hero\s*\{[^}]*width:\s*100%;/s);
  const cardBlock = css.match(/\.rl-uv-card\s*\{[^}]*\}/)?.[0] ?? "";
  assert.match(cardBlock, /transform-style:\s*preserve-3d;/);
  assert.doesNotMatch(cardBlock, /overflow:\s*hidden/);
  assert.match(cardBlock, /#2a1d18/);
  assert.match(css, /backdrop-filter:\s*blur\(5px\);/);
  assert.match(css, /\.rl-uv-logo\s+\.rl-uv-circle5\s*\{[^}]*#d97757/s);
  assert.match(css, /\.rl-uv-parent:hover\s+\.rl-uv-card\s*\{[^}]*rotate3d\(1,\s*1,\s*0,\s*10deg\)/s);
  assert.match(css, /\.rl-uv-parent:hover\s+\.rl-uv-card\s*\{[^}]*0 0 68px -6px rgba\(217, 119, 87, 0\.54\)/s);
  assert.match(css, /\.rl a\.rl-primary:hover,\s*\.rl \.rl-uv-content \.rl-primary:hover\s*\{[^}]*color:\s*var\(--rl-on-accent\)\s*!important;/);
  assert.match(css, /translate3d\(0,\s*0,\s*50px\)/);
  assert.match(css, /translate3d\(0,\s*0,\s*120px\)/);
  assert.doesNotMatch(css, /rgb\(0,\s*255,\s*214\)/);
  assert.doesNotMatch(css, /\.rl-spotlight-band\s*\{/);
});

test("Region Lab intro implements interactive isometric hero, Region Lab 5-phase animation, and scroll effects", () => {
  const intro = fs.readFileSync(introPath, "utf8");
  const tsx = fs.readFileSync(tsxPath, "utf8");

  assert.match(tsx, /RegionLabScrollFx/);
  assert.match(tsx, /RegionLabHeroIsometric/);
  assert.match(tsx, /RegionLabLifecycleStage/);
  assert.match(tsx, /RegionLabUiverseCard/);

  // Interactive isometric blueprint modes & regions + .rl-node compatibility
  assert.match(intro, /Normal Flow/);
  assert.match(intro, /us-east Outage/);
  assert.match(intro, /V2 Circuit Breaker/);
  assert.match(intro, /PRIMARY DB/);
  assert.match(intro, /rl-node rl-iso-node-card/);
  assert.match(intro, /illustrative assumptions, not measured cloud hardware/i);

  // Second animation built entirely from real Region Lab information
  assert.match(intro, /Baseline Steady State/);
  assert.match(intro, /Regional Fault Injected/);
  assert.match(intro, /Traffic Switchover/);
  assert.match(intro, /Schema V2 Resilience Containment/);
  assert.match(intro, /Seeded Evidence & Comparison/);
  assert.match(intro, /Pause cycle/);
  assert.match(intro, /Play cycle/);
  assert.match(intro, /M3a/);
  assert.match(intro, /M3b/);
  assert.match(intro, /M3c/);
  assert.match(intro, /M3d/);
  assert.match(intro, /p95.*1,000/);
  assert.match(intro, /p99.*10,000/);

  // Scroll-down effects
  assert.match(intro, /IntersectionObserver/);
  assert.match(intro, /rl-scroll-progress/);
  assert.match(intro, /rl-reveal-visible/);
});

test("Region Lab CSS opts in .rl-fx animations while keeping prefers-reduced-motion disabled", () => {
  const css = fs.readFileSync(cssPath, "utf8");

  const killSwitchMatches = css.match(/\.rl \*:not\(\.rl-edge-flow\):not\(\.rl-fx\):not\(\.rl-fx \*\)/g) ?? [];
  assert.equal(killSwitchMatches.length, 3, "Expected element, ::before, and ::after kill-switch selectors to opt in .rl-fx");
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*\.rl \.rl-fx[\s\S]*animation-name:\s*none\s*!important;/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*\.rl \.rl-reveal\s*\{[\s\S]*opacity:\s*1\s*!important;/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*\.rl \.rl-uv-parent:hover \.rl-uv-card[\s\S]*\.rl \.rl-uv-parent:hover \.rl-uv-content \.rl-actions > \*[\s\S]*transform:\s*none\s*!important;/);
});
