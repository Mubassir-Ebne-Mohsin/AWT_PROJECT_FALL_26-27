"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DesignNotes1793400000000 = void 0;
class DesignNotes1793400000000 {
    name = "DesignNotes1793400000000";
    async up(q) {
        await q.query(`CREATE TABLE design_notes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      design_id uuid NOT NULL REFERENCES designs(id) ON DELETE CASCADE,
      revision integer NOT NULL CHECK(revision > 0),
      kind varchar(16) NOT NULL CHECK(kind IN ('decision','assumption')),
      text text NOT NULL CHECK(char_length(text) BETWEEN 1 AND 2000),
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL)`);
        await q.query("CREATE INDEX design_notes_design ON design_notes(design_id, created_at DESC)");
    }
    async down(q) {
        await q.query("DROP TABLE design_notes");
    }
}
exports.DesignNotes1793400000000 = DesignNotes1793400000000;
