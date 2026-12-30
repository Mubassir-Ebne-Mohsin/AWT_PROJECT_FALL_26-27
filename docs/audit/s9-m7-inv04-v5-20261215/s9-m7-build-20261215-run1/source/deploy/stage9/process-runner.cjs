const fs = require('node:fs'), path = require('node:path'), { spawn } = require('node:child_process');
// Children inherit the reviewed parent Win32 Job when launched from Run-Release.ps1.
function command(executable, args, options) { return new Promise((resolve, reject) => {
  const file = options.log, fd = fs.openSync(file, 'wx'); let size = 0, terminal = false, timedOut = false;
  const child = (options.spawn ?? spawn)(executable, args, { cwd: options.cwd, env: options.env ?? process.env, windowsHide: true, shell: false, stdio: ['ignore','pipe','pipe'] });
  function append(bytes) { size += bytes.length; if (size > 16 * 1024 * 1024) { timedOut = true; child.kill(); return; } fs.writeSync(fd, bytes); }
  child.stdout.on('data', append); child.stderr.on('data', append);
  const timer = setTimeout(() => { timedOut = true; child.kill(); }, options.timeoutMs);
  function finish(error, code) { if (terminal) return; terminal = true; clearTimeout(timer); fs.closeSync(fd); if (error || timedOut || !options.allowedCodes.includes(code)) reject(new Error(timedOut ? 'COMMAND_DEADLINE_OR_OUTPUT_LIMIT' : 'COMMAND_FAILED:' + executable + ':' + code)); else resolve({ code, log: file }); }
  child.once('error', e => finish(e)); child.once('close', code => finish(null, code));
}); }
function dockerEnvironment(environment) { const env={...environment,DOCKER_HOST:'npipe:////./pipe/dockerDesktopLinuxEngine'}; for(const key of ['DOCKER_CONTEXT','DOCKER_TLS_VERIFY','DOCKER_CERT_PATH'])delete env[key]; return env; }
module.exports = { command, dockerEnvironment };
