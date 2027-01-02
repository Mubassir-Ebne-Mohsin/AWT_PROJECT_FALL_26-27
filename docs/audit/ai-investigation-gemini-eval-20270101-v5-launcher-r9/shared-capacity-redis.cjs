'use strict';
// Atomic shared Redis quota reservation for V5 Launcher R9.
// Closes R8 Findings 1 & 3:
//   - Finding 1:
//     * One-time run anchor binding (`BIND_RUN_ANCHOR_LUA` rejects re-binding an existing anchor
//       with `REDIS_RUN_ANCHOR_ALREADY_BOUND`, paired with CLI/ledger `INIT_UNBOUND -> READY`
//       so an existing run with prior history can never be re-bound).
//     * One-way pre-probe shared dispatch receipt (`MARK_DISPATCHED_LUA` sets persistent
//       `stressforge:{ai-chat}:v5-r9:consumed:<runId>:<caseId>` = `dispatchHead` NX, NO TTL)
//       BEFORE `verifyModelAvailability()` so a probe 503 + local rollback can never replay G1.
//     * Persistent one-way `acquired:<runId>:<caseId>` key in `RESERVE_SHARED_LUA` requires
//       matching pre-probe `consumed:<runId>:<caseId>` receipt.
//   - Finding 3:
//     * `VERIFY_SHARED_LUA` verifies persistent run anchor, pre-probe dispatch receipt,
//       acquired key, exclusive eval lock, and remaining lease TTL `pttl > minRemainingMs`
//       right at the final fetch boundary before transport.
const crypto = require('node:crypto');
const net = require('node:net');
const tls = require('node:tls');

const check = (ok, code) => { if (!ok) throw new Error(code); };

const CHAT_QUOTA_PREFIX = 'stressforge:{ai-chat}:';
const SHARED_DAILY_KEY = CHAT_QUOTA_PREFIX + 'daily';
const RUNNING_PATTERN = CHAT_QUOTA_PREFIX + 'running:*';
const EVAL_LOCK_KEY = CHAT_QUOTA_PREFIX + 'running:v5-eval';
const RUN_ANCHOR_PREFIX = CHAT_QUOTA_PREFIX + 'v5-r9:run:';
const CONSUMED_CASE_PREFIX = CHAT_QUOTA_PREFIX + 'v5-r9:consumed:';
const ACQUIRED_CASE_PREFIX = CHAT_QUOTA_PREFIX + 'v5-r9:acquired:';
const APP_CONFIG_KEY = CHAT_QUOTA_PREFIX + 'config';
const MAX_APP_PROJECT_DAILY_LIMIT = 24;
const APP_REDIS_DB_INDEX = 0;
const RUN_ID_RE = /^v5-r9-[a-f0-9]{32}$/;
const SHA256_RE = /^[a-f0-9]{64}$/;

// One-time binding of a unique run anchor permanently (NX, no TTL) in Redis.
// Rejects re-binding if already present so binding can never recreate history for an existing run.
const BIND_RUN_ANCHOR_LUA = `
local existing = redis.call('GET', KEYS[1])
if existing then
  if existing == ARGV[1] then return {'already_bound', 0} end
  return {'anchor_conflict', 0}
end
local ok = redis.call('SET', KEYS[1], ARGV[1], 'NX')
if not ok then return {'already_bound', 0} end
return {'bound', 1}
`;

// One-way pre-probe dispatch receipt in Redis (NX, no TTL).
// Executed BEFORE model availability probe so even a probe failure (HTTP 503) permanently
// consumes the case in the shared store and prevents replay after local file rollback.
const MARK_DISPATCHED_LUA = `
local anchor = redis.call('GET', KEYS[1])
if not anchor then return {'run_anchor_missing', 0} end
if anchor ~= ARGV[1] then return {'run_anchor_mismatch', 0} end
if redis.call('EXISTS', KEYS[2]) == 1 then return {'case_consumed', 0} end
local ok = redis.call('SET', KEYS[2], ARGV[2], 'NX')
if not ok then return {'case_consumed', 0} end
return {'marked', 1}
`;

// Atomically verifies persistent run anchor + matching pre-probe dispatch receipt + no prior
// lease acquisition + valid cap + valid counter, then permanently marks acquiredKey (NX, no TTL),
// acquires eval lock, and increments daily count.
const RESERVE_SHARED_LUA = `
local now = tonumber(redis.call('TIME')[1])
local day = math.floor(now / 86400)
local reset = (day + 1) * 86400
local anchor = redis.call('GET', KEYS[5])
if not anchor then return {'run_anchor_missing', 0} end
if anchor ~= ARGV[6] then return {'run_anchor_mismatch', 0} end
if redis.call('GET', KEYS[3]) ~= ARGV[7] then return {'dispatch_receipt_missing', 0} end
if redis.call('EXISTS', KEYS[6]) == 1 then return {'case_already_acquired', 0} end
local publishedCap = redis.call('HGET', KEYS[4], 'projectDailyLimit')
if publishedCap then
  if not string.match(publishedCap, '^%d+$') then return {'cap_mismatch', 0} end
  local numCap = tonumber(publishedCap)
  if not numCap or numCap < 1 or numCap < tonumber(ARGV[1]) then return {'cap_mismatch', numCap or 0} end
end
local active = redis.call('KEYS', ARGV[4])
if #active > 0 then return {'busy', #active} end
local project = 0
local storedDay = redis.call('HGET', KEYS[2], 'day')
if storedDay == tostring(day) then
  local rawCount = redis.call('HGET', KEYS[2], 'count')
  if not rawCount or not string.match(rawCount, '^%d+$') then
    return {'malformed_counter', 0}
  end
  local parsedCount = tonumber(rawCount)
  if not parsedCount or parsedCount < 0 or math.floor(parsedCount) ~= parsedCount then
    return {'malformed_counter', 0}
  end
  project = parsedCount
end
if project >= tonumber(ARGV[1]) then return {'project', reset - now} end
local setAcquired = redis.call('SET', KEYS[6], ARGV[5], 'NX')
if not setAcquired then return {'case_already_acquired', 0} end
redis.call('SET', KEYS[1], ARGV[2], 'PX', ARGV[3])
redis.call('HSET', KEYS[2], 'day', day, 'count', project + 1)
redis.call('EXPIREAT', KEYS[2], reset)
return {'ok', project + 1}
`;

// Verifies lease ownership, exclusive active lock, sufficient remaining PTTL (> minRemainingMs),
// persistent run anchor, pre-probe dispatch receipt, and acquired key.
const VERIFY_SHARED_LUA = `
local anchor = redis.call('GET', KEYS[2])
if not anchor then return {'run_anchor_missing', 0} end
if anchor ~= ARGV[3] then return {'run_anchor_mismatch', 0} end
if redis.call('GET', KEYS[3]) ~= ARGV[4] then return {'consumed_missing', 0} end
if redis.call('GET', KEYS[4]) ~= ARGV[1] then return {'acquired_missing', 0} end
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return {'lost', 0} end
local active = redis.call('KEYS', ARGV[2])
if #active ~= 1 or active[1] ~= KEYS[1] then return {'contended', #active} end
local pttl = redis.call('PTTL', KEYS[1])
if pttl <= 0 then return {'expired', 0} end
local minPttl = tonumber(ARGV[5]) or 0
if minPttl > 0 and pttl <= minPttl then return {'insufficient_ttl', pttl} end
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

function assertUrlMatchesAppRedis(parsedUrl, appRedis) {
  check(
    parsedUrl.host === appRedis.host &&
    parsedUrl.port === appRedis.port &&
    parsedUrl.tls === appRedis.tls &&
    parsedUrl.db === appRedis.db,
    'REDIS_TARGET_MISMATCH',
  );
}

function resolveVerifiedSharedQuotaConfig({ env = {}, cliLimit, cliRedisUrl, attestedTarget } = {}) {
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

  const suppliedUrls = [];
  if (cliRedisUrl !== undefined && cliRedisUrl !== null && String(cliRedisUrl).trim() !== '') {
    suppliedUrls.push(String(cliRedisUrl).trim());
  }
  if (env && env.REDIS_URL !== undefined && env.REDIS_URL !== null && String(env.REDIS_URL).trim() !== '') {
    suppliedUrls.push(String(env.REDIS_URL).trim());
  }

  let connectionTarget = {
    protocol: appRedis.tls ? 'rediss:' : 'redis:',
    host: appRedis.host,
    port: appRedis.port,
    db: APP_REDIS_DB_INDEX,
    username: null,
    password: appRedis.password,
  };

  for (const urlStr of suppliedUrls) {
    const parsedUrl = parseRedisUrlTarget(urlStr);
    assertUrlMatchesAppRedis(parsedUrl, appRedis);
    connectionTarget = {
      protocol: parsedUrl.tls ? 'rediss:' : 'redis:',
      host: parsedUrl.host,
      port: parsedUrl.port,
      db: parsedUrl.db,
      username: parsedUrl.username || connectionTarget.username,
      password: parsedUrl.password || connectionTarget.password,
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
    async bindRunAnchor({ runId, initHead }) {
      check(typeof runId === 'string' && RUN_ID_RE.test(runId), 'INVALID_RUN_ID');
      check(typeof initHead === 'string' && SHA256_RE.test(initHead), 'INVALID_INIT_HEAD');
      const runAnchorKey = `${RUN_ANCHOR_PREFIX}${runId}`;
      let result;
      try {
        result = await redisClient.eval(BIND_RUN_ANCHOR_LUA, {
          keys: [runAnchorKey],
          arguments: [initHead],
        });
      } catch {
        throw new Error('REDIS_SHARED_QUOTA_UNAVAILABLE');
      }
      check(Array.isArray(result) && result.length === 2, 'REDIS_SHARED_QUOTA_UNAVAILABLE');
      const [status] = result;
      if (status === 'already_bound') throw new Error('REDIS_RUN_ANCHOR_ALREADY_BOUND');
      if (status === 'anchor_conflict') throw new Error('REDIS_RUN_ANCHOR_CONFLICT');
      check(status === 'bound', 'REDIS_SHARED_QUOTA_UNAVAILABLE');
      return { bound: true, status, runAnchorKey, runId, initHead };
    },

    async markDispatched({ runId, initHead, caseId, dispatchHead }) {
      check(typeof runId === 'string' && RUN_ID_RE.test(runId), 'INVALID_RUN_ID');
      check(typeof initHead === 'string' && SHA256_RE.test(initHead), 'INVALID_INIT_HEAD');
      check(typeof caseId === 'string' && /^G[1-6]$/.test(caseId), 'INVALID_CASE_ID');
      check(typeof dispatchHead === 'string' && SHA256_RE.test(dispatchHead), 'INVALID_DISPATCH_HEAD');
      const runAnchorKey = `${RUN_ANCHOR_PREFIX}${runId}`;
      const consumedKey = `${CONSUMED_CASE_PREFIX}${runId}:${caseId}`;
      let result;
      try {
        result = await redisClient.eval(MARK_DISPATCHED_LUA, {
          keys: [runAnchorKey, consumedKey],
          arguments: [initHead, dispatchHead],
        });
      } catch {
        throw new Error('REDIS_SHARED_QUOTA_UNAVAILABLE');
      }
      check(Array.isArray(result) && result.length === 2, 'REDIS_SHARED_QUOTA_UNAVAILABLE');
      const [status] = result;
      if (status === 'run_anchor_missing') throw new Error('REDIS_RUN_ANCHOR_MISSING');
      if (status === 'run_anchor_mismatch') throw new Error('REDIS_RUN_ANCHOR_MISMATCH');
      if (status === 'case_consumed') throw new Error('CASE_ALREADY_CONSUMED_IN_SHARED_STORE');
      check(status === 'marked', 'REDIS_SHARED_QUOTA_UNAVAILABLE');
      return { marked: true, runAnchorKey, consumedKey, dispatchHead };
    },

    async acquire({ runId, initHead, caseId, dispatchHead, ttlMs = 15_000 }) {
      check(typeof runId === 'string' && RUN_ID_RE.test(runId), 'INVALID_RUN_ID');
      check(typeof initHead === 'string' && SHA256_RE.test(initHead), 'INVALID_INIT_HEAD');
      check(typeof caseId === 'string' && /^G[1-6]$/.test(caseId), 'INVALID_CASE_ID');
      check(typeof dispatchHead === 'string' && SHA256_RE.test(dispatchHead), 'INVALID_DISPATCH_HEAD');
      check(Number.isSafeInteger(ttlMs) && ttlMs >= 1000, 'SHARED_LEASE_TTL_INVALID');
      const token = `${runId}:${caseId}:${crypto.randomBytes(16).toString('hex')}`;
      const consumedKey = `${CONSUMED_CASE_PREFIX}${runId}:${caseId}`;
      const acquiredKey = `${ACQUIRED_CASE_PREFIX}${runId}:${caseId}`;
      const runAnchorKey = `${RUN_ANCHOR_PREFIX}${runId}`;
      let result;
      try {
        result = await redisClient.eval(RESERVE_SHARED_LUA, {
          keys: [EVAL_LOCK_KEY, SHARED_DAILY_KEY, consumedKey, APP_CONFIG_KEY, runAnchorKey, acquiredKey],
          arguments: [
            String(sharedProviderDailyLimit),
            token,
            String(ttlMs),
            RUNNING_PATTERN,
            token,
            initHead,
            dispatchHead,
          ],
        });
      } catch {
        throw new Error('REDIS_SHARED_QUOTA_UNAVAILABLE');
      }
      check(Array.isArray(result) && result.length === 2, 'REDIS_SHARED_QUOTA_UNAVAILABLE');
      const [status, metric] = result;
      if (status === 'run_anchor_missing') throw new Error('REDIS_RUN_ANCHOR_MISSING');
      if (status === 'run_anchor_mismatch') throw new Error('REDIS_RUN_ANCHOR_MISMATCH');
      if (status === 'dispatch_receipt_missing') throw new Error('SHARED_DISPATCH_RECEIPT_MISSING');
      if (status === 'case_already_acquired') throw new Error('CASE_ALREADY_CONSUMED_IN_SHARED_STORE');
      if (status === 'cap_mismatch') throw new Error('REDIS_APP_CAP_MISMATCH');
      if (status === 'malformed_counter') throw new Error('REDIS_DAILY_COUNTER_MALFORMED');
      if (status === 'busy') throw new Error('SHARED_REDIS_CAPACITY_BUSY');
      if (status === 'project') throw new Error('SHARED_REDIS_DAILY_BUDGET_EXHAUSTED');
      check(status === 'ok' && Number.isSafeInteger(metric) && metric >= 1 && metric <= sharedProviderDailyLimit, 'REDIS_SHARED_QUOTA_UNAVAILABLE');
      return {
        token,
        runId,
        initHead,
        caseId,
        dispatchHead,
        lockKey: EVAL_LOCK_KEY,
        dailyKey: SHARED_DAILY_KEY,
        consumedKey,
        acquiredKey,
        runAnchorKey,
        reservedSharedDailyTotal: metric,
        sharedProviderDailyLimit,
        appProjectDailyLimit,
      };
    },

    async verifyActive(lease, options = {}) {
      check(
        lease &&
        typeof lease.token === 'string' &&
        typeof lease.runAnchorKey === 'string' &&
        typeof lease.consumedKey === 'string' &&
        typeof lease.acquiredKey === 'string' &&
        typeof lease.dispatchHead === 'string',
        'SHARED_LEASE_MISSING',
      );
      const minRemainingMs = Number.isSafeInteger(options.minRemainingMs) && options.minRemainingMs > 0
        ? options.minRemainingMs
        : 0;
      let result;
      try {
        result = await redisClient.eval(VERIFY_SHARED_LUA, {
          keys: [EVAL_LOCK_KEY, lease.runAnchorKey, lease.consumedKey, lease.acquiredKey],
          arguments: [lease.token, RUNNING_PATTERN, lease.initHead, lease.dispatchHead, String(minRemainingMs)],
        });
      } catch {
        throw new Error('REDIS_SHARED_QUOTA_UNAVAILABLE');
      }
      check(Array.isArray(result) && result.length === 2, 'REDIS_SHARED_QUOTA_UNAVAILABLE');
      const [status, pttl] = result;
      if (status === 'run_anchor_missing') throw new Error('REDIS_RUN_ANCHOR_MISSING');
      if (status === 'run_anchor_mismatch') throw new Error('REDIS_RUN_ANCHOR_MISMATCH');
      if (status === 'consumed_missing') throw new Error('REDIS_CONSUMED_RECORD_MISSING');
      if (status === 'acquired_missing') throw new Error('REDIS_ACQUIRED_RECORD_MISSING');
      if (status === 'lost') throw new Error('SHARED_REDIS_LEASE_LOST');
      if (status === 'contended') throw new Error('SHARED_REDIS_LEASE_CONTENDED');
      if (status === 'expired') throw new Error('SHARED_REDIS_LEASE_EXPIRED');
      if (status === 'insufficient_ttl') throw new Error('SHARED_REDIS_LEASE_INSUFFICIENT_TTL');
      check(status === 'ok' && Number.isSafeInteger(pttl) && pttl > minRemainingMs, 'REDIS_SHARED_QUOTA_UNAVAILABLE');
      return { active: true, remainingTtlMs: pttl };
    },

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
  RUN_ANCHOR_PREFIX,
  CONSUMED_CASE_PREFIX,
  ACQUIRED_CASE_PREFIX,
  APP_CONFIG_KEY,
  MAX_APP_PROJECT_DAILY_LIMIT,
  APP_REDIS_DB_INDEX,
  BIND_RUN_ANCHOR_LUA,
  MARK_DISPATCHED_LUA,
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
