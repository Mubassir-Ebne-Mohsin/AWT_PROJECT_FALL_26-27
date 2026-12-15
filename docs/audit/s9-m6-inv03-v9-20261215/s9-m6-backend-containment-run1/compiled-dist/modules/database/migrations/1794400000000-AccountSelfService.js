"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AccountSelfService1794400000000 = void 0;
class AccountSelfService1794400000000 {
    name = "AccountSelfService1794400000000";
    async relink(q, table, onDelete, nullable) {
        await q.query(`DO $$ DECLARE c text; BEGIN
      SELECT conname INTO c FROM pg_constraint WHERE conrelid = '${table}'::regclass AND contype = 'f' AND confrelid = 'users'::regclass;
      IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE ${table} DROP CONSTRAINT %I', c); END IF;
    END $$`);
        await q.query(`ALTER TABLE ${table} ALTER COLUMN instructor_id ${nullable ? "DROP" : "SET"} NOT NULL`);
        await q.query(`ALTER TABLE ${table} ADD CONSTRAINT ${table}_instructor_fk FOREIGN KEY (instructor_id) REFERENCES users(id) ON DELETE ${onDelete}`);
    }
    async up(q) {
        await q.query("ALTER TABLE challenges ALTER COLUMN instructor_id DROP NOT NULL");
        await this.relink(q, "challenge_feedback", "SET NULL", true);
    }
    async down(q) {
        await this.relink(q, "challenge_feedback", "CASCADE", false);
        await q.query("ALTER TABLE challenges ALTER COLUMN instructor_id SET NOT NULL");
    }
}
exports.AccountSelfService1794400000000 = AccountSelfService1794400000000;
