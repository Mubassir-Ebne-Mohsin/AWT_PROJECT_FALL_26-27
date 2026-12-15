"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.truncateTables = void 0;
const database_config_1 = require("../config/database.config");
const typeorm_1 = require("typeorm");
const truncateTables = () => {
    console.log(`Clearing Tables.....`);
    const ds = new typeorm_1.DataSource({
        ...database_config_1.dataSourceOptions,
    });
    return ds
        .initialize()
        .then(async () => {
        try {
            const entities = ds.entityMetadatas;
            for (const entity of entities) {
                const repository = ds.getRepository(entity.name);
                await repository.clear();
            }
            console.log("All tables cleared");
        }
        catch (err) {
            console.error(err);
        }
    })
        .catch((err) => console.error(err));
};
exports.truncateTables = truncateTables;
