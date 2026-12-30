"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const database_config_1 = require("../config/database.config");
const typeorm_1 = require("typeorm");
async function main() {
    const ds = new typeorm_1.DataSource(database_config_1.dataSourceOptions);
    await ds.initialize();
    await ds.undoLastMigration();
    console.log("Rolled back the last migration");
    await ds.destroy();
}
main().catch((err) => {
    console.error(err);
    process.exit(1);
});
