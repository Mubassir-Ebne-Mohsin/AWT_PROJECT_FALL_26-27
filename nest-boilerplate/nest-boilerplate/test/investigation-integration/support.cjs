const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const backend = path.resolve(__dirname, '../..'), req = createRequire(path.join(backend, 'package.json'));
const secret = 'isolated-investigation-fixture-secret-0123456789abcdef';
function inside(parent, target) { const relative = path.relative(parent, target); return relative !== '' && !relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative); }
function load(file) {
  const absolute = fs.realpathSync(file), c = JSON.parse(fs.readFileSync(absolute, 'utf8'));
  const audit = path.resolve(backend, '../../docs/audit/ai-investigation-integration-20261217/runs');
  assert.ok(inside(audit, absolute), 'CONFIG_OUTSIDE_AUDIT_RUN');
  assert.match(c.runId, /^investigation-i1-[a-f0-9]{32}$/); assert.equal(path.basename(path.dirname(absolute)), c.runId);
  assert.equal(c.pgPort, 55439); assert.equal(c.httpPort, 55440); assert.equal(c.database, 'sf_investigation_i1');
  assert.equal(c.user, 'sf_i1_fixture'); assert.equal(c.host, '127.0.0.1');
  const temporary = fs.realpathSync(require('node:os').tmpdir());
  assert.equal(fs.realpathSync(path.dirname(path.resolve(c.clusterRoot))).toLowerCase(), temporary.toLowerCase());
  assert.equal(path.basename(c.clusterRoot), 'stressforge-' + c.runId);
  const marker = JSON.parse(fs.readFileSync(path.join(c.clusterRoot, 'ownership.json'), 'utf8'));
  assert.equal(marker.runId, c.runId); assert.equal(marker.scope, 'AI_INVESTIGATION_INTEGRATION');
  assert.equal(fs.lstatSync(c.clusterRoot).isSymbolicLink(), false);
  c.output = path.dirname(absolute); c.dataDirectory = path.join(c.clusterRoot, 'data'); return c;
}
function install() {
  require('node:module')._initPaths();
  // Never load the owner's .env, including through transitive configuration imports.
  const Module = require('node:module'), original = Module._load;
  Module._load = function(name, ...args) { if (name === 'dotenv') return { config: () => ({ parsed: {} }) }; return original.call(this, name, ...args); };
  req('ts-node').register({ project: path.join(backend, 'tsconfig.test.json'), transpileOnly: true });
  req('tsconfig-paths').register({ baseUrl: backend, paths: JSON.parse(fs.readFileSync(path.join(backend, 'tsconfig.json'), 'utf8')).compilerOptions.paths });
  req('reflect-metadata');
}
function allowedSocket(c, port, host, socketPath) { return !socketPath && [c.pgPort, c.httpPort].includes(Number(port)) && ['127.0.0.1', 'localhost', '::1'].includes(host || '127.0.0.1'); }
function fence(c) {
  const net = require('node:net'), original = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function(...args) {
    let first = args[0]; if (Array.isArray(first)) first = first[0];
    const o = first && typeof first === 'object' ? first : { port: first, host: typeof args[1] === 'string' ? args[1] : undefined };
    if (!allowedSocket(c, o.port, o.host, o.path)) throw new Error('NON_FIXTURE_NETWORK_REFUSED');
    return original.apply(this, args);
  };
  globalThis.fetch = async () => { throw new Error('MODEL_AND_EXTERNAL_FETCH_DISABLED'); };
}
function options(c, database = c.database) {
  return { type: 'postgres', host: c.host, port: c.pgPort, username: c.user, password: 'fixture-only', database,
    logging: false, synchronize: false, extra: { max: 2, connectionTimeoutMillis: 1000, statement_timeout: 2000, query_timeout: 2200, idle_in_transaction_session_timeout: 5000 } };
}
async function verifyCluster(client, c) {
  const result = await client.query("SELECT current_setting('data_directory') AS directory, inet_server_port() AS port, current_database() AS database");
  const row = result.rows ? result.rows[0] : result[0];
  assert.equal(fs.realpathSync(row.directory).toLowerCase(), fs.realpathSync(c.dataDirectory).toLowerCase(), 'WRONG_PHYSICAL_CLUSTER');
  assert.equal(Number(row.port), c.pgPort); return row;
}
function write(c, name, value) { fs.writeFileSync(path.join(c.output, name), JSON.stringify(value, null, 2) + '\n'); }
module.exports = { backend, req, secret, load, install, fence, options, verifyCluster, write, inside, allowedSocket };
