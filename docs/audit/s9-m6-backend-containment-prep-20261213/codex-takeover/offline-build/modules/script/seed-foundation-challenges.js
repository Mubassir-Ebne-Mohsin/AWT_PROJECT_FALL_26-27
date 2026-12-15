"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const typeorm_1 = require("typeorm");
const zod_1 = require("zod");
const database_config_1 = require("../config/database.config");
const foundation_pack_1 = require("../modules/challenges/foundation-pack");
async function main() {
    const i = process.argv.indexOf("--instructor-id"), id = zod_1.z.uuid().parse(i < 0 ? undefined : process.argv[i + 1]);
    const db = new typeorm_1.DataSource(database_config_1.dataSourceOptions);
    await db.initialize();
    try {
        const added = await (0, foundation_pack_1.seedFoundationPack)(db, id);
        process.stdout.write(`Foundation challenges added: ${added}. Existing published content was not changed.\n`);
    }
    finally {
        await db.destroy();
    }
}
void main().catch(() => {
    process.stderr.write("Could not seed foundation challenges. Apply the latest migration, then supply --instructor-id for an active Instructor with room for six challenges.\n");
    process.exitCode = 1;
});
