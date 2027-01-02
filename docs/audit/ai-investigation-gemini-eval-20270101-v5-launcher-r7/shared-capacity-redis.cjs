'use strict';
// Atomic shared Redis quota reservation for V5 Launcher R7.
// Closes R6 Findings 2 & 5:
//   - Finding 2: Atomically checks and sets durable per-(runId, caseId) consumption key
//     (`stressforge:{ai-chat}:v5-r7:consumed:<runId>:<caseId>`, NX, 7-day TTL, NEVER deleted
//     by release()) so an interrupted attempt cannot be repeated even after dual-file rollback.
//   - Finding 5: Never silently defaults AI_CHAT_PROJECT_DAILY_LIMIT to 24. Requires explicit,
//     verified agreement on both the app's effective project daily cap (1..24) and the app's
//     Redis instance/database (protocol/TLS, host, port, db === 0) across env, attestation,
//     and any --redis-url argument.
//   - Preserves R6 confirmed Redis release (DEL === 1, never swallows errors).
const crypto = require('node:crypto');
const net = require('node:net');
const tls = require('node:tls');

const check = (ok, code) => { if (!ok) throw new Error(code); };

const CHAT_QUOTA_PREFIX = 'stressforge:{ai-chat}:';
const SHARED_DAILY_KEY = CHAT_QUOTA_PREFIX + 'daily';
const RUNNING_PATTERN = CHAT_QUOTA_PREFIX + 'running:*';
const EVAL_LOCK_KEY = CHAT_QUOTA_PREFIX + 'running:v5-eval';
const CONSUMED_CASE_PREFIX = CHAT_QUOTA_PREFIX + 'v5-r7:consumed:';
const APP_CONFIG_KEY = CHAT_QUOTA_PREFIX + 'config';
const MAX_APP_PROJECT_DAILY_LIMIT = 24; // Mirrors app.config.ts:60 AI_CHAT_PROJECT_DAILY_LIMIT max(24)
const APP_REDIS_DB_INDEX = 0; // Mirrors StressForge RedisCacheService default DB 0
const CONSUMED_CASE_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days durable consumption record

const RESERVE_SHARED_LUA = `
local now = tonumber(redis.call('TIME')[1])
local day = math.floor(now / 86400)
local reset = (day + 1) * 86400
if redis.call('EXISTS', KEYS[3]) == 1 then return {'case_consumed', 0} end
local publishedCap = redis.call('HGET', KEYS[4], 'projectDailyLimit')
if publishedCap then
  local numCap = tonumber(publishedCap)
  if not numCap or numCap < tonumber(ARGV[1]) then return {'cap_mismatch', numCap or 0} end
end
local active = redis.call('KEYS', ARGV[4])
if #active > 0 then return {'busy', #active} end
local project = 0
if redis.call('HGET', KEYS[2], 'day') == tostring(day) then
  project = tonumber(redis.call('HGET', KEYS[2], 'count')) or 0
end
if project >= tonumber(ARGV[1]) then return {'project', reset - now} end
redis.call('SET', KEYS[3], ARGV[5], 'NX', 'EX', tonumber(ARGV[6]))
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

function normalizeHost(host) {
  const h = String(host || '').trim().toLowerCase();
  check(h.length > 0, 'APP_REDIS_TARGET_UNVERIFIED');
  return h;
}

function parseRedisUrlTarget(redisUrl) {
  check(typeof redisUrl === 'string' && redisUrl.trim().length > 0, 'REDIS_SHARED_RESERVATION_REQUIRED');
  let parsed;
  try {
    parsed = new URL(redisUrl.trim());
  } catch {
    throw new Error('REDIS_URL_INVALID');
  }
  check(parsed.protocol === 'redis:' || parsed.protocol === 'rediss:', 'REDIS_PROTOCOL_INVALID');
  const tlsEnabled = parsed.protocol === 'rediss:';
  const host = normalizeHost(parsed.hostname);
  const port = parsed.port ? parsePositiveIntStrict(parsed.port, 'REDIS_URL_INVALID') : 6379;
  const dbPath = parsed.pathname ? parsed.pathname.replace(/^\//, '') : '';
  let db = 0;
  if (dbPath !== '') {
    check(/^\d+$/.test(dbPath), 'REDIS_DB_MISMATCH');
    db = Number(dbPath);
  }
  check(db === APP_REDIS_DB_INDEX, 'REDIS_DB_MISMATCH');
  return {
    tls: tlsEnabled,
    host,
    port,
    db,
    username: parsed.username ? decodeURIComponent(parsed.username) : null,
    password: parsed.password ? decodeURIComponent(parsed.password) : null,
  };
}

function resolveAppRedisTargetFromEnv(env) {
  check(env && typeof env === 'object', 'APP_REDIS_TARGET_UNVERIFIED');
  const rawHost = env.REDIS_HOST;
  const rawPort = env.REDIS_PORT;
  const rawTls = env.REDIS_TLS;
  check(typeof rawHost === 'string' && rawHost.trim().length > 0, 'APP_REDIS_TARGET_UNVERIFIED');
  check(rawPort !== undefined && rawPort !== null && String(rawPort).trim() !== '', 'APP_REDIS_TARGET_UNVERIFIED');
  check(rawTls === 'true' || rawTls === 'false', 'APP_REDIS_TARGET_UNVERIFIED');
  const port = parsePositiveIntStrict(rawPort, 'APP_REDIS_TARGET_UNVERIFIED');
  check(port >= 1 && port <= 65535, 'APP_REDIS_TARGET_UNVERIFIED');
  return {
    host: normalizeHost(rawHost),
    port,
    tls: rawTls === 'true',
    db: APP_REDIS_DB_INDEX,
    password: typeof env.REDIS_PASSWORD === 'string' && env.REDIS_PASSWORD.length > 0 ? env.REDIS_PASSWORD : null,
  };
}

function verifyAttestedQuotaTarget(attestedTarget) {
  check(attestedTarget && typeof attestedTarget === 'object', 'ATTESTED_QUOTA_TARGET_REQUIRED');
  const cap = attestedTarget.appProjectDailyLimit;
  check(
    Number.isSafeInteger(cap) && cap >= 1 && cap <= MAX_APP_PROJECT_DAILY_LIMIT,
    'APP_PROJECT_DAILY_LIMIT_INVALID',
  );
  const host = normalizeHost(attestedTarget.redisHost);
  const port = attestedTarget.redisPort;
  check(Number.isSafeInteger(port) && port >= 1 && port <= 65535, 'ATTESTED_QUOTA_TARGET_REQUIRED');
  check(typeof attestedTarget.redisTls === 'boolean', 'ATTESTED_QUOTA_TARGET_REQUIRED');
  check(attestedTarget.redisDb === APP_REDIS_DB_INDEX, 'REDIS_DB_MISMATCH');
  return {
    appProjectDailyLimit: cap,
    redisHost: host,
    redisPort: port,
    redisTls: attestedTarget.redisTls,
    redisDb: APP_REDIS_DB_INDEX,
  };
}

function resolveVerifiedSharedQuotaConfig({ env = {}, cliLimit, cliRedisUrl, attestedTarget } = {}) {
  // Finding 5: Never silently default AI_CHAT_PROJECT_DAILY_LIMIT to 24.
  const rawEnvLimit = env && env.AI_CHAT_PROJECT_DAILY_LIMIT;
  check(
    rawEnvLimit !== undefined && rawEnvLimit !== null && String(rawEnvLimit).trim() !== '',
    'APP_PROJECT_DAILY_LIMIT_UNVERIFIED',
  );
  const appProjectDailyLimit = parsePositiveIntStrict(rawEnvLimit, 'APP_PROJECT_DAILY_LIMIT_INVALID');
  check(appProjectDailyLimit <= MAX_APP_PROJECT_DAILY_LIMIT, 'APP_PROJECT_DAILY_LIMIT_INVALID');

  const attested = verifyAttestedQuotaTarget(attestedTarget);
  check(attested.appProjectDailyLimit === appProjectDailyLimit, 'APP_PROJECT_DAILY_LIMIT_MISMATCH');

  let effectiveDailyLimit = appProjectDailyLimit;
  if (cliLimit !== undefined && cliLimit !== null && String(cliLimit).trim() !== '') {
    const requested = parsePositiveIntStrict(cliLimit, 'SHARED_LIMIT_INVALID');
    check(requested <= appProjectDailyLimit, 'SHARED_LIMIT_EXCEEDS_APP_CAP');
    effectiveDailyLimit = requested;
  }

  const appRedis = resolveAppRedisTargetFromEnv(env);
  check(
    appRedis.host === attested.redisHost &&
    appRedis.port === attested.redisPort &&
    appRedis.tls === attested.redisTls &&
    appRedis.db === attested.redisDb,
    'REDIS_TARGET_MISMATCH',
  );

  // If --redis-url or env.REDIS_URL is supplied, require exact canonical agreement with app Redis target & DB 0.
  const candidateUrl = (cliRedisUrl && String(cliRedisUrl).trim()) || (env.REDIS_URL && String(env.REDIS_URL).trim()) || null;
  let connectionTarget = {
    protocol: appRedis.tls ? 'rediss:' : 'redis:',
    host: appRedis.host,
    port: appRedis.port,
    db: APP_REDIS_DB_INDEX,
    username: null,
    password: appRedis.password,
  };

  if (candidateUrl) {
    const parsedUrl = parseRedisUrlTarget(candidateUrl);
    check(
      parsedUrl.host === appRedis.host &&
      parsedUrl.port === appRedis.port &&
      parsedUrl.tls === appRedis.tls &&
      parsedUrl.db === appRedis.db,
      'REDIS_TARGET_MISMATCH',
    );
    connectionTarget = {
      protocol: parsedUrl.tls ? 'rediss:' : 'redis:',
      host: parsedUrl.host,
      port: parsedUrl.port,
      db: parsedUrl.db,
      username: parsedUrl.username,
      password: parsedUrl.password || appRedis.password,
    };
  }

  return {
    appProjectDailyLimit,
    effectiveDailyLimit,
    redisTarget: {
      host: connectionTarget.host,
      port: connectionTarget.port,
      tls: connectionTarget.protocol === 'rediss:',
      db: connectionTarget.db,
    },
    connectionTarget,
  };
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

function createRespRedisClient(targetOrUrl, options = {}) {
  let conn;
  if (typeof targetOrUrl === 'string') {
    const parsed = parseRedisUrlTarget(targetOrUrl);
    conn = {
      protocol: parsed.tls ? 'rediss:' : 'redis:',
      host: parsed.host,
      port: parsed.port,
      db: parsed.db,
      username: parsed.username,
      password: parsed.password,
    };
  } else {
    check(targetOrUrl && typeof targetOrUrl === 'object', 'REDIS_SHARED_RESERVATION_REQUIRED');
    check(targetOrUrl.protocol === 'redis:' || targetOrUrl.protocol === 'rediss:', 'REDIS_PROTOCOL_INVALID');
    check(targetOrUrl.db === APP_REDIS_DB_INDEX, 'REDIS_DB_MISMATCH');
    conn = targetOrUrl;
  }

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

      const socket = conn.protocol === 'rediss:'
        ? tls.connect({ host: conn.host, port: conn.port, servername: conn.host })
        : net.connect({ host: conn.host, port: conn.port });

      socket.setTimeout(timeoutMs);
      let rx = Buffer.alloc(0);
      const responses = [];

      socket.on('timeout', () => done(new Error('REDIS_TIMEOUT')));
      socket.on('error', () => done(new Error('REDIS_SHARED_QUOTA_UNAVAILABLE')));
      socket.on('connect', () => {
        const queue = [];
        if (conn.password) {
          queue.push(conn.username ? ['AUTH', conn.username, conn.password] : ['AUTH', conn.password]);
        }
        queue.push(['SELECT', String(APP_REDIS_DB_INDEX)]);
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
  // Finding 5: Never silently default appProjectDailyLimit to 24.
  const appProjectDailyLimit = options.appProjectDailyLimit;
  check(
    Number.isSafeInteger(appProjectDailyLimit) &&
    appProjectDailyLimit >= 1 &&
    appProjectDailyLimit <= MAX_APP_PROJECT_DAILY_LIMIT,
    'APP_PROJECT_DAILY_LIMIT_UNVERIFIED',
  );
  const sharedProviderDailyLimit = options.sharedProviderDailyLimit ?? appProjectDailyLimit;
  check(Number.isSafeInteger(sharedProviderDailyLimit) && sharedProviderDailyLimit >= 1, 'SHARED_LIMIT_INVALID');
  check(sharedProviderDailyLimit <= appProjectDailyLimit, 'SHARED_LIMIT_EXCEEDS_APP_CAP');

  return {
    async acquire({ runId, caseId, ttlMs = 15_000 }) {
      check(typeof runId === 'string' && /^v5-r7-[a-f0-9]{32}$/.test(runId), 'INVALID_RUN_ID');
      check(typeof caseId === 'string' && /^G[1-6]$/.test(caseId), 'INVALID_CASE_ID');
      check(Number.isSafeInteger(ttlMs) && ttlMs >= 1000, 'SHARED_LEASE_TTL_INVALID');
      const token = `${runId}:${caseId}:${crypto.randomBytes(16).toString('hex')}`;
      const consumedKey = `${CONSUMED_CASE_PREFIX}${runId}:${caseId}`;
      let result;
      try {
        result = await redisClient.eval(RESERVE_SHARED_LUA, {
          keys: [EVAL_LOCK_KEY, SHARED_DAILY_KEY, consumedKey, APP_CONFIG_KEY],
          arguments: [
            String(sharedProviderDailyLimit),
            token,
            String(ttlMs),
            RUNNING_PATTERN,
            token,
            String(CONSUMED_CASE_TTL_SECONDS),
          ],
        });
      } catch {
        throw new Error('REDIS_SHARED_QUOTA_UNAVAILABLE');
      }
      check(Array.isArray(result) && result.length === 2, 'REDIS_SHARED_QUOTA_UNAVAILABLE');
      const [status, metric] = result;
      if (status === 'case_consumed') throw new Error('CASE_ALREADY_CONSUMED_IN_SHARED_STORE');
      if (status === 'cap_mismatch') throw new Error('REDIS_APP_CAP_MISMATCH');
      if (status === 'busy') throw new Error('SHARED_REDIS_CAPACITY_BUSY');
      if (status === 'project') throw new Error('SHARED_REDIS_DAILY_BUDGET_EXHAUSTED');
      check(status === 'ok' && Number.isSafeInteger(metric) && metric >= 1 && metric <= sharedProviderDailyLimit, 'REDIS_SHARED_QUOTA_UNAVAILABLE');
      return {
        token,
        runId,
        caseId,
        lockKey: EVAL_LOCK_KEY,
        dailyKey: SHARED_DAILY_KEY,
        consumedKey,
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

    // Never swallow release errors; require confirmed deletion (DEL === 1) before advancing.
    // Never deletes consumedKey so interrupted attempts stay permanently consumed.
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
  CONSUMED_CASE_PREFIX,
  APP_CONFIG_KEY,
  MAX_APP_PROJECT_DAILY_LIMIT,
  APP_REDIS_DB_INDEX,
  CONSUMED_CASE_TTL_SECONDS,
  RESERVE_SHARED_LUA,
  VERIFY_SHARED_LUA,
  RELEASE_SHARED_LUA,
  parseRedisUrlTarget,
  resolveAppRedisTargetFromEnv,
  verifyAttestedQuotaTarget,
  resolveVerifiedSharedQuotaConfig,
  encodeRespCommand,
  parseRespValue,
  createRespRedisClient,
  createRedisSharedQuotaProvider,
};
