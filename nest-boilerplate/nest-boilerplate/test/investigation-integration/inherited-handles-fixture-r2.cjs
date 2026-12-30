const fs = require('node:fs'), path = require('node:path'), { spawn } = require('node:child_process');
const mode = process.argv[2], directory = process.argv[3];
if (mode === 'parent') {
  const child = spawn(process.execPath, [__filename, 'daemon', directory], { cwd: directory, env: process.env, windowsHide: true, detached: true, stdio: ['ignore', 1, 2] });
  fs.writeFileSync(path.join(directory, 'daemon.json'), JSON.stringify({ pid: child.pid, parentPid: process.pid, script: __filename, directory }));
  child.unref(); process.exit(0);
} else if (mode === 'daemon') {
  fs.writeFileSync(path.join(directory, 'daemon-ready.json'), JSON.stringify({ pid: process.pid, parentPid: process.ppid }));
  setTimeout(() => process.exit(0), 15000);
} else if (mode === 'linger') {
  setTimeout(() => process.exit(0), 15000);
} else if (mode === 'overflow') {
  fs.writeSync(1, Buffer.alloc(5000000));
} else if (mode === 'nonzero') {
  process.exitCode = 7;
} else if (mode === 'environment') {
  fs.writeSync(1, JSON.stringify({ nodeEnv: process.env.NODE_ENV, ai: process.env.AI_ENABLED, sentinelPresent: !!process.env.SF_PRIVATE_SENTINEL }));
} else throw Error('INVALID_FIXTURE_MODE');
