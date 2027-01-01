const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { chromium } = require("@playwright/test");

const WEB_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(WEB_ROOT, "..");
const OUT_DIR = path.join(REPO_ROOT, "docs", "audit", "assistant-phase5-20261231");
const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const protoCss = fs.readFileSync(path.join(WEB_ROOT, "src/styles/proto.css"), "utf8");

function buildFixtureHtml() {
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>StressForge Assistant Phase 5 Isolated Browser Fixture</title>
  <style>
    ${protoCss}
    .fixture-badge {
      font: 600 11px var(--font-mono);
      padding: 4px 8px;
      border-radius: 6px;
      background: var(--accent-soft);
      color: var(--accent);
      border: 1px solid var(--accent-line);
    }
    .fixture-main {
      padding: 20px;
      max-width: 720px;
    }
    @media (max-width: 480px) {
      .fixture-badge, #btn-theme, #btn-account, #btn-signout { display: none; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="brand"><b>STRESSFORGE<span class="brand-period">.</span></b></div>
    <div class="topbar-right">
      <span class="fixture-badge" id="fixture-banner">SIMULATED TEST FIXTURE · OFFLINE</span>
      <button type="button" class="btn btn-ghost btn-sm" id="btn-theme">Toggle theme</button>
      <button type="button" class="btn btn-ghost btn-sm" id="btn-account">Account: Alice</button>
      <button type="button" class="btn btn-ghost btn-sm" id="btn-signout">Sign out</button>
      <button type="button" class="btn btn-ghost btn-sm" id="btn-chat" aria-label="AI assistant" aria-pressed="false">AI assistant</button>
    </div>
  </header>
  <main class="main fixture-main" id="main" tabindex="-1">
    <h1 class="h2">Isolated Browser Rehearsal (Phase 5)</h1>
    <p class="muted">Synthetic authentication + simulated POST /v1/ai/chat replies. No live Gemini calls.</p>
    <div id="nav-log" class="small muted" role="status"></div>
  </main>
  <div id="drawer-host"></div>

  <script>
    const VALID_LESSONS = new Set(["utilization","queues","p95","caching","replicas","load-balancing","cdn","regions"]);
    const STARTERS = ["What is p95?", "Should I add a cache?", "When should I add a queue?", "How do read replicas help?"];

    const state = {
      mode: new URLSearchParams(location.search).get("mode") || "simulated",
      open: false,
      signedIn: true,
      account: "user-a",
      draft: "",
      draftEdited: false,
      draftPreserved: false,
      messages: [],
      pending: null,
      error: null,
      seq: 0,
      controller: null,
      timer: null,
      opener: null,
    };

    const host = document.getElementById("drawer-host");
    const chatBtn = document.getElementById("btn-chat");

    function clearActive() {
      if (state.timer) { clearTimeout(state.timer); state.timer = null; }
      if (state.controller) { state.controller.abort(); state.controller = null; }
    }

    function resetConversation() {
      state.seq += 1;
      clearActive();
      state.messages = [];
      state.pending = null;
      state.error = null;
      state.draft = "";
      state.draftEdited = false;
      state.draftPreserved = false;
    }

    function validLesson(lesson) {
      if (typeof lesson !== "string") return null;
      const m = /^\\/learn\\/([a-z0-9-]+)$/.exec(lesson);
      return m && VALID_LESSONS.has(m[1]) ? lesson : null;
    }

    function openDrawer(opener) {
      if (!state.signedIn) return;
      state.open = true;
      state.opener = opener || document.activeElement;
      chatBtn.setAttribute("aria-pressed", "true");
      render();
      const input = document.getElementById("chat-input");
      if (input) input.focus();
    }

    function closeDrawer() {
      const wasOpen = state.open;
      state.open = false;
      chatBtn.setAttribute("aria-pressed", "false");
      render();
      if (wasOpen && state.opener && state.opener.isConnected) state.opener.focus();
    }

    async function sendCurrent() {
      if (state.mode !== "simulated" || state.pending) return;
      const trimmed = state.draft.trim().slice(0, 1000);
      if (!trimmed) return;
      const history = [];
      for (let i = 0; i < state.messages.length - 1; i += 2) {
        history.push({ question: state.messages[i].text, answer: state.messages[i + 1].answer });
      }
      const seq = ++state.seq;
      const controller = new AbortController();
      state.controller = controller;
      state.pending = trimmed;
      state.error = null;
      state.draftPreserved = false;
      state.draft = "";
      state.draftEdited = false;
      render();

      state.timer = setTimeout(() => {
        if (seq !== state.seq) return;
        state.seq += 1;
        clearActive();
        state.pending = null;
        state.error = "The assistant took too long to respond. Your draft is still in the box.";
        if (!state.draft.trim()) { state.draft = trimmed; state.draftEdited = true; }
        render();
      }, 10000);

      try {
        const res = await fetch("/v1/ai/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": "Bearer synthetic-token" },
          body: JSON.stringify({ message: trimmed, history: history.slice(-3) }),
          signal: controller.signal,
        });
        if (seq !== state.seq) return;
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error?.message || "Request failed");
        const data = json.data;
        clearActive();
        state.pending = null;
        state.messages.push({ role: "user", text: trimmed });
        state.messages.push({
          role: "assistant",
          kind: data.kind,
          answer: data.answer,
          sources: data.kind === "answer" ? (data.sources || []) : [],
          followUps: (data.followUps || []).slice(0, 2),
        });
        render();
      } catch (err) {
        if (seq !== state.seq) return;
        clearActive();
        state.pending = null;
        state.error = err.message || "Could not get a reply right now. Your draft is still in the box.";
        if (!state.draft.trim()) { state.draft = trimmed; state.draftEdited = true; }
        render();
      }
    }

    function stopCurrent() {
      if (!state.pending) return;
      const saved = state.pending;
      state.seq += 1;
      clearActive();
      state.pending = null;
      state.error = "Request stopped. Your draft is still in the box.";
      if (!state.draft.trim()) { state.draft = saved; state.draftEdited = true; }
      render();
    }

    function pickSuggestion(q) {
      if (state.draftEdited && state.draft.trim().length > 0) {
        state.draftPreserved = true;
      } else {
        state.draft = q;
        state.draftEdited = false;
        state.draftPreserved = false;
      }
      render();
      const input = document.getElementById("chat-input");
      if (input) input.focus();
    }

    function esc(s) {
      return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
    }

    function render() {
      if (!state.open || !state.signedIn) { host.innerHTML = ""; return; }
      const canSend = state.mode === "simulated";
      const isEmpty = state.messages.length === 0 && !state.pending;
      const showNew = state.messages.length > 0 || !!state.pending || !!state.error;
      const lastIdx = state.messages.length - 1;

      const msgsHtml = state.messages.map((m, idx) => {
        if (m.role === "user") {
          return \`<div class="ai-msg user"><div class="who">You</div><div class="body">\${esc(m.text)}</div></div>\`;
        }
        const seenLessons = new Set();
        const sourcesHtml = (m.kind === "answer" && m.sources.length > 0)
          ? \`<details class="ai-sources"><summary class="ai-sources-toggle">Sources (\${m.sources.length})</summary><ul class="ai-source-list">\${m.sources.map((s) => {
              const lesson = validLesson(s.lesson);
              const showLink = lesson && !seenLessons.has(lesson);
              if (showLink) seenLessons.add(lesson);
              return \`<li class="ai-source-item"><div class="ai-source-title">\${esc(s.title)}</div><p class="ai-source-excerpt">\${esc(s.excerpt)}</p>\${showLink ? \`<a class="ai-source-link" href="\${esc(lesson)}">Read lesson</a>\` : ""}</li>\`;
            }).join("")}</ul></details>\`
          : "";
        const followUpsHtml = (!state.pending && idx === lastIdx && m.followUps.length > 0)
          ? \`<div class="stack ai-followups" aria-label="Suggested follow-up questions"><div class="small muted">Follow-up questions</div><div class="row tight">\${m.followUps.map((f) => \`<button type="button" class="chip ai-followup" data-pick="\${esc(f)}">\${esc(f)}</button>\`).join("")}</div></div>\`
          : "";
        return \`<div class="ai-msg assistant"><div class="who">StressForge Assistant · Simulated</div><div class="body">\${esc(m.answer)}</div><div class="row tight ai-msg-actions"><button type="button" class="btn btn-ghost btn-sm ai-action-btn" data-copy="\${idx}" aria-label="Copy answer">Copy answer</button></div>\${sourcesHtml}\${followUpsHtml}</div>\`;
      }).join("");

      host.innerHTML = \`
        <aside class="drawer ai-chat-drawer" aria-label="StressForge Assistant">
          <div class="drawer-h">
            <h2 class="h3 grow">StressForge Assistant</h2>
            \${showNew ? '<button type="button" class="btn btn-ghost btn-sm" id="btn-new-chat" aria-label="New chat">New chat</button>' : ""}
            <button type="button" class="btn btn-ghost icon btn-sm" id="btn-close-chat" aria-label="Close chat">✕</button>
          </div>
          <div class="drawer-b" id="chat-body">
            <div class="ai-msgs">
              \${!canSend ? '<div class="note" id="chat-status"><div>Live chat is off. You can draft a question here or browse written answers in Concept Help.</div><div><button type="button" class="btn btn-sm" id="btn-concept">Open offline Concept Help</button></div></div>' : ""}
              \${isEmpty ? \`<div class="stack ai-starters"><div class="small muted">Suggested questions</div><div class="row tight">\${STARTERS.map((q) => \`<button type="button" class="chip ai-followup" data-pick="\${esc(q)}">\${esc(q)}</button>\`).join("")}</div></div>\` : ""}
              \${msgsHtml}
              \${state.pending ? \`<div class="ai-msg user"><div class="who">You</div><div class="body">\${esc(state.pending)}</div></div><div class="ai-msg assistant" role="status"><div class="who">StressForge Assistant</div><div class="body muted">Thinking…</div></div>\` : ""}
              \${state.error ? \`<div class="note" role="alert">\${esc(state.error)}</div>\` : ""}
            </div>
          </div>
          <div class="drawer-f stack">
            \${state.draftPreserved ? '<div role="status" class="small muted">Kept your current draft. Clear the box to insert a suggestion.</div>' : ""}
            <form class="ai-input" id="chat-form">
              <input id="chat-input" class="input" aria-label="Draft a chat question" maxLength="1000" placeholder="\${canSend ? "Ask about StressForge concepts…" : "Draft a question…"}" value="\${esc(state.draft)}" />
              \${state.pending
                ? '<button type="button" class="btn btn-sm" id="btn-stop" aria-label="Stop">Stop</button>'
                : \`<button type="submit" class="btn btn-primary btn-sm" id="btn-send" aria-label="Send" \${!canSend || !state.draft.trim() ? "disabled" : ""}>Send</button>\`}
            </form>
            <div class="small muted">\${canSend ? "Simulated test fixture · conversation stays in this tab." : "Your draft stays in this tab until you sign out or reload."}</div>
          </div>
        </aside>\`;

      const body = document.getElementById("chat-body");
      if (body) body.scrollTop = body.scrollHeight;

      const closeBtn = document.getElementById("btn-close-chat");
      if (closeBtn) closeBtn.onclick = closeDrawer;
      const newBtn = document.getElementById("btn-new-chat");
      if (newBtn) newBtn.onclick = () => { resetConversation(); render(); document.getElementById("chat-input")?.focus(); };
      const stopBtn = document.getElementById("btn-stop");
      if (stopBtn) stopBtn.onclick = stopCurrent;
      const form = document.getElementById("chat-form");
      if (form) form.onsubmit = (e) => { e.preventDefault(); sendCurrent(); };
      const input = document.getElementById("chat-input");
      if (input) input.oninput = (e) => {
        state.draft = e.target.value;
        state.draftEdited = state.draft.trim().length > 0;
        state.draftPreserved = false;
        const send = document.getElementById("btn-send");
        if (send) send.disabled = !canSend || !state.draft.trim();
      };
      host.querySelectorAll("[data-pick]").forEach((btn) => {
        btn.onclick = () => pickSuggestion(btn.getAttribute("data-pick"));
      });
      host.querySelectorAll("a.ai-source-link").forEach((a) => {
        a.onclick = (e) => { e.preventDefault(); document.getElementById("nav-log").textContent = "Navigated to " + a.getAttribute("href"); };
      });
    }

    chatBtn.onclick = () => state.open ? closeDrawer() : openDrawer(chatBtn);
    document.getElementById("btn-theme").onclick = () => {
      document.documentElement.dataset.theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    };
    document.getElementById("btn-account").onclick = () => {
      state.account = state.account === "user-a" ? "user-b" : "user-a";
      document.getElementById("btn-account").textContent = state.account === "user-a" ? "Account: Alice" : "Account: Bob";
      resetConversation();
      render();
    };
    document.getElementById("btn-signout").onclick = () => {
      state.signedIn = false;
      resetConversation();
      closeDrawer();
    };
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && state.open) closeDrawer();
    });
  </script>
</body>
</html>`;
}

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const html = buildFixtureHtml();
  let slowMode = false;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
    if (req.method === "POST" && url.pathname === "/v1/ai/chat") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (slowMode) {
        await new Promise((r) => setTimeout(r, 4000));
      }
      const q = body.message.toLowerCase();
      let data;
      if (q.includes("last saved run")) {
        data = {
          kind: "clarification",
          answer: "I can't see your saved results. Open Results and share the metric, its value and unit, and the target or traffic level you want to compare.",
          sources: [],
          followUps: ["What is p95?", "Should I add a cache?"],
        };
      } else if (q.includes("what about writes")) {
        data = {
          kind: "answer",
          answer: "Writes still go to the primary database and must invalidate or update cached entries, so write-heavy workloads gain less from a read cache.\nConsider batching or a queue if write bursts saturate the database.",
          sources: [{ id: "cache-writes", title: "Cache writes", excerpt: "Write-heavy workloads see less benefit from caching because writes still hit the primary store.", lesson: "/learn/caching" }],
          followUps: ["When should I add a queue?"],
        };
      } else if (q.includes("cache")) {
        data = {
          kind: "answer",
          answer: "Add a cache when repeated reads hit the same hot records and the database is the bottleneck.\nCheck hit rate and invalidation cost before adding one.",
          sources: [{ id: "cache", title: "When should I add a cache?", excerpt: "Caches absorb repeated reads before they reach the database.", lesson: "/learn/caching" }],
          followUps: ["What about writes?", "How do read replicas help?"],
        };
      } else if (q.includes("error-trigger")) {
        res.writeHead(429, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { code: "RATE_LIMITED", message: "Daily chat limit reached. Try again later or browse offline Concept Help." } }));
        return;
      } else {
        data = {
          kind: "answer",
          answer: "p95 is the 95th percentile latency: 95% of requests finish at or below this time, while the slowest 5% take longer.\nWatch p95 under load because queueing delay makes tail latency climb steeply near saturation.\n" + "unbroken_metric_identifier_".repeat(5),
          sources: [{ id: "p95", title: "What is p95?", excerpt: "Ninety-five percent of requests finish at or below p95 latency.", lesson: "/learn/p95" }],
          followUps: ["Why does p95 spike under load?", "Should I add a cache?"],
        };
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data }));
      return;
    }
    res.writeHead(404).end();
  });

  await new Promise((resolve) => server.listen(0, "localhost", resolve));
  const { port } = server.address();
  const baseUrl = `http://localhost:${port}`;

  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
  const results = [];

  try {
    // 1. Desktop light: Grounded p95 answer + source expansion + lesson nav + Escape focus restore.
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await page.goto(`${baseUrl}/?mode=simulated`);
    await page.getByRole("button", { name: "AI assistant" }).click();
    await page.getByLabel("Draft a chat question").fill("What is p95?");
    await page.getByRole("button", { name: "Send" }).click();
    await page.locator("details.ai-sources summary").click();
    await page.locator("a.ai-source-link").waitFor({ state: "visible" });
    assert.equal(await page.locator("a.ai-source-link").getAttribute("href"), "/learn/p95");
    await page.screenshot({ path: path.join(OUT_DIR, "01-grounded-p95-answer.png") });
    await page.locator("a.ai-source-link").click();
    assert.equal(await page.locator("#nav-log").textContent(), "Navigated to /learn/p95");
    results.push("desktop-light-p95-sources-nav: PASS");

    // Verify Escape restores focus to AI assistant opener.
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "btn-chat");
    await page.getByRole("button", { name: "AI assistant" }).click();

    // 2. Desktop dark: Cache -> writes follow-up + draft preservation.
    await page.click("#btn-theme");
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
    await page.getByRole("button", { name: "New chat" }).click();
    await page.getByLabel("Draft a chat question").fill("Should I add a cache?");
    await page.getByRole("button", { name: "Send" }).click();
    await page.locator(".ai-followups button", { hasText: "What about writes?" }).waitFor({ state: "visible" });

    // Draft preservation check in real browser.
    await page.getByLabel("Draft a chat question").fill("My existing draft");
    await page.locator(".ai-followups button", { hasText: "What about writes?" }).click();
    assert.equal(await page.getByLabel("Draft a chat question").inputValue(), "My existing draft");
    await page.getByLabel("Draft a chat question").fill("");
    await page.locator(".ai-followups button", { hasText: "What about writes?" }).click();
    assert.equal(await page.getByLabel("Draft a chat question").inputValue(), "What about writes?");
    await page.getByRole("button", { name: "Send" }).click();
    await page.locator(".ai-msg.assistant", { hasText: "Writes still go to the primary database" }).waitFor({ state: "visible" });
    await page.screenshot({ path: path.join(OUT_DIR, "02-cache-writes-followup-dark.png") });
    results.push("desktop-dark-cache-writes-draft-preserve: PASS");

    // 3. Missing-results clarification (light theme).
    await page.click("#btn-theme");
    await page.getByRole("button", { name: "New chat" }).click();
    await page.getByLabel("Draft a chat question").fill("Why was my last saved run p95 so high?");
    await page.getByRole("button", { name: "Send" }).click();
    await page.locator(".ai-msg.assistant", { hasText: "I can't see your saved results" }).waitFor({ state: "visible" });
    assert.equal(await page.locator("details.ai-sources").count(), 0);
    await page.screenshot({ path: path.join(OUT_DIR, "03-missing-results-clarification.png") });
    results.push("desktop-light-clarification: PASS");

    // Stop, error recovery, account switch, sign-out.
    slowMode = true;
    await page.getByLabel("Draft a chat question").fill("Slow request to stop");
    await page.getByRole("button", { name: "Send" }).click();
    await page.getByRole("button", { name: "Stop" }).click();
    assert.equal(await page.getByLabel("Draft a chat question").inputValue(), "Slow request to stop");
    slowMode = false;

    await page.getByLabel("Draft a chat question").fill("error-trigger");
    await page.getByRole("button", { name: "Send" }).click();
    await page.locator('[role="alert"]', { hasText: "Daily chat limit reached" }).waitFor({ state: "visible" });
    assert.equal(await page.getByLabel("Draft a chat question").inputValue(), "error-trigger");

    await page.click("#btn-account");
    assert.equal(await page.locator(".ai-msg").count(), 0);
    results.push("stop-error-account-switch: PASS");

    // 4. Actual 200% browser zoom (light & dark) overflow check.
    for (const theme of ["light", "dark"]) {
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t;
        document.documentElement.style.zoom = "2";
      }, theme);
      const overflow = await page.evaluate(() => {
        const d = document.querySelector("aside.drawer");
        return {
          docOverflow: document.documentElement.scrollWidth > window.innerWidth + 2,
          drawerOverflow: d ? d.scrollWidth > d.clientWidth + 2 : false,
        };
      });
      assert.equal(overflow.drawerOverflow, false, `drawer must not overflow at 200% zoom (${theme})`);
    }
    await page.evaluate(() => { document.documentElement.style.zoom = "1"; });
    results.push("zoom-200-light-dark: PASS");

    // Sign-out clears drawer.
    await page.click("#btn-signout");
    assert.equal(await page.locator("aside.drawer").count(), 0);
    await ctx.close();

    // 5. Narrow mobile (390x844) screenshot + overflow check.
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobilePage = await mobileCtx.newPage();
    await mobilePage.goto(`${baseUrl}/?mode=simulated`);
    await mobilePage.getByRole("button", { name: "AI assistant" }).click();
    await mobilePage.getByLabel("Draft a chat question").fill("What is p95?");
    await mobilePage.getByRole("button", { name: "Send" }).click();
    await mobilePage.locator("details.ai-sources summary").click();
    const mobileOverflow = await mobilePage.evaluate(() => {
      const d = document.querySelector("aside.drawer");
      return {
        doc: document.documentElement.scrollWidth > window.innerWidth + 1,
        drawer: d ? d.scrollWidth > d.clientWidth + 1 : true,
      };
    });
    assert.equal(mobileOverflow.doc, false, "mobile narrow viewport must not overflow horizontally");
    assert.equal(mobileOverflow.drawer, false, "drawer must not overflow horizontally on 390px mobile");
    await mobilePage.screenshot({ path: path.join(OUT_DIR, "04-narrow-mobile-layout.png") });
    await mobileCtx.close();
    results.push("narrow-mobile-390x844: PASS");

    // 6. Disabled production state screenshot.
    const prodCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const prodPage = await prodCtx.newPage();
    await prodPage.goto(`${baseUrl}/?mode=production`);
    await prodPage.getByRole("button", { name: "AI assistant" }).click();
    await prodPage.getByLabel("Draft a chat question").fill("Explain p95");
    assert.equal(await prodPage.getByRole("button", { name: "Send" }).isDisabled(), true);
    await prodPage.screenshot({ path: path.join(OUT_DIR, "05-disabled-production-state.png") });
    await prodCtx.close();
    results.push("disabled-production-state: PASS");

    console.log("PHASE5_BROWSER_REHEARSAL_PASS:");
    for (const r of results) console.log(" -", r);
    console.log("Screenshots saved under:", OUT_DIR);
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

run().catch((err) => {
  console.error("PHASE5_BROWSER_REHEARSAL_FAIL:", err);
  process.exit(1);
});
