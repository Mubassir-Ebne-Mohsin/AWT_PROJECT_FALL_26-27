/**
 * V21 latching host eligibility gate. Identical safety ceilings to V18/V20
 * (2,048 MiB RAM, 4 CPUs, AC online, 1,000 ms resource gap, 2,000 ms power gap/freshness, 1,000 ms power helper),
 * with V21 campaign budget 480,000 ms (for 14 x 32 s serial controlled-extension cells).
 */
import {acceptanceLimitsV21, acceptanceRulesV21} from './contract.mjs';

const coverageLimitsV21 = Object.freeze({
  resourceMaximumGapMs: acceptanceRulesV21.host.resourceGapMs,
  powerMaximumGapMs: acceptanceRulesV21.host.powerGapMs,
  powerFreshnessMs: acceptanceRulesV21.host.powerFreshnessMs,
  powerMs: acceptanceRulesV21.host.powerHelperMaxMs,
});

export function createAcceptanceHostGateV21({clock, snapshot, onFailure = () => {}}) {
  const start = clock.now();
  const deadline = start + acceptanceLimitsV21.campaignMs;
  const resources = [];
  const power = [];
  let failure = null;

  const fail = reason => {
    if (failure === null) {
      failure = reason;
      onFailure(reason);
    }
    return failure;
  };
  function resource() {
    const r = {...snapshot(), observedParentMs: clock.now()};
    resources.push(r);
    if (
      !Number.isFinite(r.availableMiB) ||
      !Number.isSafeInteger(r.cpus) ||
      r.availableMiB < acceptanceLimitsV21.availableMiB ||
      r.cpus < acceptanceLimitsV21.cpus
    ) {
      fail('RESOURCE_GATE');
    }
    if (clock.now() >= deadline) fail('SCREEN_DEADLINE');
    return r;
  }
  function assertResources() {
    resource();
    if (failure) throw Error(failure);
  }
  function observePower(p) {
    power.push(structuredClone(p));
    if (
      p.online !== true ||
      p.raw !== 'Online\n' ||
      p.streamsJoined !== true ||
      p.exit?.code !== 0 ||
      p.exit.signal !== null ||
      ![p.startParentMs, p.endParentMs, p.observedParentMs].every(Number.isFinite) ||
      p.startParentMs > p.endParentMs ||
      p.endParentMs - p.startParentMs > coverageLimitsV21.powerMs ||
      p.observedParentMs !== p.endParentMs ||
      p.endParentMs > clock.now()
    ) {
      fail('POWER_GATE');
    }
    if (failure) throw Error(failure);
  }
  function assertLaunch() {
    assertResources();
    const p = power.at(-1);
    if (!p || clock.now() - p.endParentMs > coverageLimitsV21.powerFreshnessMs) fail('POWER_STALE');
    if (failure) throw Error(failure);
  }

  return Object.freeze({
    resource,
    assertResources,
    assertLaunch,
    observePower,
    fail,
    evidence: () => ({
      format: 'S9_M4_ACCEPTANCE_V21_HOST',
      startParentMs: start,
      endParentMs: clock.now(),
      deadlineParentMs: deadline,
      resources: structuredClone(resources),
      power: structuredClone(power),
      failure,
    }),
  });
}

export function validateAcceptanceHostCoverageV21(host, cases) {
  const reject = c => {
    throw Error(c);
  };
  if (
    host?.format !== 'S9_M4_ACCEPTANCE_V21_HOST' ||
    host.failure !== null ||
    !Number.isFinite(host.startParentMs) ||
    !Number.isFinite(host.endParentMs) ||
    host.endParentMs < host.startParentMs ||
    host.deadlineParentMs !== host.startParentMs + acceptanceLimitsV21.campaignMs ||
    host.endParentMs >= host.deadlineParentMs
  ) {
    reject('HOST_HEADER');
  }
  const rs = host.resources;
  const ps = host.power;
  if (!Array.isArray(rs) || !rs.length || !Array.isArray(ps) || ps.length < 28) reject('HOST_MISSING');
  let previous = -Infinity;
  for (const r of rs) {
    if (
      !Number.isFinite(r.observedParentMs) ||
      r.observedParentMs < previous ||
      r.observedParentMs < host.startParentMs ||
      r.observedParentMs > host.endParentMs ||
      !Number.isFinite(r.availableMiB) ||
      r.availableMiB < acceptanceLimitsV21.availableMiB ||
      !Number.isSafeInteger(r.cpus) ||
      r.cpus < acceptanceLimitsV21.cpus
    ) {
      reject('HOST_RESOURCE');
    }
    previous = r.observedParentMs;
  }
  previous = -Infinity;
  for (const p of ps) {
    if (
      ![p.startParentMs, p.endParentMs, p.observedParentMs].every(Number.isFinite) ||
      p.startParentMs < previous ||
      p.endParentMs < p.startParentMs ||
      p.endParentMs - p.startParentMs > coverageLimitsV21.powerMs ||
      p.observedParentMs !== p.endParentMs ||
      p.endParentMs > host.endParentMs ||
      p.startParentMs < host.startParentMs ||
      p.online !== true ||
      p.raw !== 'Online\n' ||
      p.streamsJoined !== true ||
      p.exit?.code !== 0 ||
      p.exit.signal !== null
    ) {
      reject('HOST_POWER');
    }
    previous = p.endParentMs;
  }
  let lastCaseEnd = host.startParentMs;
  for (const [i, c] of cases.entries()) {
    const a = c.startParentMs;
    const b = c.endParentMs;
    if (!Number.isFinite(a) || !Number.isFinite(b) || a < lastCaseEnd || b < a || b > host.endParentMs) {
      reject('HOST_CASE_WINDOW');
    }
    lastCaseEnd = b;
    const before = rs.findLast(r => r.observedParentMs <= a);
    const after = rs.find(r => r.observedParentMs >= b);
    if (!before || !after) reject('HOST_RESOURCE_BRACKET');
    const window = rs.filter(r => r.observedParentMs >= before.observedParentMs && r.observedParentMs <= after.observedParentMs);
    for (let j = 1; j < window.length; j++) {
      if (window[j].observedParentMs - window[j - 1].observedParentMs > coverageLimitsV21.resourceMaximumGapMs) {
        reject('HOST_RESOURCE_GAP');
      }
    }
    const pre = ps.filter(p => p.phase === 'pre' && p.caseIndex === i);
    const post = ps.filter(p => p.phase === 'post' && p.caseIndex === i);
    if (pre.length !== 1 || post.length !== 1 || pre[0].endParentMs > a || a - pre[0].endParentMs > coverageLimitsV21.powerFreshnessMs || post[0].startParentMs < b) {
      reject('HOST_POWER_BRACKET');
    }
    const points = ps.filter(p => p.endParentMs >= pre[0].endParentMs && p.endParentMs <= post[0].endParentMs);
    for (let j = 1; j < points.length; j++) {
      if (points[j].endParentMs - points[j - 1].endParentMs > coverageLimitsV21.powerMaximumGapMs) {
        reject('HOST_POWER_GAP');
      }
    }
  }
  return {consistent: true, sampledNotContinuous: true};
}
