'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { wire } = require('./css-bridge-v2.cjs');

function descriptor() {
  return {
    id: 'WEBPACK_SERIAL_TAILWIND_V2',
    bundler: 'webpack',
    typeChecking: true,
    buildWorkers: 1,
    workerThreads: false,
    webpackBuildWorker: true,
    webpackMemoryOptimizations: true,
    parallelServerCompiles: false,
    parallelServerBuildTraces: false,
    compilerV8HeapMiB: 768,
    minimumAvailableMiB: 2048,
    memoryIntervalMs: 500,
  };
}

function apply(config, options) {
  assert.equal(typeof options?.assertOwnedSnapshot, 'function');
  options.assertOwnedSnapshot();
  assert.equal(config.webpack, undefined, 'EXISTING_WEBPACK_HOOK_REFUSED');
  assert.ok(!config.typescript?.ignoreBuildErrors, 'TYPECHECK_BYPASS_REFUSED');
  assert.equal(options.nextVersion, '16.4.6');
  assert.equal(options.loaderVersion, '4.3.3');

  config.experimental = {
    ...config.experimental,
    cpus: 1,
    workerThreads: false,
    webpackBuildWorker: true,
    webpackMemoryOptimizations: true,
    parallelServerCompiles: false,
    parallelServerBuildTraces: false,
  };
  config.typescript = {
    ...config.typescript,
    ignoreBuildErrors: false,
  };
  config.webpack = (webpackConfig, context) => {
    options.assertOwnedSnapshot();
    assert.equal(context.dev, false, 'BUILD_ONLY_PROFILE');
    wire(webpackConfig, options);
    return webpackConfig;
  };
  return config;
}

function validate(config) {
  const expected = descriptor();
  const experimental = config.experimental;
  assert.equal(config.typescript?.ignoreBuildErrors, false);
  for (const key of [
    'workerThreads',
    'webpackBuildWorker',
    'webpackMemoryOptimizations',
    'parallelServerCompiles',
    'parallelServerBuildTraces',
  ]) {
    assert.equal(experimental?.[key], expected[key]);
  }
  assert.equal(experimental.cpus, 1);
  assert.equal(typeof config.webpack, 'function');
  return true;
}

function buildArguments(nextCli, snapshotRoot) {
  assert.ok(path.isAbsolute(nextCli) && path.isAbsolute(snapshotRoot));
  return ['--max-old-space-size=768', nextCli, 'build', '--webpack', snapshotRoot];
}

module.exports = { apply, validate, descriptor, buildArguments };
