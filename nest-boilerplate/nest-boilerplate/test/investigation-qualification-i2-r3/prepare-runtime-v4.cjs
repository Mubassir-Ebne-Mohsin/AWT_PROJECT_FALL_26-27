'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { inspectMigrationInstance, findMigrationClasses } = require('./sql-lint.cjs');

const root = path.resolve(__dirname, '../../../..');
const backend = path.resolve(__dirname, '../..');
const audit = path.join(root, 'docs/audit/ai-investigation-sql-r3-20261217');
const prevAudit = path.join(root, 'docs/audit/ai-investigation-driver-r2-20261217');
const runtime = path.join(__dirname, '_runtime_i2_v4');
const hash = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const rel = (p) => path.relative(root, p).split(path.sep).join('/');
const compiler = path.join(backend, 'node_modules/typescript');

function walk(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

if (!['--prepare', '--compile'].includes(process.argv[2])) {
  throw Error('EXPLICIT_PREPARATION_MODE_REQUIRED');
}

async function compileRuntime() {
  const ts = require(compiler);
  const configPath = path.join(audit, 'runtime-v4.tsconfig.json');
  const read = ts.readConfigFile(configPath, ts.sys.readFile);
  if (read.error) throw Error('COMPILER_CONFIG_INVALID');
  const config = ts.parseJsonConfigFileContent(read.config, ts.sys, path.dirname(configPath));
  const diagnostics = [...config.errors];
  const lineage = [];

  for (const file of config.fileNames.filter((p) => p.endsWith('.ts') && !p.endsWith('.d.ts'))) {
    const source = fs.readFileSync(file, 'utf8');
    const emitted = ts.transpileModule(source, {
      fileName: file,
      compilerOptions: config.options,
      reportDiagnostics: true,
    });
    diagnostics.push(...(emitted.diagnostics || []));
    if (diagnostics.some((d) => d.category === ts.DiagnosticCategory.Error)) {
      throw Error('TRANSPILE_DIAGNOSTIC');
    }
    const target = path.join(runtime, path.relative(backend, file)).replace(/\.ts$/, '.js');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, emitted.outputText);
    lineage.push({ inputPath: rel(file), inputSha256: hash(file), outputPath: rel(target), kind: 'transpiled' });
  }

  // Copy only source runtime assets; never environment files or test data.
  for (const file of walk(path.join(backend, 'src')).filter((p) => /\.(cjs|js|mjs|json)$/.test(p))) {
    const dest = path.join(runtime, 'src', path.relative(path.join(backend, 'src'), file));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(file, dest);
    lineage.push({ inputPath: rel(file), inputSha256: hash(file), outputPath: rel(dest), kind: 'copied' });
  }

  let aliases = 0;
  for (const file of walk(runtime).filter((p) => p.endsWith('.js'))) {
    let text = fs.readFileSync(file, 'utf8');
    const ast = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
    const edits = [];
    const visit = (n) => {
      if (
        ts.isCallExpression(n) &&
        ts.isIdentifier(n.expression) &&
        n.expression.text === 'require' &&
        n.arguments.length === 1 &&
        ts.isStringLiteral(n.arguments[0]) &&
        n.arguments[0].text.startsWith('@/')
      ) {
        const argument = n.arguments[0];
        let tail = argument.text.slice(2);
        if (tail.startsWith('src/')) tail = tail.slice(4);
        else if (tail.startsWith('types/')) tail = '@types/' + tail.slice(6);
        const target = path.join(runtime, 'src', tail);
        if (![target, target + '.js', target + '.json', path.join(target, 'index.js')].some((p) => fs.existsSync(p))) {
          throw Error('UNRESOLVED_COMPILED_ALIAS:' + argument.text);
        }
        let relative = path.relative(path.dirname(file), target).split(path.sep).join('/');
        if (!relative.startsWith('.')) relative = './' + relative;
        edits.push({ start: argument.getStart(ast), end: argument.getEnd(), text: JSON.stringify(relative) });
      }
      ts.forEachChild(n, visit);
    };
    visit(ast);
    for (const edit of edits.sort((a, b) => b.start - a.start)) {
      text = text.slice(0, edit.start) + edit.text + text.slice(edit.end);
      aliases++;
    }
    fs.writeFileSync(file, text);
  }

  if (!fs.existsSync(path.join(runtime, 'src/modules/simulation/worker/compute.worker.js'))) {
    throw Error('COMPILED_WORKER_MISSING');
  }

  // Strengthened offline verification: lint emitted up()/down() SQL of every compiled migration.
  const migrationsDir = path.join(runtime, 'src/database/migrations');
  const migrationFiles = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.js')).sort();
  const migrationSqlChecks = [];
  for (const name of migrationFiles) {
    const full = path.join(migrationsDir, name);
    const mod = require(full);
    const classes = findMigrationClasses(mod);
    if (classes.length !== 1) throw Error('MIGRATION_EXPORT_COUNT_INVALID:' + name);
    const inspected = await inspectMigrationInstance(new classes[0](), name);
    migrationSqlChecks.push({
      file: rel(full),
      name: inspected.name,
      upStatements: inspected.upSql.length,
      downStatements: inspected.downSql.length,
      status: 'PASS',
    });
  }

  // Finalize output SHA-256 hashes after alias rewriting
  for (const entry of lineage) {
    entry.outputSha256 = hash(path.join(root, entry.outputPath));
  }

  const files = walk(runtime)
    .filter((p) => !p.endsWith('.gitignore'))
    .sort()
    .map((p) => ({ path: rel(p), sha256: hash(p) }));
  const inputs = config.fileNames
    .filter((p) => !p.includes('node_modules'))
    .sort()
    .map((p) => ({ path: rel(p), sha256: hash(p) }));

  // Compute explicit lineage diff against preserved V3 runtime manifest
  const v3Manifest = JSON.parse(fs.readFileSync(path.join(prevAudit, 'runtime-manifest-v3.json'), 'utf8'));
  const v3ByRel = new Map(
    v3Manifest.files.map((f) => [f.path.slice(v3Manifest.runtimeRoot.length + 1), f.sha256]),
  );
  const v4ByRel = new Map(
    files.map((f) => [f.path.slice(rel(runtime).length + 1), f.sha256]),
  );
  const changedRelative = [];
  const addedRelative = [];
  const removedRelative = [];
  for (const [k, v] of v4ByRel) {
    if (!v3ByRel.has(k)) addedRelative.push(k);
    else if (v3ByRel.get(k) !== v) changedRelative.push({ file: k, v3Sha256: v3ByRel.get(k), v4Sha256: v });
  }
  for (const k of v3ByRel.keys()) {
    if (!v4ByRel.has(k)) removedRelative.push(k);
  }

  const manifest = {
    format: 'INVESTIGATION_JS_RUNTIME_I2_V4',
    runtimeRoot: rel(runtime),
    supersedesRuntimeRoot: v3Manifest.runtimeRoot,
    compilerVersion: ts.version,
    transpileOnly: true,
    metadataSemantics: 'same TypeScript transpile-only compiler options as original harness',
    newFullProjectTypecheck: false,
    compilerPackageSha256: hash(path.join(compiler, 'package.json')),
    files,
    inputs,
    sourceToOutputLineage: lineage,
    lineageDiffFromV3: {
      v3FileCount: v3Manifest.files.length,
      v4FileCount: files.length,
      changed: changedRelative,
      added: addedRelative,
      removed: removedRelative,
    },
    compiledMigrationSqlChecks: {
      count: migrationSqlChecks.length,
      allPassed: true,
      migrations: migrationSqlChecks,
    },
    aliasesRewritten: aliases,
    compilerDiagnostics: diagnostics.length,
    compiledWorker: true,
    nativeCompilation: false,
    integrationExecuted: false,
  };
  fs.writeFileSync(path.join(audit, 'runtime-manifest-v4.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(
    JSON.stringify({
      files: files.length,
      inputs: inputs.length,
      aliasesRewritten: aliases,
      diagnostics: diagnostics.length,
      migrationsLinted: migrationSqlChecks.length,
      changedFromV3: changedRelative.map((c) => c.file),
      addedFromV3: addedRelative,
      removedFromV3: removedRelative,
    }),
  );
}

if (process.argv[2] !== '--compile') {
  if (fs.existsSync(runtime)) throw Error('I2_RUNTIME_V4_ALREADY_EXISTS_DO_NOT_OVERWRITE');
  fs.mkdirSync(audit, { recursive: true });
  fs.mkdirSync(runtime);
  fs.writeFileSync(path.join(runtime, '.gitignore'), '*\n!.gitignore\n');
  const config = {
    extends: path.join(backend, 'tsconfig.test.json'),
    compilerOptions: {
      rootDir: backend,
      outDir: runtime,
      declaration: false,
      sourceMap: false,
      incremental: false,
      noEmitOnError: true,
    },
    include: [path.join(backend, 'src/**/*.ts').split(path.sep).join('/')],
    files: [path.join(backend, 'test/fake-redis.ts')],
    exclude: [
      path.join(backend, 'node_modules'),
      path.join(backend, 'dist'),
      '**/*.spec.ts',
      '**/*.e2e-spec.ts',
    ],
  };
  fs.writeFileSync(path.join(audit, 'runtime-v4.tsconfig.json'), JSON.stringify(config, null, 2) + '\n');
  const fd = fs.openSync(path.join(audit, 'runtime-v4-compile.log'), 'w');
  let result;
  try {
    result = spawnSync(process.execPath, ['--max-old-space-size=384', __filename, '--compile'], {
      cwd: backend,
      windowsHide: true,
      stdio: ['ignore', fd, fd],
      timeout: 120000,
    });
  } finally {
    fs.closeSync(fd);
  }
  if (result.status !== 0) {
    throw Error('I2_RUNTIME_V4_PREPARATION_FAILED:' + result.status + ':' + (result.error?.code || ''));
  }
  console.log(fs.readFileSync(path.join(audit, 'runtime-v4-compile.log'), 'utf8').trim());
} else {
  compileRuntime().catch((err) => {
    console.error(err && err.stack ? err.stack : String(err));
    process.exitCode = 1;
  });
}
