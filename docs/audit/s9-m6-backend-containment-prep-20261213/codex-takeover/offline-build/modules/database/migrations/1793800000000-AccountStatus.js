"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AccountStatus1793800000000 = void 0;
class AccountStatus1793800000000 {
    name = "AccountStatus1793800000000";
    async up(q) {
        await q.query("ALTER TABLE users ADD COLUMN account_status varchar(12) NOT NULL DEFAULT 'active' CHECK (account_status IN ('active','suspended'))");
        await q.query("ALTER TABLE users ADD COLUMN sessions_revoked_at timestamptz NULL");
        await q.query("ALTER TABLE role_audit DROP CONSTRAINT IF EXISTS role_audit_action_check");
        await q.query("ALTER TABLE role_audit ADD CONSTRAINT role_audit_action_check CHECK (action IN ('grant','revoke','bootstrap','suspend','restore'))");
        await q.query("ALTER TABLE role_audit ALTER COLUMN role DROP NOT NULL");
    }
    async down(q) {
        await q.query("ALTER TABLE role_audit DISABLE TRIGGER role_audit_no_change");
        await q.query("DELETE FROM role_audit WHERE action IN ('suspend','restore')");
        await q.query("ALTER TABLE role_audit ENABLE TRIGGER role_audit_no_change");
        await q.query("ALTER TABLE role_audit ALTER COLUMN role SET NOT NULL");
        await q.query("ALTER TABLE role_audit DROP CONSTRAINT IF EXISTS role_audit_action_check");
        await q.query("ALTER TABLE role_audit ADD CONSTRAINT role_audit_action_check CHECK (action IN ('grant','revoke','bootstrap'))");
        await q.query("ALTER TABLE users DROP COLUMN sessions_revoked_at");
        await q.query("ALTER TABLE users DROP COLUMN account_status");
    }
}
exports.AccountStatus1793800000000 = AccountStatus1793800000000;
