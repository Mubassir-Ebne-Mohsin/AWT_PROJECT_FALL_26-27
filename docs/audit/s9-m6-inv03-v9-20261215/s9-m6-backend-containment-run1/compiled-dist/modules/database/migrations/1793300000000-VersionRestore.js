"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VersionRestore1793300000000 = void 0;
class VersionRestore1793300000000 {
    name = "VersionRestore1793300000000";
    async up(q) {
        await q.query("ALTER TABLE design_versions ADD COLUMN restored_from_revision integer NULL CHECK(restored_from_revision > 0)");
        await q.query("ALTER TABLE design_versions DROP CONSTRAINT IF EXISTS design_versions_origin_check");
        await q.query(`ALTER TABLE design_versions ADD CONSTRAINT design_versions_origin_check
       CHECK(origin IN ('baseline','create','edit','restore'))`);
    }
    async down(q) {
        await q.query("UPDATE design_versions SET origin='edit' WHERE origin='restore'");
        await q.query("ALTER TABLE design_versions DROP CONSTRAINT IF EXISTS design_versions_origin_check");
        await q.query(`ALTER TABLE design_versions ADD CONSTRAINT design_versions_origin_check
       CHECK(origin IN ('baseline','create','edit'))`);
        await q.query("ALTER TABLE design_versions DROP COLUMN restored_from_revision");
    }
}
exports.VersionRestore1793300000000 = VersionRestore1793300000000;
