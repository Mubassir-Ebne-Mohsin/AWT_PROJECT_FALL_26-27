#!/usr/bin/env node
import http from "node:http";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { StressForgeClient } from "./api-client.mjs";
import { createMcpHandler } from "./server.mjs";

const MAX_BODY_BYTES = 1_048_576; // 1 MB hard cap
const SESSION_TTL_MS = 30 * 60_000;

function isAllowedOrigin(origin, allowedOrigins) {
  if (!origin) return true; // Non-browser MCP clients omit Origin
  if (allowedOrigins.includes("*")) return true;
  if (allowedOrigins.includes(origin)) return true;
  try {
    const parsed = new URL(origin);
    return parsed.hostname === "localhost";
  } catch {
    return false;
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    req.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("Payload too large"), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve(null);
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error("Invalid JSON payload"), { statusCode: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function parseBearer(header) {
  if (!header) return null;
  const [scheme, token] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) return null;
  return token.trim();
}

export function createStreamableHttpServer(options = {}) {
  const apiUrl = options.apiUrl ?? process.env.STRESSFORGE_API_URL ?? "http://localhost:5001/v1";
  const webUrl = options.webUrl ?? process.env.STRESSFORGE_WEB_URL ?? "http://localhost:3000";
  const allowEnvFallback = options.allowEnvFallback ?? process.env.STRESSFORGE_MCP_ALLOW_ENV_AUTH === "true";
  const allowedOrigins = (options.allowedOrigins ?? process.env.STRESSFORGE_MCP_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const sessions = new Map();

  const pruneSessions = () => {
    const cutoff = Date.now() - SESSION_TTL_MS;
    for (const [id, session] of sessions.entries()) {
      if (session.lastSeen < cutoff) sessions.delete(id);
    }
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    const origin = req.headers.origin;

    if (!isAllowedOrigin(origin, allowedOrigins)) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { code: "FORBIDDEN_ORIGIN", message: "Origin not allowed" } }));
      return;
    }

    if (origin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept, Mcp-Session-Id");
      res.setHeader("Access-Control-Allow-Methods", "POST, DELETE, OPTIONS");
      res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id");
    }

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === "GET" && url.pathname === "/healthz") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, transport: "streamable-http", activeSessions: sessions.size }));
      return;
    }

    if (url.pathname !== "/mcp") {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { code: "NOT_FOUND", message: "Use POST /mcp or GET /healthz" } }));
      return;
    }

    if (req.method === "GET") {
      // Static tool catalog — no server-initiated SSE push stream required.
      res.writeHead(405, { "Content-Type": "application/json", Allow: "POST, DELETE, OPTIONS" });
      res.end(JSON.stringify({ error: { code: "METHOD_NOT_ALLOWED", message: "Use POST /mcp for JSON-RPC requests." } }));
      return;
    }

    if (req.method === "DELETE") {
      const sessionId = req.headers["mcp-session-id"];
      if (sessionId && sessions.has(sessionId)) {
        sessions.delete(sessionId);
      }
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method !== "POST") {
      res.writeHead(405, { "Content-Type": "application/json", Allow: "POST, DELETE, OPTIONS" });
      res.end(JSON.stringify({ error: { code: "METHOD_NOT_ALLOWED", message: "Method not allowed" } }));
      return;
    }

    pruneSessions();

    const bearer = parseBearer(req.headers.authorization);
    if (!bearer && !allowEnvFallback) {
      res.writeHead(401, {
        "Content-Type": "application/json",
        "WWW-Authenticate": 'Bearer realm="stressforge-mcp"',
      });
      res.end(
        JSON.stringify({
          error: {
            code: "UNAUTHENTICATED",
            message: "Provide Authorization: Bearer sf_pat_... to call StressForge MCP over HTTP.",
          },
        }),
      );
      return;
    }

    let payload;
    try {
      payload = await readJsonBody(req);
    } catch (err) {
      res.writeHead(err.statusCode || 400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: err.message } }));
      return;
    }

    const incomingSessionId = req.headers["mcp-session-id"];
    let sessionId = typeof incomingSessionId === "string" && incomingSessionId ? incomingSessionId : null;
    let session = sessionId ? sessions.get(sessionId) : null;

    const isInitialize = !Array.isArray(payload) && payload?.method === "initialize";

    if (!session) {
      if (sessionId && !isInitialize) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { code: "SESSION_NOT_FOUND", message: "Unknown or expired Mcp-Session-Id" } }));
        return;
      }
      sessionId = randomUUID();
      const client = new StressForgeClient({
        apiUrl,
        webUrl,
        ...(bearer
          ? bearer.startsWith("sf_pat_")
            ? { pat: bearer, email: "", password: "" }
            : { accessToken: bearer, email: "", password: "" }
          : {}),
        ...options.clientOptions,
      });
      session = { id: sessionId, bearer, handle: createMcpHandler(client), lastSeen: Date.now() };
      sessions.set(sessionId, session);
    } else if (bearer && session.bearer && bearer !== session.bearer) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { code: "SESSION_TOKEN_MISMATCH", message: "Bearer token does not match session" } }));
      return;
    } else {
      session.lastSeen = Date.now();
    }

    const messages = Array.isArray(payload) ? payload : [payload];
    const responses = [];
    for (const msg of messages) {
      const response = await session.handle(msg);
      if (response !== null && response !== undefined) {
        responses.push(response);
      }
    }

    res.setHeader("Mcp-Session-Id", session.id);
    if (responses.length === 0) {
      res.writeHead(202);
      res.end();
      return;
    }

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(Array.isArray(payload) ? responses : responses[0]));
  });

  return { server, sessions };
}

const selfPath = path.resolve(fileURLToPath(import.meta.url));
const entryPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
const isMain =
  Boolean(entryPath) &&
  (process.platform === "win32"
    ? selfPath.toLowerCase() === entryPath.toLowerCase()
    : selfPath === entryPath);

if (isMain) {
  const host = process.env.STRESSFORGE_MCP_HOST ?? "127.0.0.1";
  const port = Number(process.env.STRESSFORGE_MCP_PORT ?? 8787);
  const { server } = createStreamableHttpServer();
  server.listen(port, host, () => {
    const displayHost = host === "127.0.0.1" ? "localhost" : host;
    process.stderr.write(`[stressforge-mcp] Streamable HTTP listening on http://${displayHost}:${port}/mcp\n`);
  });
}
