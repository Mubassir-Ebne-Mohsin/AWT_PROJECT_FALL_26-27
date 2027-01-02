const { test } = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("node:zlib");
const { PDFDocument } = require("pdf-lib");
const T = require("../src/lib/dossier/text.ts");
const D = require("../src/lib/dossier/diagram.ts");
const M = require("../src/lib/dossier/model.ts");
const R = require("../src/lib/dossier/render.ts");
const A = require("../src/lib/dossier/analytics.ts");
const C = require("../src/lib/dossier/charts.ts");
const F = require("./helpers/dossier-fixtures.cjs");

// The PDF dossier (docs/PDF-DOSSIER-SCOPE.md). Layout is tested in plain Node with a fixed text measure; the file is tested by
// rendering it with the real fonts, reading it back, and decoding its text.
const build = (report, options = { includeNotes: true }) => M.buildDossier(report, options, F.fake);
const textOf = (dossier) => dossier.pages.flatMap((p) => p.ops.filter((o) => o.k === "text").map((o) => o.text)).join("\n");
// A sentence that wrapped across lines reads as one when the lines are joined by a space.
const flat = (dossier) => textOf(dossier).split(String.fromCharCode(10)).join(" ");
const pageText = (page) => page.ops.filter((o) => o.k === "text").map((o) => o.text).join("\n");

async function pdfStreams(bytes) {
  const doc = await PDFDocument.load(bytes);
  const streams = [];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!obj.contents) continue;
    let data = Buffer.from(obj.contents);
    const filter = obj.dict && obj.dict.get(doc.context.obj("Filter"));
    try {
      if (filter) data = zlib.inflateSync(data);
    } catch {
      continue;
    }
    streams.push(data.toString("latin1"));
  }
  return streams.join("\n");
}

async function pdfText(bytes) {
  const s = await pdfStreams(bytes);
  const chunks = [];
  for (const m of s.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) chunks.push(Buffer.from(m[1], "hex").toString("latin1"));
  return chunks.join("\n");
}

// ---------- text ----------
test("characters the font cannot draw become ? and are counted; Latin text and WinAnsi punctuation are kept", () => {
  assert.deepEqual(T.encodable("Café – “quoted” 50% € ©"), { text: "Café – “quoted” 50% € ©", replaced: 0 });
  assert.deepEqual(T.encodable("বাংলা"), { text: "?????", replaced: 5 });
  assert.deepEqual(T.encodable("a\tb\nc"), { text: "a b c", replaced: 0 });
  assert.equal(T.encodable("→ 日本").replaced, 3);
});

test("wrapping never loses a character, respects the width, and breaks a word that is too long", () => {
  const text = "A load balancer in front of three application servers, plus Supercalifragilisticexpialidocious and 12345678901234567890.";
  for (const width of [40, 90, 200]) {
    const lines = T.wrap(text, width, 9, false, F.fake);
    assert.equal(lines.join("").replace(/ /g, ""), text.replace(/ /g, ""), "width " + width);
    for (const line of lines) assert.ok(F.fake(line, 9) <= width + 0.001 || line.length === 1, line);
  }
  assert.deepEqual(T.wrap("one\ntwo", 500, 9, false, F.fake), ["one", "two"]);
});

test("shortening keeps what fits, adds three dots and leaves short text alone", () => {
  assert.equal(T.shorten("App servers", 200, 8, true, F.fake), "App servers");
  const out = T.shorten("A very long component label that cannot fit", 60, 8, true, F.fake);
  assert.ok(out.endsWith("...") && F.fake(out, 8) <= 60, out);
});

test("the file name is the design name and revision, plain and short", () => {
  assert.equal(T.dossierFileName("Classic three-tier web app", 9), "classic-three-tier-web-app-rev9-report.pdf");
  assert.equal(T.dossierFileName("  ***  ", 2), "design-rev2-report.pdf");
  assert.equal(T.dossierFileName("বাংলা", 1), "design-rev1-report.pdf");
  assert.equal(T.dossierFileName("Café Münster", 3), "cafe-munster-rev3-report.pdf");
  assert.ok(T.dossierFileName("x".repeat(200), 1).length <= 60 + "-rev1-report.pdf".length);
});

test("dates are fixed UTC text, so the same report always gives the same words", () => {
  assert.equal(T.utcStamp("2026-11-04T08:30:00.000Z"), "2026-11-04 08:30 UTC");
  assert.equal(T.utcStamp("nope"), "unknown date");
});

// ---------- diagram ----------
test("the diagram fits the box, never enlarges, and says when it cannot be read", () => {
  const small = F.report();
  const fit = D.fitScale(small, { w: 515, h: 600 });
  assert.ok(fit.scale > 0.3 && fit.scale <= 1);
  assert.equal(D.fitScale(F.report({ graph: { nodes: [F.NODE("a", "A", "app", 0, 0)], edges: [] } }), { w: 515, h: 600 }).scale, 1);
  const huge = F.report({ graph: F.bigGraph(50, 25) });
  assert.ok(D.fitScale(huge, { w: 515, h: 600 }).scale < D.ILLEGIBLE_SCALE);
  const drawn = D.drawDiagram(huge, { x: 40, y: 80, w: 515, h: 600 }, F.fake);
  assert.deepEqual([drawn.legible, drawn.ops.length], [false, 0]);
});

test("every component is drawn with its name and a text status, and every connection ends on the boxes", () => {
  const r = F.report();
  const drawn = D.drawDiagram(r, { x: 40, y: 80, w: 515, h: 600 }, F.fake);
  assert.equal(drawn.legible, true);
  const texts = drawn.ops.filter((o) => o.k === "text").map((o) => o.text);
  for (const n of r.graph.nodes) assert.ok(texts.some((t) => t.startsWith(n.label.slice(0, 5))), n.label);
  assert.ok(texts.includes("over limit 167.0%"));
  assert.ok(texts.includes("near limit 84.0%"));
  assert.ok(texts.includes("ok 40.0%"));
  assert.ok(texts.includes("idle 0.0%"));
  const rects = drawn.ops.filter((o) => o.k === "rect");
  // fail is a double border (two rectangles), warn is dashed, idle is dotted.
  assert.ok(rects.some((o) => o.dash && o.dash[0] === 4), "dashed");
  assert.ok(rects.some((o) => o.dash && o.dash[0] === 1), "dotted");
  const lines = drawn.ops.filter((o) => o.k === "line");
  assert.ok(lines.length >= r.graph.edges.length * 3, "each connection has a line and an arrowhead");
  const inside = (x, y) => rects.some((o) => x >= o.x - 0.6 && x <= o.x + o.w + 0.6 && y >= o.y - 0.6 && y <= o.y + o.h + 0.6);
  for (const l of lines.slice(0, 5)) assert.ok(inside(l.x1, l.y1) || inside(l.x2, l.y2));
});

test("results are never drawn for a run recorded for another revision, and a shared label is matched by id", () => {
  const other = F.report();
  other.run.matchesRevision = false;
  other.run.designRevision = 3;
  assert.equal(D.statusesFor(other), null);
  const texts = D.drawDiagram(other, { x: 0, y: 0, w: 515, h: 600 }, F.fake).ops.filter((o) => o.k === "text").map((o) => o.text);
  assert.ok(!texts.some((t) => /limit|ok \d/.test(t)));
  assert.ok(texts.includes("no result"));
  const dup = F.report({ graph: { nodes: [F.NODE("a", "Servers", "app", 0, 0), F.NODE("b", "Servers", "app", 300, 0)], edges: [{ id: "e", from: "a", to: "b" }] } });
  dup.run.simulation.components = [F.component({ id: "a", label: "Servers", type: "app" }, { status: "fail", rho: 1.2 }), F.component({ id: "b", label: "Servers", type: "app" }, { status: "ok", rho: 0.2 })];
  const map = D.statusesFor(dup);
  assert.deepEqual([map.get("a").status, map.get("b").status], ["fail", "ok"]);
  // Without ids, two components sharing a label cannot be told apart, so neither is given a status.
  dup.run.simulation.components = dup.run.simulation.components.map(({ id, ...rest }) => rest);
  assert.equal(D.statusesFor(dup).size, 0);
});

// ---------- model ----------
test("the layout is a pure function: the same report gives identical pages", () => {
  assert.equal(JSON.stringify(build(F.report())), JSON.stringify(build(F.report())));
});

test("every figure in the dossier is the report's own, and the honesty lines are there", () => {
  const r = F.report();
  const text = textOf(build(r));
  for (const part of [
    "Classic three-tier web app",
    "Misses its targets",
    "1,842.07 ms",
    "300 ms",
    "2,210.4 ms",
    "40.9%",
    "1.0%",
    "1,182 rps",
    "App servers",
    "167.0%",
    "Model estimate, not a measurement of real infrastructure.",
    "Recorded for revision 4 on 2026-11-03 10:20 UTC.",
    "Revision 4 (current)",
    "No Limits search was recorded.",
    "These figures come from a queueing model, not from real servers.",
    "Started from a template.",
  ]) assert.ok(text.includes(part), part);
  for (const n of r.graph.nodes) assert.ok(text.includes(n.label), n.label);
  assert.ok(text.includes("3 copies") && text.includes("hit ratio 80%"));
  assert.doesNotMatch(text, /NaN|undefined|\[object|null/);
});

test("a design with no run says so and shows no figures; a run for another revision is stated plainly", () => {
  const none = flat(build(F.report({ run: null })));
  assert.match(none, /No test result has been recorded for revision 4/);
  assert.doesNotMatch(none, /Predicted|Misses its targets|Meets its targets/);
  const other = F.report();
  other.run.matchesRevision = false;
  other.run.designRevision = 3;
  const t = flat(build(other));
  assert.match(t, /This result was recorded for revision 3, not revision 4/);
  assert.match(t, /Results are not drawn: the recorded run is for revision 3, not revision 4\./);
});

test("an AI-drafted design and a keyword-rules draft are marked as such, and the figures are said not to be AI output", () => {
  assert.match(flat(build(F.report({ source: "ai" }))), /AI-drafted by a hosted model, then reviewed and created by the owner\. The simulation figures below are not AI output\./);
  assert.match(textOf(build(F.report({ source: "scripted" }))), /Keyword-rules draft \(no AI\)/);
});

test("notes appear only when asked for, with the report's own scope wording", () => {
  assert.match(textOf(build(F.report(), { includeNotes: true })), /Decision \(revision 3, on Cache\): Keep the cache: reads dominate\./);
  assert.doesNotMatch(textOf(build(F.report(), { includeNotes: false })), /Keep the cache/);
});

test("every page has a footer with the design, revision, run, engine and page numbers", () => {
  const d = build(F.report());
  d.pages.forEach((p, i) => {
    const t = pageText(p);
    assert.ok(t.includes("Design 11111111-1111-4111-8111-111111111111 · revision 4 · run 22222222-2222-4222-8222-222222222222 · engine reference-port-v1"), "footer " + i);
    assert.ok(t.includes(`Page ${i + 1} of ${d.pages.length}`), "page number " + i);
    if (i > 0) assert.ok(t.includes("Classic three-tier web app"), "running header " + i);
  });
});

test("characters the font cannot draw are replaced, counted, and the page says so", () => {
  const d = build(F.report({ name: "বাংলা design", description: "Café ok" }));
  assert.ok(d.replaced >= 5);
  assert.ok(pageText(d.pages[0]).includes("Some characters could not be shown on this page."));
  assert.ok(!pageText(d.pages[1]).includes("Some characters could not be shown on this page.") || d.replaced > 5);
  assert.equal(build(F.report()).replaced, 0);
  assert.doesNotMatch(textOf(build(F.report())), /could not be shown/);
});

test("a long table continues on the next page with its header repeated, and no row is lost", () => {
  const graph = F.bigGraph(60, 6);
  const r = F.report({ graph, run: null });
  const d = build(r);
  const t = textOf(d);
  for (const n of graph.nodes) assert.ok(t.includes(n.label), n.label);
  assert.ok(d.pages.length >= 3);
  assert.ok(d.pages.filter((p) => pageText(p).includes("Component\n")).length >= 2, "header repeats");
});

test("a wide graph gets a landscape page; a huge one says so and leaves the details to the tables", () => {
  const wide = build(F.report({ graph: F.bigGraph(30, 8), run: null }));
  assert.ok(wide.pages.some((p) => p.width > p.height), "a landscape page");
  const huge = build(F.report({ graph: F.bigGraph(50, 25), run: null }));
  assert.match(textOf(huge), /Too many components to draw legibly on one page; see the component and connection tables that follow\./);
  assert.ok(huge.pages.every((p) => p.width < p.height), "no landscape page is made for something that cannot be read");
  assert.ok(!huge.pages.some((p) => p.ops.filter((o) => o.k === "text").length < 8), "no nearly empty page");
});

test("a design with no components is stated, not drawn", () => {
  assert.match(textOf(build(F.report({ graph: { nodes: [], edges: [] }, run: null }))), /The design has no components\./);
});

// ---------- the file ----------
test("the file parses, has the right pages and metadata, and its text contains the report's figures", async () => {
  const r = F.report();
  const { bytes, dossier } = await R.renderDossier(r, { includeNotes: true });
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), dossier.pages.length);
  assert.equal(doc.getTitle(), "Classic three-tier web app - revision 4 report");
  assert.equal(doc.getAuthor(), "StressFORGE".replace("FORGE", "Forge"));
  assert.match(doc.getSubject(), /not a measurement of real infrastructure/);
  assert.equal(dossier.fileName, "classic-three-tier-web-app-rev4-report.pdf");
  const text = await pdfText(bytes);
  for (const part of ["Classic three-tier web app", "Misses its targets", "1,842.07 ms", "40.9%", "App servers", "Page 1 of " + dossier.pages.length, "Model estimate, not a measurement of real infrastructure."]) assert.ok(text.includes(part), part);
  assert.doesNotMatch(text, /NaN|undefined|\[object/);
  assert.ok(bytes.length > 1500);
});

test("the same report gives the same file, byte for byte", async () => {
  const a = await R.renderDossier(F.report(), { includeNotes: true });
  const b = await R.renderDossier(F.report(), { includeNotes: true });
  assert.equal(Buffer.compare(Buffer.from(a.bytes), Buffer.from(b.bytes)), 0);
});

test("a name the font cannot draw still gives a valid file", async () => {
  const { bytes } = await R.renderDossier(F.report({ name: "বাংলা system → ok" }), { includeNotes: true });
  await PDFDocument.load(bytes);
  assert.match(await pdfText(bytes), /\?{5} system \? ok/);
});

// ---- Settings inside the diagram boxes ----------------------------------------------------------------------------------------
const S = require("../src/lib/dossier/settings.ts");
const SETTINGS_GRAPH = {
  nodes: [
    F.NODE("n1", "Users", "client", 40, 228, { region: "us-east" }),
    F.NODE("n2", "CDN", "cdn", 280, 120, { replicas: 2, capacity: 5000, latency: 15, hitRatio: 0.9 }),
    F.NODE("n3", "App servers", "app", 520, 228, { replicas: 3, capacity: 250, latency: 40, region: "us-east" }),
    F.NODE("n4", "Job queue", "queue", 520, 400, { maxDepth: 10000, capacity: 400 }),
  ],
  edges: [{ id: "e1", from: "n1", to: "n2" }, { id: "e2", from: "n1", to: "n3" }, { id: "e3", from: "n3", to: "n4" }],
};
// A wide design is drawn small, so its boxes are short and have to grow to carry settings; a wide-letter font makes four settings overflow one line.
const WIDE_GRAPH = { ...SETTINGS_GRAPH, nodes: [...SETTINGS_GRAPH.nodes, F.NODE("n5", "Replica", "replica", 1000, 228, { replicas: 2, capacity: 900 })] };
const wideFont = (text, size) => text.length * size * 0.62;
const textsOf = (drawn) => drawn.ops.filter((o) => o.k === "text").map((o) => o.text);
const borderOf = (drawn) => drawn.ops.filter((o) => o.k === "rect" && o.fill === 1);
const overlap = (a, b) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;

test("the short settings use the report's own formatting, one item each, in a fixed order, and ignore anything that is not a number", () => {
  assert.deepEqual(S.compactTokens({ hitRatio: 0.9, latency: 15, capacity: 5000, replicas: 2, region: "us-east" }), ["2x", "cap 5,000", "15ms", "hit 90%"]);
  assert.deepEqual(S.compactTokens({ maxDepth: 10000, share: 0.25 }), ["share 0.25", "depth 10,000"]);
  assert.deepEqual(S.compactTokens({ region: "us-east", capacity: "lots", replicas: null }), []);
  assert.deepEqual(S.compactTokens(undefined), []);
  assert.equal(S.compactSettings({ replicas: 3, capacity: 250, latency: 40 }), "3x  cap 250  40ms");
  assert.equal(S.compactSettings({}), "");
  // The full wording of the Components table is unchanged, and both read the same numbers.
  assert.equal(S.propertyText({ replicas: 1, capacity: 600, latency: 12 }), "1 copy, capacity 600, latency 12 ms");
  assert.equal(S.propertyText({}), "defaults");
  assert.equal(M.propertyText({ replicas: 3 }), "3 copies");
});

test("settings are packed onto as few lines as fit, in order, without splitting an item", () => {
  const w = (text) => F.fake(text, 5, false);
  assert.deepEqual(D.wrapTokens([], 100, 5, F.fake), []);
  assert.deepEqual(D.wrapTokens(["2x"], 1, 5, F.fake), ["2x"], "a single item always gets a line, even if it is wider than the box");
  const tokens = ["2x", "cap 5,000", "15ms", "hit 90%"];
  const wide = D.wrapTokens(tokens, 10000, 5, F.fake);
  assert.deepEqual(wide, ["2x  cap 5,000  15ms  hit 90%"]);
  const narrow = D.wrapTokens(tokens, w("2x  cap 5,000  15ms") + 0.5, 5, F.fake);
  assert.deepEqual(narrow, ["2x  cap 5,000  15ms", "hit 90%"]);
  assert.deepEqual(narrow.join("  ").split("  "), tokens, "nothing lost, nothing reordered");
});

test("each box carries its own settings, nothing is cut short, a component without settings gets no line, and the legend still clears the boxes", () => {
  const drawn = D.drawDiagram(F.report({ graph: SETTINGS_GRAPH }), { x: 40, y: 80, w: 515, h: 600 }, F.fake);
  assert.equal(drawn.settings, true);
  const texts = textsOf(drawn);
  assert.ok(texts.includes("3x  cap 250  40ms"));
  assert.ok(texts.includes("cap 400  depth 10,000"));
  const cdn = texts.filter((t) => /^(2x|hit 90%)/.test(t) || /cap 5,000/.test(t));
  assert.equal(cdn.join(" ").replace(/\s+/g, " "), "2x cap 5,000 15ms hit 90%", "the four CDN settings are all there, wrapped if need be");
  assert.equal(texts.some((t) => t.endsWith("...")), false, "no setting is cut off");
  assert.equal(texts.filter((t) => /cap|\dx/.test(t)).length >= 3, true);
  // The client has only a region, which already has its place in the box: it gets no settings line.
  assert.equal(texts.filter((t) => /^(cap|hit|depth|\d+x)/.test(t) && t.includes("us-east")).length, 0);
  const rects = borderOf(drawn);
  assert.equal(Math.max(...rects.map((r) => r.y + r.h)) <= 80 + drawn.height + 0.01, true, "the drawing's height covers the grown boxes");
  assert.equal(Math.min(...rects.map((r) => r.y)) >= 80 - 0.01, true);
});

test("boxes never overlap, with or without settings", () => {
  for (const graph of [SETTINGS_GRAPH, F.THREE_TIER, F.bigGraph(12, 4)]) {
    const drawn = D.drawDiagram(F.report({ graph }), { x: 0, y: 0, w: 515, h: 700 }, F.fake);
    if (!drawn.legible) continue;
    const rects = borderOf(drawn);
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) assert.equal(overlap(rects[i], rects[j]), false, `boxes ${i} and ${j}`);
  }
});

test("when the boxes above and below are too close to grow, or the page has no height to spare, the diagram is exactly as it was and says so", () => {
  const tight = { nodes: [F.NODE("a", "Front", "app", 0, 0, { replicas: 2, capacity: 100 }), F.NODE("b", "Back", "db", 0, 40, { replicas: 1, capacity: 50 })], edges: [{ id: "e", from: "a", to: "b" }] };
  const r = F.report({ graph: tight });
  const cramped = D.drawDiagram(r, { x: 0, y: 0, w: 515, h: 600 }, F.fake);
  assert.equal(cramped.settings, false);
  assert.equal(textsOf(cramped).some((t) => /cap|\dx/.test(t)), false);
  // A wide design is drawn small, so its boxes are short and would have to grow: with no spare height they do not.
  const wide = F.report({ graph: { ...SETTINGS_GRAPH, nodes: [...SETTINGS_GRAPH.nodes, F.NODE("n5", "Replica", "replica", 1000, 228, { replicas: 2, capacity: 900 })] } });
  const fit = D.fitScale(wide, { w: 515, h: 600 });
  assert.equal(fit.scale < 0.6, true, "the wide design is drawn small");
  assert.equal(D.drawDiagram(wide, { x: 0, y: 0, w: 515, h: 600 }, F.fake).settings, true, "with room, the boxes grow and carry settings");
  const noRoom = D.drawDiagram(wide, { x: 0, y: 0, w: 515, h: fit.height * fit.scale }, F.fake);
  assert.equal(noRoom.settings, false, "a page with no spare height does not get taller boxes");
  const plain = F.report({ graph: { nodes: [F.NODE("a", "A", "lb", 0, 0), F.NODE("b", "B", "gateway", 300, 0, { region: "eu-west" })], edges: [] } });
  assert.equal(D.drawDiagram(plain, { x: 0, y: 0, w: 515, h: 600 }, F.fake).settings, false, "nothing to show, nothing drawn");
  // The caption tells the truth either way, and the table is still the full list.
  const withLine = textsOfDossier(M.buildDossier(F.report({ graph: SETTINGS_GRAPH }), { includeNotes: true }, F.fake));
  assert.match(withLine, /main settings \(3x = three copies, cap = capacity/);
  const without = textsOfDossier(M.buildDossier(r, { includeNotes: true }, F.fake));
  assert.doesNotMatch(without, /main settings/);
  assert.match(without, /Components table lists every setting/);
});

function textsOfDossier(dossier) {
  return dossier.pages.flatMap((p) => p.ops.filter((o) => o.k === "text").map((o) => o.text)).join(" ");
}

test("a settings line in the diagram never changes the Components table", () => {
  const withSettings = build(F.report({ graph: SETTINGS_GRAPH }));
  const rows = withSettings.pages.flatMap((p) => p.ops.filter((o) => o.k === "text").map((o) => o.text));
  assert.ok(rows.includes("2 copies, capacity 5,000, latency 15 ms, hit ratio 90%") || rows.some((t) => t.startsWith("2 copies, capacity 5,000")), "the table keeps the long wording");
});


test("on a wide design the boxes grow to carry their settings, the grown height is reported, and four settings wrap rather than being cut", () => {
  const r = F.report({ graph: WIDE_GRAPH });
  const box = { x: 40, y: 80, w: 515, h: 600 };
  const fit = D.fitScale(r, box);
  assert.equal(fit.scale < 0.6, true, "drawn small");
  const drawn = D.drawDiagram(r, box, wideFont);
  assert.equal(drawn.settings, true);
  const rects = borderOf(drawn);
  const boxHeights = rects.map((x) => x.h);
  assert.equal(Math.min(...boxHeights) > 60 * fit.scale + 0.5, true, "every box is taller than the plain box");
  assert.equal(Math.max(...rects.map((x) => x.y + x.h)) <= box.y + drawn.height + 0.01, true, "the reported height includes the grown boxes, so the legend sits below them");
  assert.equal(drawn.height > fit.height * fit.scale, true);
  const texts = textsOf(drawn);
  assert.equal(texts.some((t) => t.endsWith("...")), false, "nothing is cut short");
  const cdn = texts.filter((t) => t === "2x  cap 5,000  15ms" || t === "hit 90%" || t === "2x  cap 5,000" || t === "15ms  hit 90%");
  assert.equal(cdn.length >= 2, true, "the CDN's four settings are on two lines");
  assert.equal(texts.join("|").includes("2x  cap 5,000  15ms  hit 90%"), false, "not squeezed onto one line");
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) assert.equal(overlap(rects[i], rects[j]), false);
});

// ---- Redesigned Executive Dossier Regressions ---------------------------------------------------------------------------------
test("input report is never mutated by buildDossier or renderDossier", async () => {
  const r = F.report();
  const snapshot = JSON.stringify(r);
  build(r);
  assert.equal(JSON.stringify(r), snapshot, "buildDossier must not mutate input");
  await R.renderDossier(r, { includeNotes: true });
  assert.equal(JSON.stringify(r), snapshot, "renderDossier must not mutate input");
});

test("PDF stream emits RGB color, rounded Bezier corners, dashed lines, graphics-state isolation, and legacy grayscale compatibility", async () => {
  const { bytes } = await R.renderDossier(F.report(), { includeNotes: true });
  const stream = await pdfStreams(bytes);
  assert.match(stream, /\brg\b|\bRG\b/, "RGB color operators present");
  assert.match(stream, /\bc\b/, "cubic Bezier rounded-corner operators present");
  assert.match(stream, /\[\s*\d+(?:\.\d+)?\s+\d+(?:\.\d+)?\s*\]\s*0\s*d\b/, "dashed line pattern present");
  assert.match(stream, /\bq\b[\s\S]*\bQ\b/, "graphics state push/pop isolation present");

  // Legacy grayscale-only layout via shared renderPdfDocument still parses cleanly with grayscale operators.
  const legacy = {
    title: "Legacy grayscale test",
    fileName: "legacy.pdf",
    replaced: 0,
    pages: [
      {
        width: 595,
        height: 842,
        replaced: 0,
        ops: [
          { k: "rect", x: 40, y: 60, w: 200, h: 40, width: 1, fill: 0.9, gray: 0.2 },
          { k: "line", x1: 40, y1: 120, x2: 240, y2: 120, width: 0.8, gray: 0.3, dash: [3, 2] },
          { k: "text", x: 50, y: 85, size: 10, text: "Grayscale OK", bold: true, gray: 0 },
        ],
      },
    ],
  };
  const { bytes: legacyBytes } = await R.renderPdfDocument(() => legacy, "2027-01-02T00:00:00.000Z", "Legacy check");
  const legacyDoc = await PDFDocument.load(legacyBytes);
  assert.equal(legacyDoc.getPageCount(), 1);
  assert.match(await pdfText(legacyBytes), /Grayscale OK/);
});

test("passing, strained, failing, all-idle, missing-bottleneck, pending, failed, limits-only, and mismatched-revision states render truthfully", () => {
  // Passing
  const passSim = F.simulation(F.THREE_TIER, {
    verdict: "pass",
    p50: 15,
    p95: 120,
    p99: 180,
    errorRate: 0.001,
    throughput: 1998,
    sloMet: true,
    bottleneck: { label: "App servers", type: "app", rho: 0.55 },
    components: F.THREE_TIER.nodes.map((n) => F.component(n, n.type === "client" ? { rho: 0, status: "idle" } : { rho: 0.55, status: "ok" })),
  });
  const passText = flat(build(F.report({ run: { ...F.report().run, simulation: passSim } })));
  assert.match(passText, /PASS.*Meets its targets/);
  assert.match(passText, /0\.4× the target/);

  // Strained
  const strainedSim = F.simulation(F.THREE_TIER, {
    verdict: "strained",
    p50: 30,
    p95: 255,
    p99: 295,
    errorRate: 0.002,
    throughput: 1996,
    sloMet: true,
    bottleneck: { label: "Database", type: "db", rho: 0.82 },
    components: F.THREE_TIER.nodes.map((n) => F.component(n, n.id === "n5" ? { rho: 0.82, status: "warn" } : n.type === "client" ? { rho: 0, status: "idle" } : { rho: 0.4, status: "ok" })),
  });
  const strainedText = flat(build(F.report({ run: { ...F.report().run, simulation: strainedSim } })));
  assert.match(strainedText, /STRAINED.*Strained: close to its limits/);

  // All-idle + missing bottleneck
  const idleSim = F.simulation(F.THREE_TIER, {
    verdict: "pass",
    p50: 0,
    p95: 0,
    p99: 0,
    errorRate: 0,
    throughput: 0,
    sloMet: true,
    bottleneck: null,
    components: F.THREE_TIER.nodes.map((n) => F.component(n, { peak: 0, rho: 0, status: "idle", errors: 0 })),
  });
  const idleText = flat(build(F.report({ run: { ...F.report().run, simulation: idleSim } })));
  assert.match(idleText, /None identified/);
  assert.match(idleText, /All components are idle \(0\.0% utilization\)/);

  // Pending
  const pendingText = flat(build(F.report({ run: { ...F.report().run, status: "pending", simulation: null } })));
  assert.match(pendingText, /PENDING.*still running/);
  assert.doesNotMatch(pendingText, /p95 LATENCY/);

  // Failed
  const failedText = flat(build(F.report({ run: { ...F.report().run, status: "failed", simulation: null, failure: { code: "TIMEOUT", message: "engine timed out" } } })));
  assert.match(failedText, /FAILED.*engine timed out/);
  assert.doesNotMatch(failedText, /p95 LATENCY/);

  // Mismatched revision: stale metrics must NOT appear in KPIs, charts, or diagram
  const mismatch = F.report();
  mismatch.run.matchesRevision = false;
  mismatch.run.designRevision = 2;
  const mismatchText = flat(build(mismatch));
  assert.match(mismatchText, /STALE RUN/);
  assert.match(mismatchText, /recorded for revision 2, not revision 4/);
  assert.doesNotMatch(mismatchText, /1,842\.07 ms/);
  assert.doesNotMatch(mismatchText, /over limit 167\.0%/);
});

test("threshold boundaries (70%, 75%, 100%), over-capacity values (>100%), zero targets, tiny nonzero errors, and invalid capacity", () => {
  // Exact 70% strict boundary: peak = 420, cap = 600 => 1 replica is 70.0% (NOT < 70%), so strict <70% requires 2 replicas.
  assert.equal(A.replicasForStrict70(420, 600), 2);
  // Just below 70%: peak = 419.9, cap = 600 => 69.98% < 70%, so 1 replica suffices.
  assert.equal(A.replicasForStrict70(419.9, 600), 1);
  // Exact multiple with binary-float edge: 2.1 / (0.7 * 3) = 1.0 => strict <70% requires 2 replicas.
  assert.equal(A.replicasForStrict70(2.1, 3), 2);
  // Invalid / zero demand or capacity returns null.
  assert.equal(A.replicasForStrict70(0, 600), null);
  assert.equal(A.replicasForStrict70(100, 0), null);
  assert.equal(A.replicasForStrict70(100, NaN), null);

  // Near-threshold precision avoids misleading rounding across 70%, 75%, 100%
  assert.equal(A.formatPercent(0.7496), "74.96%");
  assert.equal(A.formatPercent(0.9996), "99.96%");
  assert.equal(A.formatPercent(0.75), "75.0%");
  assert.equal(A.formatPercent(1.0), "100.0%");
  assert.equal(A.formatPercent(2.0), "200.0%");

  // Tiny nonzero error rates never round to a misleading 0.0% or +0.0 pp
  assert.notEqual(A.formatPercent(0.00001), "0.0%");
  assert.equal(A.formatPercent(0.0004), "0.04%");
  assert.notEqual(A.formatPpDelta(0.01001, 0.01), "+0.0 pp");
  assert.equal(A.formatPpDelta(0.025, 0.01), "+1.5 pp");

  // Zero p95 target omits ratio cleanly without NaN/Infinity
  assert.equal(A.formatTargetRatio(100, 0), null);
  const zeroTargetReport = F.report();
  zeroTargetReport.run.simulation.p95Target = 0;
  zeroTargetReport.run.simulation.errorBudget = 0;
  zeroTargetReport.run.simulation.errorRate = 0.00005;
  const ztText = flat(build(zeroTargetReport));
  assert.doesNotMatch(ztText, /NaN|Infinity/);
  assert.match(ztText, /Target ratio unavailable/);
  assert.match(ztText, /0\.005%/);

  // Utilization > 100% (e.g. 200.0%) preserved verbatim in utilization chart even when bar is capped
  const chart = C.drawUtilizationChart(
    [F.component(F.NODE("a", "Checkout App Server", "app", 0, 0), { rho: 2.0, status: "fail", peak: 3600 })],
    { x: 40, y: 80, w: 250, h: 120 },
    F.fake,
  );
  const chartTexts = chart.ops.filter((o) => o.k === "text").map((o) => o.text);
  assert.ok(chartTexts.includes("200.0%"), "exact 200.0% value preserved");
  assert.ok(chartTexts.includes("75%") && chartTexts.includes("100%"), "75% and 100% markers present");

  // Exceeding 200-replica bound is reported explicitly without recommending >200 replicas as feasible
  const hugeDemand = F.report({
    graph: { nodes: [F.NODE("a", "Hot Service", "app", 0, 0, { replicas: 1, capacity: 10 })], edges: [] },
  });
  hugeDemand.run.simulation = F.simulation(hugeDemand.graph, {
    bottleneck: { label: "Hot Service", type: "app", rho: 500 },
    components: [F.component(hugeDemand.graph.nodes[0], { peak: 5000, rho: 500, status: "fail" })],
  });
  const hugeEst = A.buildCapacityEstimate(hugeDemand, A.matchComponentResults(hugeDemand));
  assert.equal(hugeEst.exceedsMaxReplicas, true);
  assert.match(flat(build(hugeDemand)), /exceeds the supported 200-replica bound/);

  // Invalid capacity (<= 0) omits capacity estimate cleanly
  const badCap = F.report({
    graph: { nodes: [F.NODE("a", "Bad Cap", "app", 0, 0, { replicas: 1, capacity: 0 })], edges: [] },
  });
  badCap.run.simulation = F.simulation(badCap.graph, {
    bottleneck: { label: "Bad Cap", type: "app", rho: 2 },
    components: [F.component(badCap.graph.nodes[0], { peak: 100, rho: 2, status: "fail" })],
  });
  assert.equal(A.buildCapacityEstimate(badCap, A.matchComponentResults(badCap)), null);
});

test("all three Limits states render distinctly, and notReachedWithinRange never claims a proven breaking point", () => {
  const baseLim = { runId: "33333333-3333-4333-8333-333333333333", createdAt: "2026-11-03T11:00:00.000Z" };

  const foundText = flat(
    build(
      F.report({
        limits: { ...baseLim, state: "found", passingRps: 1200, failingRps: 1350, headroom: 1.5, firstComponent: "Database", cause: "both" },
      }),
    ),
  );
  assert.match(foundText, /FOUND.*passes at 1,200 rps and fails at 1,350 rps/);
  assert.match(foundText, /First saturating component: Database/);
  assert.doesNotMatch(foundText, /Theoretical capacity estimate/);

  const minFailText = flat(
    build(
      F.report({
        limits: { ...baseLim, state: "failsAtMinimumLoad", passingRps: null, failingRps: null, headroom: null, firstComponent: "App servers", cause: "latency" },
      }),
    ),
  );
  assert.match(minFailText, /MIN LOAD FAIL.*already misses its targets at the lowest load tested/);

  const openText = flat(
    build(
      F.report({
        limits: { ...baseLim, state: "notReachedWithinRange", passingRps: null, failingRps: null, headroom: 3.25, firstComponent: "Cache", cause: null },
      }),
    ),
  );
  assert.match(openText, /LOWER BOUND.*did not fail within the tested search range/);
  assert.match(openText, /lower bound, not a proven breaking point/);
});

test("full five-node long names (Flash Sale Shopping, Checkout App Server) remain legible in diagram, no invented edge flows, timeline disclaimer filtered, and footer/header clearance holds", () => {
  const fiveNode = {
    nodes: [
      F.NODE("c1", "Flash Sale Shopping", "client", 40, 180, { region: "us-east" }),
      F.NODE("lb1", "Edge Load Balancer", "lb", 240, 180, { replicas: 2, capacity: 20000, region: "us-east" }),
      F.NODE("app1", "Checkout App Server", "app", 440, 180, { replicas: 3, capacity: 600, region: "us-east" }),
      F.NODE("cache1", "Session & Cart Cache", "cache", 640, 70, { replicas: 2, hitRatio: 0.8 }),
      F.NODE("db1", "Orders Primary Database", "db", 640, 290, { replicas: 1, capacity: 1800, region: "eu-west" }),
    ],
    edges: [
      { id: "e1", from: "c1", to: "lb1" },
      { id: "e2", from: "lb1", to: "app1" },
      { id: "e3", from: "app1", to: "cache1" },
      { id: "e4", from: "app1", to: "db1" },
    ],
  };
  const r = F.report({
    graph: fiveNode,
    limitations: [
      "These numbers come from a simplified queueing model of your design, not from measuring a real system.",
      "The load-over-time chart, where shown, is an illustrative sample, not a recording.",
    ],
  });
  r.run.simulation = F.simulation(fiveNode, {
    p95: 3000,
    p95Target: 300,
    errorRate: 0.025,
    errorBudget: 0.01,
    throughput: 1755,
    bottleneck: { label: "Checkout App Server", type: "app", rho: 2.0 },
    components: [
      F.component(fiveNode.nodes[0], { peak: 3600, rho: 0, status: "idle" }),
      F.component(fiveNode.nodes[1], { peak: 3600, rho: 0.09, status: "ok" }),
      F.component(fiveNode.nodes[2], { peak: 3600, rho: 2.0, status: "fail", errors: 0.022 }),
      F.component(fiveNode.nodes[3], { region: "", peak: 2340, rho: 0.04, status: "ok" }),
      F.component(fiveNode.nodes[4], { region: "eu-west", peak: 1512, rho: 0.84, status: "warn", errors: 0.003 }),
    ],
  });
  // Test saved vs recorded traffic mismatch warning too
  r.traffic = { ...F.TRAFFIC, rps: 1200 };
  r.run.traffic = { ...F.TRAFFIC, rps: 1800, burst: 2.0 };

  const d = build(r);
  const full = flat(d);

  // Full names present in Page 1 diagram (wrapped across lines, never shortened to ellipsis on standard 5-node graph)
  const p1Text = pageText(d.pages[0]).replace(/\n/g, " ");
  assert.match(p1Text, /Flash Sale Shopping/);
  assert.match(p1Text, /Checkout App Server/);
  assert.match(p1Text, /10\.0× the target/);
  assert.match(p1Text, /\+1\.5 pp/);

  // Saved vs recorded traffic warning preserved
  assert.match(full, /traffic saved with this revision differs from the traffic the result was recorded at/);
  // Connections show explicit Unknown region and never invent edge RPS
  assert.match(full, /Not recorded/);
  assert.match(full, /Unknown/);
  // Timeline-only disclaimer omitted while keeping real queueing limitation
  assert.doesNotMatch(full, /load-over-time chart/);
  assert.match(full, /simplified queueing model/);

  // Structural layout invariants on every page: single footer, no blank pages, top brand clearance (>=32), bottom clearance
  assert.ok(d.pages.length >= 2 && d.pages.length <= 4, `expected 2-4 pages, got ${d.pages.length}`);
  d.pages.forEach((p, idx) => {
    const texts = p.ops.filter((o) => o.k === "text");
    assert.ok(texts.length >= 6, `no blank page ${idx + 1}`);
    const pageNums = texts.filter((o) => /^Page \d+ of \d+$/.test(o.text));
    assert.equal(pageNums.length, 1, `exactly one page footer on page ${idx + 1}`);
    assert.equal(pageNums[0].text, `Page ${idx + 1} of ${d.pages.length}`);
    for (const op of texts) {
      assert.ok(op.y - op.size >= 32, `text "${op.text}" intrudes into top brand band on page ${idx + 1}`);
      assert.ok(op.y <= p.height - 20, `text "${op.text}" intrudes into bottom brand credit on page ${idx + 1}`);
    }
  });
});
