"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DesignArchive1793500000000 = void 0;
class DesignArchive1793500000000 {
    name = "DesignArchive1793500000000";
    async up(q) {
        await q.query("ALTER TABLE designs ADD COLUMN archived_at timestamptz NULL");
        await q.query("CREATE INDEX designs_owner_archived ON designs(owner_id, archived_at)");
    }
    async down(q) {
        await q.query("DROP INDEX IF EXISTS designs_owner_archived");
        await q.query("ALTER TABLE designs DROP COLUMN archived_at");
    }
}
exports.DesignArchive1793500000000 = DesignArchive1793500000000;
