import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { AppException } from "@/common/errors";
import { RedisCacheService } from "@/providers/cache/redis/redis-cache.service";

// One Redis transaction for all API instances. The lease spans midnight, daily counts do not.
// Redis supplies the time. Store counts and a lease token only, never conversation content.
const RESERVE = `
local now = tonumber(redis.call('TIME')[1])
local day = math.floor(now / 86400)
local reset = (day + 1) * 86400
local function count(key)
  if redis.call('HGET', key, 'day') ~= tostring(day) then return 0 end
  return tonumber(redis.call('HGET', key, 'count'))
end
local evalTtl = redis.call('PTTL', KEYS[4])
if evalTtl ~= -2 then return {'busy', math.max(1, math.ceil(evalTtl / 1000))} end
local ttl = redis.call('PTTL', KEYS[1])
if ttl ~= -2 then return {'busy', math.max(1, math.ceil(ttl / 1000))} end
local user = count(KEYS[2])
local project = count(KEYS[3])
if user >= tonumber(ARGV[1]) then return {'user', reset - now} end
if project >= tonumber(ARGV[2]) then return {'project', reset - now} end
redis.call('SET', KEYS[1], ARGV[3], 'PX', ARGV[4])
redis.call('HSET', KEYS[2], 'day', day, 'count', user + 1)
redis.call('EXPIREAT', KEYS[2], reset)
redis.call('HSET', KEYS[3], 'day', day, 'count', project + 1)
redis.call('EXPIREAT', KEYS[3], reset)
return {'ok', 0}
`;
const RELEASE = `
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0
`;

@Injectable()
export class ChatQuota {
  constructor(private readonly redis: RedisCacheService) {}

  async reserve(owner: string, userLimit: number, projectLimit: number, leaseMs: number) {
    const token = randomUUID();
    const prefix = "stressforge:{ai-chat}:";
    const lock = prefix + "running:" + owner;
    const evalLock = prefix + "running:v5-eval";
    const unavailable = () => new AppException("UNAVAILABLE", "Chat usage could not be checked", { reason: "CHAT_QUOTA_UNAVAILABLE" });
    let result: unknown;
    try {
      result = await this.redis.getClient().eval(RESERVE, {
        keys: [lock, prefix + "daily:" + owner, prefix + "daily", evalLock],
        arguments: [String(userLimit), String(projectLimit), token, String(leaseMs)],
      });
    } catch {
      throw unavailable();
    }
    if (!Array.isArray(result) || result.length !== 2) throw unavailable();
    const [limit, retryAfterSeconds] = result;
    if (limit !== "ok" || retryAfterSeconds !== 0) {
      if (!["busy", "user", "project"].includes(limit) || !Number.isSafeInteger(retryAfterSeconds) || retryAfterSeconds < 1) throw unavailable();
      throw new AppException("RATE_LIMITED", "Chat usage limit reached", { reason: "CHAT_QUOTA", limit, retryAfterSeconds });
    }
    // Charged even on timeout or cancellation. Only the owning request may clear the lease.
    return async () => {
      try {
        await this.redis.getClient().eval(RELEASE, { keys: [lock], arguments: [token] });
      } catch {
        // The lease expires on its own. Never re-dispatch or replace an answer on cleanup failure.
      }
    };
  }
}
