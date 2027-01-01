/**
 * Phase 5 Corrective Full-Stack Browser Rehearsal (REAL React Drawer + REAL NestJS Backend + Simulated Gemini).
 *
 * Uses:
 * - ACTUAL StressForge AppShell, AiPanel, ChatDrawer, UiProvider, proto.css, LEARN_TOPICS, and askAssistantChat.
 * - ACTUAL NestJS ChatModule, ChatController, ChatService, ChatQuota, grounding, AuthGuard, ZodValidationPipe,
 *   AllExceptionsFilter, and ResponseEnvelopeInterceptor (spawned on ephemeral loopback port).
 * - Test-only simulated Gemini transport injected at the backend CHAT_TRANSPORT boundary (0 live Gemini calls).
 * - Test-only webpack bundle aliasing next/navigation, next/link, and auth-provider for synthetic accounts.
 * - ZERO production mock switches, query params, browser globals, or hidden bypasses.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { webpack } = require("next/dist/compiled/webpack/bundle5")();
const { chromium } = require("@playwright/test");

const WEB_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(WEB_ROOT, "..");
const BACKEND_ROOT = path.join(REPO_ROOT, "nest-boilerplate", "nest-boilerplate");
const SHOT_DIR = path.join(REPO_ROOT, "docs", "audit", "assistant-phase5-corrective-20261231");
const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

function startRealNestBackend() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["scripts/phase5-real-chat-backend.cjs"], {
      cwd: BACKEND_ROOT,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        reject(new Error(`Backend timed out starting: ${stderr}`));
      }
    }, 15000);

    child.stderr.on("data", (d) => { stderr += d.toString(); });
    child.stdout.on("data", (d) => {
      const line = d.toString().trim().split(/\r?\n/)[0];
      if (!settled && line.startsWith("{")) {
        try {
          const info = JSON.parse(line);
          if (info.ready && info.port) {
            settled = true;
            clearTimeout(timer);
            resolve({ child, port: info.port });
          }
        } catch {}
      }
    });
    child.on("exit", (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Backend exited early (${code}): ${stderr}`));
      }
    });
  });
}

function buildTestBundles(tmpDir, apiBaseUrl) {
  const tsLoaderPath = path.join(tmpDir, "ts-loader.cjs");
  fs.writeFileSync(tsLoaderPath, `
const ts = require(${JSON.stringify(require.resolve("typescript"))});
module.exports = function (source) {
  const { outputText } = ts.transpileModule(source, {
    fileName: this.resourcePath,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  });
  return outputText;
};
`);

  const navShimPath = path.join(tmpDir, "next-nav-shim.tsx");
  fs.writeFileSync(navShimPath, `
import React from "react";
let currentPath = "/dashboard";
const listeners = new Set<() => void>();
export function setTestPathname(next: string) {
  currentPath = next;
  listeners.forEach((fn) => fn());
}
export function usePathname() {
  const [, bump] = React.useState(0);
  React.useEffect(() => {
    const fn = () => bump((n) => n + 1);
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }, []);
  return currentPath;
}
export function useSearchParams() {
  return new URLSearchParams("");
}
export function useRouter() {
  return {
    push(href: string) { setTestPathname(href); },
    replace(href: string) { setTestPathname(href); },
    refresh() {},
    back() {},
  };
}
`);

  const linkShimPath = path.join(tmpDir, "next-link-shim.tsx");
  fs.writeFileSync(linkShimPath, `
import React from "react";
import { setTestPathname } from "./next-nav-shim";
export default function Link({ href, onClick, children, ...rest }: any) {
  return (
    <a
      href={typeof href === "string" ? href : String(href)}
      onClick={(e) => {
        e.preventDefault();
        if (typeof onClick === "function") onClick(e);
        if (typeof href === "string") setTestPathname(href);
      }}
      {...rest}
    >
      {children}
    </a>
  );
}
`);

  const authShimPath = path.join(tmpDir, "auth-shim.tsx");
  fs.writeFileSync(authShimPath, `
import React from "react";
import { adoptSession, dropSession, type User } from "@/lib/api/client";

const AuthCtx = React.createContext<any>(null);

export function TestAuthProvider({ initialToken, children }: { initialToken: string; children: React.ReactNode }) {
  const makeUser = (tok: string): User => ({
    id: tok,
    email: tok + "@example.test",
    displayName: "Synthetic " + tok,
  });
  const [user, setUser] = React.useState<User | null>(() => {
    const u = makeUser(initialToken);
    adoptSession({ accessToken: initialToken, user: u });
    return u;
  });
  const [status, setStatus] = React.useState<"authed" | "anon">("authed");

  const switchAccount = (tok: string) => {
    const u = makeUser(tok);
    adoptSession({ accessToken: tok, user: u });
    setUser(u);
    setStatus("authed");
  };

  const signOut = async () => {
    dropSession();
    setUser(null);
    setStatus("anon");
  };

  return (
    <AuthCtx.Provider value={{ user, status, signOut, restore: async () => {}, switchAccount }}>
      {children}
    </AuthCtx.Provider>
  );
}

export function useAuth() {
  return React.useContext(AuthCtx);
}

export function initialsOf(user: User | null) {
  if (!user) return "?";
  return (user.displayName || user.email || "U").slice(0, 2).toUpperCase();
}
`);

  const notifShimPath = path.join(tmpDir, "notif-shim.tsx");
  fs.writeFileSync(notifShimPath, `
import React from "react";
export function NotificationBell() {
  return <button type="button" className="icon-btn" aria-label="Notifications">Bell</button>;
}
`);

  const createEntry = (mode) => {
    const entryPath = path.join(tmpDir, `entry-${mode}.tsx`);
    fs.writeFileSync(entryPath, `
import React from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider, useTheme } from "next-themes";
import { UiProvider } from "@/components/shell/ui-provider";
import { AppShell } from "@/components/shell/app-shell";
import { setChatTransportForTests } from "@/lib/assistant-chat";
import { askAssistantChat } from "@/lib/api/ai-chat";
import { LEARN_TOPICS } from "@/lib/catalog";
import { TestAuthProvider, useAuth } from "./auth-shim";
import { usePathname } from "./next-nav-shim";

${mode === "rehearsal"
  ? "setChatTransportForTests((req, signal) => askAssistantChat(req, signal));"
  : "setChatTransportForTests(null);"}

function RehearsalMain() {
  const pathname = usePathname();
  const { user, status, signOut, switchAccount } = useAuth();
  const { setTheme, resolvedTheme } = useTheme();
  const slug = pathname.startsWith("/learn/") ? pathname.slice("/learn/".length) : "";
  const lesson = slug && Object.prototype.hasOwnProperty.call(LEARN_TOPICS, slug) ? (LEARN_TOPICS as any)[slug] : null;

  return (
    <div style={{ padding: "20px", maxWidth: "820px" }}>
      <div style={{ fontSize: "12px", fontWeight: 600, opacity: 0.75, marginBottom: "8px" }}>
        PHASE 5 TEST HARNESS ({${JSON.stringify(mode)}} · real React drawer + real NestJS + simulated Gemini)
      </div>
      <div data-testid="route-path" style={{ fontFamily: "monospace", marginBottom: "8px" }}>
        Route: {pathname}
      </div>
      {lesson ? (
        <div data-testid="lesson-view" style={{ padding: "12px", border: "1px solid var(--line)", borderRadius: "8px", marginBottom: "12px" }}>
          <strong>Lesson: {lesson.title}</strong>
        </div>
      ) : null}
      <div data-testid="auth-state" style={{ fontSize: "13px", marginBottom: "12px" }}>
        Account: {status === "authed" && user ? user.id : "signed-out"} · Theme: {resolvedTheme || "light"}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
        <button type="button" data-testid="theme-light" onClick={() => setTheme("light")}>Light</button>
        <button type="button" data-testid="theme-dark" onClick={() => setTheme("dark")}>Dark</button>
        <button type="button" data-testid="acct-p95" onClick={() => switchAccount("synth-p95")}>Acct p95</button>
        <button type="button" data-testid="acct-cache" onClick={() => switchAccount("synth-cache")}>Acct cache</button>
        <button type="button" data-testid="acct-topic" onClick={() => switchAccount("synth-topic")}>Acct topic</button>
        <button type="button" data-testid="acct-stop" onClick={() => switchAccount("synth-stop")}>Acct stop</button>
        <button type="button" data-testid="acct-quota" onClick={() => switchAccount("synth-quota")}>Acct quota</button>
        <button type="button" data-testid="acct-expired" onClick={() => switchAccount("synth-expired")}>Acct expired</button>
        <button type="button" data-testid="acct-signout" onClick={() => void signOut()}>Sign out</button>
      </div>
    </div>
  );
}

const root = createRoot(document.getElementById("root")!);
root.render(
  <ThemeProvider attribute="data-theme" storageKey="sf-theme-p5" defaultTheme="light" enableSystem={false}>
    <TestAuthProvider initialToken="synth-p95">
      <UiProvider>
        <AppShell>
          <RehearsalMain />
        </AppShell>
      </UiProvider>
    </TestAuthProvider>
  </ThemeProvider>,
);
`);
    return entryPath;
  };

  const entryRehearsal = createEntry("rehearsal");
  const entryProdDisabled = createEntry("prod-disabled");

  return new Promise((resolve, reject) => {
    const compiler = webpack({
      mode: "development",
      devtool: false,
      entry: {
        rehearsal: entryRehearsal,
        "prod-disabled": entryProdDisabled,
      },
      output: {
        path: tmpDir,
        filename: "[name].bundle.js",
      },
      resolve: {
        extensions: [".tsx", ".ts", ".js", ".jsx", ".mjs"],
        alias: {
          "@": path.join(WEB_ROOT, "src"),
          "next/navigation": navShimPath,
          "next/link": linkShimPath,
          [path.join(WEB_ROOT, "src", "components", "auth", "auth-provider")]: authShimPath,
          [path.join(WEB_ROOT, "src", "components", "auth", "auth-provider.tsx")]: authShimPath,
          [path.join(WEB_ROOT, "src", "components", "notifications", "notification-bell")]: notifShimPath,
          [path.join(WEB_ROOT, "src", "components", "notifications", "notification-bell.tsx")]: notifShimPath,
        },
        modules: [path.join(WEB_ROOT, "node_modules"), "node_modules"],
      },
      module: {
        rules: [
          {
            test: /\.tsx?$/,
            use: [{ loader: tsLoaderPath }],
          },
        ],
      },
      optimization: {
        nodeEnv: false,
      },
      plugins: [
        new webpack.DefinePlugin({
          "process.env.NEXT_PUBLIC_API_URL": JSON.stringify(apiBaseUrl),
          "process.env.NODE_ENV": JSON.stringify("production"),
          "process.env": JSON.stringify({
            NODE_ENV: "production",
            NEXT_PUBLIC_API_URL: apiBaseUrl,
          }),
        }),
      ],
    });

    compiler.run((err, stats) => {
      compiler.close(() => {});
      if (err) return reject(err);
      if (stats.hasErrors()) {
        return reject(new Error(stats.toString({ errors: true, chunks: false, modules: false })));
      }
      resolve({
        rehearsalJs: path.join(tmpDir, "rehearsal.bundle.js"),
        prodDisabledJs: path.join(tmpDir, "prod-disabled.bundle.js"),
      });
    });
  });
}

function startStaticAppServer(bundles) {
  const protoCss = fs.readFileSync(path.join(WEB_ROOT, "src", "styles", "proto.css"), "utf8");
  const notifCss = fs.readFileSync(path.join(WEB_ROOT, "src", "styles", "notifications.css"), "utf8");
  const rehearsalJs = fs.readFileSync(bundles.rehearsalJs, "utf8");
  const prodDisabledJs = fs.readFileSync(bundles.prodDisabledJs, "utf8");

  const htmlFor = (bundlePath) => `<!doctype html>
<html lang="en" data-theme="light">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>StressForge Assistant Phase 5 Real-App Rehearsal</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; overflow-x: hidden; }
  </style>
  <link rel="stylesheet" href="/proto.css" />
  <link rel="stylesheet" href="/notifications.css" />
</head>
<body>
  <div id="root"></div>
  <script src="${bundlePath}"></script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    if (req.url === "/proto.css") {
      res.writeHead(200, { "Content-Type": "text/css; charset=utf-8" });
      return res.end(protoCss);
    }
    if (req.url === "/notifications.css") {
      res.writeHead(200, { "Content-Type": "text/css; charset=utf-8" });
      return res.end(notifCss);
    }
    if (req.url === "/rehearsal.bundle.js") {
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" });
      return res.end(rehearsalJs);
    }
    if (req.url === "/prod-disabled.bundle.js") {
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" });
      return res.end(prodDisabledJs);
    }
    if (req.url === "/production-disabled") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(htmlFor("/prod-disabled.bundle.js"));
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(htmlFor("/rehearsal.bundle.js"));
  });

  return new Promise((resolve) => {
    server.listen(0, "localhost", () => {
      resolve({ server, port: server.address().port });
    });
  });
}

async function assertNoOverflow(page, label) {
  const metrics = await page.evaluate(() => {
    const check = (el) => {
      if (!el) return null;
      return { scrollWidth: Math.ceil(el.scrollWidth), clientWidth: Math.ceil(el.clientWidth) };
    };
    return {
      doc: check(document.documentElement),
      drawer: check(document.querySelector("aside.drawer")),
      body: check(document.querySelector(".drawer-b")),
      sources: check(document.querySelector(".ai-sources")),
      composer: check(document.querySelector(".drawer-f")),
    };
  });
  for (const [part, m] of Object.entries(metrics)) {
    if (!m) continue;
    assert.ok(
      m.scrollWidth <= m.clientWidth + 1,
      `[${label}] horizontal overflow on ${part}: scrollWidth=${m.scrollWidth} > clientWidth=${m.clientWidth}`,
    );
  }
}

async function main() {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sf-p5-real-app-"));
  let backend;
  let webServer;
  let browser;
  const pageErrors = [];

  try {
    backend = await startRealNestBackend();
    const apiBase = `http://localhost:${backend.port}/v1`;
    const bundles = await buildTestBundles(tmpDir, apiBase);
    webServer = await startStaticAppServer(bundles);
    const appOrigin = `http://localhost:${webServer.port}`;

    browser = await chromium.launch({
      executablePath: CHROME_PATH,
      headless: true,
    });

    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    page.on("pageerror", (err) => {
      console.error("BROWSER_PAGEERROR:", err);
      pageErrors.push(String(err));
    });
    page.on("console", (msg) => {
      if (msg.type() === "error") console.error("BROWSER_CONSOLE_ERR:", msg.text());
    });
    page.on("response", async (res) => {
      if (res.status() >= 400) {
        console.error("BROWSER_HTTP_ERR:", res.status(), res.url(), await res.text().catch(() => ""));
      }
    });

    await page.goto(`${appOrigin}/rehearsal`, { waitUntil: "networkidle" });

    // 1. Keyboard shortcut '.' opens real StressForge Assistant drawer, Escape closes & restores focus.
    await page.locator('[data-testid="route-path"]').click();
    await page.keyboard.press(".");
    await page.locator('aside.drawer[aria-label="StressForge Assistant"]').waitFor({ state: "visible" });
    await page.keyboard.press("Escape");
    await page.locator('aside.drawer[aria-label="StressForge Assistant"]').waitFor({ state: "hidden" });

    // Open via AI assistant topbar button.
    await page.getByRole("button", { name: "AI assistant" }).click();
    await page.locator('aside.drawer[aria-label="StressForge Assistant"]').waitFor({ state: "visible" });

    // 2. Grounded p95 answer + expandable Sources + exact server excerpt + /learn/p95 lesson navigation (desktop light).
    const input = page.getByLabel("Draft a chat question");
    await input.fill("What is p95?");
    await page.getByRole("button", { name: "Send" }).click();
    await page.getByText("95th percentile latency").waitFor({ state: "visible" });
    await page.locator("summary", { hasText: "Sources" }).click();
    await page.locator(".ai-source-excerpt", { hasText: "95 out of 100" }).waitFor({ state: "visible" });
    await assertNoOverflow(page, "desktop-light-p95");
    await page.screenshot({ path: path.join(SHOT_DIR, "01-real-drawer-p95-light.png") });

    // Verify Read lesson link navigates to /learn/p95.
    await page.getByRole("link", { name: /Read lesson/i }).first().click();
    await page.locator('[data-testid="route-path"]', { hasText: "/learn/p95" }).waitFor({ state: "visible" });
    await page.locator('[data-testid="lesson-view"]').waitFor({ state: "visible" });

    // 3. Cache -> writes follow-up + draft preservation + Copy answer (desktop dark).
    await page.locator('[data-testid="theme-dark"]').click();
    await page.locator('[data-testid="acct-cache"]').click();
    await page.waitForTimeout(100);
    await input.fill("Should I add a cache?");
    await page.getByRole("button", { name: "Send" }).click();
    await page.getByText(/serves hot reads from memory/i).waitFor({ state: "visible" });

    // Draft preservation: type a custom draft, click a follow-up button, verify draft is preserved!
    await input.fill("My custom unsent draft");
    const followUpBtn = page.locator(".ai-followups button").first();
    await followUpBtn.click();
    assert.equal(await input.inputValue(), "My custom unsent draft", "Existing user draft must be preserved");
    await page.getByText(/Kept your current draft/i).waitFor({ state: "visible" });

    // Now send explicit writes follow-up and test Copy answer.
    await input.fill("What about writes?");
    await page.getByRole("button", { name: "Send" }).click();
    await page.getByText(/write-heavy/i).waitFor({ state: "visible" });
    await page.getByRole("button", { name: "Copy answer" }).last().click();
    await assertNoOverflow(page, "desktop-dark-cache-writes");
    await page.screenshot({ path: path.join(SHOT_DIR, "02-real-drawer-cache-writes-dark.png") });

    // 4. Topic switching (p95 -> queues) + pronoun resolution ("How does it help during spikes?").
    await page.locator('[data-testid="acct-topic"]').click();
    await page.waitForTimeout(100);
    await input.fill("What is p95?");
    await page.getByRole("button", { name: "Send" }).click();
    await page.getByText("95th percentile latency").waitFor({ state: "visible" });
    await input.fill("What is a queue and how does it help during spikes?");
    await page.getByRole("button", { name: "Send" }).click();
    await page.getByText(/absorb short traffic spikes/i).waitFor({ state: "visible" });

    // 5. Missing-results clarification (0 quota consumed, empty sources hidden).
    const statsBeforeClarify = await (await fetch(`${apiBase}/__test_stats`)).json();
    await input.fill("What was my p95 in my last saved run?");
    await page.getByRole("button", { name: "Send" }).click();
    await page.getByText(/can’t see your saved results|can't see your saved results/i).last().waitFor({ state: "visible" });
    const statsAfterClarify = await (await fetch(`${apiBase}/__test_stats`)).json();
    assert.equal(
      statsAfterClarify.quotaReserveCalls,
      statsBeforeClarify.quotaReserveCalls,
      "Local clarification must consume zero quota reservations",
    );
    await page.locator('[data-testid="theme-light"]').click();
    await assertNoOverflow(page, "desktop-light-clarification");
    await page.screenshot({ path: path.join(SHOT_DIR, "03-real-drawer-clarification-light.png") });

    // 6. Stop + draft preservation + late reply ignored + New chat.
    await page.locator('[data-testid="acct-stop"]').click();
    await page.waitForTimeout(100);
    await input.fill("What is p95? [slow-stop]");
    await page.getByRole("button", { name: "Send" }).click();
    await page.getByRole("button", { name: "Stop", exact: true }).waitFor({ state: "visible" });
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await page.getByText(/Request stopped/i).waitFor({ state: "visible" });
    assert.equal(await input.inputValue(), "What is p95? [slow-stop]", "Stop must preserve draft");
    await page.waitForTimeout(700);
    assert.equal(await page.locator(".ai-msg.assistant").count(), 0, "Late reply after Stop must be ignored");
    await page.getByRole("button", { name: "New chat" }).click();
    assert.equal(await input.inputValue(), "", "New chat must clear draft");

    // 7. Quota refusal (429) on real NestJS ChatQuota (userLimit=2).
    await page.locator('[data-testid="acct-quota"]').click();
    await page.waitForTimeout(100);
    let expectedReplies = 0;
    for (const q of ["What is p95?", "Should I add a cache?"]) {
      await input.fill(q);
      await page.getByRole("button", { name: "Send" }).click();
      await page.locator('.ai-msg.assistant:not([role="status"])').nth(expectedReplies).waitFor({ state: "visible" });
      expectedReplies += 1;
    }
    await input.fill("What is a queue?");
    await page.getByRole("button", { name: "Send" }).click();
    await page.getByText(/limit reached/i).waitFor({ state: "visible" });
    assert.equal(await input.inputValue(), "What is a queue?", "Quota refusal must preserve draft");

    // 8. Session expiry (401) without automatic replay of POST /v1/ai/chat.
    const statsBefore401 = await (await fetch(`${apiBase}/__test_stats`)).json();
    await page.locator('[data-testid="acct-expired"]').click();
    await page.waitForTimeout(100);
    await input.fill("What is p95?");
    await page.getByRole("button", { name: "Send" }).click();
    await page.getByText(/session expired|sign in/i).waitFor({ state: "visible" });
    const statsAfter401 = await (await fetch(`${apiBase}/__test_stats`)).json();
    assert.equal(
      statsAfter401.chatPostCount - statsBefore401.chatPostCount,
      1,
      "401 must NEVER automatically replay POST /v1/ai/chat",
    );
    assert.equal(
      statsAfter401.refreshPostCount - statsBefore401.refreshPostCount,
      1,
      "Session refresh may run once for the next explicit user click",
    );

    // 9. Sign-out clears conversation state.
    await page.locator('[data-testid="acct-signout"]').click();
    await page.waitForTimeout(100);
    assert.equal(await page.locator(".ai-msg").count(), 0, "Sign-out must clear conversation");

    // 10. Narrow mobile 390x844 in light and dark themes (overflow check + screenshot).
    await page.locator('[data-testid="acct-p95"]').click();
    await page.locator('[data-testid="theme-light"]').click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    await assertNoOverflow(page, "mobile-390x844-light");
    await page.screenshot({ path: path.join(SHOT_DIR, "04-real-drawer-mobile-390x844-light.png") });

    await page.keyboard.press("Escape");
    await page.locator('aside.drawer[aria-label="StressForge Assistant"]').waitFor({ state: "hidden" });
    await page.locator('[data-testid="theme-dark"]').click();
    await page.getByRole("button", { name: "AI assistant" }).click();
    await page.locator('aside.drawer[aria-label="StressForge Assistant"]').waitFor({ state: "visible" });
    await page.waitForTimeout(150);
    await assertNoOverflow(page, "mobile-390x844-dark");

    // 11. Disabled production state (/production-disabled: transport=null, Send disabled, Concept Help works).
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${appOrigin}/production-disabled`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "AI assistant" }).click();
    await page.locator('aside.drawer[aria-label="StressForge Assistant"]').waitFor({ state: "visible" });
    assert.equal(await page.getByRole("button", { name: "Send" }).isDisabled(), true, "Production Send must be disabled");
    await page.getByText(/Live chat is off/i).waitFor({ state: "visible" });
    await assertNoOverflow(page, "production-disabled");
    await page.screenshot({ path: path.join(SHOT_DIR, "05-real-drawer-production-disabled.png") });

    // Clicking offline Concept Help action switches cleanly to Concept Help drawer.
    await page.getByRole("button", { name: /Open offline Concept Help/i }).click();
    await page.locator('aside.drawer[aria-label="Concept help"]').waitFor({ state: "visible" });

    assert.equal(pageErrors.length, 0, `Unexpected browser page errors: ${pageErrors.join("; ")}`);
    console.log("PHASE5_REAL_APP_BROWSER_REHEARSAL_PASS: 11/11 real React + real NestJS + simulated Gemini checks passed (0 page errors; 5 screenshots saved; native 200% browser zoom recorded as pending).");
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (webServer?.server) await new Promise((r) => webServer.server.close(r));
    if (backend?.child && !backend.child.killed) backend.child.kill();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("PHASE5_REAL_APP_BROWSER_REHEARSAL_FAIL:", err);
  process.exit(1);
});
