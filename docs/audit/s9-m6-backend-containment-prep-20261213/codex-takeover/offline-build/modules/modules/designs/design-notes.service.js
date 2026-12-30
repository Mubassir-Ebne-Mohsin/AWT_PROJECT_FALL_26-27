"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DesignNotesService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("typeorm");
const errors_1 = require("../../common/errors");
const designs_service_1 = require("./designs.service");
const design_note_entity_1 = require("./entities/design-note.entity");
const design_version_entity_1 = require("./entities/design-version.entity");
const notes_schema_1 = require("../../common/contracts/phase3/notes.schema");
let DesignNotesService = class DesignNotesService {
    db;
    designs;
    constructor(db, designs) {
        this.db = db;
        this.designs = designs;
    }
    dto(row, graph) {
        const pinned = row.componentId ?? null;
        const node = pinned ? graph.nodes.find((n) => n.id === pinned) : undefined;
        return notes_schema_1.designNoteSchema.parse({
            id: row.id,
            designId: row.designId,
            revision: row.revision,
            kind: row.kind,
            componentId: pinned,
            component: node ? { id: node.id, label: node.label } : null,
            componentRemoved: pinned !== null && !node,
            text: row.text,
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
        });
    }
    async list(owner, designId) {
        const design = await this.designs.owned(owner, designId);
        const rows = await this.db.getRepository(design_note_entity_1.DesignNote).find({
            where: { designId },
            order: { createdAt: "DESC", id: "DESC" },
            take: notes_schema_1.NOTES_MAX_PER_DESIGN,
        });
        return rows.map((row) => this.dto(row, design.graph));
    }
    async create(owner, designId, body) {
        return this.db.transaction(async (m) => {
            const design = await this.designs.owned(owner, designId, m, true);
            const revision = body.revision ?? design.revision;
            if (revision > design.revision)
                throw new errors_1.AppException("VALIDATION_FAILED", "A note cannot be about a revision that does not exist yet", {
                    reason: "NOTE_REVISION_INVALID",
                    currentRevision: design.revision,
                });
            if (body.componentId !== undefined) {
                let graph = design.graph;
                if (revision !== design.revision)
                    graph = (await m.findOneBy(design_version_entity_1.DesignVersion, { designId, revision }))?.snapshot.graph ?? null;
                if (!graph)
                    throw new errors_1.AppException("VALIDATION_FAILED", "That revision is no longer kept, so a note cannot be pinned to one of its components", {
                        reason: "NOTE_COMPONENT_REVISION_UNAVAILABLE",
                        revision,
                    });
                if (!graph.nodes.some((n) => n.id === body.componentId))
                    throw new errors_1.AppException("VALIDATION_FAILED", "That component is not in this revision of the design", {
                        reason: "NOTE_COMPONENT_UNKNOWN",
                        componentId: body.componentId,
                        revision,
                    });
            }
            if ((await m.count(design_note_entity_1.DesignNote, { where: { designId } })) >= notes_schema_1.NOTES_MAX_PER_DESIGN)
                throw new errors_1.AppException("VALIDATION_FAILED", "This design already has the maximum number of notes", {
                    reason: "NOTES_LIMIT_REACHED",
                    limit: notes_schema_1.NOTES_MAX_PER_DESIGN,
                });
            const now = new Date();
            const row = await m.save(m.create(design_note_entity_1.DesignNote, { designId, revision, kind: body.kind, componentId: body.componentId ?? null, text: body.text, createdAt: now, updatedAt: now }));
            return this.dto(row, design.graph);
        });
    }
    async patch(owner, designId, noteId, body) {
        return this.db.transaction(async (m) => {
            const design = await this.designs.owned(owner, designId, m, true);
            const row = await m.findOneBy(design_note_entity_1.DesignNote, { id: noteId, designId });
            if (!row)
                throw new errors_1.AppException("NOT_FOUND", "Note not found");
            if (row.updatedAt.toISOString() !== body.expectedUpdatedAt)
                throw new errors_1.AppException("CONFLICT", "This note changed elsewhere. Your edit was not saved.", {
                    reason: "NOTE_CHANGED",
                    currentUpdatedAt: row.updatedAt.toISOString(),
                });
            if (body.kind !== undefined)
                row.kind = body.kind;
            if (body.text !== undefined)
                row.text = body.text;
            const next = new Date();
            row.updatedAt = next.getTime() > row.updatedAt.getTime() ? next : new Date(row.updatedAt.getTime() + 1);
            return this.dto(await m.save(row), design.graph);
        });
    }
    async remove(owner, designId, noteId) {
        await this.db.transaction(async (m) => {
            await this.designs.owned(owner, designId, m, true);
            const result = await m.delete(design_note_entity_1.DesignNote, { id: noteId, designId });
            if (!result.affected)
                throw new errors_1.AppException("NOT_FOUND", "Note not found");
        });
    }
};
exports.DesignNotesService = DesignNotesService;
exports.DesignNotesService = DesignNotesService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [typeorm_1.DataSource,
        designs_service_1.DesignsService])
], DesignNotesService);
