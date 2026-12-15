"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const database_config_1 = require("../config/database.config");
const typeorm_1 = require("typeorm");
async function main() {
    const ds = new typeorm_1.DataSource({ ...database_config_1.dataSourceOptions, extra: { ...database_config_1.dataSourceOptions.extra,
            statement_timeout: 60000, query_timeout: 65000, idle_in_transaction_session_timeout: 60000,
        } });
    await ds.initialize();
    const ran = await ds.runMigrations();
    console.log(ran.length
        ? `Applied: ${ran.map((m) => m.name).join(", ")}`
        : "Database is up to date");
    await ds.destroy();
}
main().catch((err) => {
    console.error(err);
    process.exit(1);
});
