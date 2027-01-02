'use strict';
// Atomic shared Redis quota reservation for V5 Launcher R6.
// Coordinates bidirectionally with StressForge Assistant's ChatQuota
// (nest-boilerplate/nest-boilerplate/src/modules/ai/chat/chat-quota.ts)
// on the exact same Redis hash tag & keys:
//   - stressforge:{ai-chat}:daily         (shared UTC-day project counter hash)
//   - stressforge:{ai-chat}:running:*     (in-flight Assistant & Eval leases)
//   - stressforge:{ai-chat}:running:v5-eval (checked by BOTH R6 and Assistant ChatQuota)
// Enforces the app's effective AI_CHAT_PROJECT_DAILY_LIMIT cap (1..24, app.config.ts:60)
// and requires confirmed lock release on cleanup (never swallows release failures).
const crypto = require('node:crypto');
const net = require('node:net');
const tls = require('node:tls');

const check = (ok, code) => { if (!ok) throw new Error(code); };

const CHAT_QUOTA_PREFIX = 'stressforge:{ai-chat}:';
const SHARED_DAILY_KEY = CHAT_QUOTA_PREFIX + 'daily';
const RUNNING_PATTERN = CHAT_QUOTA_PREFIX + 'running:*';
const EVAL_LOCK_KEY = CHAT_QUOTA_PREFIX + 'running:v5-eval';
const MAX_APP_PROJECT_DAILY_LIMIT = 24; // Mirrors app.config.ts:60 AI_CHAT_PROJECT_DAILY_LIMIT max(24)

const RESERVE_SHARED_LUA = `
local now = tonumber(redis.call('TIME')[1])
local day = math.floor(now / 86400)
local reset = (day + 1) * 86400
local active = redis.call('KEYS', ARGV[4])
if #active > 0 then return {'busy', #active} end
local project = 0
if redis.call('HGET', KEYS[2], 'day') == tostring(day) then
  project = tonumber(redis.call('HGET', KEYS[2], 'count')) or 0
end
if project >= tonumber(ARGV[1]) then return {'project', reset - now} end
redis.call('SET', KEYS[1], ARGV[2], 'PX', ARGV[3])
redis.call('HSET', KEYS[2], 'day', day, 'count', project + 1)
redis.call('EXPIREAT', KEYS[2], reset)
return {'ok', project + 1}
`;

const VERIFY_SHARED_LUA = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return {'lost', 0} end
local active = redis.call('KEYS', ARGV[2])
if #active ~= 1 or active[1] ~= KEYS[1] then return {'contended', #active} end
local pttl = redis.call('PTTL', KEYS[1])
if pttl <= 0 then return {'expired', 0} end
return {'ok', pttl}
`;

const RELEASE_SHARED_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0
`;

function parsePositiveIntStrict(raw, errorCode) {
  const str = String(raw).trim();
  check(/^\d+$/.test(str), errorCode);
  const num = Number(str);
  check(Number.isSafeInteger(num) && num >= 1, errorCode);
  return num;
}

function resolveEffectiveSharedDailyLimit({ env = {}, cliLimit } = {}) {
  const rawEnv = env && env.AI_CHAT_PROJECT_DAILY_LIMIT;
  let appProjectDailyLimit = MAX_APP_PROJECT_DAILY_LIMIT;
  if (rawEnv !== undefined && rawEnv !== null && String(rawEnv).trim() !== '') {
    appProjectDailyLimit = parsePositiveIntStrict(rawEnv, 'APP_PROJECT_DAILY_LIMIT_INVALID');
    check(appProjectDailyLimit <= MAX_APP_PROJECT_DAILY_LIMIT, 'APP_PROJECT_DAILY_LIMIT_INVALID');
  }

  let effectiveDailyLimit = appProjectDailyLimit;
  if (cliLimit !== undefined && cliLimit !== null && String(cliLimit).trim() !== '') {
    const requested = parsePositiveIntStrict(cliLimit, 'SHARED_LIMIT_INVALID');
    check(requested <= appProjectDailyLimit, 'SHARED_LIMIT_EXCEEDS_APP_CAP');
    effectiveDailyLimit = requested;
  }

  return { appProjectDailyLimit, effectiveDailyLimit };
}

function encodeRespCommand(args) {
  const parts = [`*${args.length}\r\n`];
  for (const arg of args) {
    const s = String(arg);
    parts.push(`$${Buffer.byteLength(s, 'utf8')}\r\n${s}\r\n`);
  }
  return Buffer.from(parts.join(''), 'utf8');
}

function parseRespValue(buf, offset = 0) {
  if (offset >= buf.length) return null;
  const prefix = String.fromCharCode(buf[offset]);
  const crlf = buf.indexOf('\r\n', offset);
  if (crlf === -1) return null;
  const line = buf.slice(offset + 1, crlf).toString('utf8');

  if (prefix === '+') return { value: line, nextOffset: crlf + 2 };
  if (prefix === '-') return { error: new Error(`REDIS_ERROR:${line}`), nextOffset: crlf + 2 };
  if (prefix === ':') return { value: Number(line), nextOffset: crlf + 2 };
  if (prefix === '$') {
    const len = Number(line);
    if (len === -1) return { value: null, nextOffset: crlf + 2 };
    const start = crlf + 2;
    const end = start + len;
    if (end + 2 > buf.length) return null;
    return { value: buf.slice(start, end).toString('utf8'), nextOffset: end + 2 };
  }
  if (prefix === '*') {
    const count = Number(line);
    if (count === -1) return { value: null, nextOffset: crlf + 2 };
    const arr = [];
    let pos = crlf + 2;
    for (let i = 0; i < count; i++) {
      const item = parseRespValue(buf, pos);
      if (!item) return null;
      if (item.error) return item;
      arr.push(item.value);
      pos = item.nextOffset;
    }
    return { value: arr, nextOffset: pos };
  }
  throw new Error(`RESP_PARSE_UNSUPPORTED_PREFIX:${prefix}`);
}

function createRespRedisClient(redisUrl, options = {}) {
  check(typeof redisUrl === 'string' && redisUrl.trim().length > 0, 'REDIS_SHARED_RESERVATION_REQUIRED');
  let parsed;
  try {
    parsed = new URL(redisUrl);
  } catch {
    throw new Error('REDIS_URL_INVALID');
  }
  check(parsed.protocol === 'redis:' || parsed.protocol === 'rediss:', 'REDIS_PROTOCOL_INVALID');
  const host = parsed.hostname || '127.0.0.1';
  const port = parsed.port ? Number(parsed.port) : 6379;
  const password = parsed.password ? decodeURIComponent(parsed.password) : null;
  const username = parsed.username ? decodeURIComponent(parsed.username) : null;
  const dbPath = parsed.pathname ? parsed.pathname.replace(/^\//, '') : '';
  const dbIndex = dbPath ? Number(dbPath) : 0;
  const timeoutMs = options.timeoutMs ?? 5000;

  function sendCommands(commands) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (err, val) => {
        if (settled) return;
        settled = true;
        try { socket.destroy(); } catch {}
        if (err) reject(err);
        else resolve(val);
      };

      const socket = parsed.protocol === 'rediss:'
        ? tls.connect({ host, port, servername: host })
        : net.connect({ host, port });

      socket.setTimeout(timeoutMs);
      let rx = Buffer.alloc(0);
      const responses = [];

      socket.on('timeout', () => done(new Error('REDIS_TIMEOUT')));
      socket.on('error', () => done(new Error('REDIS_SHARED_QUOTA_UNAVAILABLE')));
      socket.on('connect', () => {
        const queue = [];
        if (password) {
          queue.push(username ? ['AUTH', username, password] : ['AUTH', password]);
        }
        if (Number.isSafeInteger(dbIndex) && dbIndex > 0) {
          queue.push(['SELECT', String(dbIndex)]);
        }
        for (const cmd of commands) queue.push(cmd);
        socket._expectedCount = queue.length;
        for (const cmd of queue) socket.write(encodeRespCommand(cmd));
      });
      socket.on('data', chunk => {
        rx = Buffer.concat([rx, chunk]);
        try {
          while (true) {
            const parsedVal = parseRespValue(rx, 0);
            if (!parsedVal) break;
            rx = rx.slice(parsedVal.nextOffset);
            if (parsedVal.error) return done(parsedVal.error);
            responses.push(parsedVal.value);
            if (responses.length === socket._expectedCount) {
              return done(null, responses[responses.length - 1]);
            }
          }
        } catch (err) {
          done(err);
        }
      });
      socket.on('close', () => {
        if (!settled) done(new Error('REDIS_SHARED_QUOTA_UNAVAILABLE'));
      });
    });
  }

  return {
    async eval(script, { keys = [], arguments: argv = [] }) {
      return sendCommands([['EVAL', script, String(keys.length), ...keys, ...argv]]);
    },
  };
}

function createRedisSharedQuotaProvider(redisClient, options = {}) {
  check(redisClient && typeof redisClient.eval === 'function', 'REDIS_SHARED_RESERVATION_REQUIRED');
  const appProjectDailyLimit = options.appProjectDailyLimit ?? MAX_APP_PROJECT_DAILY_LIMIT;
  check(
    Number.isSafeInteger(appProjectDailyLimit) &&
    appProjectDailyLimit >= 1 &&
    appProjectDailyLimit <= MAX_APP_PROJECT_DAILY_LIMIT,
    'APP_PROJECT_DAILY_LIMIT_INVALID',
  );
  const sharedProviderDailyLimit = options.sharedProviderDailyLimit ?? appProjectDailyLimit;
  check(Number.isSafeInteger(sharedProviderDailyLimit) && sharedProviderDailyLimit >= 1, 'SHARED_LIMIT_INVALID');
  check(sharedProviderDailyLimit <= appProjectDailyLimit, 'SHARED_LIMIT_EXCEEDS_APP_CAP');

  return {
    async acquire({ caseId, ttlMs = 15_000 }) {
      check(typeof caseId === 'string' && /^G[1-6]$/.test(caseId), 'INVALID_CASE_ID');
      check(Number.isSafeInteger(ttlMs) && ttlMs >= 1000, 'SHARED_LEASE_TTL_INVALID');
      const token = `${caseId}:${crypto.randomBytes(16).toString('hex')}`;
      let result;
      try {
        result = await redisClient.eval(RESERVE_SHARED_LUA, {
          keys: [EVAL_LOCK_KEY, SHARED_DAILY_KEY],
          arguments: [String(sharedProviderDailyLimit), token, String(ttlMs), RUNNING_PATTERN],
        });
      } catch {
        throw new Error('REDIS_SHARED_QUOTA_UNAVAILABLE');
      }
      check(Array.isArray(result) && result.length === 2, 'REDIS_SHARED_QUOTA_UNAVAILABLE');
      const [status, metric] = result;
      if (status === 'busy') throw new Error('SHARED_REDIS_CAPACITY_BUSY');
      if (status === 'project') throw new Error('SHARED_REDIS_DAILY_BUDGET_EXHAUSTED');
      check(status === 'ok' && Number.isSafeInteger(metric) && metric >= 1 && metric <= sharedProviderDailyLimit, 'REDIS_SHARED_QUOTA_UNAVAILABLE');
      return {
        token,
        caseId,
        lockKey: EVAL_LOCK_KEY,
        dailyKey: SHARED_DAILY_KEY,
        reservedSharedDailyTotal: metric,
        sharedProviderDailyLimit,
        appProjectDailyLimit,
      };
    },

    async verifyActive(lease) {
      check(lease && typeof lease.token === 'string', 'SHARED_LEASE_MISSING');
      let result;
      try {
        result = await redisClient.eval(VERIFY_SHARED_LUA, {
          keys: [EVAL_LOCK_KEY],
          arguments: [lease.token, RUNNING_PATTERN],
        });
      } catch {
        throw new Error('REDIS_SHARED_QUOTA_UNAVAILABLE');
      }
      check(Array.isArray(result) && result.length === 2, 'REDIS_SHARED_QUOTA_UNAVAILABLE');
      const [status, pttl] = result;
      if (status === 'lost') throw new Error('SHARED_REDIS_LEASE_LOST');
      if (status === 'contended') throw new Error('SHARED_REDIS_LEASE_CONTENDED');
      if (status === 'expired') throw new Error('SHARED_REDIS_LEASE_EXPIRED');
      check(status === 'ok' && Number.isSafeInteger(pttl) && pttl > 0, 'REDIS_SHARED_QUOTA_UNAVAILABLE');
      return true;
    },

    // R6: Never swallow release errors; require confirmed deletion (DEL === 1) before advancing.
    async release(lease) {
      check(lease && typeof lease.token === 'string', 'SHARED_LEASE_MISSING');
      let released;
      try {
        released = await redisClient.eval(RELEASE_SHARED_LUA, {
          keys: [EVAL_LOCK_KEY],
          arguments: [lease.token],
        });
      } catch {
        throw new Error('SHARED_REDIS_RELEASE_FAILED');
      }
      check(released === 1, 'SHARED_REDIS_RELEASE_UNCONFIRMED');
      return { released: true, lockKey: EVAL_LOCK_KEY };
    },
  };
}

module.exports = {
  CHAT_QUOTA_PREFIX,
  SHARED_DAILY_KEY,
  RUNNING_PATTERN,
  EVAL_LOCK_KEY,
  MAX_APP_PROJECT_DAILY_LIMIT,
  RESERVE_SHARED_LUA,
  VERIFY_SHARED_LUA,
  RELEASE_SHARED_LUA,
  resolveEffectiveSharedDailyLimit,
  encodeRespCommand,
  parseRespValue,
  createRespRedisClient,
  createRedisSharedQuotaProvider,
};
