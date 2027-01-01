#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const stdioPath = path.resolve(__dirname, "../src/stdio.mjs");

const env = {
  STRESSFORGE_API_URL: "http://localhost:5001/v1",
  STRESSFORGE_WEB_URL: "http://localhost:3000",
  STRESSFORGE_PAT: "<sf_pat_... (preferred) OR omit and set EMAIL+PASSWORD>",
};

const jsonConfig = {
  mcpServers: {
    stressforge: {
      command: "node",
      args: [stdioPath],
      env,
    },
  },
};

const tomlPath = stdioPath.replace(/\\/g, "\\\\");
const codexToml = `[mcp_servers.stressforge]
command = "node"
args = ["${tomlPath}"]

[mcp_servers.stressforge.env]
STRESSFORGE_API_URL = "${env.STRESSFORGE_API_URL}"
STRESSFORGE_WEB_URL = "${env.STRESSFORGE_WEB_URL}"
STRESSFORGE_PAT = "${env.STRESSFORGE_PAT}"`;

const remoteHttpConfig = {
  mcpServers: {
    stressforge: {
      url: "http://localhost:8787/mcp",
      headers: {
        Authorization: "Bearer <sf_pat_...>",
      },
    },
  },
};

console.log("=== Local stdio — Claude Code / Google Antigravity / Gemini CLI (JSON) ===");
console.log(JSON.stringify(jsonConfig, null, 2));
console.log("\n=== Local stdio — Codex CLI (~/.codex/config.toml) ===");
console.log(codexToml);
console.log("\n=== Remote / Streamable HTTP (pnpm start:http) ===");
console.log(JSON.stringify(remoteHttpConfig, null, 2));
