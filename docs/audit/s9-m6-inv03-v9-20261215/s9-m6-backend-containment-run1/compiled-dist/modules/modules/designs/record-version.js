"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.recordVersion = recordVersion;
const node_crypto_1 = require("node:crypto");
const design_version_entity_1 = require("./entities/design-version.entity");
async function recordVersion(m, snapshot, origin, restoredFromRevision = null) {
    await m.insert(design_version_entity_1.DesignVersion, {
        id: (0, node_crypto_1.randomUUID)(),
        designId: snapshot.id,
        revision: snapshot.revision,
        origin,
        restoredFromRevision,
        snapshot,
        createdAt: new Date(snapshot.updatedAt),
    });
    await m.query(`DELETE FROM design_versions v WHERE v.design_id=$1
    AND v.id IN (SELECT id FROM design_versions WHERE design_id=$1 ORDER BY revision DESC OFFSET 100)
    AND NOT EXISTS(SELECT 1 FROM ai_jobs j WHERE j.version_id=v.id)`, [snapshot.id]);
}
