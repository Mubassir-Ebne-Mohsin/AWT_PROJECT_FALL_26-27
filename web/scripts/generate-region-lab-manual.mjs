import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, "..");
const assetsDir = path.join(__dirname, "manual-assets");
const outputDir = path.join(webRoot, "public", "guides");
const outputPdf = path.join(outputDir, "region-lab-user-manual.pdf");

function imgDataUri(fileName) {
  const fullPath = path.join(assetsDir, fileName);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Missing manual asset: ${fullPath}`);
  }
  const b64 = fs.readFileSync(fullPath).toString("base64");
  return `data:image/png;base64,${b64}`;
}

function buildHtml(assets) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>StressForge Region Lab — User Guide &amp; Operator Manual</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 15mm 12.5mm 14mm 12.5mm;
    }
    @page cover {
      size: A4 portrait;
      margin: 0;
    }

    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #1f1d1a;
      font-family: "Inter", "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif;
      font-size: 8.3pt;
      line-height: 1.38;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    /* ── Cover Page ── */
    .cover {
      page: cover;
      width: 210mm;
      height: 297mm;
      background: #191919;
      background-image:
        linear-gradient(rgba(255,255,255,0.035) 1px, transparent 1px),
        linear-gradient(90deg, rgba(255,255,255,0.035) 1px, transparent 1px);
      background-size: 12mm 12mm;
      color: #efefef;
      padding: 18mm 18mm 16mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      position: relative;
      overflow: hidden;
      page-break-after: always;
    }
    .cover-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid #35332f;
      padding-bottom: 6mm;
    }
    .cover-brand {
      display: flex;
      align-items: center;
      gap: 8px;
      font-weight: 700;
      font-size: 11pt;
      letter-spacing: 0.08em;
      color: #efefef;
    }
    .cover-diamond {
      color: #d97757;
      font-size: 16pt;
      line-height: 1;
    }
    .cover-brand small {
      color: #b5b0a8;
      font-weight: 500;
      font-size: 8.5pt;
      letter-spacing: 0.02em;
      margin-left: 4px;
    }
    .cover-doc-type {
      font-family: "JetBrains Mono", "Cascadia Mono", Consolas, monospace;
      font-size: 7.8pt;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: #d97757;
      border: 1px solid #593b30;
      background: rgba(217, 119, 87, 0.12);
      padding: 3px 9px;
      border-radius: 4px;
    }
    .cover-hero {
      margin-top: 10mm;
    }
    .cover-eyebrow {
      font-family: "JetBrains Mono", "Cascadia Mono", Consolas, monospace;
      font-size: 8.2pt;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #d97757;
      margin: 0 0 4mm;
    }
    .cover-title {
      font-size: 31pt;
      font-weight: 700;
      line-height: 1.08;
      letter-spacing: -0.03em;
      color: #f6f4f0;
      margin: 0 0 5mm;
    }
    .cover-subtitle {
      font-size: 12pt;
      line-height: 1.5;
      color: #c2bdb5;
      max-width: 158mm;
      margin: 0 0 8mm;
    }
    .cover-artwork-frame {
      border: 1px solid #3c3a35;
      border-radius: 8px;
      overflow: hidden;
      background: #141414;
      margin: 4mm 0 8mm;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
    }
    .cover-artwork-frame img {
      display: block;
      width: 100%;
      height: auto;
      max-height: 108mm;
      object-fit: cover;
    }
    .cover-meta-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 1px;
      background: #35332f;
      border: 1px solid #35332f;
      border-radius: 6px;
      overflow: hidden;
    }
    .cover-meta-cell {
      background: #201f1d;
      padding: 4mm 4.5mm;
    }
    .cover-meta-cell span {
      display: block;
      font-family: "JetBrains Mono", "Cascadia Mono", Consolas, monospace;
      font-size: 6.8pt;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: #9e988f;
      margin-bottom: 1.5mm;
    }
    .cover-meta-cell strong {
      display: block;
      font-size: 7.4pt;
      color: #f0ede8;
      font-weight: 600;
      white-space: nowrap;
    }
    .cover-footer {
      border-top: 1px solid #35332f;
      padding-top: 5mm;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 10mm;
    }
    .cover-note {
      font-size: 8pt;
      line-height: 1.45;
      color: #a9a39b;
      max-width: 132mm;
      margin: 0;
    }
    .cover-note strong {
      color: #e6d5c9;
    }
    .cover-edition {
      font-family: "JetBrains Mono", "Cascadia Mono", Consolas, monospace;
      font-size: 7.5pt;
      color: #b5b0a8;
      text-align: right;
      white-space: nowrap;
    }

    /* ── Interior Typography ── */
    .page-break {
      page-break-before: always;
    }
    .chapter-tag {
      font-family: "JetBrains Mono", "Cascadia Mono", Consolas, monospace;
      font-size: 7pt;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: #a34f35;
      margin: 0 0 1mm;
    }
    h1.chapter-title {
      font-size: 16.5pt;
      font-weight: 700;
      letter-spacing: -0.02em;
      line-height: 1.14;
      color: #191816;
      margin: 0 0 2.2mm;
      padding-bottom: 1.8mm;
      border-bottom: 2px solid #a34f35;
    }
    h2 {
      font-size: 10.4pt;
      font-weight: 700;
      color: #1f1d1a;
      margin: 3mm 0 1.2mm;
      letter-spacing: -0.01em;
    }
    h3 {
      font-size: 8.8pt;
      font-weight: 700;
      color: #292723;
      margin: 2mm 0 0.8mm;
    }
    p {
      margin: 0 0 1.8mm;
      color: #2b2925;
    }
    ul, ol {
      margin: 0.8mm 0 2mm;
      padding-left: 5mm;
    }
    li {
      margin-bottom: 0.7mm;
    }
    code {
      font-family: "JetBrains Mono", "Cascadia Mono", Consolas, monospace;
      font-size: 7.4pt;
      background: #f1ede6;
      border: 1px solid #dfd8cd;
      border-radius: 3px;
      padding: 0.2px 3px;
      color: #362e26;
    }

    /* ── Callouts & Cards ── */
    .callout {
      border: 1px solid #d4d0c8;
      border-left: 3.5px solid #a34f35;
      background: #f8f5f0;
      border-radius: 5px;
      padding: 2.3mm 3.4mm;
      margin: 2mm 0;
      break-inside: avoid;
      font-size: 8pt;
    }
    .callout.warn {
      border-left-color: #8f6424;
      background: #fbf7ef;
    }
    .callout.safe {
      border-left-color: #465d3e;
      background: #f2f6f0;
    }
    .callout-title {
      font-size: 8pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #a34f35;
      margin-bottom: 1mm;
      font-family: "JetBrains Mono", "Cascadia Mono", Consolas, monospace;
    }
    .callout.warn .callout-title { color: #765c31; }
    .callout.safe .callout-title { color: #465d3e; }
    .callout p:last-child { margin-bottom: 0; }

    .two-col {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 3mm;
      margin: 1.8mm 0;
      break-inside: avoid;
    }
    .three-col {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 2.5mm;
      margin: 1.8mm 0;
      break-inside: avoid;
    }
    .info-card {
      border: 1px solid #d4d0c8;
      border-radius: 6px;
      padding: 2.2mm 3mm;
      background: #fcfaf7;
      break-inside: avoid;
    }
    .info-card h3 {
      margin-top: 0;
      margin-bottom: 0.8mm;
      color: #1f1d1a;
      font-size: 8.5pt;
    }
    .info-card p {
      font-size: 7.7pt;
      line-height: 1.35;
      margin-bottom: 0;
      color: #47433d;
    }

    /* ── Tables ── */
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 1.6mm 0 2.2mm;
      font-size: 7.55pt;
      line-height: 1.32;
      break-inside: avoid;
    }
    th {
      background: #23211e;
      color: #f4f1ec;
      text-align: left;
      font-weight: 600;
      padding: 1.5mm 2.1mm;
      border: 1px solid #23211e;
      font-size: 7.2pt;
      letter-spacing: 0.03em;
    }
    td {
      padding: 1.25mm 2.1mm;
      border: 1px solid #d8d3c9;
      vertical-align: top;
      color: #282622;
    }
    tbody tr:nth-child(even) td {
      background: #f9f7f3;
    }
    .pill {
      display: inline-block;
      font-family: "JetBrains Mono", "Cascadia Mono", Consolas, monospace;
      font-size: 7pt;
      font-weight: 600;
      padding: 0.6px 4.5px;
      border-radius: 3px;
      border: 1px solid #cfc9be;
      background: #f0ece4;
      color: #3d3932;
      white-space: nowrap;
    }
    .pill.yes { background: #e9eee5; border-color: #b4c6ad; color: #364b2f; }
    .pill.no { background: #f4e6e0; border-color: #d9b5ac; color: #7a3e33; }
    .pill.v2 { background: #f7e9e3; border-color: #dca38f; color: #873f28; }

    /* ── Figures & Screenshots ── */
    figure {
      margin: 2mm 0 2.4mm;
      border: 1px solid #d4d0c8;
      border-radius: 6px;
      overflow: hidden;
      background: #faf8f4;
      break-inside: avoid;
    }
    figure img {
      display: block;
      width: 100%;
      height: auto;
      max-height: 76mm;
      object-fit: cover;
      object-position: top;
      background: #191919;
    }
    .fig-shot-compact img {
      max-height: 60mm;
      object-fit: cover;
      object-position: top;
    }
    .fig-shot-tall {
      display: grid;
      grid-template-columns: 44mm 1fr;
      gap: 0;
      align-items: stretch;
    }
    .fig-shot-tall img {
      width: 44mm;
      height: auto;
      max-height: 72mm;
      object-fit: contain;
      background: #191919;
      border-right: 1px solid #d4d0c8;
    }
    .fig-shot-tall-body {
      padding: 2.8mm 4mm;
      background: #fcfaf7;
    }
    .fig-svg-wrap {
      padding: 2.4mm 3mm;
      background: #fcfaf7;
    }
    .fig-svg-wrap svg {
      display: block;
      width: 100%;
      height: auto;
    }
    figcaption {
      font-size: 7.2pt;
      line-height: 1.32;
      color: #544f48;
      padding: 1.5mm 2.8mm;
      border-top: 1px solid #dfd9cf;
      background: #f3efe8;
    }
    figcaption strong {
      color: #1f1d1a;
    }

    /* ── Table of Contents ── */
    .toc-list {
      border: 1px solid #d4d0c8;
      border-radius: 6px;
      overflow: hidden;
      margin: 1.6mm 0 2.6mm;
    }
    .toc-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      padding: 1.45mm 3mm;
      border-bottom: 1px solid #e6e1d8;
      font-size: 8.1pt;
    }
    .toc-row:last-child { border-bottom: 0; }
    .toc-row:nth-child(even) { background: #faf8f4; }
    .toc-row .toc-num {
      font-family: "JetBrains Mono", "Cascadia Mono", Consolas, monospace;
      font-size: 7.6pt;
      color: #a34f35;
      font-weight: 700;
      margin-right: 2.5mm;
      display: inline-block;
      min-width: 14mm;
    }
    .toc-row .toc-pg {
      font-family: "JetBrains Mono", "Cascadia Mono", Consolas, monospace;
      font-size: 7.8pt;
      color: #5f5a52;
      font-weight: 600;
    }

    /* ── Step Lists ── */
    .step-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 2.6mm;
      margin: 2.5mm 0;
      break-inside: avoid;
    }
    .step-box {
      border: 1px solid #d8d3c9;
      border-radius: 6px;
      padding: 2.5mm 3.2mm;
      background: #fcfaf7;
    }
    .step-badge {
      display: inline-block;
      font-family: "JetBrains Mono", "Cascadia Mono", Consolas, monospace;
      font-size: 7pt;
      font-weight: 700;
      color: #fff;
      background: #a34f35;
      border-radius: 3px;
      padding: 0.5px 4.5px;
      margin-bottom: 1mm;
    }
    .step-box strong {
      display: block;
      font-size: 8.8pt;
      margin-bottom: 0.6mm;
      color: #1f1d1a;
    }
    .step-box p {
      font-size: 8.1pt;
      line-height: 1.38;
      margin: 0;
      color: #46423c;
    }

    /* ── Shortcuts / Checklist ── */
    .kbd {
      display: inline-block;
      font-family: "JetBrains Mono", "Cascadia Mono", Consolas, monospace;
      font-size: 7.6pt;
      font-weight: 600;
      background: #f0ece4;
      border: 1px solid #b5aea3;
      border-bottom-width: 2px;
      border-radius: 3px;
      padding: 0.5px 4.5px;
      color: #1f1d1a;
    }
    .checklist {
      list-style: none;
      padding-left: 0;
      margin: 2mm 0;
    }
    .checklist li {
      padding: 1.8mm 2.8mm;
      border: 1px solid #ddd7cc;
      border-radius: 4px;
      margin-bottom: 1.5mm;
      background: #fcfaf7;
      display: flex;
      gap: 2.5mm;
      align-items: flex-start;
      font-size: 8.5pt;
    }
    .chk-box {
      display: inline-block;
      width: 3.4mm;
      height: 3.4mm;
      border: 1.2px solid #a34f35;
      border-radius: 2px;
      flex: 0 0 auto;
      margin-top: 0.6mm;
    }

    .compact-list li {
      margin-bottom: 0.8mm;
      font-size: 8.4pt;
    }
  </style>
</head>
<body>

  <!-- ═══════════════════ PAGE 1: COVER ═══════════════════ -->
  <section class="cover">
    <div class="cover-top">
      <div class="cover-brand">
        <span class="cover-diamond">◈</span>
        REGION LAB <small>by STRESSFORGE</small>
      </div>
      <div class="cover-doc-type">User Guide &amp; Operator Manual</div>
    </div>

    <div class="cover-hero">
      <p class="cover-eyebrow">Capacity / Geography / Resilience</p>
      <h1 class="cover-title">StressForge<br/>Region Lab Manual</h1>
      <p class="cover-subtitle">
        A complete, step-by-step guide to designing multi-region architectures, configuring
        controlled outages and Schema V2 resilience policies, running seeded discrete-event
        simulations, and reading honest performance evidence.
      </p>

      <div class="cover-artwork-frame">
        <img src="${assets.cover}" alt="Blueprint illustration of three interconnected cloud regions" />
      </div>

      <div class="cover-meta-grid">
        <div class="cover-meta-cell">
          <span>Schemas Covered</span>
          <strong>V1 &amp; V2 (M3a–M3d)</strong>
        </div>
        <div class="cover-meta-cell">
          <span>Regions Supported</span>
          <strong>us-east · eu-west · ap-south</strong>
        </div>
        <div class="cover-meta-cell">
          <span>Max Topology</span>
          <strong>36 nodes · 120 edges</strong>
        </div>
        <div class="cover-meta-cell">
          <span>Simulation Mode</span>
          <strong>Seeded · Deterministic</strong>
        </div>
      </div>
    </div>

    <div class="cover-footer">
      <p class="cover-note">
        <strong>Honest Modeling Boundary:</strong> Reference and custom component profiles represent
        explicit user/operator assumptions — not measured cloud hardware benchmarks. Results are
        reproducible for their declared inputs and seeds. AI assistance is disabled by default.
      </p>
      <div class="cover-edition">
        Edition: Dec 2026<br/>
        Routes: /region-lab/*
      </div>
    </div>
  </section>

  <!-- ═══════════════════ PAGE 2: TOC & ORIENTATION ═══════════════════ -->
  <section>
    <p class="chapter-tag">Orientation</p>
    <h1 class="chapter-title">Welcome to Region Lab</h1>
    <p>
      <strong>Region Lab</strong> is StressForge’s multi-region architecture simulator. It lets you model how
      requests travel across geographic regions, where capacity queues build up, and what happens to
      latency and errors while a regional failure is being detected and traffic is shifting to peer regions.
    </p>

    <div class="two-col">
      <div class="info-card">
        <h3>What this manual helps you do</h3>
        <p>Create private experiments, draw valid multi-region graphs, upgrade safely from Schema V1 to V2 resilience policies, run paired Baseline vs Outage simulations, inspect recorded evidence, and export PDF/JSON reports.</p>
      </div>
      <div class="info-card">
        <h3>Who this guide is written for</h3>
        <p>Software engineers, students, reviewers, and architects exploring failover trade-offs. Every screen, limit, and error message matches the live Region Lab interface verbatim.</p>
      </div>
    </div>

    <h2>Contents</h2>
    <div class="toc-list">
      <div class="toc-row"><div><span class="toc-num">INTRO</span>What Region Lab Is &amp; End-to-End Workflow</div><span class="toc-pg">Page 2</span></div>
      <div class="toc-row"><div><span class="toc-num">CH 1</span>Getting Started &amp; Managing Experiments (<code>/region-lab/experiments</code>)</div><span class="toc-pg">Page 3</span></div>
      <div class="toc-row"><div><span class="toc-num">CH 2</span>Designing Topologies in the Studio (<code>Edit</code> Tab &amp; Component Reference)</div><span class="toc-pg">Pages 4–5</span></div>
      <div class="toc-row"><div><span class="toc-num">CH 3</span>Workload, Targets &amp; Controlled Outages (<code>Workload &amp; Outage</code> Tab)</div><span class="toc-pg">Page 6</span></div>
      <div class="toc-row"><div><span class="toc-num">CH 4</span>Upgrading to Schema V2 &amp; Resilience Policies (<code>Policies (V2)</code> Tab)</div><span class="toc-pg">Page 7</span></div>
      <div class="toc-row"><div><span class="toc-num">CH 5</span>Revisions, Scenario JSON &amp; Running Simulations (<code>Runs</code> Tab)</div><span class="toc-pg">Page 8</span></div>
      <div class="toc-row"><div><span class="toc-num">CH 6</span>Reading Evidence, Comparing Runs &amp; Exporting Reports</div><span class="toc-pg">Page 9</span></div>
      <div class="toc-row"><div><span class="toc-num">CH 7</span>Model Boundaries, Honest Assumptions &amp; Troubleshooting</div><span class="toc-pg">Page 10</span></div>
      <div class="toc-row"><div><span class="toc-num">REF</span>Quick Reference Card: Shortcuts, Hard Limits &amp; Pre-Run Checklist</div><span class="toc-pg">Page 11</span></div>
    </div>

    <figure>
      <div class="fig-svg-wrap">
        <svg viewBox="0 0 760 116" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Six-stage Region Lab workflow diagram">
          <defs>
            <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#a34f35" />
            </marker>
          </defs>
          <!-- Step boxes -->
          <g font-family="Segoe UI, Arial, sans-serif">
            <rect x="6" y="18" width="108" height="72" rx="6" fill="#23211e" stroke="#45433f" />
            <text x="16" y="36" fill="#d97757" font-size="8.5" font-weight="700" font-family="Consolas, monospace">STAGE 1</text>
            <text x="16" y="54" fill="#efefef" font-size="11" font-weight="700">Create</text>
            <text x="16" y="70" fill="#b5b0a8" font-size="8.5">Starter 2-region</text>
            <text x="16" y="81" fill="#b5b0a8" font-size="8.5">private experiment</text>

            <rect x="134" y="18" width="108" height="72" rx="6" fill="#fcfaf7" stroke="#b5aea3" />
            <text x="144" y="36" fill="#a34f35" font-size="8.5" font-weight="700" font-family="Consolas, monospace">STAGE 2</text>
            <text x="144" y="54" fill="#1f1d1a" font-size="11" font-weight="700">Design Graph</text>
            <text x="144" y="70" fill="#5e5952" font-size="8.5">Nodes, edges &amp;</text>
            <text x="144" y="81" fill="#5e5952" font-size="8.5">custom profiles</text>

            <rect x="262" y="18" width="108" height="72" rx="6" fill="#fcfaf7" stroke="#b5aea3" />
            <text x="272" y="36" fill="#a34f35" font-size="8.5" font-weight="700" font-family="Consolas, monospace">STAGE 3</text>
            <text x="272" y="54" fill="#1f1d1a" font-size="11" font-weight="700">Configure</text>
            <text x="272" y="70" fill="#5e5952" font-size="8.5">Load, targets,</text>
            <text x="272" y="81" fill="#5e5952" font-size="8.5">outage &amp; V2 rules</text>

            <rect x="390" y="18" width="108" height="72" rx="6" fill="#fcfaf7" stroke="#b5aea3" />
            <text x="400" y="36" fill="#a34f35" font-size="8.5" font-weight="700" font-family="Consolas, monospace">STAGE 4</text>
            <text x="400" y="54" fill="#1f1d1a" font-size="11" font-weight="700">Save Revision</text>
            <text x="400" y="70" fill="#5e5952" font-size="8.5">Immutable snapshot</text>
            <text x="400" y="81" fill="#5e5952" font-size="8.5">validated client+API</text>

            <rect x="518" y="18" width="108" height="72" rx="6" fill="#fcfaf7" stroke="#b5aea3" />
            <text x="528" y="36" fill="#a34f35" font-size="8.5" font-weight="700" font-family="Consolas, monospace">STAGE 5</text>
            <text x="528" y="54" fill="#1f1d1a" font-size="11" font-weight="700">Run Paired</text>
            <text x="528" y="70" fill="#5e5952" font-size="8.5">Seeded Baseline</text>
            <text x="528" y="81" fill="#5e5952" font-size="8.5">&amp; Outage sides</text>

            <rect x="646" y="18" width="108" height="72" rx="6" fill="#23211e" stroke="#a34f35" stroke-width="1.5" />
            <text x="656" y="36" fill="#d97757" font-size="8.5" font-weight="700" font-family="Consolas, monospace">STAGE 6</text>
            <text x="656" y="54" fill="#efefef" font-size="11" font-weight="700">Inspect &amp; Export</text>
            <text x="656" y="70" fill="#b5b0a8" font-size="8.5">Compare results,</text>
            <text x="656" y="81" fill="#b5b0a8" font-size="8.5">download PDF/JSON</text>

            <!-- Connectors -->
            <line x1="114" y1="54" x2="131" y2="54" stroke="#a34f35" stroke-width="2" marker-end="url(#arr)" />
            <line x1="242" y1="54" x2="259" y2="54" stroke="#a34f35" stroke-width="2" marker-end="url(#arr)" />
            <line x1="370" y1="54" x2="387" y2="54" stroke="#a34f35" stroke-width="2" marker-end="url(#arr)" />
            <line x1="498" y1="54" x2="515" y2="54" stroke="#a34f35" stroke-width="2" marker-end="url(#arr)" />
            <line x1="626" y1="54" x2="643" y2="54" stroke="#a34f35" stroke-width="2" marker-end="url(#arr)" />
            <text x="380" y="108" text-anchor="middle" fill="#6b655c" font-size="8" font-family="Consolas, monospace">EVERY SIMULATION EXECUTES A SAVED REVISION — UNSAVED DRAFTS NEVER RUN SILENTLY</text>
          </g>
        </svg>
      </div>
      <figcaption><strong>Figure 1 — End-to-End Region Lab Workflow.</strong> Every experiment moves from a validated immutable revision to deterministic, seeded simulation evidence.</figcaption>
    </figure>

    <figure class="fig-shot-compact">
      <img src="${assets.shotIntro}" alt="Region Lab landing page screenshot" />
      <figcaption><strong>Figure 1b — Region Lab Landing Page (<code>/region-lab</code>).</strong> From the top bar you can switch back to StressForge, open your Experiments dashboard, jump to the model Guide, open or download this Manual (PDF), or toggle Dark/Light/System theme.</figcaption>
    </figure>
  </section>

  <!-- ═══════════════════ PAGE 3: CH 1 EXPERIMENTS ═══════════════════ -->
  <section class="page-break">
    <p class="chapter-tag">Chapter 1</p>
    <h1 class="chapter-title">Getting Started &amp; Managing Experiments</h1>
    <p>
      Open <strong><code>/region-lab/experiments</code></strong> (or click <strong>Open the lab</strong> from the
      landing page). If you are not signed in yet, Region Lab redirects you to <strong><code>/login</code></strong>
      and brings you straight back to your private workspace once authenticated.
    </p>

    <h2>1.1 Reading the Workspace Telemetry Strip</h2>
    <p>
      Directly beneath the page header, a unified four-column summary strip aggregates real metrics from
      your account and loaded topology previews — never synthetic placeholder numbers:
    </p>
    <table>
      <thead>
        <tr><th style="width:24%;">Metric Cell</th><th style="width:18%;">Badge</th><th>What It Tells You</th></tr>
      </thead>
      <tbody>
        <tr><td><strong>Experiments</strong></td><td><span class="pill">TOTAL</span></td><td>Number of private regional experiments owned by your signed-in account.</td></tr>
        <tr><td><strong>Saved Revisions</strong></td><td><span class="pill">IMMUTABLE</span></td><td>Cumulative count of saved, immutable configuration snapshots across your listed experiments.</td></tr>
        <tr><td><strong>Topology Scale</strong></td><td><span class="pill">NODES / EDGES</span></td><td>Total declared components and directed edges across all loaded preview topologies.</td></tr>
        <tr><td><strong>V2 Policy Scenarios</strong></td><td><span class="pill v2">SCHEMA V2</span></td><td>Count and live share bar showing how many experiments use Schema V2 resilience policies (connection pools, circuit breakers, retry budgets, busy-slot autoscaling).</td></tr>
      </tbody>
    </table>

    <h2>1.2 Creating Your First Private Experiment</h2>
    <p>
      Every new experiment begins from the <strong>Starter two-region blueprint</strong> shown in the full-width
      <strong>Create an experiment</strong> band right below the telemetry strip. It includes two active regions
      (<code>us-east</code> and <code>eu-west</code>), client origins, application tiers, and one shared primary database.
    </p>
    <div class="step-grid">
      <div class="step-box">
        <span class="step-badge">STEP 1</span>
        <strong>Enter a clear Name</strong>
        <p>Up to 100 characters. Pick a descriptive name such as <em>Checkout Failover V2</em> so comparisons remain unambiguous later.</p>
      </div>
      <div class="step-box">
        <span class="step-badge">STEP 2</span>
        <strong>Add optional Description</strong>
        <p>Up to 2,000 characters. Record goals, outage hypotheses, traffic targets, or why you forked an architecture.</p>
      </div>
      <div class="step-box">
        <span class="step-badge">STEP 3</span>
        <strong>Click Create private experiment</strong>
        <p>Your experiment is saved privately to your account at <strong>Revision 1</strong> and immediately opens inside the Studio.</p>
      </div>
      <div class="step-box">
        <span class="step-badge">STEP 4</span>
        <strong>Review Operator Assumptions</strong>
        <p>Click <strong>Profile catalog</strong> in the header to inspect the uncalibrated reference profiles available to every scenario.</p>
      </div>
    </div>

    <h2>1.3 Finding &amp; Filtering Recent Experiments</h2>
    <p>
      Above the three-column card grid, the <strong>Recent experiments</strong> toolbar lets you organize large workspaces quickly:
    </p>
    <ul>
      <li><strong>Search experiments:</strong> Filters cards immediately by matching text inside the experiment name or description.</li>
      <li><strong>Sort experiments:</strong> Reorder cards by <em>Recently updated</em>, <em>Name (A–Z)</em>, or <em>Highest revision</em>.</li>
      <li><strong>Schema filter (<code>All | V2 | V1</code>):</strong> Isolate Schema V2 policy scenarios from legacy Schema V1 drafts with one click.</li>
      <li><strong>Reading a Card:</strong> Each card displays a miniature topology preview, uppercase region list, rectangular <code>V2 POLICIES</code> or <code>V1</code> badge, a three-cell hairline telemetry strip (<code>TOPOLOGY</code> node/edge counts, <code>BASELINE</code> RPS, and <code>REVISION</code>), calibration status (<code>uncalibrated</code>), last-updated date, and <strong>Open studio</strong>.</li>
    </ul>

    <div class="callout safe">
      <div class="callout-title">Privacy &amp; Ownership</div>
      <p>Experiments created in Region Lab are strictly private to your account. Switching user accounts clears cached local drafts and prevents cross-account edits or runs.</p>
    </div>

    <div class="callout">
      <div class="callout-title">Quick Tip — Profile Catalog</div>
      <p>Reference profiles cannot be overwritten in place. Whenever you customize latency, capacity, or concurrency inside the Studio, Region Lab automatically forks a custom profile preserving provenance so baseline assumptions stay traceable.</p>
    </div>
  </section>

  <!-- ═══════════════════ PAGE 4: CH 2 STUDIO TOUR ═══════════════════ -->
  <section class="page-break">
    <p class="chapter-tag">Chapter 2 · Part A</p>
    <h1 class="chapter-title">Designing Multi-Region Topologies (Studio Tour)</h1>
    <p>
      Opening an experiment takes you into the <strong>Region Lab Studio</strong> (<code>/region-lab/experiments/[id]</code>).
      The top header displays the experiment title, current revision number, schema version, save status
      (<code>saved</code> vs <code>unsaved changes</code>), <strong>Discard local changes</strong> (when dirty),
      <strong>Save revision</strong>, and <strong>Run saved revision</strong>.
    </p>

    <figure>
      <img src="${assets.shotStudioClean}" style="max-height: 60mm; object-fit: cover; object-position: top;" alt="Clean Region Lab Studio screenshot showing toolbar, palette, canvas, and inspector" />
      <figcaption><strong>Figure 2a — Region Lab Studio (<code>Edit</code> Tab, Saved V2 Revision).</strong> Notice the 5-tab workflow bar (<code>Edit</code>, <code>Workload &amp; Outage</code>, <code>Policies (V2)</code>, <code>Runs</code>, <code>Scenario JSON</code>), the 3-pane workspace (Component Palette left, Multi-Region Canvas center, Inspector right), and the live status bar at the bottom showing <code>TOTAL BASELINE TRAFFIC</code> and keyboard hints.</figcaption>
    </figure>

    <h2>2.1 The Five Regions of the Edit Screen</h2>
    <table>
      <thead>
        <tr><th style="width:24%;">Area</th><th>What You Control There</th></tr>
      </thead>
      <tbody>
        <tr><td><strong>1. Canvas Toolbar</strong></td><td>Switch between <strong>Select</strong> and <strong>Connect request</strong> modes; run <strong>Undo / Redo</strong>, <strong>Duplicate</strong>, or <strong>Delete</strong>; toggle <strong>Routing arrows</strong>, <strong>Replica links</strong>, and animated <strong>Load flow (L)</strong>; zoom (<code>-</code> / <code>%</code> / <code>+</code>), <strong>Fit (F)</strong>, <strong>Focus selected</strong>, hide/show the component palette, and adjust <strong>Palette width</strong>.</td></tr>
        <tr><td><strong>2. Component Palette (Left)</strong></td><td>Pick a <strong>Target region</strong> (<code>us-east</code>, <code>eu-west</code>, or <code>ap-south</code>) and click or drag components onto a region lane. Inactive regions activate automatically when you drop a component into them.</td></tr>
        <tr><td><strong>3. Multi-Region Canvas (Center)</strong></td><td>Interactive grid showing region lanes, component cards, node replica counts, profile badges, and directed edges. When <strong>Load flow (L)</strong> is enabled, edges display illustrative baseline request rates (e.g., <code>50/s</code> or <code>850/s</code>) — computed from configured traffic, not measured telemetry.</td></tr>
        <tr><td><strong>4. Inspector Dock (Right)</strong></td><td>Scrollable properties panel for the currently selected node or edge. Edit display labels (visual only — does not alter simulation math), change region placement, tweak replica counts, fork/edit component profiles, or inspect validation errors.</td></tr>
        <tr><td><strong>5. Status &amp; Legend Bar (Bottom)</strong></td><td>Adjust <strong>TOTAL BASELINE TRAFFIC</strong> quickly with the slider, toggle <code>LOAD FLOW ON</code>, inspect line-style meanings, and read keyboard shortcuts.</td></tr>
      </tbody>
    </table>

    <h2>2.2 Essential Editing Actions</h2>
    <ul>
      <li><strong>Adding a component:</strong> Select the target region in the palette dropdown, then click or drag any unlocked component type onto the canvas. Hard limit: <strong>36 nodes</strong> and <strong>120 edges</strong> across up to <strong>3 regions</strong>.</li>
      <li><strong>Connecting components:</strong> Click <strong>Connect request</strong> (toolbar), click the source node, then click the destination node. Region Lab validates connection rules live (e.g., leaf nodes such as <code>db</code> or <code>external</code> cannot initiate outbound request edges, and cycles are blocked).</li>
      <li><strong>Moving between regions:</strong> Use the Inspector’s <strong>Region</strong> selector or drag a node into another lane. If an outage plan targets a node that becomes ineligible, Region Lab flags the conflict immediately.</li>
      <li><strong>Deleting safely:</strong> Select a node or edge and click <strong>Delete</strong> (or press <span class="kbd">Del</span>). Deleting a node cascades to attached edges atomically so a single <span class="kbd">Ctrl+Z</span> restores both the node and its connections.</li>
      <li><strong>Visual labels vs simulation identity:</strong> Renaming a node’s <em>Label</em> changes only display text and does <strong>not</strong> alter the scenario’s numerical fingerprint or invalidate comparisons. Changing capacity, latency, replicas, routing, or topology <em>does</em> update the numerical fingerprint.</li>
    </ul>

    <div class="callout warn">
      <div class="callout-title">Why Save / Run Can Be Disabled</div>
      <p>Region Lab enforces <strong>both</strong> client-side and server-side structural validation. You cannot save or run a graph with unreachable components, dangling connections, invalid profile references, or an unapplied/malformed Advanced JSON buffer. Check the Inspector’s <strong>Validation issues</strong> panel for the exact fix.</p>
    </div>
  </section>

  <!-- ═══════════════════ PAGE 5: CH 2 COMPONENT & EDGE REF ═══════════════════ -->
  <section class="page-break">
    <p class="chapter-tag">Chapter 2 · Part B</p>
    <h1 class="chapter-title">Component Catalog, Connections &amp; Validation</h1>
    <p>
      Region Lab ships with <strong>12 Schema V1 component types</strong> plus the <strong>Schema V2 connection pool</strong>.
      Use the table below to choose the right building block and understand which components support horizontal
      scaling or controlled outages.
    </p>

    <table style="font-size: 7.2pt; line-height: 1.24;">
      <thead>
        <tr><th style="width:15%; padding: 1.1mm 1.8mm;">Category</th><th style="width:18%; padding: 1.1mm 1.8mm;">Type (ID)</th><th style="width:11%; padding: 1.1mm 1.8mm;">Schema</th><th style="width:8.5%; padding: 1.1mm 1.8mm;">Scalable</th><th style="width:8.5%; padding: 1.1mm 1.8mm;">Outage?</th><th style="padding: 1.1mm 1.8mm;">Role in the Simulation</th></tr>
      </thead>
      <tbody>
        <tr><td>Entry</td><td><strong>Client</strong> (<code>client</code>)</td><td><span class="pill">V1</span></td><td><span class="pill no">No</span></td><td><span class="pill no">No</span></td><td>Originates regional user traffic (auto-created per active region).</td></tr>
        <tr><td>Edge</td><td><strong>CDN</strong> (<code>cdn</code>)</td><td><span class="pill">V1</span></td><td><span class="pill yes">Yes</span></td><td><span class="pill no">No</span></td><td>Edge caching/delivery tier handling requests closest to clients.</td></tr>
        <tr><td>Routing</td><td><strong>Load balancer</strong> (<code>lb</code>)</td><td><span class="pill">V1</span></td><td><span class="pill yes">Yes</span></td><td><span class="pill yes">Yes</span></td><td>Distributes regional requests across downstream service pools.</td></tr>
        <tr><td>Routing</td><td><strong>API gateway</strong> (<code>gateway</code>)</td><td><span class="pill">V1</span></td><td><span class="pill yes">Yes</span></td><td><span class="pill yes">Yes</span></td><td>Regional API ingress, routing, and request admission stage.</td></tr>
        <tr><td>Compute</td><td><strong>Application</strong> (<code>app</code>)</td><td><span class="pill">V1</span></td><td><span class="pill yes">Yes</span></td><td><span class="pill yes">Yes</span></td><td>Primary stateless service tier (supports V2 busy-slot autoscaling).</td></tr>
        <tr><td>Compute</td><td><strong>Worker</strong> (<code>worker</code>)</td><td><span class="pill">V1</span></td><td><span class="pill yes">Yes</span></td><td><span class="pill yes">Yes</span></td><td>Consumes asynchronous tasks from a connected <code>queue</code>.</td></tr>
        <tr><td>Data</td><td><strong>Cache</strong> (<code>cache</code>)</td><td><span class="pill">V1</span></td><td><span class="pill yes">Yes</span></td><td><span class="pill yes">Yes</span></td><td>In-memory cache tier modeling hit/miss service demand (not cold-cache warmup).</td></tr>
        <tr><td>Data</td><td><strong>Primary DB</strong> (<code>db</code>)</td><td><span class="pill">V1</span></td><td><span class="pill no">No</span></td><td><span class="pill no">No</span></td><td>Single authoritative write database per scenario (leaf node).</td></tr>
        <tr><td>Data</td><td><strong>Read replica</strong> (<code>replica</code>)</td><td><span class="pill">V1</span></td><td><span class="pill no">No</span></td><td><span class="pill no">No</span></td><td>Ordered replica receiving asynchronous replication lag from Primary DB (leaf).</td></tr>
        <tr><td>Data</td><td><strong>Queue</strong> (<code>queue</code>)</td><td><span class="pill">V1</span></td><td><span class="pill no">No</span></td><td><span class="pill no">No</span></td><td>Decouples producers from downstream workers via async edges.</td></tr>
        <tr><td>Data</td><td><strong>Object storage</strong> (<code>storage</code>)</td><td><span class="pill">V1</span></td><td><span class="pill no">No</span></td><td><span class="pill no">No</span></td><td>Durable blob/file target (leaf node).</td></tr>
        <tr><td>Data</td><td><strong>External API</strong> (<code>external</code>)</td><td><span class="pill">V1</span></td><td><span class="pill no">No</span></td><td><span class="pill no">No</span></td><td>Third-party dependency outside your region control (leaf node).</td></tr>
        <tr><td>Resources</td><td><strong>Connection pool</strong> (<code>connection_pool</code>)</td><td><span class="pill v2">V2 · M3a</span></td><td><span class="pill no">No</span></td><td><span class="pill no">No</span></td><td>Bounded pool sitting in front of Primary DB (max 4 pools per scenario).</td></tr>
      </tbody>
    </table>

    <h2>2.3 Connection / Edge Types</h2>
    <div class="three-col">
      <div class="info-card">
        <h3>Sync request (solid line)</h3>
        <p>Standard blocking request path. Counts directly toward caller latency and supports Schema V2 <strong>circuit breakers</strong>.</p>
      </div>
      <div class="info-card">
        <h3>Async queue (dashed line)</h3>
        <p>Non-blocking handoff into a <code>queue</code> or from a <code>queue</code> to a <code>worker</code>. Models queue depth and drain lag.</p>
      </div>
      <div class="info-card">
        <h3>Client routing (dotted)</h3>
        <p>Declares which entry component receives traffic from each regional <code>client</code> origin during normal &amp; failover routing.</p>
      </div>
    </div>
    <div class="two-col">
      <div class="info-card">
        <h3>Replica link (long dash)</h3>
        <p>Connects the single Primary DB to regional read replicas to visualize ordered asynchronous replication links.</p>
      </div>
      <div class="info-card">
        <h3>Circuit breaker (V2 edge policy)</h3>
        <p>Attached to any synchronous request edge in Schema V2 to fast-fail requests during downstream overload (see Chapter 4).</p>
      </div>
    </div>

    <figure>
      <img src="${assets.shotStudioCanvas}" style="max-height: 55mm; object-fit: cover; object-position: top;" alt="Live Studio screenshot with unreachable component validation warning in Inspector" />
      <figcaption><strong>Figure 2b — Live Topology Guard &amp; Inspector Validation.</strong> In this real capture, a newly placed <code>US-EAST DB Pool</code> is not yet reachable from any route entry. Region Lab highlights the exact node, displays <code>UNREACHABLE_COMPONENT</code> in the Inspector, and blocks <strong>Save revision</strong> / <strong>Run saved revision</strong> until connected.</figcaption>
    </figure>
  </section>

  <!-- ═══════════════════ PAGE 6: CH 3 WORKLOAD & OUTAGE ═══════════════════ -->
  <section class="page-break">
    <p class="chapter-tag">Chapter 3</p>
    <h1 class="chapter-title">Workload, Targets &amp; Controlled Outages</h1>
    <p>
      Open the <strong>Workload &amp; Outage</strong> tab to define how hard your system is pushed, what latency
      counts as acceptable, and which regional failure you want to inject during a paired simulation run.
    </p>

    <h2>3.1 Workload &amp; Target Parameters</h2>
    <table>
      <thead>
        <tr><th style="width:26%;">Parameter</th><th style="width:22%;">Contract Bounds</th><th>Plain-English Explanation</th></tr>
      </thead>
      <tbody>
        <tr><td><strong>Baseline traffic (RPS)</strong></td><td><code>0 – 20,000</code> rps</td><td>Total steady request arrival rate distributed across your active client regions. Can also be adjusted via the canvas bottom slider.</td></tr>
        <tr><td><strong>Simulation duration</strong></td><td><code>10 – 3,600</code> s</td><td>Length of the measured simulated window. Longer windows capture slow queue build-up and collect more latency samples for <code>p95</code>/<code>p99</code>.</td></tr>
        <tr><td><strong>Warmup / Drain</strong></td><td>Warmup <code>0 – 120</code> s<br/>Drain <code>1 – 60</code> s</td><td>Warmup settles initial queues before recording stats; Drain lets in-flight requests finish cleanly when arrivals stop.</td></tr>
        <tr><td><strong>Latency target (<code>p95Ms</code>)</strong></td><td><code>1 – 60,000</code> ms</td><td>Your pass/fail latency threshold evaluated against recorded <code>p95</code> (requires &ge; 1,000 successful observations).</td></tr>
        <tr><td><strong>Regional shares &amp; ops</strong></td><td>Up to <code>8</code> operations</td><td>Configure traffic mix weights and per-operation paths (reads vs writes hitting Primary DB vs replicas/caches).</td></tr>
        <tr><td><strong>Load schedule points</strong></td><td>Up to <code>32</code> points</td><td>Optional time-varying traffic ramps or burst steps inside a single run.</td></tr>
      </tbody>
    </table>

    <h2>3.2 Designing a Controlled Outage Plan</h2>
    <p>
      Region Lab runs <strong>paired simulations</strong>: a <em>Baseline</em> side (everything healthy) and an
      <em>Outage</em> side (same inputs and random seed, plus your declared failure). Only outage-eligible component
      types (<code>app</code>, <code>lb</code>, <code>gateway</code>, <code>cache</code>, <code>worker</code>) may be
      targeted — up to <strong>12 outage nodes</strong> per plan.
    </p>

    <figure>
      <img src="${assets.failover}" style="max-height: 58mm; object-fit: cover; object-position: center;" alt="Blueprint illustration of degraded region shifting traffic toward two healthy peer regions" />
      <figcaption><strong>Figure 3a — Multi-Region Failover Concept.</strong> When a region degrades, incoming traffic is not shifted instantly in real life. Region Lab explicitly models the <em>detection clock</em>, <em>routing switch delay</em>, and downstream queue surge on healthy peers.</figcaption>
    </figure>

    <figure>
      <div class="fig-svg-wrap">
        <svg viewBox="0 0 760 128" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Outage phase timeline showing warmup, normal, detection delay, switching, failover, and recovery">
          <!-- Timeline bar -->
          <rect x="20" y="34" width="110" height="32" rx="4" fill="#ebe7df" stroke="#b5aea3" />
          <rect x="132" y="34" width="120" height="32" rx="4" fill="#e9eee5" stroke="#8aa380" />
          <rect x="254" y="34" width="108" height="32" rx="4" fill="#f4e6e0" stroke="#c98070" />
          <rect x="364" y="34" width="108" height="32" rx="4" fill="#f1eadc" stroke="#c9a468" />
          <rect x="474" y="34" width="146" height="32" rx="4" fill="#f7e9e3" stroke="#d97757" />
          <rect x="622" y="34" width="118" height="32" rx="4" fill="#e9eee5" stroke="#8aa380" />

          <g font-family="Segoe UI, Arial, sans-serif" text-anchor="middle">
            <text x="75" y="54" fill="#4f4a43" font-size="9.5" font-weight="700">Warmup</text>
            <text x="192" y="54" fill="#364b2f" font-size="9.5" font-weight="700">Steady Baseline</text>
            <text x="308" y="54" fill="#8b493d" font-size="9.5" font-weight="700">Detection Delay</text>
            <text x="418" y="54" fill="#765c31" font-size="9.5" font-weight="700">Traffic Switch</text>
            <text x="547" y="54" fill="#873f28" font-size="9.5" font-weight="700">Degraded / Failover</text>
            <text x="681" y="54" fill="#364b2f" font-size="9.5" font-weight="700">Recovery &amp; Drain</text>

            <!-- Failure marker -->
            <line x1="254" y1="16" x2="254" y2="80" stroke="#8b493d" stroke-width="1.6" stroke-dasharray="3,2" />
            <text x="254" y="12" fill="#8b493d" font-size="8" font-weight="700" font-family="Consolas, monospace">FAULT INJECTED</text>

            <!-- Error note -->
            <path d="M 254 84 L 472 84" stroke="#a34f35" stroke-width="1.5" />
            <line x1="254" y1="79" x2="254" y2="89" stroke="#a34f35" stroke-width="1.5" />
            <line x1="472" y1="79" x2="472" y2="89" stroke="#a34f35" stroke-width="1.5" />
            <text x="363" y="99" fill="#873f28" font-size="8.2" font-weight="600">Highest user error &amp; timeout exposure window</text>

            <text x="380" y="118" fill="#6b655c" font-size="7.8" font-family="Consolas, monospace">BASE &amp; OUTAGE SIDES SHARE THE EXACT SAME RANDOM SEED FOR HONEST, APPLES-TO-APPLES COMPARISON</text>
          </g>
        </svg>
      </div>
      <figcaption><strong>Figure 3b — Simulated Outage Timeline.</strong> Region Lab tracks arrival cohorts across each outage phase so you can see whether errors came from slow failure detection, DNS/routing switch lag, or peer capacity exhaustion.</figcaption>
    </figure>

    <div class="callout safe">
      <div class="callout-title">Paired Seed Discipline</div>
      <p>Because Baseline and Outage execute with identical inputs and seeds, differences between the two sides reflect your injected failure and routing rules — not random sampling noise.</p>
    </div>
  </section>

  <!-- ═══════════════════ PAGE 7: CH 4 V2 POLICIES ═══════════════════ -->
  <section class="page-break">
    <p class="chapter-tag">Chapter 4</p>
    <h1 class="chapter-title">Upgrading to Schema V2 &amp; Resilience Policies</h1>
    <p>
      Schema V1 experiments model classic regional topologies. To add realistic back-pressure and failure-containment
      mechanisms (<strong>M3a–M3d</strong>), upgrade your draft explicitly to <strong>Schema V2</strong>. Upgrading
      modifies only your editable draft — previously saved V1 revisions remain immutable and untouched.
    </p>

    <div class="fig-shot-tall" style="border: 1px solid #d4d0c8; border-radius: 6px; overflow: hidden; margin: 3mm 0;">
      <img src="${assets.shotV2Upgrade}" alt="V1 to V2 upgrade control in the left component palette" />
      <div class="fig-shot-tall-body">
        <h3 style="margin-top:0;">How to Upgrade a V1 Draft</h3>
        <ol class="compact-list">
          <li>Open your experiment’s <strong>Edit</strong> tab.</li>
          <li>Scroll down the left Component Palette to <strong>RESOURCES &amp; POLICIES (V2 · M3A–M3C)</strong>.</li>
          <li>Click <strong>Upgrade draft to V2</strong>. This unlocks connection pools, edge circuit breakers, shared retry budgets, and busy-slot autoscaling.</li>
          <li>Open the <strong>Policies (V2)</strong> tab to configure breakers and shared retry budgets, then save a new revision.</li>
        </ol>
        <p style="font-size:8pt; color:#5e5952; margin-top:2mm;">
          <em>Note:</em> Once upgraded, V2 scenarios require a valid V2 topology. If you do not want to keep the upgrade before saving, click <strong>Discard local changes</strong> in the header.
        </p>
      </div>
    </div>

    <figure>
      <div class="fig-svg-wrap">
        <svg viewBox="0 0 760 112" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Schema V2 resilience policy stack diagram">
          <defs>
            <marker id="arr2" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#a34f35" />
            </marker>
          </defs>
          <g font-family="Segoe UI, Arial, sans-serif">
            <rect x="10" y="20" width="160" height="68" rx="6" fill="#fcfaf7" stroke="#d97757" stroke-width="1.5" />
            <text x="20" y="37" fill="#a34f35" font-size="8" font-weight="700" font-family="Consolas, monospace">M3c · RETRY BUDGET</text>
            <text x="20" y="54" fill="#1f1d1a" font-size="10.2" font-weight="700">Caps Retry Storms</text>
            <text x="20" y="69" fill="#5e5952" font-size="8.2">Token bucket + jitter</text>
            <text x="20" y="80" fill="#5e5952" font-size="8.2">(max 8 budgets)</text>

            <rect x="200" y="20" width="160" height="68" rx="6" fill="#fcfaf7" stroke="#d97757" stroke-width="1.5" />
            <text x="210" y="37" fill="#a34f35" font-size="8" font-weight="700" font-family="Consolas, monospace">M3b · CIRCUIT BREAKER</text>
            <text x="210" y="54" fill="#1f1d1a" font-size="10.2" font-weight="700">Fast-Fails Bad Edges</text>
            <text x="210" y="69" fill="#5e5952" font-size="8.2">Closed → Open → Half-Open</text>
            <text x="210" y="80" fill="#5e5952" font-size="8.2">(max 16 sync edges)</text>

            <rect x="390" y="20" width="160" height="68" rx="6" fill="#fcfaf7" stroke="#d97757" stroke-width="1.5" />
            <text x="400" y="37" fill="#a34f35" font-size="8" font-weight="700" font-family="Consolas, monospace">M3d · AUTOSCALING</text>
            <text x="400" y="54" fill="#1f1d1a" font-size="10.2" font-weight="700">Busy-Slot Scaling</text>
            <text x="400" y="69" fill="#5e5952" font-size="8.2">Scales eligible pools</text>
            <text x="400" y="80" fill="#5e5952" font-size="8.2">(up to 200 replicas)</text>

            <rect x="580" y="20" width="170" height="68" rx="6" fill="#23211e" stroke="#a34f35" stroke-width="1.5" />
            <text x="590" y="37" fill="#d97757" font-size="8" font-weight="700" font-family="Consolas, monospace">M3a · CONNECTION POOL</text>
            <text x="590" y="54" fill="#efefef" font-size="10.2" font-weight="700">Protects Primary DB</text>
            <text x="590" y="69" fill="#b5b0a8" font-size="8.2">Bounded slots &amp; queue</text>
            <text x="590" y="80" fill="#b5b0a8" font-size="8.2">(max 4 pools · 512 conns)</text>

            <line x1="170" y1="54" x2="197" y2="54" stroke="#a34f35" stroke-width="1.8" marker-end="url(#arr2)" />
            <line x1="360" y1="54" x2="387" y2="54" stroke="#a34f35" stroke-width="1.8" marker-end="url(#arr2)" />
            <line x1="550" y1="54" x2="577" y2="54" stroke="#a34f35" stroke-width="1.8" marker-end="url(#arr2)" />
            <text x="380" y="104" text-anchor="middle" fill="#6b655c" font-size="7.8" font-family="Consolas, monospace">ALL V2 POLICIES ARE MODELED &amp; UNCALIBRATED — DNS POLICY (M3e) REMAINS EXPLICITLY DISABLED</text>
          </g>
        </svg>
      </div>
      <figcaption><strong>Figure 4 — Schema V2 Resilience Stack.</strong> Policies layer along the request path to contain overload before it cascades to the shared Primary DB.</figcaption>
    </figure>

    <h2>4.1 Exact Schema V2 Policy Controls &amp; Limits</h2>
    <table>
      <thead>
        <tr><th style="width:20%;">Policy</th><th style="width:16%;">Max Count</th><th style="width:29%;">Key Settings &amp; Bounds</th><th>How It Protects Your System</th></tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>M3a Connection Pool</strong><br/><code>connection_pool</code></td>
          <td><code>4</code> pools</td>
          <td>Max connections: <code>&le; 512</code><br/>Max waiting: <code>&le; 5,000</code><br/>Acquire timeout: <code>1 – 60,000 ms</code><br/>Idle eviction: <code>1,000 – 600,000 ms</code></td>
          <td>Places a bounded pool in front of Primary DB. Prevents unlimited concurrent queries from saturating DB capacity; rejects excess callers cleanly with <code>POOL_TIMEOUT</code> or <code>POOL_QUEUE_FULL</code>.</td>
        </tr>
        <tr>
          <td><strong>M3b Circuit Breaker</strong><br/>(sync edge policy)</td>
          <td><code>16</code> breakers</td>
          <td>Window: <code>1,000 – 60,000 ms</code><br/>Min samples: <code>1 – 10,000</code><br/>Threshold: <code>0.01 – 1.00</code><br/>Open duration: <code>500 – 60,000 ms</code><br/>Half-open probes: <code>1 – 20</code></td>
          <td>Tracks counted failures (<code>QUEUE_FULL</code>, <code>RATE_LIMITED</code>, <code>DEADLINE</code>, <code>UNAVAILABLE</code>, <code>POOL_TIMEOUT</code>, <code>POOL_QUEUE_FULL</code>). Opens to stop sending doomed traffic, then probes recovery carefully.</td>
        </tr>
        <tr>
          <td><strong>M3c Shared Retry Budget</strong><br/>(global/regional/op)</td>
          <td><code>8</code> budgets</td>
          <td>Max retry ratio: <code>0 – 1.0</code><br/>Burst allowance: <code>0 – 10,000</code><br/>Min retries/s: <code>0 – 100</code><br/>Jitter: <code>none</code>, <code>equal</code>, <code>full</code></td>
          <td>Prevents retry storms during partial outages by rationing retries via a shared token bucket. Default starter values: <code>20%</code> ratio, burst <code>20</code>, <code>full</code> jitter.</td>
        </tr>
        <tr>
          <td><strong>M3d Autoscaling</strong><br/>(busy-slot model)</td>
          <td>Per eligible tier</td>
          <td>Max replicas: <code>200</code><br/>Applies to scalable pools</td>
          <td>Models replica scale-up/down from sustained busy-slot utilization. Reported transparently as <em>modeled busy-slot autoscaling</em> in run results.</td>
        </tr>
      </tbody>
    </table>

    <div class="callout warn">
      <div class="callout-title">M3e DNS Status</div>
      <p>While the simulator displays DNS resolver telemetry sections when recorded, active <strong>M3e DNS policy editing remains explicitly disabled</strong> in this release so unsupported controls are never misrepresented as active.</p>
    </div>
  </section>

  <!-- ═══════════════════ PAGE 8: CH 5 REVISIONS & RUNS ═══════════════════ -->
  <section class="page-break">
    <p class="chapter-tag">Chapter 5</p>
    <h1 class="chapter-title">Revisions, Scenario JSON &amp; Running Simulations</h1>
    <p>
      Region Lab treats every saved configuration as an <strong>immutable revision</strong>. You can freely
      experiment on the canvas or in the JSON editor without overwriting historical evidence linked to earlier runs.
    </p>

    <h2>5.1 Working Safely with Revisions &amp; Draft Protection</h2>
    <ul>
      <li><strong>Unsaved changes banner:</strong> Whenever your canvas, name, description, or Scenario JSON differs from the latest saved revision, the Studio header reads <code>unsaved changes</code> and prompts before navigating away.</li>
      <li><strong>Save revision:</strong> Validates the entire scenario and persists a new sequential revision (e.g., Revision 6 → Revision 7).</li>
      <li><strong>Discard local changes:</strong> Asks for confirmation before resetting your draft back to the latest saved revision.</li>
      <li><strong>Concurrency conflicts:</strong> If the same experiment was saved in another tab or window, Region Lab displays an alert banner (<em>"A newer saved revision exists"</em>) with two safe choices:
        <ol style="margin-top:1mm;">
          <li><strong>Load latest, keep local edits</strong> — pulls the newest server version for comparison while keeping your edits intact.</li>
          <li><strong>Discard local changes and load latest</strong> — resets your workspace cleanly to the newer server revision.</li>
        </ol>
      </li>
    </ul>

    <h2>5.2 Using the Scenario JSON Tab (Power Users)</h2>
    <p>
      The <strong>Scenario JSON</strong> tab lets you inspect, copy, or batch-edit the complete canonical scenario
      document (up to <strong>90 KiB</strong> maximum input size). Because JSON edits can temporarily introduce syntax
      or schema mistakes, Region Lab protects your saved revision with a <strong>dirty-buffer lock</strong>:
    </p>
    <div class="two-col">
      <div class="info-card">
        <h3>Dirty or invalid JSON blocks Save/Run</h3>
        <p>While the JSON buffer is edited or malformed, <strong>Save revision</strong> and <strong>Run saved revision</strong> remain disabled so broken input can never overwrite your graph.</p>
      </div>
      <div class="info-card">
        <h3>Undo/Redo stays safe</h3>
        <p>Stepping backward or forward on the visual canvas preserves any unapplied JSON buffer until you explicitly click <strong>Apply</strong> or <strong>Discard</strong> inside the JSON tab.</p>
      </div>
    </div>

    <h2>5.3 Launching &amp; Monitoring Runs (<code>Runs</code> Tab)</h2>
    <p>
      Once your revision is saved and valid (no <code>unsaved changes</code>), click <strong>Run saved revision</strong>
      in the top-right header. Up to <strong>5 repetitions</strong> per side can be executed with deterministic seeds.
      Each run moves cleanly through the statuses below:
    </p>
    <table>
      <thead>
        <tr><th style="width:18%;">Status</th><th style="width:18%;">Badge Tone</th><th>Meaning &amp; What You Can Do</th></tr>
      </thead>
      <tbody>
        <tr><td><strong>Pending</strong></td><td><span class="pill">QUEUED</span></td><td>Accepted by the server and waiting for a simulation worker slot.</td></tr>
        <tr><td><strong>Running</strong></td><td><span class="pill v2">ACTIVE</span></td><td>Discrete-event simulation executing; histograms and outage cohorts are captured live.</td></tr>
        <tr><td><strong>Completed</strong></td><td><span class="pill yes">COMPLETE</span></td><td>All requested repetitions finished cleanly. Click to open full telemetry &amp; comparison view.</td></tr>
        <tr><td><strong>Failed</strong></td><td><span class="pill no">FAILED</span></td><td>Execution stopped with a recorded reason. Inspect the human-readable error message without raw JSON clutter.</td></tr>
        <tr><td><strong>Cancelled</strong></td><td><span class="pill">CANCELLED</span></td><td>Stopped explicitly by user request before completion. Partial evidence is never misrepresented as complete.</td></tr>
      </tbody>
    </table>

    <div class="callout safe">
      <div class="callout-title">Deterministic Reproducibility</div>
      <p>Every recorded run stores its exact scenario revision and seed. Re-running the same saved revision with the same seed reproduces identical numerical outcomes for that engine version.</p>
    </div>
  </section>

  <!-- ═══════════════════ PAGE 9: CH 6 RESULTS & COMPARE ═══════════════════ -->
  <section class="page-break">
    <p class="chapter-tag">Chapter 6</p>
    <h1 class="chapter-title">Reading Evidence, Comparing Runs &amp; Reports</h1>
    <p>
      Click any completed run in the <strong>Runs</strong> tab to open its evidence screen
      (<code>/region-lab/runs/[id]</code>). Every table clearly separates <strong>recorded simulation output</strong>
      from <strong>derived bottleneck summaries</strong> so you never confuse a measurement with a heuristic.
    </p>

    <h2>6.1 Telemetry Sections on a Run Page</h2>
    <table>
      <thead>
        <tr><th style="width:28%;">Section</th><th>What to Look For</th></tr>
      </thead>
      <tbody>
        <tr><td><strong>Recorded telemetry</strong></td><td>Headline error rate, throughput, completed requests, and pass/fail verdict badges (text + symbol — never color alone).</td></tr>
        <tr><td><strong>Latency distribution</strong></td><td>Exact histogram quantiles: <strong>p50</strong>, <strong>p95</strong> (shown only when &ge; <strong>1,000</strong> successful observations exist), and <strong>p99</strong> (shown only when &ge; <strong>10,000</strong> successful observations exist). Missing samples stay honestly marked <em>unavailable</em>.</td></tr>
        <tr><td><strong>Connection pools (M3a)</strong></td><td>Pool utilization, active vs waiting requests, and <code>POOL_TIMEOUT</code> / <code>POOL_QUEUE_FULL</code> rejections.</td></tr>
        <tr><td><strong>Circuit breakers (M3b)</strong></td><td>State transitions (Closed / Open / Half-Open), short-circuited requests, and probe outcomes per sync edge.</td></tr>
        <tr><td><strong>Shared retry budgets (M3c)</strong></td><td>Retries attempted, allowed, suppressed by token exhaustion, and retry-amplification ratios.</td></tr>
        <tr><td><strong>Autoscaling (M3d)</strong></td><td>Busy-slot replica changes over time, labeled explicitly as modeled behavior.</td></tr>
        <tr><td><strong>Network activity &amp; Outage phases</strong></td><td>Per-link latency/bandwidth saturation and arrival-cohort outcomes broken down across warmup, steady, detection, switching, failover, and recovery.</td></tr>
        <tr><td><strong>Topology &amp; result linkage</strong></td><td>Maps every recorded component metric back to the visual architecture diagram and marks the inferred bottleneck explicitly as <strong>Derived</strong>.</td></tr>
      </tbody>
    </table>

    <h2>6.2 Comparing Recorded Sides Safely</h2>
    <p>
      At the bottom of the run screen, <strong>Compare recorded sides</strong> lets you diff two completed outcomes:
    </p>
    <ul>
      <li><strong>Same-run comparison:</strong> Leave <strong>Other run UUID</strong> blank and compare <em>Baseline</em> against <em>Outage</em>. If the run only recorded a Baseline side, Region Lab automatically defaults <strong>Right scenario</strong> to Baseline and disables Outage with <code>(not recorded in this run)</code> so you never trigger a confusing error.</li>
      <li><strong>Cross-run comparison:</strong> Paste another run’s UUID into <strong>Other run UUID</strong> to compare two experiments or revisions (for example, V1 vs V2 with circuit breakers enabled).</li>
      <li><strong>Mismatch protection:</strong> If two runs have incompatible foundations (different seeds, workloads, or schemas), Region Lab reports the exact mismatch instead of blindly subtracting incompatible latency numbers.</li>
    </ul>

    <h2>6.3 Exporting PDF Reports &amp; Raw JSON</h2>
    <div class="two-col">
      <div class="info-card">
        <h3>Run Report (PDF)</h3>
        <p>Downloads <code>region-lab-&lt;run-id&gt;.pdf</code> containing the run summary, latency evidence, policy results, and provenance metadata for sharing with instructors, reviewers, or teammates.</p>
      </div>
      <div class="info-card">
        <h3>Raw Evidence (JSON)</h3>
        <p>Downloads <code>region-lab-&lt;run-id&gt;.json</code> with full machine-readable histograms, cohort timelines, and recorded parameters for custom plotting or offline audits.</p>
      </div>
    </div>

    <div class="callout">
      <div class="callout-title">Reading Stale Revision Warnings</div>
      <p>If you edited and saved Revision 8 after running Revision 7, viewing Revision 7’s run displays a clear <em>earlier revision</em> state indicator so you never mistake historical numbers for your latest draft.</p>
    </div>
  </section>

  <!-- ═══════════════════ PAGE 10: CH 7 BOUNDARIES & TROUBLESHOOTING ═══════════════════ -->
  <section class="page-break">
    <p class="chapter-tag">Chapter 7</p>
    <h1 class="chapter-title">Model Boundaries, Assumptions &amp; Troubleshooting</h1>
    <p>
      Credible engineering tools state clearly what they <strong>cannot</strong> predict. Region Lab is a transparent
      analytical sandbox — always treat its outputs as structured comparisons of declared assumptions, never as
      certified production SLAs for a specific cloud vendor.
    </p>

    <figure>
      <div class="fig-svg-wrap">
        <svg viewBox="0 0 760 156" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Model boundary matrix comparing what Region Lab models versus excludes">
          <g font-family="Segoe UI, Arial, sans-serif">
            <!-- Left: Modeled -->
            <rect x="8" y="8" width="364" height="140" rx="6" fill="#f2f6f0" stroke="#8aa380" stroke-width="1.3" />
            <text x="22" y="29" fill="#364b2f" font-size="9" font-weight="700" font-family="Consolas, monospace">✓  EXPLICITLY MODELED</text>
            <line x1="22" y1="36" x2="358" y2="36" stroke="#c5d4bf" />
            <text x="22" y="54" fill="#232c20" font-size="9.2">• Service pool concurrency, capacity &amp; queues</text>
            <text x="22" y="71" fill="#232c20" font-size="9.2">• Directed regional bandwidth &amp; propagation latency</text>
            <text x="22" y="88" fill="#232c20" font-size="9.2">• Explicit route candidates &amp; traffic shares</text>
            <text x="22" y="105" fill="#232c20" font-size="9.2">• Failure detection clocks &amp; switching delays</text>
            <text x="22" y="122" fill="#232c20" font-size="9.2">• Ordered asynchronous replica application</text>
            <text x="22" y="139" fill="#232c20" font-size="9.2">• V2 pools, breakers, retry budgets &amp; busy-slot scaling</text>

            <!-- Right: NOT Modeled -->
            <rect x="388" y="8" width="364" height="140" rx="6" fill="#f8eeeb" stroke="#c98070" stroke-width="1.3" />
            <text x="402" y="29" fill="#8b493d" font-size="9" font-weight="700" font-family="Consolas, monospace">✕  NOT MODELED (OUT OF SCOPE)</text>
            <line x1="402" y1="36" x2="738" y2="36" stroke="#dfbfb8" />
            <text x="402" y="54" fill="#3b221e" font-size="9.2">• Automated primary database promotion / failover</text>
            <text x="402" y="71" fill="#3b221e" font-size="9.2">• Split-brain or arbitrary network partitions</text>
            <text x="402" y="88" fill="#3b221e" font-size="9.2">• Cold-cache warmup storms after failover</text>
            <text x="402" y="105" fill="#3b221e" font-size="9.2">• Real cloud hardware jitter / noisy neighbors</text>
            <text x="402" y="122" fill="#3b221e" font-size="9.2">• Active M3e DNS policy editing (disabled)</text>
            <text x="402" y="139" fill="#3b221e" font-size="9.2">• Synthetic invented p95/p99 samples for short runs</text>
          </g>
        </svg>
      </div>
      <figcaption><strong>Figure 5 — Region Lab Model Boundary Matrix.</strong> Statistical gates remain strictly enforced: <code>p95</code> requires &ge; 1,000 successful observations and <code>p99</code> requires &ge; 10,000.</figcaption>
    </figure>

    <h2>7.1 Common Issues &amp; How to Fix Them</h2>
    <table>
      <thead>
        <tr><th style="width:30%;">Symptom / Message</th><th style="width:28%;">Most Likely Cause</th><th>How to Fix It</th></tr>
      </thead>
      <tbody>
        <tr><td><code>UNREACHABLE_COMPONENT</code></td><td>A node (often a new <code>connection_pool</code> or <code>app</code>) has no inbound path from any <code>client</code>.</td><td>Select <strong>Connect request</strong> and wire an inbound edge from an upstream component, then verify the Inspector clears.</td></tr>
        <tr><td><strong>Save revision</strong> / <strong>Run</strong> disabled</td><td>Either unsaved JSON edits, a validation error, or no local changes (for Save) / dirty draft (for Run).</td><td>Fix any Inspector validation issue, click <strong>Apply</strong>/<strong>Discard</strong> in <em>Scenario JSON</em>, then Save before Running.</td></tr>
        <tr><td>Outage option disabled in Compare</td><td>The selected run recorded only a Baseline side (no paired Outage run was included).</td><td>Compare against another completed run by pasting its UUID, or configure an Outage plan and execute a paired run.</td></tr>
        <tr><td><code>p95</code> or <code>p99</code> shows <em>unavailable</em></td><td>Too few successful requests completed (&lt; 1,000 for p95, &lt; 10,000 for p99).</td><td>Increase <strong>Duration</strong> or <strong>Baseline RPS</strong> (within limits) so the simulation collects enough observations.</td></tr>
        <tr><td><em>"A newer saved revision exists"</em></td><td>Another browser tab or session saved a newer revision of this same experiment.</td><td>Click <strong>Load latest, keep local edits</strong> to review safely, or <strong>Discard</strong> to adopt the latest saved state.</td></tr>
        <tr><td>Errors say <em>"Could not reach the server"</em></td><td>Temporary API interruption or offline browser state.</td><td>Wait a moment and click <strong>Retry</strong> in the notice banner; your unsaved local draft remains intact.</td></tr>
      </tbody>
    </table>

    <div class="callout">
      <div class="callout-title">No Hidden AI Fallback</div>
      <p>Region Lab simulations, validation rules, comparisons, and PDF exports are 100% deterministic. No live AI model calls are required or triggered anywhere in the Region Lab workflow.</p>
    </div>
  </section>

  <!-- ═══════════════════ PAGE 11: QUICK REFERENCE ═══════════════════ -->
  <section class="page-break">
    <p class="chapter-tag">Quick Reference</p>
    <h1 class="chapter-title">Shortcuts, Hard Limits &amp; Pre-Run Checklist</h1>
    <p>Keep this single page handy while designing and reviewing multi-region experiments.</p>

    <h2>Keyboard Shortcuts (Canvas Focused)</h2>
    <table>
      <thead>
        <tr><th style="width:26%;">Shortcut</th><th style="width:24%;">Action</th><th>Notes</th></tr>
      </thead>
      <tbody>
        <tr><td><span class="kbd">Drag canvas</span></td><td>Pan viewport</td><td>Disabled while editing text inputs, selects, or JSON buffers.</td></tr>
        <tr><td><span class="kbd">Mouse wheel</span></td><td>Zoom in / out</td><td>Zooms smoothly around the viewport.</td></tr>
        <tr><td><span class="kbd">F</span></td><td>Fit all regions</td><td>Centers and fits active region lanes inside the canvas.</td></tr>
        <tr><td><span class="kbd">L</span></td><td>Toggle Load flow</td><td>Shows/hides illustrative baseline RPS labels along edges.</td></tr>
        <tr><td><span class="kbd">Del</span></td><td>Delete selected</td><td>Removes selected node (+ attached edges) or selected edge atomically.</td></tr>
        <tr><td><span class="kbd">Ctrl</span> + <span class="kbd">Z</span></td><td>Undo last action</td><td>Preserves unapplied Scenario JSON buffers safely.</td></tr>
      </tbody>
    </table>

    <h2>Hard Contract Limits at a Glance</h2>
    <div class="two-col">
      <table>
        <thead><tr><th>Topology &amp; Workload</th><th>Limit</th></tr></thead>
        <tbody>
          <tr><td>Active regions</td><td><code>3</code> (<code>us-east</code>, <code>eu-west</code>, <code>ap-south</code>)</td></tr>
          <tr><td>Nodes (components)</td><td><code>2 – 36</code></td></tr>
          <tr><td>Directed edges</td><td><code>&le; 120</code></td></tr>
          <tr><td>Profiles per scenario</td><td><code>&le; 36</code></td></tr>
          <tr><td>Operations per scenario</td><td><code>&le; 8</code></td></tr>
          <tr><td>Baseline RPS</td><td><code>0 – 20,000</code> rps</td></tr>
          <tr><td>Duration / Warmup / Drain</td><td><code>10–3600s</code> / <code>0–120s</code> / <code>1–60s</code></td></tr>
          <tr><td>Scenario JSON size</td><td><code>&le; 90 KiB</code></td></tr>
        </tbody>
      </table>
      <table>
        <thead><tr><th>Outage &amp; Schema V2</th><th>Limit</th></tr></thead>
        <tbody>
          <tr><td>Outage target nodes</td><td><code>&le; 12</code> eligible nodes</td></tr>
          <tr><td>Repetitions per side</td><td><code>&le; 5</code> seeded runs</td></tr>
          <tr><td>Schedule points</td><td><code>&le; 32</code> points</td></tr>
          <tr><td>Max replicas per tier</td><td><code>&le; 200</code> replicas</td></tr>
          <tr><td>M3a Connection pools</td><td><code>&le; 4</code> pools (<code>&le; 512</code> conns)</td></tr>
          <tr><td>M3b Circuit breakers</td><td><code>&le; 16</code> sync-edge breakers</td></tr>
          <tr><td>M3c Retry budgets</td><td><code>&le; 8</code> shared budgets</td></tr>
          <tr><td>M3e DNS policy editing</td><td>Disabled (read-only telemetry)</td></tr>
        </tbody>
      </table>
    </div>

    <h2>Pre-Run Verification Checklist</h2>
    <ul class="checklist">
      <li><span class="chk-box"></span><div><strong>Graph is valid:</strong> Zero validation issues in the right Inspector (every component reachable from a <code>client</code>, exactly one Primary DB if database-backed).</div></li>
      <li><span class="chk-box"></span><div><strong>Targets &amp; duration support your metric:</strong> Enough duration &times; RPS to collect &ge; 1,000 successful requests for <code>p95</code> (&ge; 10,000 for <code>p99</code>).</div></li>
      <li><span class="chk-box"></span><div><strong>V2 policies match intent:</strong> If testing pools, circuit breakers, or retry budgets, confirm the header says <code>schemaVersion 2</code> and policies are enabled.</div></li>
      <li><span class="chk-box"></span><div><strong>Scenario JSON is clean:</strong> No unapplied or invalid edits lingering inside the <em>Scenario JSON</em> tab.</div></li>
      <li><span class="chk-box"></span><div><strong>Revision is saved:</strong> Header shows <code>saved</code> (no <code>unsaved changes</code>), and <strong>Run saved revision</strong> is active.</div></li>
      <li><span class="chk-box"></span><div><strong>Assumptions documented:</strong> Add notes to your experiment <em>Description</em> explaining custom profile values and outage hypotheses before exporting PDF reports.</div></li>
    </ul>

    <div class="callout safe" style="margin-top:5mm;">
      <div class="callout-title">Where to Find This Manual Inside StressForge</div>
      <p>
        This PDF guide is permanently linked at <strong><code>/guides/region-lab-user-manual.pdf</code></strong> and
        accessible directly from the <strong>Manual (PDF)</strong> link in the Region Lab top navigation bar, the
        <strong>Region Lab landing page</strong> (open or download), and the <strong>Experiments dashboard</strong> header.
      </p>
    </div>
  </section>

</body>
</html>`;
}

async function main() {
  fs.mkdirSync(outputDir, { recursive: true });
  const assets = {
    cover: imgDataUri("cover-architecture.png"),
    failover: imgDataUri("failover-concept.png"),
    shotIntro: imgDataUri("shot-intro.png"),
    shotStudioClean: imgDataUri("shot-studio-clean.png"),
    shotStudioCanvas: imgDataUri("shot-studio-canvas.png"),
    shotV2Upgrade: imgDataUri("shot-v2-upgrade.png"),
  };

  const html = buildHtml(assets);
  const candidates = [
    chromium.executablePath(),
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ].filter(Boolean);
  const foundExe = candidates.find((p) => fs.existsSync(p));
  if (!foundExe) {
    throw new Error(`No Chromium/Chrome/Edge executable found. Checked: ${candidates.join(", ")}`);
  }
  const browser = await chromium.launch({
    headless: true,
    executablePath: foundExe,
    args: ["--headless=new"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1240, height: 1754 } });
    await page.setContent(html, { waitUntil: "load" });
    await page.emulateMedia({ media: "print" });

    const headerTemplate = `
      <div style="width:100%; font-family:'Segoe UI',Arial,sans-serif; font-size:7pt; color:#777168; padding:0 14mm; display:flex; justify-content:space-between; border-bottom:0.5pt solid #e0dad0; padding-bottom:2mm;">
        <span><strong style="color:#a34f35;">&#9672;</strong> &nbsp;STRESSFORGE REGION LAB</span>
        <span>USER GUIDE &amp; OPERATOR MANUAL</span>
      </div>`;
    const footerTemplate = `
      <div style="width:100%; font-family:'Segoe UI',Arial,sans-serif; font-size:7pt; color:#777168; padding:0 14mm; display:flex; justify-content:space-between; border-top:0.5pt solid #e0dad0; padding-top:2mm;">
        <span>Uncalibrated simulation model &middot; Deterministic seeded engine</span>
        <span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>
      </div>`;

    await page.pdf({
      path: outputPdf,
      format: "A4",
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate,
      footerTemplate,
      margin: {
        top: "15mm",
        right: "12.5mm",
        bottom: "14mm",
        left: "12.5mm",
      },
    });
  } finally {
    await browser.close();
  }

  // Stamp clean PDF metadata with pdf-lib
  const raw = fs.readFileSync(outputPdf);
  const pdfDoc = await PDFDocument.load(raw);
  pdfDoc.setTitle("StressForge Region Lab — User Guide & Operator Manual");
  pdfDoc.setAuthor("StressForge Region Lab");
  pdfDoc.setSubject("Comprehensive user guide for designing, simulating, and interpreting multi-region architectures in StressForge Region Lab.");
  pdfDoc.setCreator("StressForge Manual Generator");
  pdfDoc.setProducer("Playwright Chromium + pdf-lib");
  const stamped = await pdfDoc.save();
  fs.writeFileSync(outputPdf, stamped);

  console.log(JSON.stringify({
    ok: true,
    outputPdf,
    bytes: stamped.byteLength,
    pages: pdfDoc.getPageCount(),
    title: pdfDoc.getTitle(),
    author: pdfDoc.getAuthor(),
  }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
