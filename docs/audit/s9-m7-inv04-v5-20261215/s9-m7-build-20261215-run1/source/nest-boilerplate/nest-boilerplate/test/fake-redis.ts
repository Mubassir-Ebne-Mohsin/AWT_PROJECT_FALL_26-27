import { RedisCacheService } from "@/providers/cache/redis/redis-cache.service";

/** In-memory stand-in for the subset of the node-redis client the app uses. */
class FakeRedisClient {
  private store = new Map<string, { value: string; expiresAt: number }>();
  isOpen = true;

  private live(key: string) {
    const e = this.store.get(key);
    if (!e) return undefined;
    if (e.expiresAt <= Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return e;
  }

  async set(key: string, value: string, opts?: { EX?: number; NX?: boolean }) {
    this.assertOpen();
    if (opts?.NX && this.live(key)) return null;
    this.store.set(key, {
      value,
      expiresAt: Date.now() + (opts?.EX ?? 86400) * 1000,
    });
    return "OK";
  }

  /** Implements only the atomic cutoff script used by TokenStore; other Lua is a test error. */
  async eval(script: string, options: { keys: string[]; arguments: string[] }) {
    this.assertOpen();
    if (!script.includes("local cutoff = math.max") || options.keys.length !== 1)
      throw new Error("Unsupported fake Redis script");
    const key = options.keys[0], existing = this.live(key);
    const cutoff = Math.max(Number(existing?.value ?? -1), Number(options.arguments[0]));
    const ttl = Math.max((existing?.expiresAt ?? Date.now()) - Date.now(), Number(options.arguments[1]));
    this.store.set(key, { value: String(cutoff), expiresAt: Date.now() + ttl });
    return "OK";
  }

  async get(key: string) {
    this.assertOpen();
    return this.live(key)?.value ?? null;
  }

  async exists(key: string) {
    this.assertOpen();
    return this.live(key) ? 1 : 0;
  }

  async del(key: string) {
    this.assertOpen();
    const had = this.live(key) ? 1 : 0;
    this.store.delete(key);
    return had;
  }

  async ping() {
    this.assertOpen();
    return "PONG";
  }

  /** Forget everything, so one test's counters or back-off never reach the next. */
  clear() {
    this.store.clear();
  }

  private assertOpen() {
    if (!this.isOpen) throw new Error("fake redis is closed");
  }
}

export class FakeRedisCacheService {
  readonly client = new FakeRedisClient();
  reset() {
    this.client.clear();
  }
  getClient() {
    return this.client as unknown as ReturnType<RedisCacheService["getClient"]>;
  }
  onModuleInit() {}
  onModuleDestroy() {}
}
