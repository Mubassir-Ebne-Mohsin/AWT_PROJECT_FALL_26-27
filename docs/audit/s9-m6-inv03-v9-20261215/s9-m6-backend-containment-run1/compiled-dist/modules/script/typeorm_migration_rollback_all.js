"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const database_config_1 = require("../config/database.config");
const typeorm_1 = require("typeorm");
async function main() {
    const ds = new typeorm_1.DataSource(database_config_1.dataSourceOptions);
    await ds.initialize();
    const applied = await ds.query(`SELECT count(*)::int AS n FROM "migrations"`);
    for (let i = 0; i < applied[0].n; i++)
        await ds.undoLastMigration();
    console.log("All migrations rolled back");
    await ds.destroy();
}
main().catch((err) => {
    console.error(err);
    process.exit(1);
});
