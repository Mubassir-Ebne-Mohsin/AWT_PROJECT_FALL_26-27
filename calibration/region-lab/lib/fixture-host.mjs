import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
/** A fixed child capability; no supplied worker paths, URLs, scripts or inherited credentials. */
export class FixtureProcess {
  constructor() {
    const env = { NODE_ENV: "test" };
    for (const k of ["TEMP", "TMP", "SystemRoot"])
      if (process.env[k]) env[k] = process.env[k];
    this.child = fork(
      fileURLToPath(new URL("./fixture-process.mjs", import.meta.url)),
      [],
      {
        env,
        execArgv: ["--max-old-space-size=128"],
        stdio: ["ignore", "ignore", "ignore", "ipc"],
        windowsHide: true,
        serialization: "advanced",
      },
    );
    this.nextId = 0;
    this.pending = new Map();
    this.closed = false;
    this.closePromise = new Promise((resolve) =>
      this.child.once("close", () => {
        this.closed = true;
        for (const { reject, timer } of this.pending.values()) {
          clearTimeout(timer);
          reject(new Error("FIXTURE_PROCESS_CLOSED"));
        }
        this.pending.clear();
        resolve();
      }),
    );
    this.child.on("error", () => {
      for (const { reject, timer } of this.pending.values()) {
        clearTimeout(timer);
        reject(new Error("FIXTURE_PROCESS_ERROR"));
      }
      this.pending.clear();
    });
    this.child.on("message", (msg) => {
      const p = this.pending.get(msg?.id);
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.ok) p.resolve(msg.value);
      else p.reject(Object.assign(new Error(msg.error), { code: msg.error }));
    });
  }
  request(command, extra = {}, timeoutMs = 10000) {
    if (this.closed || !this.child.connected)
      return Promise.reject(new Error("FIXTURE_PROCESS_CLOSED"));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("FIXTURE_IPC_TIMEOUT"));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.child.send({ id, command, ...extra }, (error) => {
        if (error) {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(new Error("FIXTURE_IPC_FAILED"));
        }
      });
    });
  }
  async start(options) {
    this.started = await this.request("start", { options }, 15000);
    return this.started;
  }
  async begin() {
    const beginSentMs = performance.now();
    const value = await this.request("begin");
    const beginAckMs = performance.now();
    return {
      value,
      beginSentMs,
      beginAckMs,
      roundTripMs: beginAckMs - beginSentMs,
    };
  }
  metrics() {
    return this.request("metrics", {}, 15000);
  }
  async stop() {
    if (this.closed) return;
    try {
      await this.request("stop", {}, 5000);
    } catch {
      this.child.kill();
    }
    let timer;
    await Promise.race([
      this.closePromise,
      new Promise((resolve) => {
        timer = setTimeout(() => {
          this.child.kill();
          resolve();
        }, 2000);
      }),
    ]);
    clearTimeout(timer);
    if (!this.closed) {
      this.child.kill();
      let finalTimer;
      await Promise.race([
        this.closePromise,
        new Promise((resolve) => {
          finalTimer = setTimeout(resolve, 2000);
        }),
      ]);
      clearTimeout(finalTimer);
      if (!this.closed) throw new Error("FIXTURE_PROCESS_DID_NOT_CLOSE");
    }
  }
}
