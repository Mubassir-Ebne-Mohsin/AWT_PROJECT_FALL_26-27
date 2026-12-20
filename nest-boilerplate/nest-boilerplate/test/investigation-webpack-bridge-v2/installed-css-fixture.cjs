'use strict';

const path = require('node:path');
const { createRequire } = require('node:module');

const REPO_ROOT = path.resolve(__dirname, '../../../..');
const WEB_PACKAGE_JSON = path.join(REPO_ROOT, 'web/package.json');
const FIXTURE_SOURCE = 'ACTUAL_INSTALLED_NEXT_CSS_BLOCK';

function loadInstalledCssBlock() {
  const webRequire = createRequire(WEB_PACKAGE_JSON);
  return webRequire('next/dist/build/webpack/config/blocks/css');
}

function makeBaseContext(overrides = {}) {
  const rootDirectory = overrides.rootDirectory ?? path.resolve('/fixture/source/web');
  return {
    rootDirectory,
    customAppFile: overrides.customAppFile ?? null,
    isDevelopment: false,
    isProduction: true,
    isServer: false,
    isClient: true,
    hasAppDir: true,
    assetPrefix: '',
    deploymentId: '',
    supportedBrowsers: ['chrome 111'],
    sassOptions: {},
    transpilePackages: undefined,
    experimental: {
      useLightningcss: false,
      lightningCssFeatures: undefined,
      disablePostcssPresetEnv: false,
      craCompat: false,
      urlImports: undefined,
      inlineCss: false,
      ...overrides.experimental,
    },
    ...Object.fromEntries(
      Object.entries(overrides).filter(([key]) => key !== 'experimental'),
    ),
  };
}

async function buildInstalledCssConfig(overrides = {}) {
  const { css } = loadInstalledCssBlock();
  const ctx = makeBaseContext(overrides);
  const config = await css(ctx, { module: { rules: [] }, plugins: [] });
  return { fixtureSource: FIXTURE_SOURCE, ctx, config };
}

function resolveTailwindLoaderPath() {
  const webRequire = createRequire(WEB_PACKAGE_JSON);
  return webRequire.resolve('@tailwindcss/turbopack');
}

module.exports = {
  FIXTURE_SOURCE,
  REPO_ROOT,
  WEB_PACKAGE_JSON,
  loadInstalledCssBlock,
  makeBaseContext,
  buildInstalledCssConfig,
  resolveTailwindLoaderPath,
};
