'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('./support.cjs');
const { lintPostgresSql, inspectMigrationInstance, findMigrationClasses } = require('./sql-lint.cjs');

test('lintPostgresSql accepts valid dollar-quoted PL/pgSQL functions and positional parameters', () => {
  const validFn = "CREATE FUNCTION f() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM $1; RETURN NEW; END; $$";
  assert.deepEqual(lintPostgresSql(validFn), { ok: true, dollarQuotesCount: 1 });
  assert.deepEqual(
    lintPostgresSql("CREATE FUNCTION g() RETURNS trigger LANGUAGE plpgsql AS $body$ BEGIN RETURN NEW; END; $body$"),
    { ok: true, dollarQuotesCount: 1 },
  );
  assert.deepEqual(
    lintPostgresSql("SELECT coalesce(sum(requests),0)::int AS n FROM ai_investigation_model_daily_usage WHERE day = $1"),
    { ok: true, dollarQuotesCount: 0 },
  );
});

test('lintPostgresSql rejects unterminated dollar-quoted strings, quotes, comments and unbalanced parens', () => {
  assert.throws(
    () => lintPostgresSql("CREATE FUNCTION f() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END; $"),
    /UNTERMINATED_DOLLAR_QUOTE:\$\$/,
  );
  assert.throws(
    () => lintPostgresSql("CREATE FUNCTION f() RETURNS trigger LANGUAGE plpgsql AS $fn$ BEGIN RETURN NEW; END; $other$"),
    /UNTERMINATED_DOLLAR_QUOTE:\$fn\$/,
  );
  assert.throws(() => lintPostgresSql("SELECT 'unterminated"), /UNTERMINATED_SINGLE_QUOTE/);
  assert.throws(() => lintPostgresSql('SELECT "unterminated'), /UNTERMINATED_DOUBLE_QUOTE/);
  assert.throws(() => lintPostgresSql('SELECT /* unclosed'), /UNTERMINATED_BLOCK_COMMENT/);
  assert.throws(() => lintPostgresSql('CREATE TABLE t (id int'), /UNBALANCED_PARENTHESES_OPEN/);
  assert.throws(() => lintPostgresSql('CREATE TABLE t (id int))'), /UNBALANCED_PARENTHESES_CLOSE/);
});

test('preserved _runtime_i2_v3 compiled migration deterministically reproduces the single-$ defect', async () => {
  const oldCompiled = path.join(
    __dirname,
    '../investigation-qualification-i2/_runtime_i2_v3/src/database/migrations/1797500002000-InvestigationGlobalUsage.js',
  );
  assert.ok(fs.existsSync(oldCompiled), 'PRESERVED_V3_MIGRATION_MISSING');
  const mod = require(oldCompiled);
  const [OldMigration] = findMigrationClasses(mod);
  assert.ok(OldMigration);
  await assert.rejects(
    () => inspectMigrationInstance(new OldMigration(), 'preserved-v3'),
    /MIGRATION_SQL_INVALID:preserved-v3:up\[3\]:UNTERMINATED_DOLLAR_QUOTE:\$\$/,
  );
});

test('every compiled migration in _runtime_i2_v4 emits lexically valid PostgreSQL SQL in up() and down()', async () => {
  const dir = path.join(S.runtime, 'src/database/migrations');
  assert.ok(fs.existsSync(dir), 'RUNTIME_V4_MIGRATIONS_MISSING');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort();
  assert.ok(files.length >= 20);
  for (const name of files) {
    const mod = require(path.join(dir, name));
    const classes = findMigrationClasses(mod);
    assert.equal(classes.length, 1, 'EXPECTED_SINGLE_MIGRATION_CLASS:' + name);
    await inspectMigrationInstance(new classes[0](), name);
  }
  const fixedMod = require(path.join(dir, '1797500002000-InvestigationGlobalUsage.js'));
  const [FixedMigration] = findMigrationClasses(fixedMod);
  const inspected = await inspectMigrationInstance(new FixedMigration(), 'v4-global-usage');
  assert.match(inspected.upSql[3], /LANGUAGE plpgsql AS \$\$ .* END; \$\$$/);
});
