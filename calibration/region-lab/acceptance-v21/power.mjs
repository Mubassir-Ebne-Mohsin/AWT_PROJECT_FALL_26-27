/** Additive V21 AC-power probe helper reusing pinned power helper binary & V20 streaming verifier. */
import {spawn} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {assertAcceptancePermitV21, verifyPinnedFileV20} from './authority.mjs';

export async function queryAcceptanceHostPowerV21(token, assertResources) {
  const {packet} = assertAcceptancePermitV21(token);
  verifyPinnedFileV20(packet.power);
  const startParentMs = performance.now();
  return new Promise((resolve, reject) => {
    let child;
    let out = '';
    let err = '';
    let fault = null;
    let timer;
    let joinTimer;
    let endedOut = false;
    let endedErr = false;
    let exit = null;
    let killRequested = false;
    const fail = reason => {
      fault ??= reason;
      if (child && !exit && !killRequested) {
        killRequested = true;
        try {
          if (child.kill('SIGKILL') !== true) fault = 'POWER_TERMINATION_UNCONFIRMED';
        } catch {
          fault = 'POWER_TERMINATION_FAILED';
        }
      }
      joinTimer ??= setTimeout(() => reject(Error('POWER_HELPER_JOIN_UNCONFIRMED')), 500);
    };
    timer = setTimeout(() => fail('POWER_QUERY_TIMEOUT'), 1000);
    try {
      if (typeof assertResources !== 'function') throw Error('POWER_LAUNCH_GUARD_REQUIRED');
      assertResources();
      child = spawn(packet.power.path, [], {
        shell: false,
        windowsHide: true,
        detached: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {...packet.profiles[0].environment},
      });
      child.stdout.on('data', b => {
        if (out.length + b.length > 64) return fail('POWER_STDOUT_LIMIT');
        out += b.toString('utf8');
      });
      child.stderr.on('data', b => {
        if (err.length + b.length > 256) return fail('POWER_STDERR_LIMIT');
        err += b.toString('utf8');
      });
      child.stdout.on('end', () => { endedOut = true; });
      child.stderr.on('end', () => { endedErr = true; });
      for (const x of [child, child.stdout, child.stderr]) x.on('error', e => fail('POWER_IO:' + e.message));
      child.on('exit', (code, signal) => { exit = {code, signal}; });
      child.on('close', () => {
        clearTimeout(timer);
        clearTimeout(joinTimer);
        const endParentMs = performance.now();
        if (fault || !endedOut || !endedErr || exit?.code !== 0 || exit.signal !== null || err || out !== 'Online\n' || endParentMs - startParentMs > 1000) {
          reject(Error(fault ?? 'AC_POWER_REQUIRED'));
        } else {
          resolve({online: true, startParentMs, endParentMs, observedParentMs: endParentMs, raw: out, exit, streamsJoined: true});
        }
      });
    } catch (e) {
      clearTimeout(timer);
      if (child) fail('POWER_SPAWN_OR_BIND:' + e.message);
      else reject(e);
    }
  });
}
