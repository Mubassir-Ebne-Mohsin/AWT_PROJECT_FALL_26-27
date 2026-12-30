"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.dataSourceOptions = exports.SnakeNamingStrategy = void 0;
const typeorm_1 = require("typeorm");
const StringUtils_1 = require("typeorm/util/StringUtils");
const app_config_1 = require("./app.config");
const database_tls_1 = require("./database-tls");
class SnakeNamingStrategy extends typeorm_1.DefaultNamingStrategy {
    tableName(className, customName) {
        if (customName)
            return customName;
        const snakeCasedClassName = (0, StringUtils_1.snakeCase)(className);
        const splittedClassName = snakeCasedClassName.split("_");
        const lastWord = splittedClassName[splittedClassName.length - 1];
        switch (lastWord) {
            case "status":
                return `${snakeCasedClassName}es`;
            default:
                return `${snakeCasedClassName}s`;
        }
    }
    columnName(propertyName, customName, embeddedPrefixes) {
        return ((0, StringUtils_1.snakeCase)(embeddedPrefixes.join("_")) +
            (customName || (0, StringUtils_1.snakeCase)(propertyName)));
    }
    relationName(propertyName) {
        return (0, StringUtils_1.camelCase)(propertyName, true);
    }
    joinColumnName(relationName, referencedColumnName) {
        return (0, StringUtils_1.snakeCase)(`${relationName}_${referencedColumnName}`);
    }
    joinTableName(firstTableName, secondTableName, firstPropertyName) {
        return (0, StringUtils_1.snakeCase)(`${firstTableName}_${firstPropertyName.replace(/\./gi, "_")}_${secondTableName}`);
    }
    joinTableColumnName(tableName, propertyName, columnName) {
        return (0, StringUtils_1.snakeCase)(`${tableName}_${columnName || propertyName}`);
    }
    classTableInheritanceParentColumnName(parentTableName, parentTableIdPropertyName) {
        return (0, StringUtils_1.snakeCase)(`${parentTableName}_${parentTableIdPropertyName}`);
    }
}
exports.SnakeNamingStrategy = SnakeNamingStrategy;
const ext = __filename.endsWith(".ts") ? "ts" : "js";
const { env } = app_config_1.appConfig;
exports.dataSourceOptions = {
    type: "postgres",
    host: env.DB_HOST,
    port: env.DB_PORT,
    username: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_DATABASE,
    schema: "public",
    ssl: (0, database_tls_1.databaseTls)(env.DB_TLS, env.DB_TLS_CA_FILE),
    entities: [__dirname + `/../modules/**/entities/*.entity.${ext}`],
    namingStrategy: new SnakeNamingStrategy(),
    migrations: [__dirname + `/../database/migrations/*.${ext}`],
    logging: false,
    synchronize: false,
    extra: {
        connectionTimeoutMillis: 1000,
        statement_timeout: 2000,
        query_timeout: 2200,
        idle_in_transaction_session_timeout: 5000,
    },
};
exports.default = exports.dataSourceOptions;
