"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const demo_challenges_1 = require("../modules/challenges/demo-challenges");
const database_config_1 = require("../config/database.config");
const typeorm_1 = require("typeorm");
const demo_accounts_1 = require("../modules/roles/demo-accounts");
async function main() {
    const db = new typeorm_1.DataSource(database_config_1.dataSourceOptions);
    await db.initialize();
    try {
        for (const account of await (0, demo_accounts_1.seedDemoAccounts)(db, {
            production: process.env.NODE_ENV === "production",
        })) {
            console.log(`${account.email}  roles: ${account.roles.join(", ")}  ${account.password ? `password: ${account.password}` : "(existing account, password unchanged)"}`);
        }
        await (0, demo_challenges_1.seedDemoChallenges)(db, process.env.NODE_ENV === "production");
    }
    finally {
        await db.destroy();
    }
}
main().catch((error) => {
    console.error(`Not done: ${error.message ?? error}`);
    process.exit(1);
});
