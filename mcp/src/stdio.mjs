#!/usr/bin/env node
import readline from "node:readline";
import { StressForgeClient } from "./api-client.mjs";
import { createMcpHandler } from "./server.mjs";

const client = new StressForgeClient();
const handleMessage = createMcpHandler(client);

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

function writeFrame(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    writeFrame({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: `Parse error: ${err.message}` },
    });
    return;
  }

  Promise.resolve(handleMessage(parsed))
    .then((response) => {
      if (response) writeFrame(response);
    })
    .catch((err) => {
      process.stderr.write(`[stressforge-mcp] unhandled error: ${err?.stack ?? err}\n`);
      if (parsed && parsed.id !== undefined && parsed.id !== null) {
        writeFrame({
          jsonrpc: "2.0",
          id: parsed.id,
          error: { code: -32603, message: err?.message ?? "Internal server error" },
        });
      }
    });
});

process.on("SIGINT", () => process.exit(0));
process.on("SIGTERM", () => process.exit(0));
