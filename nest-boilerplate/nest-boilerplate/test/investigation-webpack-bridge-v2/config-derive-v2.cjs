'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const Profile = require('./profile-v2.cjs');

const ANCHOR = 'export default nextConfig;';
const MAX_LOG_BYTES = 8388608;
const ANSI_ESCAPE_RE = /\x1b\[[0-9;]*m/g;

function resolveDefaultLoaderPath() {
  const repoRoot = path.resolve(__dirname, '../../../..');
  const webRequire = createRequire(path.join(repoRoot, 'web/package.json'));
  return webRequire.resolve('@tailwindcss/turbopack');
}

function derive(text, options = {}) {
  assert.equal(typeof text, 'string', 'CONFIG_TEXT_REQUIRED');
  assert.equal(text.split(ANCHOR).length, 2, 'CONFIG_EXPORT_ANCHOR_REQUIRED');

  const snapshotRoot = options.snapshotRoot;
  const profilePath = options.profilePath ?? path.join(__dirname, 'profile-v2.cjs');
  const loaderPath = options.loaderPath ?? resolveDefaultLoaderPath();

  assert.ok(typeof snapshotRoot === 'string' && path.isAbsolute(snapshotRoot), 'SNAPSHOT_ROOT_REQUIRED');
  assert.ok(typeof profilePath === 'string' && path.isAbsolute(profilePath), 'PROFILE_PATH_REQUIRED');
  assert.ok(typeof loaderPath === 'string' && path.isAbsolute(loaderPath), 'LOADER_PATH_REQUIRED');

  let bindingExpr = options.bindingExpr;
  if (!bindingExpr) {
    assert.ok(
      typeof options.bindingPath === 'string' && path.isAbsolute(options.bindingPath),
      'OWNED_SNAPSHOT_BINDING_REQUIRED',
    );
    bindingExpr =
      '() => require(' +
      JSON.stringify(options.bindingPath) +
      ').assertSnapshot(' +
      JSON.stringify(snapshotRoot) +
      ')';
  }
  assert.ok(typeof bindingExpr === 'string' && bindingExpr.trim().length > 0, 'OWNED_SNAPSHOT_BINDING_REQUIRED');

  const injection =
    'require(' +
    JSON.stringify(profilePath) +
    ').apply(nextConfig, { snapshotRoot: ' +
    JSON.stringify(snapshotRoot) +
    ', loaderPath: ' +
    JSON.stringify(loaderPath) +
    ', nextVersion: "16.4.6", loaderVersion: "4.3.3", assertOwnedSnapshot: ' +
    bindingExpr +
    ' });\n';

  return text.replace(ANCHOR, injection + ANCHOR);
}

function validateBuildLog(text) {
  assert.equal(typeof text, 'string');
  assert.ok(Buffer.byteLength(text) <= MAX_LOG_BYTES, 'BUILD_LOG_LIMIT');
  const clean = text.replace(ANSI_ESCAPE_RE, '');
  assert.ok(!clean.includes('Skipping validation of types'), 'TYPECHECK_SKIPPED');
  assert.match(clean, /Finished TypeScript in /, 'TYPECHECK_SUCCESS_REQUIRED');
}

module.exports = {
  descriptor: Profile.descriptor,
  derive,
  validate: Profile.validate,
  buildArguments: Profile.buildArguments,
  validateBuildLog,
};
