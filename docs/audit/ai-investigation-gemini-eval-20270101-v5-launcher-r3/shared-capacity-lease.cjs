'use strict';
// Atomic exclusive shared-capacity lease for V5 Launcher R3.
// Eliminates R2's 60-second static JSON snapshot TOCTOU gap by acquiring an OS-level
// exclusive lockfile (O_CREAT | O_EXCL) + durable UTC-day shared counter immediately
// before reservation, re-verifying lease ownership immediately before provider dispatch,
// and releasing only the in-flight lock in finally (never resetting daily usage).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const check = (ok, code) => { if (!ok) throw new Error(code); };
const day = time => new Date(time).toISOString().slice(0, 10);

function createExclusiveLocalLeaseProvider(leaseDir, options = {}) {
  const sharedProviderDailyLimit = options.sharedProviderDailyLimit ?? 24;
  check(Number.isSafeInteger(sharedProviderDailyLimit) && sharedProviderDailyLimit > 0, 'SHARED_LIMIT_INVALID');
  const resolvedDir = path.resolve(leaseDir);
  const lockFile = path.join(resolvedDir, 'shared-gemini.inflight.lock');
  const counterFile = path.join(resolvedDir, 'shared-gemini.daily.json');

  function readDailyCounters() {
    if (!fs.existsSync(counterFile)) return {};
    return JSON.parse(fs.readFileSync(counterFile, 'utf8'));
  }

  function writeDailyCountersAtomic(counters) {
    const tmp = counterFile + '.tmp.' + process.pid;
    const fd = fs.openSync(tmp, 'w');
    try {
      fs.writeSync(fd, JSON.stringify(counters, null, 2) + '\n', undefined, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, counterFile);
  }

  return {
    acquire({ caseId, utcNowMs, ttlMs = 15_000, externalAssistantDailyUsed = 0 }) {
      check(Number.isSafeInteger(externalAssistantDailyUsed) && externalAssistantDailyUsed >= 0, 'ASSISTANT_USAGE_INVALID');
      fs.mkdirSync(resolvedDir, { recursive: true });

      const leaseId = crypto.randomBytes(16).toString('hex');
      const utcDay = day(utcNowMs);
      const record = {
        leaseId,
        caseId,
        utcDay,
        acquiredAtMs: utcNowMs,
        expiresAtMs: utcNowMs + ttlMs,
        pid: process.pid,
      };

      // Atomic O_CREAT | O_EXCL: fails immediately if another process/Assistant holds the lock.
      let fd;
      try {
        fd = fs.openSync(lockFile, 'wx');
        fs.writeSync(fd, JSON.stringify(record) + '\n', undefined, 'utf8');
        fs.fsyncSync(fd);
      } catch (err) {
        if (err && err.code === 'EEXIST') {
          throw new Error('SHARED_CAPACITY_LOCK_HELD');
        }
        throw err;
      } finally {
        if (fd !== undefined) fs.closeSync(fd);
      }

      try {
        const counters = readDailyCounters();
        const priorUsed = Number.isSafeInteger(counters[utcDay]) ? counters[utcDay] : 0;
        const effectiveUsed = Math.max(priorUsed, externalAssistantDailyUsed);
        check(effectiveUsed + 1 <= sharedProviderDailyLimit, 'SHARED_PROVIDER_DAILY_BUDGET_EXHAUSTED');
        counters[utcDay] = effectiveUsed + 1;
        writeDailyCountersAtomic(counters);
        return {
          ...record,
          reservedDailyTotal: counters[utcDay],
          sharedProviderDailyLimit,
          lockFile,
          counterFile,
        };
      } catch (err) {
        // Release the in-flight lock if budget check failed before reservation.
        try { fs.unlinkSync(lockFile); } catch {}
        throw err;
      }
    },

    verifyActive(lease, utcNowMs) {
      check(lease && typeof lease.leaseId === 'string', 'SHARED_LEASE_MISSING');
      check(fs.existsSync(lockFile), 'SHARED_LEASE_LOST');
      const current = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
      check(current.leaseId === lease.leaseId, 'SHARED_LEASE_STOLEN');
      check(utcNowMs < current.expiresAtMs, 'SHARED_LEASE_EXPIRED');
      return true;
    },

    release(lease) {
      if (!lease || !fs.existsSync(lockFile)) return;
      const current = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
      if (current.leaseId === lease.leaseId) {
        fs.unlinkSync(lockFile);
      }
    },
  };
}

module.exports = { createExclusiveLocalLeaseProvider };
