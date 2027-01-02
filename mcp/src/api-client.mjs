import { randomUUID } from "node:crypto";

export class StressForgeApiError extends Error {
  constructor(status, code, message, details = null, retryAfterSec = null) {
    super(message);
    this.name = "StressForgeApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfterSec = retryAfterSec;
  }
}

class SerialQueue {
  constructor() {
    this.tail = Promise.resolve();
  }
  run(fn) {
    const next = this.tail.then(fn, fn);
    this.tail = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
}

function extractRefreshCookie(headers) {
  const setCookies = typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [headers.get("set-cookie")].filter(Boolean);
  for (const raw of setCookies) {
    const match = /(?:^|;\s*)sf_refresh=([^;]+)/.exec(raw);
    if (match) return match[1];
  }
  return null;
}

export class StressForgeClient {
  constructor(options = {}) {
    this.apiUrl = (options.apiUrl ?? process.env.STRESSFORGE_API_URL ?? "http://localhost:5001/v1").replace(/\/$/, "");
    this.webUrl = (options.webUrl ?? process.env.STRESSFORGE_WEB_URL ?? "http://localhost:3000").replace(/\/$/, "");
    this.email = options.email ?? process.env.STRESSFORGE_EMAIL ?? "";
    this.password = options.password ?? process.env.STRESSFORGE_PASSWORD ?? "";
    const pat = options.pat ?? process.env.STRESSFORGE_PAT ?? null;
    this.accessToken = pat ?? options.accessToken ?? process.env.STRESSFORGE_ACCESS_TOKEN ?? null;
    this.isPat = Boolean(this.accessToken && this.accessToken.startsWith("sf_pat_"));
    this.refreshCookie = null;
    this.timeoutMs = Number(options.timeoutMs ?? process.env.STRESSFORGE_TIMEOUT_MS ?? 15000);
    this.pollTimeoutMs = Number(options.pollTimeoutMs ?? process.env.STRESSFORGE_POLL_TIMEOUT_MS ?? 15000);

    // Concurrency = 1 semaphore for all compute endpoints (8 GB laptop + throttle safety).
    this.computeQueue = new SerialQueue();

    // Monotonic editor session state for POST /v1/simulation/preview
    this.editorSessionId = randomUUID();
    this.previewSeq = 0;

    // Hard session budgets to prevent runaway autonomous loops.
    this.limits = {
      maxPreviews: Number(options.maxPreviews ?? process.env.STRESSFORGE_MAX_PREVIEWS ?? 15),
      maxDurableRuns: Number(options.maxDurableRuns ?? process.env.STRESSFORGE_MAX_RUNS ?? 4),
      maxMutations: Number(options.maxMutations ?? process.env.STRESSFORGE_MAX_MUTATIONS ?? 10),
    };
    this.usage = { previews: 0, durableRuns: 0, mutations: 0 };
    this.baselineByDesign = new Map();
    this.bestCandidate = null;
  }

  designWebUrl(designId) {
    return `${this.webUrl}/designs/${designId}`;
  }

  regionWebUrl(experimentId) {
    return `${this.webUrl}/region-lab/${experimentId}`;
  }

  assertBudget(kind) {
    if (kind === "preview" && this.usage.previews >= this.limits.maxPreviews) {
      throw new StressForgeApiError(
        429,
        "SESSION_BUDGET_EXCEEDED",
        `Preview budget reached (${this.usage.previews}/${this.limits.maxPreviews}). Save or report the best candidate found so far.`,
        { usage: this.usage, limits: this.limits, bestCandidate: this.bestCandidate },
      );
    }
    if (kind === "run" && this.usage.durableRuns >= this.limits.maxDurableRuns) {
      throw new StressForgeApiError(
        429,
        "SESSION_BUDGET_EXCEEDED",
        `Durable simulation budget reached (${this.usage.durableRuns}/${this.limits.maxDurableRuns}).`,
        { usage: this.usage, limits: this.limits },
      );
    }
    if (kind === "mutation" && this.usage.mutations >= this.limits.maxMutations) {
      throw new StressForgeApiError(
        429,
        "SESSION_BUDGET_EXCEEDED",
        `Design mutation budget reached (${this.usage.mutations}/${this.limits.maxMutations}).`,
        { usage: this.usage, limits: this.limits },
      );
    }
  }

  async ensureAuthenticated() {
    if (this.accessToken) return;
    if (!this.email || !this.password) {
      throw new StressForgeApiError(
        401,
        "UNAUTHENTICATED",
        "Set STRESSFORGE_PAT, STRESSFORGE_ACCESS_TOKEN, or STRESSFORGE_EMAIL + STRESSFORGE_PASSWORD in the MCP server environment.",
      );
    }
    const res = await this.rawFetch("/auth/login", {
      method: "POST",
      body: { email: this.email, password: this.password },
      auth: false,
    });
    const payload = await this.parseJson(res);
    if (!res.ok) {
      throw this.toApiError(res, payload);
    }
    const session = payload?.data ?? payload;
    this.accessToken = session?.accessToken ?? null;
    const cookie = extractRefreshCookie(res.headers);
    if (cookie) this.refreshCookie = cookie;
    if (!this.accessToken) {
      throw new StressForgeApiError(401, "UNAUTHENTICATED", "Login succeeded without returning an accessToken.");
    }
  }

  async refreshSession() {
    // Scoped PATs do not rotate via /auth/refresh cookies.
    if (this.isPat) return false;
    if (this.refreshCookie) {
      const res = await this.rawFetch("/auth/refresh", {
        method: "POST",
        auth: false,
        extraHeaders: { Cookie: `sf_refresh=${this.refreshCookie}` },
      });
      const payload = await this.parseJson(res);
      if (res.ok) {
        const session = payload?.data ?? payload;
        if (session?.accessToken) {
          this.accessToken = session.accessToken;
          const nextCookie = extractRefreshCookie(res.headers);
          if (nextCookie) this.refreshCookie = nextCookie;
          return true;
        }
      }
    }
    // Fallback to re-login when local credentials are configured.
    if (this.email && this.password) {
      this.accessToken = null;
      await this.ensureAuthenticated();
      return Boolean(this.accessToken);
    }
    return false;
  }

  async rawFetch(path, { method = "GET", body, auth = true, extraHeaders = {}, signal } = {}) {
    const headers = { Accept: "application/json", ...extraHeaders };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (auth && this.accessToken) headers.Authorization = `Bearer ${this.accessToken}`;

    const timeout = AbortSignal.timeout(this.timeoutMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;

    return fetch(`${this.apiUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: combined,
    });
  }

  async parseJson(res) {
    if (res.status === 204) return null;
    const text = await res.text();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return { rawText: text.slice(0, 500) };
    }
  }

  toApiError(res, payload) {
    const err = payload?.error ?? payload ?? {};
    const retryAfterHeader = res.headers.get("retry-after");
    const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : null;
    return new StressForgeApiError(
      res.status,
      err.code ?? `HTTP_${res.status}`,
      err.message ?? `StressForge API returned HTTP ${res.status}`,
      err.details ?? null,
      Number.isFinite(retryAfterSec) ? retryAfterSec : null,
    );
  }

  async request(path, opts = {}) {
    const { auth = true, envelope = false, retryOn429 = true } = opts;
    if (auth) await this.ensureAuthenticated();

    let res = await this.rawFetch(path, opts);
    if (res.status === 401 && auth) {
      const refreshed = await this.refreshSession();
      if (refreshed) {
        res = await this.rawFetch(path, opts);
      }
    }

    if (res.status === 429 && retryOn429) {
      const retryAfter = Number(res.headers.get("retry-after") ?? "0");
      if (Number.isFinite(retryAfter) && retryAfter > 0 && retryAfter <= 3) {
        await new Promise((r) => setTimeout(r, retryAfter * 1000));
        res = await this.rawFetch(path, opts);
      }
    }

    const payload = await this.parseJson(res);
    if (!res.ok) {
      throw this.toApiError(res, payload);
    }
    if (envelope) return payload;
    return payload && typeof payload === "object" && "data" in payload && !("meta" in payload) ? payload.data : payload;
  }

  runCompute(fn) {
    return this.computeQueue.run(fn);
  }

  async previewSnapshot({ schemaVersion = 2, graph, traffic }) {
    this.assertBudget("preview");
    return this.runCompute(async () => {
      this.previewSeq += 1;
      const result = await this.request("/simulation/preview", {
        method: "POST",
        body: {
          editorSessionId: this.editorSessionId,
          sequence: this.previewSeq,
          schemaVersion,
          graph,
          traffic,
        },
      });
      this.usage.previews += 1;
      return result;
    });
  }

  async submitAndPollRun(designId, kind, expectedRevision) {
    this.assertBudget("run");
    return this.runCompute(async () => {
      const requestId = randomUUID();
      const path = kind === "limits" ? `/designs/${designId}/limits` : `/designs/${designId}/simulate`;
      const accepted = await this.request(path, {
        method: "POST",
        body: { expectedRevision, requestId },
      });
      this.usage.durableRuns += 1;

      let run = accepted.run ?? accepted;
      const deadline = Date.now() + this.pollTimeoutMs;
      let delayMs = 150;

      while (run.status === "pending") {
        if (Date.now() >= deadline) {
          throw new StressForgeApiError(
            504,
            "POLL_TIMEOUT",
            `Durable ${kind} run ${run.id} did not settle within ${this.pollTimeoutMs}ms.`,
            { designId, runId: run.id, status: run.status },
          );
        }
        await new Promise((r) => setTimeout(r, delayMs));
        delayMs = Math.min(600, Math.round(delayMs * 1.6));
        run = await this.request(`/designs/${designId}/runs/${run.id}`);
      }

      return run;
    });
  }

  async submitAndPollRegionRun(experimentId, expectedRevision) {
    this.assertBudget("run");
    return this.runCompute(async () => {
      const requestId = randomUUID();
      const accepted = await this.request(`/region-lab/experiments/${experimentId}/runs`, {
        method: "POST",
        body: { expectedRevision, requestId },
      });
      this.usage.durableRuns += 1;

      let run = accepted.run ?? accepted;
      const deadline = Date.now() + this.pollTimeoutMs;
      let delayMs = 200;

      while (run.status === "pending" || run.status === "queued" || run.status === "running") {
        if (Date.now() >= deadline) {
          throw new StressForgeApiError(
            504,
            "POLL_TIMEOUT",
            `Region Lab run ${run.id} did not settle within ${this.pollTimeoutMs}ms.`,
            { experimentId, runId: run.id, status: run.status },
          );
        }
        await new Promise((r) => setTimeout(r, delayMs));
        delayMs = Math.min(750, Math.round(delayMs * 1.5));
        run = await this.request(`/region-lab/runs/${run.id}`);
      }

      let results = null;
      if (run.status === "completed") {
        results = await this.request(`/region-lab/runs/${run.id}/results`);
      }

      return { run, results };
    });
  }
}
