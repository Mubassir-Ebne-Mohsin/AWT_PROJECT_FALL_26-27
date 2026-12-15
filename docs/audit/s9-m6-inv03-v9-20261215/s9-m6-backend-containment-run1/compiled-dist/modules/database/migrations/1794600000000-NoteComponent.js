"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NoteComponent1794600000000 = void 0;
class NoteComponent1794600000000 {
    name = "NoteComponent1794600000000";
    async up(q) {
        await q.query("ALTER TABLE design_notes ADD COLUMN component_id varchar(64) NULL");
        await q.query("CREATE INDEX design_notes_component ON design_notes(design_id, component_id) WHERE component_id IS NOT NULL");
    }
    async down(q) {
        await q.query("DROP INDEX IF EXISTS design_notes_component");
        await q.query("ALTER TABLE design_notes DROP COLUMN component_id");
    }
}
exports.NoteComponent1794600000000 = NoteComponent1794600000000;
