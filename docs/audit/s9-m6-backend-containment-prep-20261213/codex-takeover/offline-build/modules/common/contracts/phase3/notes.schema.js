"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.patchNoteRequestSchema = exports.createNoteRequestSchema = exports.designNoteSchema = exports.noteKindSchema = exports.NOTES_MAX_PER_DESIGN = exports.NOTE_MAX_CHARS = void 0;
const zod_1 = require("zod");
const graph_schema_1 = require("../phase2/graph.schema");
exports.NOTE_MAX_CHARS = 2000;
exports.NOTES_MAX_PER_DESIGN = 100;
exports.noteKindSchema = zod_1.z.enum(["decision", "assumption"]);
const noteText = zod_1.z
    .string()
    .trim()
    .min(1, "Write something first")
    .max(exports.NOTE_MAX_CHARS)
    .refine((value) => !value.includes("\u0000"), "Text contains an unsupported character");
exports.designNoteSchema = zod_1.z.strictObject({
    id: zod_1.z.uuid(),
    designId: zod_1.z.uuid(),
    revision: zod_1.z.number().int().positive(),
    kind: exports.noteKindSchema,
    componentId: graph_schema_1.localId.nullable(),
    component: zod_1.z.strictObject({ id: graph_schema_1.localId, label: zod_1.z.string() }).nullable(),
    componentRemoved: zod_1.z.boolean(),
    text: noteText,
    createdAt: zod_1.z.iso.datetime(),
    updatedAt: zod_1.z.iso.datetime(),
});
exports.createNoteRequestSchema = zod_1.z.strictObject({
    kind: exports.noteKindSchema,
    text: noteText,
    revision: zod_1.z.number().int().positive().optional(),
    componentId: graph_schema_1.localId.optional(),
});
exports.patchNoteRequestSchema = zod_1.z
    .strictObject({
    expectedUpdatedAt: zod_1.z.iso.datetime(),
    kind: exports.noteKindSchema.optional(),
    text: noteText.optional(),
})
    .refine((value) => value.kind !== undefined || value.text !== undefined, "Supply kind or text");
