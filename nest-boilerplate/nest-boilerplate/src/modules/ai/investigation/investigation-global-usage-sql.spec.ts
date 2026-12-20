import * as fs from "node:fs";
import * as path from "node:path";
import type { QueryRunner } from "typeorm";
import { InvestigationGlobalUsage1797500002000 } from "@/database/migrations/1797500002000-InvestigationGlobalUsage";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { lintPostgresSql, inspectMigrationInstance, findMigrationClasses } = require("../../../../test/investigation-qualification-i2-r3/sql-lint.cjs");

describe("InvestigationGlobalUsage1797500002000 emitted SQL delimiter and structure verification", () => {
  it("emits balanced PostgreSQL dollar-quoted CREATE FUNCTION SQL and preserves lock, backfill, trigger, quota retention and rollback", async () => {
    const upSql: string[] = [];
    const downSql: string[] = [];
    const upRunner = { query: async (s: string) => { upSql.push(s); } } as unknown as QueryRunner;
    const downRunner = { query: async (s: string) => { downSql.push(s); } } as unknown as QueryRunner;

    const migration = new InvestigationGlobalUsage1797500002000();
    await migration.up(upRunner);
    await migration.down(downRunner);

    expect(upSql).toHaveLength(5);
    expect(downSql).toHaveLength(3);

    // Every emitted statement passes full PostgreSQL lexical/delimiter validation
    for (const stmt of [...upSql, ...downSql]) {
      expect(lintPostgresSql(stmt).ok).toBe(true);
    }

    // Exact behavioral invariants preserved
    expect(upSql[0]).toBe("LOCK TABLE ai_investigation_model_requests IN SHARE ROW EXCLUSIVE MODE");
    expect(upSql[1]).toBe("CREATE TABLE ai_investigation_model_daily_usage (day date PRIMARY KEY, requests bigint NOT NULL CHECK(requests>=0))");
    expect(upSql[2]).toBe("INSERT INTO ai_investigation_model_daily_usage(day,requests) SELECT (created_at AT TIME ZONE 'UTC')::date,count(*) FROM ai_investigation_model_requests GROUP BY 1");

    // Closing $$ delimiter is explicitly verified (not a loose single-$ substring)
    const createFn = upSql[3];
    expect(lintPostgresSql(createFn)).toEqual({ ok: true, dollarQuotesCount: 1 });
    expect(createFn).toMatch(/LANGUAGE plpgsql AS \$\$ .* END; \$\$$/);
    expect(createFn).toContain("ON CONFLICT(day) DO UPDATE SET requests=ai_investigation_model_daily_usage.requests+1;");
    expect(createFn).toContain("RETURN NEW;");

    expect(upSql[4]).toBe("CREATE TRIGGER ai_investigation_model_charge_daily AFTER INSERT ON ai_investigation_model_requests FOR EACH ROW EXECUTE FUNCTION sf_investigation_model_charge_daily()");

    expect(downSql).toEqual([
      "DROP TRIGGER ai_investigation_model_charge_daily ON ai_investigation_model_requests",
      "DROP FUNCTION sf_investigation_model_charge_daily()",
      "DROP TABLE ai_investigation_model_daily_usage",
    ]);
  });

  it("deliberate fault: detects the original single-$ closing delimiter on both an in-memory mutation and the preserved _runtime_i2_v3 compiled migration", async () => {
    const upSql: string[] = [];
    await new InvestigationGlobalUsage1797500002000().up({
      query: async (s: string) => { upSql.push(s); },
    } as unknown as QueryRunner);

    // 1. In-memory single-$ mutation of the actual emitted SQL
    const mutated = upSql[3].replace(/\$\$$/, "$");
    expect(mutated).not.toBe(upSql[3]);
    expect(() => lintPostgresSql(mutated)).toThrow(/UNTERMINATED_DOLLAR_QUOTE:\$\$/);

    // 2. Preserved frozen _runtime_i2_v3 compiled migration (read-only counterexample)
    const oldCompiled = path.resolve(
      __dirname,
      "../../../../test/investigation-qualification-i2/_runtime_i2_v3/src/database/migrations/1797500002000-InvestigationGlobalUsage.js",
    );
    expect(fs.existsSync(oldCompiled)).toBe(true);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const oldMod = require(oldCompiled);
    const [OldMigration] = findMigrationClasses(oldMod);
    expect(OldMigration).toBeDefined();
    await expect(inspectMigrationInstance(new OldMigration(), "preserved-v3")).rejects.toThrow(
      /MIGRATION_SQL_INVALID:preserved-v3:up\[3\]:UNTERMINATED_DOLLAR_QUOTE:\$\$/,
    );
  });

  it("validates emitted up() and down() SQL syntax/delimiters across every migration in src/database/migrations", async () => {
    const migrationsDir = path.resolve(__dirname, "../../../database/migrations");
    const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith(".ts")).sort();
    expect(files.length).toBeGreaterThanOrEqual(20);
    let checked = 0;
    for (const file of files) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require(path.join(migrationsDir, file));
      const classes = findMigrationClasses(mod);
      expect(classes.length).toBe(1);
      await inspectMigrationInstance(new classes[0](), file);
      checked++;
    }
    expect(checked).toBe(files.length);
  });
});
