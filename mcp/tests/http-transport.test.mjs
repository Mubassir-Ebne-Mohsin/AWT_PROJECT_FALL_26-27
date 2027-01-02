import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createStreamableHttpServer } from "../src/http.mjs";

function createMockPatApi(validPat) {
  let loginCalls = 0;
  let lastAuth = null;

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const json = (status, data) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    };

    if (url.pathname === "/v1/auth/login") {
      loginCalls += 1;
      return json(500, { error: { code: "UNEXPECTED_LOGIN", message: "PAT mode must not call /auth/login" } });
    }

    lastAuth = req.headers.authorization ?? null;
    if (lastAuth !== `Bearer ${validPat}`) {
      return json(401, { error: { code: "UNAUTHENTICATED", message: "Invalid PAT" } });
    }

    if (req.method === "GET" && url.pathname === "/v1/designs") {
      return json(200, {
        data: [{ id: "11111111-1111-4111-8111-111111111111", name: "Checkout API", revision: 3 }],
        meta: { page: 1, pageSize: 20, total: 1 },
      });
    }

    return json(404, { error: { code: "NOT_FOUND", message: "Not found" } });
  });

  return { server, stats: () => ({ loginCalls, lastAuth }) };
}

test("Streamable HTTP transport: PAT passthrough, session lifecycle, 401 guard, and origin check", async () => {
  const validPat = "sf_pat_a1b2c3d4e5f6_0123456789abcdef0123456789abcdef0123456789abcdef";
  const mockApi = createMockPatApi(validPat);
  await new Promise((r) => mockApi.server.listen(0, "localhost", r));
  const apiPort = mockApi.server.address().port;

  const { server: mcpServer } = createStreamableHttpServer({
    apiUrl: `http://localhost:${apiPort}/v1`,
    webUrl: "http://localhost:3000",
  });
  await new Promise((r) => mcpServer.listen(0, "localhost", r));
  const mcpPort = mcpServer.address().port;
  const endpoint = `http://localhost:${mcpPort}/mcp`;

  try {
    // 1. Missing Bearer token -> 401
    const unauth = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
    });
    assert.equal(unauth.status, 401);

    // 2. Untrusted Origin -> 403
    const badOrigin = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil.example.com",
        Authorization: `Bearer ${validPat}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
    });
    assert.equal(badOrigin.status, 403);

    // 3. Initialize with PAT Bearer token -> issues Mcp-Session-Id
    const initRes = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${validPat}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-03-26" },
      }),
    });
    assert.equal(initRes.status, 200);
    const sessionId = initRes.headers.get("mcp-session-id");
    assert.ok(sessionId, "Expected Mcp-Session-Id header");
    const initBody = await initRes.json();
    assert.equal(initBody.result.capabilities.tools.listChanged, false);

    // 4. tools/list returns all 16 static tools
    const listRes = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${validPat}`,
        "Mcp-Session-Id": sessionId,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    });
    const listBody = await listRes.json();
    assert.equal(listBody.result.tools.length, 16);

    // 5. tools/call forwards PAT directly without calling /auth/login
    const callRes = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${validPat}`,
        "Mcp-Session-Id": sessionId,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "sf_list_designs", arguments: {} },
      }),
    });
    const callBody = await callRes.json();
    assert.equal(callBody.result.isError, false);
    const designs = JSON.parse(callBody.result.content[0].text);
    assert.equal(designs.designs[0].name, "Checkout API");
    assert.equal(mockApi.stats().loginCalls, 0);
    assert.equal(mockApi.stats().lastAuth, `Bearer ${validPat}`);

    // 6. DELETE /mcp tears down session cleanly
    const delRes = await fetch(endpoint, {
      method: "DELETE",
      headers: { "Mcp-Session-Id": sessionId },
    });
    assert.equal(delRes.status, 204);

    // 7. Reusing deleted session returns 404
    const staleRes = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${validPat}`,
        "Mcp-Session-Id": sessionId,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 4, method: "ping" }),
    });
    assert.equal(staleRes.status, 404);
  } finally {
    mcpServer.close();
    mockApi.server.close();
  }
});
