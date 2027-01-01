#!/usr/bin/env node
/**
 * Live end-to-end smoke test against a running local StressForge API (:5001).
 *
 * Usage:
 *   $env:STRESSFORGE_EMAIL = 'you@example.com'
 *   $env:STRESSFORGE_PASSWORD = 'your-password'
 *   pnpm smoke
 *
 * Or pass an existing PAT directly:
 *   $env:STRESSFORGE_PAT = 'sf_pat_...'
 *   pnpm smoke
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STDIO_PATH = path.resolve(__dirname, "../src/stdio.mjs");
const API_URL = (process.env.STRESSFORGE_API_URL ?? "http://localhost:5001/v1").replace(/\/$/, "");
const WEB_URL = (process.env.STRESSFORGE_WEB_URL ?? "http://localhost:3000").replace(/\/$/, "");

async function apiJson(route, { method = "GET", token, body } = {}) {
  const headers = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${API_URL}${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const payload = text ? JSON.parse(text) : null;
  if (!res.ok) {
    throw new Error(`${method} ${route} -> HTTP ${res.status}: ${JSON.stringify(payload)}`);
  }
  return payload?.data ?? payload;
}

function spawnStdio(pat) {
  const child = spawn(process.execPath, [STDIO_PATH], {
    env: {
      ...process.env,
      STRESSFORGE_API_URL: API_URL,
      STRESSFORGE_WEB_URL: WEB_URL,
      STRESSFORGE_PAT: pat,
      STRESSFORGE_EMAIL: "",
      STRESSFORGE_PASSWORD: "",
    },
    stdio: ["pipe", "pipe", "pipe"],
  });

  const pending = new Map();
  let buf = "";
  let nextId = 1;

  child.stdout.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    const lines = buf.split("\n");
    buf = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      const resolve = pending.get(msg.id);
      if (resolve) {
        pending.delete(msg.id);
        resolve(msg);
      }
    }
  });

  child.stderr.on("data", (chunk) => process.stderr.write(chunk));

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, resolve);
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`, (err) => {
        if (err) reject(err);
      });
    });

  return { send, close: () => child.kill() };
}

async function main() {
  let pat = process.env.STRESSFORGE_PAT ?? "";
  let jwt = null;
  let tempPatId = null;

  if (!pat) {
    const email = process.env.STRESSFORGE_EMAIL ?? "";
    const password = process.env.STRESSFORGE_PASSWORD ?? "";
    if (!email || !password) {
      console.error("Set STRESSFORGE_PAT or STRESSFORGE_EMAIL + STRESSFORGE_PASSWORD before running pnpm smoke.");
      process.exit(1);
    }
    console.log(`1. Signing in to ${API_URL}/auth/login...`);
    const session = await apiJson("/auth/login", { method: "POST", body: { email, password } });
    jwt = session.accessToken;

    console.log("2. Minting temporary scoped PAT (designs:read, simulation:run, region-lab:read)...");
    const created = await apiJson("/auth/tokens", {
      method: "POST",
      token: jwt,
      body: {
        name: `MCP Smoke ${new Date().toISOString().slice(0, 19)}`,
        scopes: ["designs:read", "simulation:run", "region-lab:read"],
        expiresInDays: 1,
      },
    });
    pat = created.token;
    tempPatId = created.id;
    console.log(`   Minted sf_pat_${created.prefix}_...`);
  } else {
    console.log("1. Using provided STRESSFORGE_PAT directly.");
  }

  const mcp = spawnStdio(pat);
  try {
    console.log("3. Running MCP stdio handshake + live tool checks...");
    const init = await mcp.send("initialize", { protocolVersion: "2025-03-26" });
    if (init.result?.capabilities?.tools?.listChanged !== false) {
      throw new Error("Expected static tools capability (listChanged: false)");
    }

    const tools = await mcp.send("tools/list");
    console.log(`   tools/list -> ${tools.result.tools.length} tools`);

    const designs = await mcp.send("tools/call", { name: "sf_list_designs", arguments: { page: 1, pageSize: 5 } });
    if (designs.result.isError) throw new Error(`sf_list_designs failed: ${designs.result.content[0].text}`);
    const designCount = JSON.parse(designs.result.content[0].text).designs.length;
    console.log(`   sf_list_designs -> ${designCount} design(s)`);

    const rl = await mcp.send("tools/call", { name: "rl_list_experiments", arguments: { limit: 5 } });
    if (rl.result.isError) throw new Error(`rl_list_experiments failed: ${rl.result.content[0].text}`);
    const rlCount = JSON.parse(rl.result.content[0].text).experiments.length;
    console.log(`   rl_list_experiments -> ${rlCount} experiment(s)`);

    console.log("PASS: StressForge MCP live smoke test succeeded.");
  } finally {
    mcp.close();
    if (jwt && tempPatId) {
      console.log("4. Revoking temporary smoke PAT...");
      await apiJson(`/auth/tokens/${tempPatId}`, { method: "DELETE", token: jwt });
      console.log("   Revoked cleanly.");
    }
  }
}

main().catch((err) => {
  console.error("FAIL:", err.message);
  process.exit(1);
});
