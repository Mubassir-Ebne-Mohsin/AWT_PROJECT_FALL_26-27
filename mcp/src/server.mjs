import { StressForgeApiError } from "./api-client.mjs";
import { TOOLS, RESOURCES, PROMPTS, callTool, readResource, getPrompt } from "./tools.mjs";

const SUPPORTED_PROTOCOLS = new Set(["2024-11-05", "2025-03-26", "2025-06-18"]);
const SERVER_INFO = Object.freeze({ name: "stressforge-mcp", version: "0.1.0" });

export function createMcpHandler(client) {
  return async function handleMessage(msg) {
    // Notifications have no id and expect no response.
    if (msg === null || typeof msg !== "object") {
      return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } };
    }
    const { id, method, params } = msg;
    const isNotification = id === undefined || id === null;

    if (method === "notifications/initialized" || method === "notifications/cancelled") {
      return null;
    }

    try {
      let result;
      switch (method) {
        case "initialize": {
          const requested = params?.protocolVersion;
          const protocolVersion = SUPPORTED_PROTOCOLS.has(requested) ? requested : "2025-03-26";
          result = {
            protocolVersion,
            serverInfo: SERVER_INFO,
            capabilities: {
              // Static tool/resource/prompt lists (listChanged: false avoids Codex CLI stale-tool bug).
              tools: { listChanged: false },
              resources: { subscribe: false, listChanged: false },
              prompts: { listChanged: false },
            },
          };
          break;
        }
        case "ping":
          result = {};
          break;
        case "tools/list":
          result = { tools: TOOLS };
          break;
        case "tools/call": {
          const toolName = params?.name;
          const toolArgs = params?.arguments ?? {};
          try {
            const payload = await callTool(client, toolName, toolArgs);
            result = {
              content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
              isError: false,
            };
          } catch (err) {
            const errorPayload =
              err instanceof StressForgeApiError
                ? {
                    error: true,
                    status: err.status,
                    code: err.code,
                    message: err.message,
                    details: err.details,
                    retryAfterSec: err.retryAfterSec,
                  }
                : { error: true, code: "INTERNAL_ERROR", message: err?.message ?? String(err) };
            result = {
              content: [{ type: "text", text: JSON.stringify(errorPayload, null, 2) }],
              isError: true,
            };
          }
          break;
        }
        case "resources/list":
          result = { resources: RESOURCES };
          break;
        case "resources/read": {
          const item = await readResource(client, params?.uri);
          result = { contents: [item] };
          break;
        }
        case "prompts/list":
          result = { prompts: PROMPTS };
          break;
        case "prompts/get":
          result = getPrompt(params?.name, params?.arguments);
          break;
        default:
          if (isNotification) return null;
          return {
            jsonrpc: "2.0",
            id,
            error: { code: -32601, message: `Method not found: ${method}` },
          };
      }

      if (isNotification) return null;
      return { jsonrpc: "2.0", id, result };
    } catch (err) {
      if (isNotification) return null;
      const code = err instanceof StressForgeApiError && err.status === 404 ? -32602 : -32603;
      return {
        jsonrpc: "2.0",
        id,
        error: { code, message: err?.message ?? String(err) },
      };
    }
  };
}
