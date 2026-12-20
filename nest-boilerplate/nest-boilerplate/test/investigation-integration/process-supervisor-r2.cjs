const fs = require('node:fs'), path = require('node:path'), { spawn } = require('node:child_process');
const { performance } = require('node:perf_hooks');
function main(file) {
  const jobFile = fs.realpathSync(file), job = JSON.parse(fs.readFileSync(jobFile, 'utf8'));
  const directory = fs.realpathSync(job.workingDirectory);
  if (path.dirname(jobFile) !== directory || !/^[a-z][a-z0-9-]{0,63}$/.test(job.label)) throw Error('INVALID_JOB_DIRECTORY_OR_LABEL');
  const approved = [process.execPath, 'C:/Program Files/PostgreSQL/17/bin/initdb.exe', 'C:/Program Files/PostgreSQL/17/bin/pg_ctl.exe'].map(p => path.resolve(p).toLowerCase());
  if (!approved.includes(path.resolve(job.exe).toLowerCase())) throw Error('EXECUTABLE_NOT_ALLOWED');
  if (!Array.isArray(job.args) || job.args.length > 32 || job.args.some(v => typeof v !== 'string' || v.length > 16384 || /[\0\r\n]/.test(v))) throw Error('INVALID_ARGUMENTS');
  if (!Number.isInteger(job.seconds) || job.seconds < 1 || job.seconds > 190) throw Error('INVALID_DEADLINE');
  const maximum = 4194304;
  const out = path.join(directory, job.label + '.stdout.log'), err = path.join(directory, job.label + '.stderr.log');
  const receipt = path.join(directory, job.label + '.process.json');
  if ([out, err, receipt].some(p => fs.existsSync(p))) throw Error('EVIDENCE_ALREADY_EXISTS');
  const output = fs.openSync(out, 'wx'), errors = fs.openSync(err, 'wx');
  const started = performance.now(); let child, finished = false, stopReason = null, poll, killBound;
  const write = value => fs.writeFileSync(receipt, JSON.stringify({ format: 'SF_FILE_SUPERVISOR_R2', label: job.label,
    supervisorPid: process.pid, childPid: child?.pid || null, executable: job.exe, elapsedMs: performance.now() - started, ...value }, null, 2) + '\n');
  const close = () => { try { fs.closeSync(output); } catch {} try { fs.closeSync(errors); } catch {} };
  const oversized = () => fs.fstatSync(output).size > maximum || fs.fstatSync(errors).size > maximum;
  const finish = (code, signal, error) => {
    if (finished) return; finished = true; clearInterval(poll); clearTimeout(killBound);
    if (!stopReason && oversized()) stopReason = 'OUTPUT_LIMIT';
    const status = stopReason || (error ? 'SPAWN_FAILED' : code === 0 ? 'SUCCEEDED' : 'FAILED');
    write({ status, exitCode: code, signal: signal || null, error: error?.code || null, outputBytes: fs.fstatSync(output).size, errorBytes: fs.fstatSync(errors).size });
    close(); process.exitCode = status === 'SUCCEEDED' ? 0 : 2;
  };
  try {
    // Native child receives real file handles, never a pipe whose EOF depends on descendants.
    child = spawn(job.exe, job.args, { cwd: directory, env: process.env, windowsHide: true, shell: false, stdio: ['ignore', output, errors] });
    write({ status: 'RUNNING' });
    child.once('error', error => finish(null, null, error));
    child.once('exit', (code, signal) => finish(code, signal));
    poll = setInterval(() => {
      if (finished) return;
      if (oversized()) stopReason = 'OUTPUT_LIMIT';
      else if (performance.now() - started >= job.seconds * 1000) stopReason = 'TIMED_OUT';
      if (stopReason) {
        clearInterval(poll); child.kill();
        killBound = setTimeout(() => { finish(null, 'KILL_UNCONFIRMED'); process.exit(2); }, 2000);
      }
    }, 50);
  } catch (error) { finish(null, null, error); }
}
if (require.main === module) {
  try { main(process.argv[2]); } catch (error) { console.error(error.message); process.exitCode = 2; }
}
module.exports = { main };
