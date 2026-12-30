"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const database_config_1 = require("../config/database.config");
const typeorm_1 = require("typeorm");
const account_roles_service_1 = require("../modules/roles/account-roles.service");
async function main() {
    const email = process.argv.find((arg) => arg.startsWith("--email="))?.slice("--email=".length);
    if (!email) {
        console.error("Usage: pnpm admin:bootstrap -- --email=<existing account email>");
        process.exit(2);
    }
    const db = new typeorm_1.DataSource(database_config_1.dataSourceOptions);
    await db.initialize();
    try {
        const result = await new account_roles_service_1.AccountRolesService(db).bootstrapAdmin(email);
        console.log(`Admin created. Roles now: ${result.roles.join(", ")}`);
    }
    finally {
        await db.destroy();
    }
}
main().catch((error) => {
    console.error(`Not done: ${error.message ?? error}`);
    process.exit(1);
});
